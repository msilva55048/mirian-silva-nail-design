begin;

-- Identifies only new personal commitments. Existing and holiday blocks remain
-- untouched and default to false.
alter table public.schedule_blocks
    add column if not exists is_personal_commitment boolean not null default false;

-- Keep the existing holiday-unlock trigger behavior, but do not treat deleting
-- a personal commitment whose free-form reason starts with the holiday label
-- as an explicit holiday unblock.
create or replace function public.record_deleted_booking_holiday_block()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
    if not old.is_personal_commitment
       and old.reason like 'Feriado automático %' then
        insert into public.booking_holiday_block_exceptions (
            holiday_date, start_time, end_time, deleted_by
        )
        values (old.block_date, old.start_time, old.end_time, auth.uid())
        on conflict (holiday_date, start_time, end_time) do nothing;
    end if;
    return old;
end;
$function$;

-- Personal block RPCs acquire the existing per-date lock before schedule_blocks
-- DML. We intentionally do not add an appointments trigger: some legacy admin
-- RPCs lock schedule_blocks before updating appointments, so such a trigger
-- would invert lock order and could deadlock against a block write.
create or replace function public.guard_schedule_block_appointment_conflict()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
    v_conflict record;
begin
    if (new.is_personal_commitment or (tg_op = 'UPDATE' and old.is_personal_commitment))
       and coalesce(current_setting('app.personal_schedule_rpc', true), '') <> '1' then
        raise exception 'Use uma operação administrativa de bloqueio pessoal.' using errcode = '42501';
    end if;

    if new.is_personal_commitment then
        -- The RPC acquired this same key before the INSERT/UPDATE statement.
        perform pg_advisory_xact_lock(
            hashtextextended('appointment-date:' || new.block_date::text, 0)
        );
        if new.block_date is null or new.start_time is null or new.end_time is null
           or new.start_time >= new.end_time then
            raise exception 'Informe uma data e um intervalo válido; o término deve ser posterior ao início.'
                using errcode = '22023';
        end if;

        if extract(second from new.start_time) <> 0 or extract(second from new.end_time) <> 0 then
            raise exception 'Os horários do bloqueio devem ter precisão de minutos.'
                using errcode = '22023';
        end if;

        if nullif(btrim(coalesce(new.reason, '')), '') is null then
            raise exception 'Informe a justificativa do compromisso.'
                using errcode = '22023';
        end if;

        select
            a.start_time,
            a.start_time + make_interval(mins => greatest(30, coalesce(a.duration_minutes, 0))) as end_time,
            a.client_name,
            a.service_name
        into v_conflict
        from public.appointments a
        where a.appointment_date = new.block_date
          and coalesce(a.status, '') not in ('cancelled', 'canceled', 'cancelado', 'no_show', 'no-show')
          and a.start_time < new.end_time
          and a.start_time + make_interval(mins => greatest(30, coalesce(a.duration_minutes, 0))) > new.start_time
        order by a.start_time
        limit 1;

        if found then
            raise exception 'O bloqueio conflita com um agendamento das % às %. Nenhuma alteração foi gravada.',
                to_char(v_conflict.start_time, 'HH24:MI'),
                to_char(v_conflict.end_time, 'HH24:MI')
                using errcode = '23P01';
        end if;
    end if;

    return new;
end;
$function$;
revoke all on function public.guard_schedule_block_appointment_conflict() from public, anon, authenticated;

drop trigger if exists schedule_blocks_guard_appointment_conflict on public.schedule_blocks;
create trigger schedule_blocks_guard_appointment_conflict
before insert or update on public.schedule_blocks
for each row execute function public.guard_schedule_block_appointment_conflict();

create or replace function public.guard_personal_schedule_block_delete()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
begin
    if old.is_personal_commitment
       and coalesce(current_setting('app.personal_schedule_rpc', true), '') <> '1' then
        raise exception 'Use uma operação administrativa de bloqueio pessoal.' using errcode = '42501';
    end if;
    return old;
end;
$function$;
revoke all on function public.guard_personal_schedule_block_delete() from public, anon, authenticated;

drop trigger if exists schedule_blocks_guard_personal_delete on public.schedule_blocks;
create trigger schedule_blocks_guard_personal_delete
before delete on public.schedule_blocks
for each row execute function public.guard_personal_schedule_block_delete();

create or replace function public.admin_create_personal_schedule_block(
    p_block_date date,
    p_start_time time without time zone,
    p_end_time time without time zone,
    p_reason text
)
returns setof public.schedule_blocks
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $function$
begin
    if auth.uid() is null or not public.is_mirian_admin() then
        raise exception 'Acesso administrativo obrigatório.' using errcode = '42501';
    end if;

    if nullif(btrim(coalesce(p_reason, '')), '') is null then
        raise exception 'Informe a justificativa do compromisso.' using errcode = '22023';
    end if;

    -- Match booking RPC lock order: date lock before schedule_blocks DML.
    perform pg_advisory_xact_lock(
        hashtextextended('appointment-date:' || p_block_date::text, 0)
    );
    perform set_config('app.personal_schedule_rpc', '1', true);

    return query
    insert into public.schedule_blocks(block_date, start_time, end_time, reason, is_personal_commitment)
    values (p_block_date, p_start_time, p_end_time, btrim(p_reason), true)
    returning *;
end;
$function$;
revoke all on function public.admin_create_personal_schedule_block(date, time without time zone, time without time zone, text)
    from public, anon, authenticated;
grant execute on function public.admin_create_personal_schedule_block(date, time without time zone, time without time zone, text)
    to authenticated;

create or replace function public.admin_update_personal_schedule_block(
    p_block_id uuid,
    p_block_date date,
    p_start_time time without time zone,
    p_end_time time without time zone,
    p_reason text
)
returns setof public.schedule_blocks
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $function$
declare
    v_old_block_date date;
begin
    if auth.uid() is null or not public.is_mirian_admin() then
        raise exception 'Acesso administrativo obrigatório.' using errcode = '42501';
    end if;

    if nullif(btrim(coalesce(p_reason, '')), '') is null then
        raise exception 'Informe a justificativa do compromisso.' using errcode = '22023';
    end if;

    select block_date
      into v_old_block_date
      from public.schedule_blocks
     where id = p_block_id
       and is_personal_commitment
     for update;

    if not found then
        raise exception 'O bloqueio personalizado nÃ£o foi encontrado.' using errcode = 'P0002';
    end if;

    -- Lock old and new dates in deterministic order before UPDATE acquires
    -- its table-write lock. This also serializes date changes safely.
    if v_old_block_date <= p_block_date then
        perform pg_advisory_xact_lock(hashtextextended('appointment-date:' || v_old_block_date::text, 0));
        if p_block_date <> v_old_block_date then
            perform pg_advisory_xact_lock(hashtextextended('appointment-date:' || p_block_date::text, 0));
        end if;
    else
        perform pg_advisory_xact_lock(hashtextextended('appointment-date:' || p_block_date::text, 0));
        perform pg_advisory_xact_lock(hashtextextended('appointment-date:' || v_old_block_date::text, 0));
    end if;
    perform set_config('app.personal_schedule_rpc', '1', true);

    return query
    update public.schedule_blocks
       set block_date = p_block_date,
           start_time = p_start_time,
           end_time = p_end_time,
           reason = btrim(p_reason)
     where id = p_block_id
       and is_personal_commitment
    returning *;

    if not found then
        raise exception 'O bloqueio personalizado não foi encontrado.' using errcode = 'P0002';
    end if;
end;
$function$;
revoke all on function public.admin_update_personal_schedule_block(uuid, date, time without time zone, time without time zone, text)
    from public, anon, authenticated;
grant execute on function public.admin_update_personal_schedule_block(uuid, date, time without time zone, time without time zone, text)
    to authenticated;

create or replace function public.admin_delete_personal_schedule_block(p_block_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $function$
declare
    v_block_date date;
begin
    if auth.uid() is null or not public.is_mirian_admin() then
        raise exception 'Acesso administrativo obrigatÃ³rio.' using errcode = '42501';
    end if;

    select block_date
      into v_block_date
      from public.schedule_blocks
     where id = p_block_id
       and is_personal_commitment
     for update;

    if not found then
        raise exception 'O bloqueio personalizado nÃ£o foi encontrado.' using errcode = 'P0002';
    end if;

    perform pg_advisory_xact_lock(
        hashtextextended('appointment-date:' || v_block_date::text, 0)
    );
    perform set_config('app.personal_schedule_rpc', '1', true);

    delete from public.schedule_blocks
     where id = p_block_id
       and is_personal_commitment;
end;
$function$;
revoke all on function public.admin_delete_personal_schedule_block(uuid) from public, anon, authenticated;
grant execute on function public.admin_delete_personal_schedule_block(uuid) to authenticated;

commit;
