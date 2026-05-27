create extension if not exists vector; --pgvector in supabase . 

-- Clean up existing definitions to allow easy schema updates (optional/convenience)
drop table if exists messages cascade;
drop table if exists chats cascade;
drop table if exists document_chunks cascade;
drop table if exists documents cascade;
drop function if exists match_document_chunks;

-- Table to store uploaded documents metadata
create table if not exists documents (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references auth.users(id) on delete cascade,
    name text not null,
    total_pages int,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Table to store text chunks with their high-dimensional vector embeddings
create table if not exists document_chunks (
    id uuid primary key default gen_random_uuid(),
    document_id uuid references documents(id) on delete cascade not null,
    content text not null,
    embedding vector(3072) not null, -- 3072 dimensions for Gemini gemini-embedding-001
    page_number int not null,
    chunk_index int not null,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Table to manage chat sessions
create table if not exists chats (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references auth.users(id) on delete cascade,
    title text not null,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Table to store chat messages with metadata and citation mappings
create table if not exists messages (
    id uuid primary key default gen_random_uuid(),
    chat_id uuid references chats(id) on delete cascade not null,
    role text not null check (role in ('user', 'assistant')),
    content text not null,
    citations jsonb default '[]'::jsonb, -- array of {document_id, document_name, page_number, snippet}
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Database function to perform similarity searches on document chunks
-- returns the chunk id along with orhers 
create or replace function match_document_chunks (
  query_embedding vector(3072),-- vector of the question 
  match_threshold float, --minm threshold required for similarity .
  match_count int, --restricted maxm chucnks 
  filter_document_ids uuid[] default null --whether there is a restriction on to select from a particular document or not 
) returns table (
  id uuid,
  document_id uuid,
  content text,
  page_number int,
  similarity float
)
language plpgsql stable
as $$
begin
  return query
  select
    dc.id,-- dc document chunk 
    dc.document_id,
    dc.content,
    dc.page_number,
    1 - (dc.embedding <=> query_embedding) as similarity -- similarity = 1 - cosine distance 
  from document_chunks dc
  where (filter_document_ids is null or dc.document_id = any(filter_document_ids))
    and 1 - (dc.embedding <=> query_embedding) > match_threshold
  order by dc.embedding <=> query_embedding
  limit match_count;
end;
$$;
