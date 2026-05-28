import os
import uvicorn
import shutil
from pathlib import Path
from fastapi import FastAPI, UploadFile, File, HTTPException, Body, Header, Depends, Query, Response
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Optional, Dict, Any

from pdf_parser import extract_pdf_chunks
from database import (
    save_document,
    save_document_chunks,
    get_all_documents,
    delete_document,
    create_chat,
    get_chats,
    get_chat_messages,
    save_message,
    delete_chat,
    get_db
)
from rag import get_embeddings_batch, generate_rag_answer

app = FastAPI(title="Premium RAG Application API")

# Configure CORS so Next.js frontend can connect
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # In production, specify frontend domain
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Upload directory setup
UPLOAD_DIR = Path("uploads")
UPLOAD_DIR.mkdir(exist_ok=True)

# API schemas
class ChatMessageInput(BaseModel):
    content: str
    filter_document_ids: Optional[List[str]] = None

class CreateChatInput(BaseModel):
    title: str = "New Conversation"

# Dependency to extract and verify the current user via Supabase Auth
async def get_current_user(
    authorization: Optional[str] = Header(None),
    token: Optional[str] = Query(None)  # Query param fallback for browser iframes
) -> str:
    """
    Validates the Supabase JWT token passed in either the Authorization header 
    or the token query parameter, returning the verified user's UUID.
    """
    jwt_token = None
    if authorization and authorization.startswith("Bearer "):
        jwt_token = authorization.split(" ")[1]
    elif token:
        jwt_token = token
        
    if not jwt_token:
        raise HTTPException(
            status_code=401, 
            detail="Authentication token is missing. Please log in."
        )
        
    try:
        client = get_db()
        user_resp = client.auth.get_user(jwt_token)
        return user_resp.user.id
    except Exception as e:
        print(f"Token validation failed: {str(e)}")
        raise HTTPException(
            status_code=401, 
            detail=f"Unauthorized session. Please log in again. Details: {str(e)}"
        )

@app.get("/api/health")
def health_check():
    return {"status": "healthy", "database": "connected" if os.getenv("SUPABASE_URL") else "not-configured"}

# --- Document Endpoints ---

@app.post("/api/upload")
async def upload_document(
    file: UploadFile = File(...), 
    user_id: str = Depends(get_current_user)
):
    """
    Ingests a PDF document: parses it, chunks it, embeds it, indexes it in pgvector, 
    saves the file locally, and links the document to the current user.
    """
    if not file.filename.lower().endswith('.pdf'):
        raise HTTPException(status_code=400, detail="Only PDF files are supported.")
        
    try:
        # 1. Read file bytes
        file_bytes = await file.read()
        
        # 2. Extract chunks and page maps
        chunks = extract_pdf_chunks(file_bytes)
        if not chunks:
            raise HTTPException(status_code=400, detail="No readable text could be extracted from this PDF.")
            
        # Determine total pages by scanning chunks
        total_pages = max(chunk["page_number"] for chunk in chunks) if chunks else 0
        
        # 3. Save parent document record scoped to user
        document = save_document(name=file.filename, total_pages=total_pages, user_id=user_id)
        document_id = document["id"]
        
        # Save file locally for split-screen PDF preview (optional/local backup)
        file_path = UPLOAD_DIR / f"{document_id}.pdf"
        try:
            with open(file_path, "wb") as buffer:
                buffer.write(file_bytes)
        except Exception:
            pass

        # Upload file to Supabase Storage pdfs bucket
        try:
            client = get_db()
            try:
                client.storage.create_bucket("pdfs", options={"public": False})
            except Exception:
                pass
            with open(file_path, "rb") as f:
                client.storage.from_("pdfs").upload(
                    path=f"{document_id}.pdf",
                    file=f,
                    file_options={"content-type": "application/pdf"}
                )
        except Exception as upload_err:
            print(f"Failed to upload PDF to Supabase Storage: {str(upload_err)}")
        
        # 4. Generate embeddings in batches for efficiency
        chunk_contents = [c["content"] for c in chunks]
        embeddings = get_embeddings_batch(chunk_contents)
        
        # 5. Build records to insert
        chunks_to_insert = []
        for i, chunk in enumerate(chunks):
            chunks_to_insert.append({
                "document_id": document_id,
                "content": chunk["content"],
                "embedding": embeddings[i],
                "page_number": chunk["page_number"],
                "chunk_index": chunk["chunk_index"]
            })
            
        # 6. Save chunks to database
        save_document_chunks(chunks_to_insert)
        
        return {
            "id": document_id,
            "name": file.filename,
            "total_pages": total_pages,
            "chunks_count": len(chunks)
        }
        
    except Exception as e:
        print(f"Error processing PDF: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to process PDF: {str(e)}")

@app.get("/api/documents")
def list_documents(user_id: str = Depends(get_current_user)):
    """
    Returns all documents owned by the verified user.
    """
    try:
        return get_all_documents(user_id)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/documents/{document_id}/file")
def get_document_file(document_id: str, user_id: str = Depends(get_current_user)):
    """
    Serves the raw PDF file, validating that the requesting user owns the document.
    """
    try:
        # Verify document ownership
        client = get_db()
        doc_resp = client.table("documents").select("user_id").eq("id", document_id).execute()
        
        if not doc_resp.data:
            raise HTTPException(status_code=404, detail="Document metadata not found.")
            
        if doc_resp.data[0]["user_id"] != user_id:
            raise HTTPException(status_code=403, detail="Unauthorized: Access denied to this document file.")
            
        # Try downloading from Supabase Storage pdfs bucket
        try:
            pdf_bytes = client.storage.from_("pdfs").download(f"{document_id}.pdf")
            return Response(content=pdf_bytes, media_type="application/pdf")
        except Exception as se:
            print(f"Supabase Storage download failed, checking local backup: {str(se)}")
            file_path = UPLOAD_DIR / f"{document_id}.pdf"
            if not file_path.exists():
                raise HTTPException(status_code=404, detail="PDF file not found in cloud or local storage.")
            return FileResponse(file_path, media_type="application/pdf")
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.delete("/api/documents/{document_id}")
def remove_document(document_id: str, user_id: str = Depends(get_current_user)):
    """
    Deletes the document metadata and local PDF file if owned by the user.
    """
    try:
        # Delete helper enforces user_id check in DB
        delete_document(document_id, user_id)
        
        # Delete from Supabase Storage
        try:
            client = get_db()
            client.storage.from_("pdfs").remove(f"{document_id}.pdf")
        except Exception as se:
            print(f"Failed to delete from Supabase Storage: {str(se)}")
            
        # Delete local file if it exists
        file_path = UPLOAD_DIR / f"{document_id}.pdf"
        if file_path.exists():
            file_path.unlink()
        return {"success": True, "message": "Document deleted successfully."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# --- Chat Endpoints ---

@app.post("/api/chats")
def create_new_chat(
    input_data: CreateChatInput, 
    user_id: str = Depends(get_current_user)
):
    """
    Creates a new chat session scoped to the user.
    """
    try:
        chat = create_chat(title=input_data.title, user_id=user_id)
        return chat
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/chats")
def list_chats(user_id: str = Depends(get_current_user)):
    """
    Lists all chat sessions owned by the user.
    """
    try:
        return get_chats(user_id)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.delete("/api/chats/{chat_id}")
def remove_chat(chat_id: str, user_id: str = Depends(get_current_user)):
    """
    Deletes the chat session and all cascading messages if owned by the user.
    """
    try:
        delete_chat(chat_id, user_id)
        return {"success": True, "message": "Chat deleted successfully."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/chats/{chat_id}/messages")
def get_messages(chat_id: str, user_id: str = Depends(get_current_user)):
    """
    Fetches message history for a chat, verifying user ownership.
    """
    try:
        return get_chat_messages(chat_id, user_id)
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/chats/{chat_id}/message")
def post_message(
    chat_id: str, 
    chat_input: ChatMessageInput, 
    user_id: str = Depends(get_current_user)
):
    """
    Submits a user query, performs RAG context retrieval, triggers Gemini model response, 
    and saves both user and assistant messages under the scoped session.
    """
    try:
        query_text = chat_input.content
        doc_filters = chat_input.filter_document_ids
        
        # 1. Fetch current chat history (verifies ownership internally)
        history = get_chat_messages(chat_id, user_id)
        
        # 2. Save the user's question
        save_message(chat_id=chat_id, role="user", content=query_text, user_id=user_id)
        
        # 3. Execute RAG logic
        rag_response = generate_rag_answer(
            query_text=query_text,
            chat_history=history,
            filter_document_ids=doc_filters
        )
        
        # 4. Save the assistant's response with citations
        saved_reply = save_message(
            chat_id=chat_id,
            role="assistant",
            content=rag_response["answer"],
            user_id=user_id,
            citations=rag_response["citations"]
        )
        
        return saved_reply
        
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    except Exception as e:
        err_msg = str(e)
        print(f"Error handling message: {err_msg}")
        if "429" in err_msg or "quota" in err_msg.lower() or "resourceexhausted" in err_msg.lower():
            raise HTTPException(
                status_code=429,
                detail="Gemini API rate limit exceeded. Please wait a few seconds and try again."
            )
        raise HTTPException(status_code=500, detail=err_msg)

@app.get("/api/research")
async def run_research(
    topic: str,
    tavily_key: Optional[str] = None,
    user_id: str = Depends(get_current_user)
):
    """
    Spawns the LangGraph autonomous research agent to search, scrape, and synthesize
    a report, streaming log events in real-time to the frontend.
    """
    from research_agent import graph
    import json
    from fastapi.responses import StreamingResponse

    async def event_generator():
        try:
            # Prepare initial state
            initial_state = {
                "topic": topic,
                "user_id": user_id,
                "tavily_key": tavily_key or os.getenv("TAVILY_API_KEY") or "",
                "queries": [],
                "urls": [],
                "scraped_content": [],
                "report_markdown": "",
                "log_messages": [],
                "doc_id": "",
                "total_pages": 0
            }
            
            final_report = ""
            final_doc_id = ""
            final_total_pages = 0
            
            # Execute the LangGraph workflow step by step
            # Since graph.stream runs synchronously, we yield logs to the client
            for event in graph.stream(initial_state):
                for node_name, state_update in event.items():
                    if "log_messages" in state_update:
                        for log in state_update["log_messages"]:
                            yield f"data: {json.dumps({'type': 'log', 'message': log})}\n\n"
                    if "report_markdown" in state_update:
                        final_report = state_update["report_markdown"]
                    if "doc_id" in state_update:
                        final_doc_id = state_update["doc_id"]
                    if "total_pages" in state_update:
                        final_total_pages = state_update["total_pages"]
            
            # Send success completion message
            success_payload = {
                "type": "success",
                "doc_id": final_doc_id,
                "report_markdown": final_report,
                "total_pages": final_total_pages
            }
            yield f"data: {json.dumps(success_payload)}\n\n"
            
        except Exception as e:
            err_msg = str(e)
            print(f"Error in research agent stream: {err_msg}")
            if "429" in err_msg or "quota" in err_msg.lower() or "resourceexhausted" in err_msg.lower():
                friendly_msg = "Gemini API rate limit exceeded. Please wait a minute and try again."
                yield f"data: {json.dumps({'type': 'error', 'message': friendly_msg})}\n\n"
            else:
                yield f"data: {json.dumps({'type': 'error', 'message': err_msg})}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")

if __name__ == "__main__":
    port = int(os.getenv("PORT", 8000))
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=True)
