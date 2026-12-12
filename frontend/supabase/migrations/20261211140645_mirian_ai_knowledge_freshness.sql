-- Explicitly exclude superseded knowledge chunks from vector search.
begin;

alter table public.mirian_ai_knowledge_chunks
    add column if not exists is_current boolean not null default true;

drop index if exists public.mirian_ai_knowledge_embedding_hnsw_idx;
create index mirian_ai_knowledge_embedding_hnsw_idx
    on public.mirian_ai_knowledge_chunks
    using hnsw (embedding extensions.vector_cosine_ops)
    where embedding is not null and is_current;

create or replace function public.search_mirian_ai_knowledge(
    p_query_embedding extensions.vector(1024),
    p_match_count integer default 5
)
returns table (
    id uuid,
    audience text,
    title text,
    content text,
    source_key text,
    similarity real
)
language sql
stable
security invoker
set search_path = ''
as $$
    select
        k.id,
        k.audience,
        k.title,
        k.content,
        k.source_key,
        (1 - (k.embedding operator(extensions.<=>) p_query_embedding))::real
    from public.mirian_ai_knowledge_chunks as k
    where k.embedding is not null and k.is_current
    order by k.embedding operator(extensions.<=>) p_query_embedding
    limit least(greatest(coalesce(p_match_count, 5), 1), 8);
$$;

revoke all on function public.search_mirian_ai_knowledge(extensions.vector, integer) from public, anon;
grant execute on function public.search_mirian_ai_knowledge(extensions.vector, integer) to authenticated;

commit;
