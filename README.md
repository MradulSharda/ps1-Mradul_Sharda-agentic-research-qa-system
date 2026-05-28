# RetrievalResearchCopilot

An AI-powered workspace for deep research and document-based Q&A using Retrieval-Augmented Generation (RAG) and autonomous agents.

### Live Demo
 https://ps1-mradul-sharda-agentic-research.vercel.app/



## Features

### Multi-Document Q&A
- Upload and chat with multiple PDFs
- Ask contextual questions across documents
- Retrieve accurate answers with semantic search

### Interactive Citations
- Inline page-level citations for every response
- Open cited pages directly in the built-in PDF viewer
- Side-by-side reading and chatting experience

### Autonomous Research Agent
- Generate detailed research reports from a topic prompt
- Automated workflow using LangGraph:
  - Planning
  - Web Search
  - Scraping
  - Synthesis
  - Ingestion into RAG pipeline
- Generated reports are automatically indexed for follow-up Q&A

### Persistent Cloud Storage
- Files and reports stored securely using Supabase Storage
- Accessible across devices and sessions

### UI
- Glassmorphic dark theme
- Split-panel research workspace

---

# Tech Stack

## Frontend
- Next.js
- TypeScript
- Tailwind CSS

## Backend
- FastAPI
- LangGraph
- Uvicorn

## Database & Storage
- Supabase PostgreSQL
- pgvector
- Supabase Storage

## AI & Search
- Gemini API
- Tavily Search
- DuckDuckGo fallback search

## Deployment
- Vercel (Frontend)
- Railway (Backend)



# Project Structure

bash . ├── frontend/ ├── backend/ ├── schema.sql  ├── verify_keys.py └── test_connections.py 



# Local Setup

## 1. Clone the Repository

bash git clone <your-repo-url> cd <repo-name> 



## 2. Supabase Setup

Create a new project on Supabase and run the SQL files:

- schema.sql


Then create a storage bucket named:

bash pdfs 



# Backend Setup

## 1. Navigate to Backend

bash cd backend 

## 2. Create Virtual Environment

bash python3 -m venv venv source venv/bin/activate 

## 3. Install Dependencies

bash pip install -r requirements.txt 

## 4. Configure Environment Variables

Create a .env file:

env SUPABASE_URL= SUPABASE_KEY= GEMINI_API_KEY= TAVILY_API_KEY= 

## 5. Run Backend

bash python main.py 

Backend runs on:

bash http://localhost:8000 



# Frontend Setup

## 1. Navigate to Frontend

bash cd frontend 

## 2. Install Dependencies

bash npm install 

## 3. Configure Environment Variables

Create .env.local:

env NEXT_PUBLIC_API_URL=http://localhost:8000 

## 4. Run Frontend

bash npm run dev 

Frontend runs on:

bash http://localhost:3000 



# Deployment

## Backend — Railway

Set root directory to:

bash backend 

Start command:

bash uvicorn main:app --host 0.0.0.0 --port $PORT 

Environment variables:
- SUPABASE_URL
- SUPABASE_KEY
- GEMINI_API_KEY
- TAVILY_API_KEY



## Frontend — Vercel

Set root directory to:

bash frontend 

Environment variable:

bash NEXT_PUBLIC_API_URL=<your-railway-backend-url> 

Deploy normally through Vercel.



# Core Capabilities

- Retrieval-Augmented Generation (RAG)
- Vector similarity search with pgvector
- Autonomous web research agents
- Multi-document semantic retrieval
- PDF ingestion and chunking
- Report generation and indexing
- Interactive citation navigation



minor cleanup
