begin;

-- The local foundation migration used OpenAI's 1536-dimensional vectors.
-- Rebuild the document-only index using Cloudflare BGE-M3 (1024 dimensions).
drop function if exists public.search_mirian_ai_knowledge(extensions.vector, integer);
drop index if exists public.mirian_ai_knowledge_embedding_hnsw_idx;
alter table public.mirian_ai_knowledge_chunks
    alter column embedding drop not null;
alter table public.mirian_ai_knowledge_chunks
    alter column embedding type extensions.vector(1024)
    using null::extensions.vector(1024);
update public.mirian_ai_knowledge_chunks
set embedding_model = 'reindex-required', updated_at = now();
create index mirian_ai_knowledge_embedding_hnsw_idx
    on public.mirian_ai_knowledge_chunks
    using hnsw (embedding extensions.vector_cosine_ops)
    where embedding is not null;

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
    where k.embedding is not null
    order by k.embedding operator(extensions.<=>) p_query_embedding
    limit least(greatest(coalesce(p_match_count, 5), 1), 8);
$$;

create table if not exists public.mirian_ai_neuron_daily_usage (
    usage_date date primary key,
    reserved_neurons integer not null default 0 check (reserved_neurons >= 0),
    actual_neurons integer not null default 0 check (actual_neurons >= 0),
    request_count integer not null default 0 check (request_count >= 0),
    updated_at timestamptz not null default now()
);

create table if not exists public.mirian_ai_neuron_reservations (
    id uuid primary key default gen_random_uuid(),
    usage_date date not null references public.mirian_ai_neuron_daily_usage(usage_date) on delete cascade,
    owner_user_id uuid not null references auth.users(id) on delete cascade,
    reserved_neurons integer not null check (reserved_neurons > 0),
    actual_neurons integer,
    created_at timestamptz not null default now(),
    settled_at timestamptz
);
create index if not exists mirian_ai_neuron_reservations_owner_date_idx
    on public.mirian_ai_neuron_reservations (owner_user_id, usage_date desc);

alter table public.mirian_ai_neuron_daily_usage enable row level security;
alter table public.mirian_ai_neuron_reservations enable row level security;
revoke all on public.mirian_ai_neuron_daily_usage from public, anon, authenticated;
revoke all on public.mirian_ai_neuron_reservations from public, anon, authenticated;

create or replace function public.reserve_mirian_ai_neuron_budget(p_reserve_neurons integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
    v_user_id uuid := auth.uid();
    v_day date := (now() at time zone 'utc')::date;
    v_budget constant integer := 7000;
    v_reserved integer;
    v_actual integer;
    v_request_id uuid;
begin
    if v_user_id is null then
        raise exception 'authentication required';
    end if;
    if p_reserve_neurons is null or p_reserve_neurons < 1 or p_reserve_neurons > 2000 then
        raise exception 'invalid neuron reservation';
    end if;
    insert into public.mirian_ai_neuron_daily_usage (usage_date)
    values (v_day) on conflict (usage_date) do nothing;
    delete from public.mirian_ai_neuron_daily_usage where usage_date < v_day - 60;
    select reserved_neurons, actual_neurons into v_reserved, v_actual
    from public.mirian_ai_neuron_daily_usage where usage_date = v_day for update;
    if v_reserved + v_actual + p_reserve_neurons > v_budget then
        return jsonb_build_object('allowed', false, 'daily_limit', v_budget,
            'estimated_used', v_reserved + v_actual, 'remaining', greatest(0, v_budget - v_reserved - v_actual));
    end if;
    update public.mirian_ai_neuron_daily_usage
    set reserved_neurons = reserved_neurons + p_reserve_neurons,
        request_count = request_count + 1, updated_at = now()
    where usage_date = v_day;
    insert into public.mirian_ai_neuron_reservations (usage_date, owner_user_id, reserved_neurons)
    values (v_day, v_user_id, p_reserve_neurons) returning id into v_request_id;
    return jsonb_build_object('allowed', true, 'reservation_id', v_request_id,
        'daily_limit', v_budget, 'estimated_used', v_reserved + v_actual + p_reserve_neurons,
        'remaining', greatest(0, v_budget - v_reserved - v_actual - p_reserve_neurons));
end;
$$;

create or replace function public.record_mirian_ai_neuron_usage(p_reservation_id uuid, p_actual_neurons integer)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
    v_reservation public.mirian_ai_neuron_reservations%rowtype;
begin
    if auth.uid() is null or p_actual_neurons is null or p_actual_neurons < 0 or p_actual_neurons > 2000 then
        raise exception 'invalid neuron usage';
    end if;
    select * into v_reservation from public.mirian_ai_neuron_reservations
    where id = p_reservation_id and owner_user_id = auth.uid() and settled_at is null for update;
    if not found then return false; end if;
    update public.mirian_ai_neuron_daily_usage
    set reserved_neurons = greatest(0, reserved_neurons - v_reservation.reserved_neurons),
        actual_neurons = actual_neurons + p_actual_neurons, updated_at = now()
    where usage_date = v_reservation.usage_date;
    update public.mirian_ai_neuron_reservations
    set actual_neurons = p_actual_neurons, settled_at = now()
    where id = p_reservation_id;
    return true;
end;
$$;

create or replace function public.get_mirian_ai_neuron_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_user_id uuid := auth.uid();
    v_day date := (now() at time zone 'utc')::date;
    v_budget constant integer := 7000;
    v_reserved integer := 0;
    v_actual integer := 0;
    v_requests integer := 0;
begin
    if v_user_id is null or not public.is_admin() then
        raise exception 'admin access required' using errcode = '42501';
    end if;
    select reserved_neurons, actual_neurons, request_count
    into v_reserved, v_actual, v_requests
    from public.mirian_ai_neuron_daily_usage where usage_date = v_day;
    return jsonb_build_object(
        'usage_date_utc', v_day,
        'provider', 'Cloudflare Workers AI Free',
        'model', '@cf/zai-org/glm-4.7-flash',
        'daily_limit', v_budget,
        'provider_free_limit', 10000,
        'reserved_neurons', coalesce(v_reserved, 0),
        'actual_neurons', coalesce(v_actual, 0),
        'estimated_used_neurons', coalesce(v_reserved, 0) + coalesce(v_actual, 0),
        'remaining_neurons', greatest(0, v_budget - coalesce(v_reserved, 0) - coalesce(v_actual, 0)),
        'request_count', coalesce(v_requests, 0)
    );
end;
$$;

revoke all on function public.reserve_mirian_ai_neuron_budget(integer) from public, anon;
revoke all on function public.record_mirian_ai_neuron_usage(uuid, integer) from public, anon;
revoke all on function public.get_mirian_ai_neuron_usage() from public, anon;
grant execute on function public.reserve_mirian_ai_neuron_budget(integer) to authenticated;
grant execute on function public.record_mirian_ai_neuron_usage(uuid, integer) to authenticated;
grant execute on function public.get_mirian_ai_neuron_usage() to authenticated;
revoke all on function public.search_mirian_ai_knowledge(extensions.vector, integer) from public, anon;
grant execute on function public.search_mirian_ai_knowledge(extensions.vector, integer) to authenticated;

commit;
