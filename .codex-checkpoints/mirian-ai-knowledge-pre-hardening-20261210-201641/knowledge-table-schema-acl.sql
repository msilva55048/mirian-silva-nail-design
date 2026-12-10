--
-- PostgreSQL database dump
--

\restrict IaNiNvNbkl3SwhU35DPopIFfJp6hJSGo5yJCZkpvjuwweIiWdI1keKMxChO6unI

-- Dumped from database version 17.12
-- Dumped by pg_dump version 17.12

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: mirian_ai_knowledge_chunks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mirian_ai_knowledge_chunks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    source_key text NOT NULL,
    chunk_index integer NOT NULL,
    audience text NOT NULL,
    title text NOT NULL,
    content text NOT NULL,
    content_hash text NOT NULL,
    embedding_model text NOT NULL,
    embedding extensions.vector(1024),
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mirian_ai_knowledge_chunks_audience_check CHECK ((audience = ANY (ARRAY['public'::text, 'client'::text, 'admin'::text]))),
    CONSTRAINT mirian_ai_knowledge_chunks_chunk_index_check CHECK ((chunk_index >= 0))
);


--
-- Name: mirian_ai_knowledge_chunks mirian_ai_knowledge_chunks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mirian_ai_knowledge_chunks
    ADD CONSTRAINT mirian_ai_knowledge_chunks_pkey PRIMARY KEY (id);


--
-- Name: mirian_ai_knowledge_chunks mirian_ai_knowledge_chunks_source_key_chunk_index_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mirian_ai_knowledge_chunks
    ADD CONSTRAINT mirian_ai_knowledge_chunks_source_key_chunk_index_key UNIQUE (source_key, chunk_index);


--
-- Name: mirian_ai_knowledge_embedding_hnsw_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mirian_ai_knowledge_embedding_hnsw_idx ON public.mirian_ai_knowledge_chunks USING hnsw (embedding extensions.vector_cosine_ops) WHERE (embedding IS NOT NULL);


--
-- Name: mirian_ai_knowledge_chunks mirian_ai_knowledge_admin_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mirian_ai_knowledge_admin_write ON public.mirian_ai_knowledge_chunks TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());


--
-- Name: mirian_ai_knowledge_chunks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mirian_ai_knowledge_chunks ENABLE ROW LEVEL SECURITY;

--
-- Name: mirian_ai_knowledge_chunks mirian_ai_knowledge_read_scoped; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mirian_ai_knowledge_read_scoped ON public.mirian_ai_knowledge_chunks FOR SELECT TO authenticated USING (((audience = 'public'::text) OR ((audience = 'client'::text) AND (auth.uid() IS NOT NULL)) OR ((audience = 'admin'::text) AND public.is_admin())));


--
-- Name: TABLE mirian_ai_knowledge_chunks; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.mirian_ai_knowledge_chunks TO anon;
GRANT ALL ON TABLE public.mirian_ai_knowledge_chunks TO authenticated;
GRANT ALL ON TABLE public.mirian_ai_knowledge_chunks TO service_role;


--
-- PostgreSQL database dump complete
--

\unrestrict IaNiNvNbkl3SwhU35DPopIFfJp6hJSGo5yJCZkpvjuwweIiWdI1keKMxChO6unI

