import os
import re
import json
import uuid
import httpx
from pathlib import Path
from typing import List, Dict, Any, TypedDict
from bs4 import BeautifulSoup
from langgraph.graph import StateGraph, END
import google.generativeai as genai

from database import save_document, save_document_chunks, get_db
from rag import get_embeddings_batch
from pdf_generator import generate_pdf_from_markdown

# Initialize Gemini if key is in env
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
if GEMINI_API_KEY:
    genai.configure(api_key=GEMINI_API_KEY)

# Define State
class ResearchState(TypedDict):
    topic: str
    queries: List[str]
    urls: List[str]
    scraped_content: List[Dict[str, str]]
    report_markdown: str
    log_messages: List[str]
    tavily_key: str
    user_id: str
    doc_id: str
    total_pages: int

# Search and Scrape Utilities
def search_web(query: str, max_results: int = 5, api_key: str = None, log_messages: List[str] = None) -> List[Dict[str, Any]]:
    """
    Searches the web for a query. Uses Tavily Search API if a key is provided,
    otherwise falls back to free DuckDuckGo Search.
    """
    # Replace hyphens with spaces to prevent search engines (like DuckDuckGo) from treating -word as negation
    query = query.replace("-", " ")
    
    if api_key:
        try:
            headers = {"Content-Type": "application/json"}
            payload = {
                "api_key": api_key,
                "query": query,
                "search_depth": "advanced",
                "max_results": max_results
            }
            res = httpx.post("https://api.tavily.com/search", json=payload, headers=headers, timeout=15.0)
            if res.status_code == 200:
                data = res.json()
                if log_messages is not None and not any("Active Engine:" in l for l in log_messages):
                    log_messages.append("[Searcher] Active Engine: Tavily Search")
                return [{"title": r.get("title", ""), "url": r.get("url", ""), "content": r.get("content", "")} for r in data.get("results", [])]
            else:
                if log_messages is not None and not any("Active Engine:" in l for l in log_messages):
                    log_messages.append(f"[Searcher] Active Engine: DuckDuckGo (Free) [Tavily status: {res.status_code}]")
        except Exception as e:
            if log_messages is not None and not any("Active Engine:" in l for l in log_messages):
                log_messages.append(f"[Searcher] Active Engine: DuckDuckGo (Free) [Tavily failed: {str(e)}]")
            print(f"Tavily search failed, falling back to DDG: {e}")
            
    # Keyless Fallback using duckduckgo-search
    if log_messages is not None and not any("Active Engine:" in l for l in log_messages):
        log_messages.append("[Searcher] Active Engine: DuckDuckGo (Free)")
        
    try:
        from duckduckgo_search import DDGS
        with DDGS() as ddgs:
            results = list(ddgs.text(query, max_results=max_results))
            return [{"title": r.get("title", ""), "url": r.get("href", ""), "content": r.get("body", "")} for r in results]
    except Exception as e:
        print(f"DuckDuckGo search failed: {e}")
        return []

def scrape_url(url: str) -> str:
    """
    Scrapes a webpage, strips boilerplate like nav/footer, and extracts clean text.
    """
    try:
        headers = {
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        }
        res = httpx.get(url, headers=headers, timeout=10.0, follow_redirects=True)
        if res.status_code == 200:
            soup = BeautifulSoup(res.text, "html.parser")
            
            # Remove clutter
            for element in soup(["script", "style", "nav", "footer", "header", "aside", "form"]):
                element.decompose()
                
            text = soup.get_text(separator="\n")
            lines = [line.strip() for line in text.splitlines() if line.strip()]
            cleaned_text = "\n".join(lines)
            return cleaned_text[:5000] # Cap text size
    except Exception as e:
        print(f"Error scraping {url}: {e}")
    return ""

def generate_content_with_fallback(prompt: str, system_instruction: str = None, log_messages: List[str] = None) -> str:
    models_to_try = [
        "models/gemini-2.5-flash-lite",
        "models/gemini-3.1-flash-lite",
        "models/gemini-2.0-flash"
    ]
    
    last_exception = None
    for idx, model_name in enumerate(models_to_try):
        try:
            model = genai.GenerativeModel(
                model_name=model_name,
                system_instruction=system_instruction
            )
            response = model.generate_content(prompt)
            return response.text
        except Exception as e:
            last_exception = e
            err_msg = str(e)
            if "429" in err_msg or "quota" in err_msg.lower() or "resourceexhausted" in err_msg.lower():
                if idx < len(models_to_try) - 1:
                    next_model = models_to_try[idx + 1]
                    if log_messages is not None:
                        log_messages.append(f"[Model] {model_name} limit hit. Falling back to {next_model}...")
                    print(f"{model_name} rate limit hit, trying next fallback {next_model}: {e}")
                    continue
            raise e
    raise last_exception

# Graph Node Implementations
def planner_node(state: ResearchState) -> Dict[str, Any]:
    topic = state["topic"]
    log_messages = ["[Planner] Analyzing topic and formulating research plan..."]
    
    prompt = f"""You are a research planner. Given the research topic: "{topic}", formulate 3 distinct, short, keyword-focused search queries (maximum 3-5 words each) that will help gather comprehensive, current information on this topic. 
Avoid long sentences or overly specific phrases (e.g., use "solid state battery 2026 outlook" instead of "solid-state battery market forecast 2026 commercialization timeline").
Return your answer as a JSON list of strings, for example:
["query 1", "query 2", "query 3"]
Do not return any markdown formatting (like ```json or ```), just return the raw JSON list directly."""
    
    text = generate_content_with_fallback(prompt, log_messages=log_messages).strip()
    # Strip potential markdown code block wrappers
    if text.startswith("```"):
        lines = text.split("\n")
        if lines[0].startswith("```"):
            lines = lines[1:]
        if lines[-1].startswith("```"):
            lines = lines[:-1]
        text = "\n".join(lines).strip()
        
    try:
        queries = json.loads(text)
        if not isinstance(queries, list):
            queries = [topic]
    except Exception as e:
        print(f"Error parsing planner response: {e}, text: {text}")
        queries = [topic]
        
    log_messages.append(f"[Planner] Generated search queries: {queries}")
    return {
        "queries": queries,
        "log_messages": log_messages
    }

def searcher_node(state: ResearchState) -> Dict[str, Any]:
    queries = state["queries"]
    tavily_key = state.get("tavily_key")
    
    urls = []
    log_messages = ["[Searcher] Initiating web search queries..."]
    
    for q in queries:
        log_messages.append(f"[Searcher] Searching for: \"{q}\"")
        results = search_web(q, max_results=3, api_key=tavily_key, log_messages=log_messages)
        for r in results:
            url = r.get("url")
            if url and url not in urls:
                urls.append(url)
                
    log_messages.append(f"[Searcher] Discovered {len(urls)} target websites for analysis.")
    return {
        "urls": urls[:5], # Limit target websites to top 5
        "log_messages": log_messages
    }

def scraper_node(state: ResearchState) -> Dict[str, Any]:
    urls = state["urls"]
    scraped_content = []
    log_messages = ["[Scraper] Beginning scraping of search result websites..."]
    
    for url in urls:
        log_messages.append(f"[Scraper] Scraping content from: {url}")
        content = scrape_url(url)
        if content:
            domain = url.split("//")[-1].split("/")[0]
            scraped_content.append({
                "url": url,
                "domain": domain,
                "text": content
            })
            log_messages.append(f"[Scraper] Extracted text from {domain} ({len(content)} characters).")
        else:
            log_messages.append(f"[Scraper] Failed to scrape: {url}")
            
    return {
        "scraped_content": scraped_content,
        "log_messages": log_messages
    }

def synthesizer_node(state: ResearchState) -> Dict[str, Any]:
    topic = state["topic"]
    scraped_content = state["scraped_content"]
    
    log_messages = ["[Synthesizer] Compiling scraped content and drafting research report..."]
    
    context = ""
    for idx, page in enumerate(scraped_content):
        context += f"Source [{idx + 1}]: {page['domain']} ({page['url']})\n---\n{page['text']}\n---\n\n"
        
    prompt = f"""You are an elite research analyst. Your task is to write a comprehensive, professional, and structured research report on the topic: "{topic}".
Base your report on the following web sources:
{context}

Your report must be structured in clean Markdown, using headings (#, ##, ###), bullet points, and numbered lists where appropriate. It must contain the following sections:
1. Executive Summary
2. Key Findings & Detailed Analysis
3. Challenges or Counterarguments
4. Conclusion & Strategic Recommendations
5. Sources Cited (list the URLs of the sources used)

Ensure the report is highly detailed, formal, and objective. Avoid brief summaries; provide deep analysis. Do not include markdown code block wraps (like ```markdown) at the beginning or end of your output, just output the raw markdown text directly."""

    report_markdown = generate_content_with_fallback(prompt, log_messages=log_messages).strip()
    log_messages.append("[Synthesizer] Drafted comprehensive research report successfully.")
    
    return {
        "report_markdown": report_markdown,
        "log_messages": log_messages
    }

def ingester_node(state: ResearchState) -> Dict[str, Any]:
    topic = state["topic"]
    report_markdown = state["report_markdown"]
    user_id = state["user_id"]
    
    log_messages = ["[Ingester] Initiating compilation of the PDF report..."]
    
    # 1. Generate local file name
    doc_id = str(uuid.uuid4())
    upload_dir = Path("uploads")
    upload_dir.mkdir(exist_ok=True)
    pdf_filename = f"{doc_id}.pdf"
    pdf_path = upload_dir / pdf_filename
    
    # Generate PDF
    title_text = f"Research Report: {topic}"
    total_pages = generate_pdf_from_markdown(report_markdown, str(pdf_path), title_text=title_text)
    log_messages.append(f"[Ingester] Compiled PDF successfully ({total_pages} pages).")
    
    # 2. Save document record in DB
    clean_doc_name = f"Research: {topic[:50]}"
    if len(topic) > 50:
        clean_doc_name += "..."
    clean_doc_name += ".pdf"
    
    log_messages.append(f"[Ingester] Saving document metadata to database...")
    document = save_document(name=clean_doc_name, total_pages=total_pages, user_id=user_id)
    db_doc_id = document.get("id") if isinstance(document, dict) else doc_id
    
    # Rename file if database returned a different ID
    if db_doc_id != doc_id:
        new_pdf_path = upload_dir / f"{db_doc_id}.pdf"
        pdf_path.rename(new_pdf_path)
        doc_id = db_doc_id
        
    # Upload final PDF to Supabase Storage
    try:
        final_pdf_path = upload_dir / f"{doc_id}.pdf"
        client = get_db()
        try:
            client.storage.create_bucket("pdfs", options={"public": False})
        except Exception:
            pass
        with open(final_pdf_path, "rb") as f:
            client.storage.from_("pdfs").upload(
                path=f"{doc_id}.pdf",
                file=f,
                file_options={"content-type": "application/pdf"}
            )
        log_messages.append(f"[Ingester] Saved report PDF to Supabase Storage.")
    except Exception as upload_err:
        log_messages.append(f"[Ingester] Warning: Failed to upload report PDF to Supabase Storage: {str(upload_err)}")
        
    # 3. Chunk and Embed the markdown content
    log_messages.append(f"[Ingester] Indexing document chunks and generating vector embeddings...")
    
    # Simple text chunking
    chunk_size = 1000
    overlap = 200
    chunks = []
    start = 0
    while start < len(report_markdown):
        end = start + chunk_size
        chunk = report_markdown[start:end]
        chunks.append(chunk)
        start += chunk_size - overlap
        
    total_chunks = len(chunks)
    if total_chunks == 0:
        total_chunks = 1
        chunks = [report_markdown]
        
    # Generate embeddings in batch
    embeddings = get_embeddings_batch(chunks)
    
    # Build insert list
    chunks_to_insert = []
    for idx, chunk_content in enumerate(chunks):
        page_number = int((idx / total_chunks) * (total_pages - 1)) + 2 # Page 1 is title page
        if page_number > total_pages:
            page_number = total_pages
            
        chunks_to_insert.append({
            "document_id": doc_id,
            "content": chunk_content,
            "embedding": embeddings[idx],
            "page_number": page_number,
            "chunk_index": idx
        })
        
    # Save chunks to DB
    save_document_chunks(chunks_to_insert)
    log_messages.append(f"[Ingester] Successfully indexed {len(chunks)} chunks into vector store.")
    log_messages.append("[Ingester] Deep research ingestion completed successfully!")
    
    return {
        "doc_id": doc_id,
        "total_pages": total_pages,
        "log_messages": log_messages
    }

# Build LangGraph Workflow
workflow = StateGraph(ResearchState)
workflow.add_node("planner", planner_node)
workflow.add_node("searcher", searcher_node)
workflow.add_node("scraper", scraper_node)
workflow.add_node("synthesizer", synthesizer_node)
workflow.add_node("ingester", ingester_node)

workflow.set_entry_point("planner")
workflow.add_edge("planner", "searcher")
workflow.add_edge("searcher", "scraper")
workflow.add_edge("scraper", "synthesizer")
workflow.add_edge("synthesizer", "ingester")
workflow.add_edge("ingester", END)

graph = workflow.compile()
