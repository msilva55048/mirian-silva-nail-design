-- RLS policies do not constrain TRUNCATE, REFERENCES, or TRIGGER privileges.
-- Supabase's initial table ACL granted these privileges to anon/authenticated;
-- keep row-level CRUD for authenticated admins, but remove bypass capabilities.
revoke all privileges on table public.mirian_ai_knowledge_chunks
    from public, anon, authenticated;

grant select, insert, update, delete
    on table public.mirian_ai_knowledge_chunks
    to authenticated;
