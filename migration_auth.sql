-- Alter documents table to add user_id referencing Supabase auth.users
alter table documents 
add column if not exists user_id uuid references auth.users(id) on delete cascade;

-- Alter chats table to add user_id referencing Supabase auth.users
alter table chats 
add column if not exists user_id uuid references auth.users(id) on delete cascade;
