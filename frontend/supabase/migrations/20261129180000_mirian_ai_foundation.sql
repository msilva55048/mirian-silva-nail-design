begin;

create extension if not exists vector with schema extensions;

create table if not exists public.mirian_ai_knowledge_chunks (
    id uuid primary key default gen_random_uuid(),
    source_key text not null,
    chunk_index integer not null check (chunk_index >= 0),
    audience text not null check (audience in ('public', 'client', 'admin')),
    title text not null,
    content text not null,
    content_hash text not null,
    embedding_model text not null,
    embedding extensions.vector(1536) not null,
    updated_at timestamptz not null default now(),
    unique (source_key, chunk_index)
);

create index if not exists mirian_ai_knowledge_embedding_hnsw_idx
    on public.mirian_ai_knowledge_chunks
    using hnsw (embedding extensions.vector_cosine_ops);

alter table public.mirian_ai_knowledge_chunks enable row level security;

drop policy if exists mirian_ai_knowledge_read_scoped
    on public.mirian_ai_knowledge_chunks;
create policy mirian_ai_knowledge_read_scoped
    on public.mirian_ai_knowledge_chunks
    for select to authenticated
    using (
        audience = 'public'
        or (audience = 'client' and auth.uid() is not null)
        or (audience = 'admin' and public.is_admin())
    );

drop policy if exists mirian_ai_knowledge_admin_write
    on public.mirian_ai_knowledge_chunks;
create policy mirian_ai_knowledge_admin_write
    on public.mirian_ai_knowledge_chunks
    for all to authenticated
    using (public.is_admin())
    with check (public.is_admin());

create table if not exists public.mirian_ai_pending_actions (
    id uuid primary key default gen_random_uuid(),
    owner_user_id uuid not null references auth.users(id) on delete cascade,
    payload jsonb not null,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null default (now() + interval '10 minutes')
);

create index if not exists mirian_ai_pending_actions_owner_expiry_idx
    on public.mirian_ai_pending_actions (owner_user_id, expires_at);

alter table public.mirian_ai_pending_actions enable row level security;

drop policy if exists mirian_ai_pending_actions_select_own
    on public.mirian_ai_pending_actions;
create policy mirian_ai_pending_actions_select_own
    on public.mirian_ai_pending_actions
    for select to authenticated
    using (owner_user_id = auth.uid());

drop policy if exists mirian_ai_pending_actions_insert_own
    on public.mirian_ai_pending_actions;
create policy mirian_ai_pending_actions_insert_own
    on public.mirian_ai_pending_actions
    for insert to authenticated
    with check (owner_user_id = auth.uid());

drop policy if exists mirian_ai_pending_actions_delete_own
    on public.mirian_ai_pending_actions;
create policy mirian_ai_pending_actions_delete_own
    on public.mirian_ai_pending_actions
    for delete to authenticated
    using (owner_user_id = auth.uid());

create table if not exists public.mirian_ai_operation_logs (
    id bigint generated always as identity primary key,
    request_id uuid not null,
    actor_user_id uuid not null references auth.users(id) on delete cascade,
    event_type text not null check (event_type in ('chat', 'tool', 'action')),
    tool_name text,
    outcome text not null check (outcome in ('proposed', 'succeeded', 'failed', 'denied')),
    entity_id uuid,
    created_at timestamptz not null default now()
);

create index if not exists mirian_ai_operation_logs_actor_created_idx
    on public.mirian_ai_operation_logs (actor_user_id, created_at desc);

alter table public.mirian_ai_operation_logs enable row level security;

drop policy if exists mirian_ai_operation_logs_select_scoped
    on public.mirian_ai_operation_logs;
create policy mirian_ai_operation_logs_select_scoped
    on public.mirian_ai_operation_logs
    for select to authenticated
    using (actor_user_id = auth.uid() or public.is_admin());

drop policy if exists mirian_ai_operation_logs_insert_own
    on public.mirian_ai_operation_logs;
create policy mirian_ai_operation_logs_insert_own
    on public.mirian_ai_operation_logs
    for insert to authenticated
    with check (actor_user_id = auth.uid());

create or replace function public.search_mirian_ai_knowledge(
    p_query_embedding extensions.vector(1536),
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
    order by k.embedding operator(extensions.<=>) p_query_embedding
    limit least(greatest(coalesce(p_match_count, 5), 1), 8);
$$;

create or replace function public.list_client_available_starts(
    p_date date,
    p_service_name text,
    p_service_duration integer,
    p_excluded_appointment_id uuid default null
)
returns table (start_time time without time zone)
language sql
stable
security definer
set search_path = ''
as $$
    select (time '00:00' + make_interval(mins => candidate.start_minutes))::time
    from generate_series(420, 1260, 30) as candidate(start_minutes)
    where p_date is not null
      and p_service_name is not null
      and btrim(p_service_name) <> ''
      and p_service_duration > 0
      and p_date >= (timezone('America/Sao_Paulo', now()))::date
      and candidate.start_minutes <> 900
      and (
          p_date > (timezone('America/Sao_Paulo', now()))::date
          or candidate.start_minutes > extract(hour from timezone('America/Sao_Paulo', now()))::integer * 60
              + extract(minute from timezone('America/Sao_Paulo', now()))::integer
      )
      and not exists (
          select 1
          from public.business_closures as closure
          where p_date between closure.start_date and closure.end_date
      )
      and not public.is_public_booking_holiday(p_date)
      and public.client_booking_start_allowed(
          p_date,
          (time '00:00' + make_interval(mins => candidate.start_minutes))::time,
          p_service_name,
          p_service_duration,
          p_excluded_appointment_id
      )
      and not exists (
          select 1
          from public.occupied_appointments as occupied
          where occupied.appointment_date = p_date
            and occupied.id is distinct from p_excluded_appointment_id
            and coalesce(occupied.status, '') not in ('cancelled', 'canceled', 'cancelado', 'no-show', 'no_show')
            and occupied.start_time <
                (time '00:00' + make_interval(mins => candidate.start_minutes + greatest(30, p_service_duration)))::time
            and (time '00:00' + make_interval(mins => candidate.start_minutes))::time <
                occupied.start_time + make_interval(mins => greatest(30, occupied.duration_minutes))
      )
      and not exists (
          select 1
          from public.schedule_blocks as block
          where block.block_date = p_date
            and block.start_time <
                (time '00:00' + make_interval(mins => candidate.start_minutes + greatest(30, p_service_duration)))::time
            and (time '00:00' + make_interval(mins => candidate.start_minutes))::time < block.end_time
      )
    order by candidate.start_minutes;
$$;

create or replace function public.list_admin_available_starts(
    p_date date,
    p_service_name text,
    p_service_duration integer,
    p_excluded_appointment_id uuid default null
)
returns table (start_time time without time zone)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_is_weekend boolean;
    v_is_tuesday_2027 boolean;
begin
    if auth.uid() is null or not public.is_admin() then
        raise exception 'Acesso restrito à administradora.' using errcode = '42501';
    end if;
    if p_date is null or p_service_name is null or btrim(p_service_name) = ''
       or coalesce(p_service_duration, 0) <= 0 then
        raise exception 'Data, serviço ou duração inválidos.' using errcode = '22023';
    end if;
    if p_date < (timezone('America/Sao_Paulo', now()))::date then
        return;
    end if;
    v_is_weekend := extract(dow from p_date) in (0, 6);
    v_is_tuesday_2027 := p_date >= date '2027-01-01' and extract(isodow from p_date) = 2;

    return query
    with base_starts as (
        select series.minute_of_day
        from generate_series(
            case when v_is_tuesday_2027 then 510 else 420 end,
            case when v_is_tuesday_2027 then 1290 else 780 end,
            30
        ) as series(minute_of_day)
        union all
        select series.minute_of_day
        from generate_series(1020, 1140, 30) as series(minute_of_day)
        where not v_is_weekend and not v_is_tuesday_2027
        union
        select (extract(hour from override.start_time)::integer * 60
              + extract(minute from override.start_time)::integer) as minute_of_day
        from public.schedule_time_overrides as override
        where override.override_date = p_date and override.is_available
    ),
    removed_starts as (
        select (extract(hour from override.start_time)::integer * 60
              + extract(minute from override.start_time)::integer) as minute_of_day
        from public.schedule_time_overrides as override
        where override.override_date = p_date and not override.is_available
    )
    select (time '00:00' + make_interval(mins => candidate.minute_of_day))::time
    from (select distinct minute_of_day from base_starts) as candidate
    where candidate.minute_of_day not in (select minute_of_day from removed_starts)
      and candidate.minute_of_day + greatest(30, p_service_duration) <=
          case when v_is_tuesday_2027 then 1290
               when candidate.minute_of_day >= 1140 then 1260
               else 1440 end
      and (p_date > (timezone('America/Sao_Paulo', now()))::date
           or candidate.minute_of_day > extract(hour from timezone('America/Sao_Paulo', now()))::integer * 60
               + extract(minute from timezone('America/Sao_Paulo', now()))::integer)
      and not exists (
          select 1 from public.business_closures as closure
          where p_date between closure.start_date and closure.end_date
      )
      and (candidate.minute_of_day <> 780
           or v_is_tuesday_2027
           or (lower(btrim(p_service_name)) like 'esmaltação%'
               or lower(btrim(p_service_name)) like 'alongamento%')
              and candidate.minute_of_day + greatest(30, p_service_duration) <= 900)
      and not exists (
          select 1 from public.occupied_appointments as occupied
          where occupied.appointment_date = p_date
            and occupied.id is distinct from p_excluded_appointment_id
            and coalesce(occupied.status, '') not in ('cancelled', 'canceled', 'cancelado', 'no-show', 'no_show')
            and occupied.start_time <
                (time '00:00' + make_interval(mins => candidate.minute_of_day + greatest(30, p_service_duration)))::time
            and (time '00:00' + make_interval(mins => candidate.minute_of_day))::time <
                occupied.start_time + make_interval(mins => greatest(30, occupied.duration_minutes))
      )
      and not exists (
          select 1 from public.schedule_blocks as block
          where block.block_date = p_date
            and block.start_time <
                (time '00:00' + make_interval(mins => candidate.minute_of_day + greatest(30, p_service_duration)))::time
            and (time '00:00' + make_interval(mins => candidate.minute_of_day))::time < block.end_time
      )
    order by candidate.minute_of_day;
end;
$$;

revoke all on function public.search_mirian_ai_knowledge(extensions.vector, integer)
    from public, anon;
grant execute on function public.search_mirian_ai_knowledge(extensions.vector, integer)
    to authenticated;
revoke all on function public.list_client_available_starts(date, text, integer, uuid)
    from public;
grant execute on function public.list_client_available_starts(date, text, integer, uuid)
    to anon, authenticated;
revoke all on function public.list_admin_available_starts(date, text, integer, uuid)
    from public, anon;
grant execute on function public.list_admin_available_starts(date, text, integer, uuid)
    to authenticated;

grant select on public.mirian_ai_knowledge_chunks to authenticated;
grant insert, update, delete on public.mirian_ai_knowledge_chunks to authenticated;
grant select, insert, delete on public.mirian_ai_pending_actions to authenticated;
grant select, insert on public.mirian_ai_operation_logs to authenticated;

commit;
