import os
from typing import List, Dict, Any, Optional
from dotenv import load_dotenv
import google.generativeai as genai
from database import get_db

# Load environment variables
load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

if GEMINI_API_KEY:
    genai.configure(api_key=GEMINI_API_KEY)
else:
    print("Warning: GEMINI_API_KEY is not set in env variables.")

def get_embeddings_batch(texts: List[str], is_query: bool = False) -> List[List[float]]:
    """
    Generates vector embeddings for a list of texts using Gemini's text-embedding-004.
    """
    if not GEMINI_API_KEY:
        raise RuntimeError("Gemini API key is not configured. Set GEMINI_API_KEY.")
        
    task_type = "retrieval_query" if is_query else "retrieval_document"
    response = genai.embed_content(
        model="models/gemini-embedding-001",
        content=texts,
        task_type=task_type
    )
    # Check if a single embedding was returned as a dict or multiple as a list
    embeddings = response.get("embedding", [])
    return embeddings

def query_vector_store(query_text: str, filter_document_ids: Optional[List[str]] = None, limit: int = 5) -> List[Dict[str, Any]]:
    """
    Embeds the user query and performs a similarity search against Supabase.
    """
    # 1. Get embedding for the query
    query_embeddings = get_embeddings_batch([query_text], is_query=True)
    if not query_embeddings or len(query_embeddings) == 0:
        return []
    
    query_vector = query_embeddings[0]
    
    # 2. Call Supabase RPC
    client = get_db()
    # If filter_document_ids is empty list, set to None so we search all docs
    doc_ids_filter = filter_document_ids if filter_document_ids else None
    
    response = client.rpc("match_document_chunks", {
        "query_embedding": query_vector,
        "match_threshold": 0.1,  # Low threshold to capture relevant context
        "match_count": limit,
        "filter_document_ids": doc_ids_filter
    }).execute()
    
    # We need to enrich the chunk data with document names for proper UI citations
    chunks = response.data or []
    if not chunks:
        return []
        
    # Gather distinct document IDs to fetch their names
    doc_ids = list(set(chunk["document_id"] for chunk in chunks))
    doc_response = client.table("documents").select("id", "name").in_("id", doc_ids).execute()
    doc_map = {doc["id"]: doc["name"] for doc in doc_response.data}
    
    for chunk in chunks:
        chunk["document_name"] = doc_map.get(chunk["document_id"], "Unknown Document")
        
    return chunks

def generate_content_with_fallback(prompt: str, system_instruction: str = None) -> str:
    models_to_try = [
        "models/gemini-2.5-flash-lite",
        "models/gemini-3.1-flash-lite",
        "models/gemini-2.0-flash"
    ]
    
    last_exception = None
    for model_name in models_to_try:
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
                print(f"{model_name} rate limit hit, trying next fallback: {e}")
                continue
            raise e
    raise last_exception

def generate_rag_answer(query_text: str, chat_history: List[Dict[str, Any]], filter_document_ids: Optional[List[str]] = None) -> Dict[str, Any]:
    """
    Performs RAG: retrieves relevant chunks, constructs prompt, and queries Gemini LLM.
    """
    # 1. Retrieve matching chunks
    retrieved_chunks = query_vector_store(query_text, filter_document_ids, limit=6)
    
    # 2. Format context for prompt
    context_str = ""
    citations_metadata = []
    
    for idx, chunk in enumerate(retrieved_chunks):
        doc_name = chunk["document_name"]
        page_num = chunk["page_number"]
        context_str += f"Excerpt [{idx + 1}] (Source: {doc_name}, Page: {page_num}):\n---\n{chunk['content']}\n---\n\n"
        
        citations_metadata.append({
            "document_id": chunk["document_id"],
            "document_name": doc_name,
            "page_number": page_num,
            "snippet": chunk["content"][:200] + "..." if len(chunk["content"]) > 200 else chunk["content"]
        })
        
    # 3. Format chat history
    history_str = ""
    for msg in chat_history[-6:]:  # limit context to last 6 messages
        role = "User" if msg["role"] == "user" else "Assistant"
        history_str += f"{role}: {msg['content']}\n"
        
    system_instruction = """You are an expert reading assistant. Your task is to answer the user's question accurately and concisely, based ONLY on the provided document excerpts. 

For each claim or piece of information you take from an excerpt, you MUST cite the source using the exact bracketed format: [Document Name, Page X] (e.g., [Annual_Report.pdf, Page 12]). Place this inline at the end of the sentence or clause where the information is used. Do not output raw excerpt numbers like [1], always use the [Document Name, Page X] format.

If the context does not contain the answer, state clearly: "I cannot find the answer in the provided documents." Do NOT make up information or use external knowledge outside of the provided excerpts.
"""

    prompt = f"""DOCUMENT EXCERPTS:
{context_str}

CHAT HISTORY:
{history_str}
User Question: {query_text}

Answer the question now:"""

    # 4. Generate answer using Gemini
    if not GEMINI_API_KEY:
        raise RuntimeError("Gemini API key is not configured. Set GEMINI_API_KEY.")
        
    answer_text = generate_content_with_fallback(prompt, system_instruction=system_instruction)
    
    return {
        "answer": answer_text,
        "citations": citations_metadata
    }
