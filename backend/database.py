import os
from typing import List, Dict, Any
from dotenv import load_dotenv
from supabase import create_client, Client

# Load environment variables
load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")

def get_supabase_client() -> Client:
    """
    Initialises and returns the Supabase client.
    Raises ValueError if environment variables are missing.
    """
    if not SUPABASE_URL or not SUPABASE_KEY:
        raise ValueError(
            "SUPABASE_URL and SUPABASE_KEY environment variables must be set. "
            "Please check your .env file."
        )
    return create_client(SUPABASE_URL, SUPABASE_KEY)

# Initialize Supabase client
try:
    db_client = get_supabase_client()
except ValueError as e:
    print(f"Warning: Database client initialization failed: {e}")
    db_client = None

def get_db():
    if db_client is None:
        raise RuntimeError("Supabase client is not configured. Set SUPABASE_URL and SUPABASE_KEY.")
    return db_client

# Document Management
def save_document(name: str, total_pages: int, user_id: str) -> Dict[str, Any]:
    client = get_db()
    data, count = client.table("documents").insert({
        "user_id": user_id,
        "name": name,
        "total_pages": total_pages
    }).execute()
    return data[1][0] if len(data[1]) > 0 else data[1]

def save_document_chunks(chunks_to_insert: List[Dict[str, Any]]):
    """
    Inserts chunks containing embedding vectors into Supabase.
    """
    client = get_db()
    client.table("document_chunks").insert(chunks_to_insert).execute()

def get_all_documents(user_id: str) -> List[Dict[str, Any]]:
    client = get_db()
    response = client.table("documents").select("*").eq("user_id", user_id).order("created_at", desc=True).execute()
    return response.data

def delete_document(doc_id: str, user_id: str):
    client = get_db()
    client.table("documents").delete().eq("id", doc_id).eq("user_id", user_id).execute()

# Chat Management
def verify_chat_ownership(chat_id: str, user_id: str) -> bool:
    client = get_db()
    response = client.table("chats").select("id").eq("id", chat_id).eq("user_id", user_id).execute()
    return len(response.data) > 0

def create_chat(title: str, user_id: str) -> Dict[str, Any]:
    client = get_db()
    data, count = client.table("chats").insert({
        "user_id": user_id,
        "title": title
    }).execute()
    return data[1][0] if len(data[1]) > 0 else data[1]

def get_chats(user_id: str) -> List[Dict[str, Any]]:
    client = get_db()
    response = client.table("chats").select("*").eq("user_id", user_id).order("created_at", desc=True).execute()
    return response.data

def get_chat_messages(chat_id: str, user_id: str) -> List[Dict[str, Any]]:
    if not verify_chat_ownership(chat_id, user_id):
        raise PermissionError("Unauthorized access to this chat session.")
    client = get_db()
    response = client.table("messages").select("*").eq("chat_id", chat_id).order("created_at", desc=False).execute()
    return response.data

def save_message(chat_id: str, role: str, content: str, user_id: str, citations: List[Dict[str, Any]] = None) -> Dict[str, Any]:
    if not verify_chat_ownership(chat_id, user_id):
        raise PermissionError("Unauthorized to write to this chat session.")
    client = get_db()
    message_data = {
        "chat_id": chat_id,
        "role": role,
        "content": content,
        "citations": citations or []
    }
    data, count = client.table("messages").insert(message_data).execute()
    return data[1][0] if len(data[1]) > 0 else data[1]

def delete_chat(chat_id: str, user_id: str):
    client = get_db()
    client.table("chats").delete().eq("id", chat_id).eq("user_id", user_id).execute()
