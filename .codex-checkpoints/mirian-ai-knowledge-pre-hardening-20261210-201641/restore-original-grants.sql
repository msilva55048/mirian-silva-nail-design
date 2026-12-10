-- Isolated homologation rollback only; restores the observed pre-change table ACL.
GRANT ALL PRIVILEGES ON TABLE public.mirian_ai_knowledge_chunks TO anon, authenticated;
