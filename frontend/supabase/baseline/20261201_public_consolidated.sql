-- CONSOLIDATED STRUCTURAL BASELINE, NOT THE HISTORICAL ORIGINAL.
-- Generated from authorized public-schema-only pg_dump via Supabase CLI 3.4.0.
-- Business rows, auth.users, storage objects, and production secrets are not included.
-- Email literals replaced with distinct synthetic identities: 1.
-- Local homologation only. Preserve historical migration files and mark incorporated versions only on a fresh isolated install.



SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "public";


ALTER SCHEMA "public" OWNER TO "pg_database_owner";


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE OR REPLACE FUNCTION "public"."activate_referral_from_first_appointment"("p_referred_client_id" "uuid", "p_first_appointment_created_at" timestamp with time zone) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
    v_referral public.client_referrals%rowtype;
begin
    select cr.* into v_referral
      from public.client_referrals cr
     where cr.referred_client_id = p_referred_client_id
       and cr.status = 'pending'
       and p_first_appointment_created_at >= cr.created_at
     order by cr.created_at, cr.id
     limit 1 for update;

    if v_referral.id is null then return; end if;

    insert into public.referral_rewards (client_id, referral_id, discount_percent)
    values (v_referral.referrer_client_id, v_referral.id, 30)
    on conflict (referral_id) do nothing;

    update public.client_referrals
       set status = 'rewarded', qualified_at = coalesce(qualified_at, now())
     where id = v_referral.id;

    perform public.reserve_available_referral_reward(v_referral.referrer_client_id);
end;
$$;


ALTER FUNCTION "public"."activate_referral_from_first_appointment"("p_referred_client_id" "uuid", "p_first_appointment_created_at" timestamp with time zone) OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."waiting_list_requests" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "client_id" "uuid" NOT NULL,
    "service_id" bigint NOT NULL,
    "service_name_snapshot" "text" NOT NULL,
    "selected_date" "date" NOT NULL,
    "week_start" "date" NOT NULL,
    "week_end" "date" NOT NULL,
    "source" "text" NOT NULL,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "expires_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "waiting_list_requests_check1" CHECK ((("selected_date" >= "week_start") AND ("selected_date" <= "week_end"))),
    CONSTRAINT "waiting_list_requests_source_check" CHECK (("source" = ANY (ARRAY['client'::"text", 'admin'::"text"]))),
    CONSTRAINT "waiting_list_requests_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'fulfilled'::"text", 'cancelled'::"text", 'expired'::"text"]))),
    CONSTRAINT "waiting_list_requests_week_end_full_week_check" CHECK (("week_end" = ("week_start" + 6)))
);


ALTER TABLE "public"."waiting_list_requests" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_cancel_waitlist_request"("p_request_id" "uuid") RETURNS "public"."waiting_list_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$ declare v_request public.waiting_list_requests; begin if not public.is_admin() then raise exception 'Acesso restrito ao Admin.' using errcode = '42501'; end if; delete from public.waiting_list_requests where id = p_request_id and status = 'active' returning * into v_request; if not found then raise exception 'Solicitação ativa não encontrada.' using errcode = 'P0002'; end if; return v_request; end; $$;


ALTER FUNCTION "public"."admin_cancel_waitlist_request"("p_request_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_create_client_appointment"("p_client_profile_id" "uuid" DEFAULT NULL::"uuid", "p_client_name" "text" DEFAULT NULL::"text", "p_client_phone" "text" DEFAULT NULL::"text", "p_client_email" "text" DEFAULT NULL::"text", "p_service_name" "text" DEFAULT NULL::"text", "p_appointment_date" "date" DEFAULT NULL::"date", "p_start_time" time without time zone DEFAULT NULL::time without time zone, "p_duration_minutes" integer DEFAULT NULL::integer, "p_price_cents" integer DEFAULT NULL::integer) RETURNS TABLE("id" "uuid", "client_id" "uuid", "client_name" "text", "client_phone" "text", "client_email" "text", "service_name" "text", "appointment_date" "date", "start_time" time without time zone, "duration_minutes" integer, "price_cents" integer, "client_hidden" boolean, "status" "text", "created_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'auth', 'pg_temp'
    AS $$
declare
    v_profile public.client_profiles%rowtype;
    v_service public.services%rowtype;
    v_appointment public.appointments%rowtype;
    v_phone_digits text;
begin
    if not public.is_admin() then
        raise exception 'Acesso administrativo não autorizado.' using errcode = '42501';
    end if;

    if p_appointment_date is null or p_start_time is null then
        raise exception 'Data e horário são obrigatórios.' using errcode = '22023';
    end if;

    select s.* into v_service
      from public.services s
     where s.name = trim(coalesce(p_service_name, ''))
       and s.is_active = true
     order by s.id
     limit 1;

    if not found then
        raise exception 'Serviço inválido ou inativo.' using errcode = '22023';
    end if;

    if coalesce(v_service.duration_minutes, 0) <= 0
       or v_service.duration_minutes > 1440
       or coalesce(v_service.price_cents, 0) < 0 then
        raise exception 'Configuração inválida do serviço.' using errcode = '22023';
    end if;


    -- schedule_blocks_guard_v1
    -- SHARE impede INSERT/UPDATE/DELETE concorrentes de bloqueios entre a
    -- verificação e o commit do agendamento. Não bloqueia SELECTs nem outras
    -- chamadas desta RPC com o mesmo lock. Aguarda gravações já em andamento.
    lock table public.schedule_blocks in share mode;

    if exists (
        select 1
          from public.schedule_blocks as sb
         where
            -- Ignora intervalos vazios; fim menor que início atravessa meia-noite.
            sb.start_time <> sb.end_time
            and (p_appointment_date + p_start_time) <
                (sb.block_date + sb.end_time +
                    case when sb.end_time < sb.start_time
                         then interval '1 day' else interval '0 days' end)
            and (p_appointment_date + p_start_time +
                    make_interval(mins => v_service.duration_minutes)) >
                (sb.block_date + sb.start_time)
    ) then
        raise exception 'Este período entra em conflito com um bloqueio de horário. Escolha outro horário.'
            using errcode = 'P0001';
    end if;

    if p_client_profile_id is not null then
        select * into v_profile
          from public.client_profiles cp
         where cp.id = p_client_profile_id
         limit 1
         for update;
    end if;

    if not found or v_profile.id is null then
        v_phone_digits := regexp_replace(coalesce(p_client_phone, ''), '\D', '', 'g');
        if length(v_phone_digits) < 10 or length(v_phone_digits) > 11 then
            raise exception 'Telefone da cliente inválido.' using errcode = '22023';
        end if;

        select * into v_profile
          from public.client_profiles cp
         where cp.phone_digits = v_phone_digits
            or regexp_replace(coalesce(cp.phone, ''), '\D', '', 'g') = v_phone_digits
         order by cp.created_at asc
         limit 1
         for update;
    end if;

    if not found or v_profile.id is null then
        if nullif(trim(coalesce(p_client_name, '')), '') is null then
            raise exception 'Nome da cliente inválido.' using errcode = '22023';
        end if;

        insert into public.client_profiles (full_name, phone, email, phone_digits)
        values (
            trim(p_client_name),
            trim(coalesce(p_client_phone, '')),
            nullif(trim(coalesce(p_client_email, '')), ''),
            v_phone_digits
        )
        returning * into v_profile;
    else
        update public.client_profiles
           set full_name = coalesce(nullif(trim(coalesce(p_client_name, '')), ''), full_name),
               phone = coalesce(nullif(trim(coalesce(p_client_phone, '')), ''), phone),
               email = coalesce(nullif(trim(coalesce(p_client_email, '')), ''), email),
               phone_digits = coalesce(nullif(regexp_replace(coalesce(p_client_phone, ''), '\D', '', 'g'), ''), phone_digits),
               updated_at = now()
         where public.client_profiles.id = v_profile.id
         returning * into v_profile;
    end if;

    insert into public.appointments (
        client_id, client_name, client_phone, client_email, service_name,
        appointment_date, start_time, duration_minutes, price_cents, status
    ) values (
        v_profile.id,
        trim(v_profile.full_name),
        trim(v_profile.phone),
        v_profile.email,
        v_service.name,
        p_appointment_date,
        p_start_time,
        v_service.duration_minutes,
        v_service.price_cents,
        'confirmed'
    ) returning * into v_appointment;

    return query
    select v_appointment.id, v_appointment.client_id, v_appointment.client_name,
           v_appointment.client_phone, v_appointment.client_email,
           v_appointment.service_name, v_appointment.appointment_date,
           v_appointment.start_time, v_appointment.duration_minutes,
           v_appointment.price_cents, v_appointment.client_hidden,
           v_appointment.status, v_appointment.created_at;
end;
$$;


ALTER FUNCTION "public"."admin_create_client_appointment"("p_client_profile_id" "uuid", "p_client_name" "text", "p_client_phone" "text", "p_client_email" "text", "p_service_name" "text", "p_appointment_date" "date", "p_start_time" time without time zone, "p_duration_minutes" integer, "p_price_cents" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_create_waitlist_request"("p_client_id" "uuid", "p_service_id" bigint, "p_selected_date" "date") RETURNS "public"."waiting_list_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$ declare v_service public.services%rowtype; v_week_start date; v_week_end date; v_request public.waiting_list_requests; begin if not public.is_admin() then raise exception 'Acesso restrito ao Admin.' using errcode = '42501'; end if; if p_selected_date is null or public.waitlist_date_is_closed(p_selected_date) then raise exception 'Esta data está fechada para a lista de espera.' using errcode = '22023'; end if; if not exists (select 1 from public.client_profiles where id = p_client_id) then raise exception 'Cliente não encontrada.' using errcode = '22023'; end if; select s.* into v_service from public.services s where s.id = p_service_id and s.is_active = true; if not found then raise exception 'Serviço inválido ou indisponível.' using errcode = '22023'; end if; if p_selected_date < (now() at time zone 'America/Sao_Paulo')::date then raise exception 'A data selecionada já passou.' using errcode = '22023'; end if; v_week_start := public.waitlist_week_start(p_selected_date); v_week_end := v_week_start + 6; insert into public.waiting_list_requests (client_id, service_id, service_name_snapshot, selected_date, week_start, week_end, source, status, expires_at) values (p_client_id, v_service.id, v_service.name, p_selected_date, v_week_start, v_week_end, 'admin', 'active', (v_week_end + 1)::timestamp at time zone 'America/Sao_Paulo') returning * into v_request; return v_request; exception when unique_violation then raise exception 'Já existe uma solicitação ativa para este serviço e semana.' using errcode = '23505'; end; $$;


ALTER FUNCTION "public"."admin_create_waitlist_request"("p_client_id" "uuid", "p_service_id" bigint, "p_selected_date" "date") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_delete_appointment"("p_appointment_id" "uuid", "p_expected_status" "text" DEFAULT NULL::"text") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'auth', 'pg_temp'
    SET "row_security" TO 'off'
    AS $$
begin
    if not public.is_mirian_admin() then
        raise exception 'Acesso administrativo não autorizado.'
            using errcode = '42501';
    end if;

    delete from public.appointments
    where id = p_appointment_id;

    if not found then
        raise exception 'Agendamento não encontrado.'
            using errcode = 'P0002';
    end if;

    return true;
end;
$$;


ALTER FUNCTION "public"."admin_delete_appointment"("p_appointment_id" "uuid", "p_expected_status" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_list_waitlist_requests"("p_include_history" boolean DEFAULT true) RETURNS SETOF "public"."waiting_list_requests"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$
begin
    if not public.is_admin() then
        raise exception 'Acesso restrito ao Admin.' using errcode = '42501';
    end if;

    return query
        select r.*
          from public.waiting_list_requests r
         where p_include_history
            or (r.status = 'active'
                and r.week_end >= (now() at time zone 'America/Sao_Paulo')::date)
         order by (r.status <> 'active'), r.week_start, r.selected_date, r.created_at;
end;
$$;


ALTER FUNCTION "public"."admin_list_waitlist_requests"("p_include_history" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_restore_cancelled_appointment_as_completed"("p_appointment_id" "uuid", "p_now" timestamp with time zone DEFAULT "now"()) RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
    v_updated integer;
begin
    if not public.is_admin() then
        raise exception 'Acesso restrito ao Admin.' using errcode = '42501';
    end if;

    update public.appointments a
       set status = 'completed'
     where a.id = p_appointment_id
       and a.status = 'cancelled'
       and ((a.appointment_date + a.start_time) at time zone 'America/Sao_Paulo') < p_now;

    get diagnostics v_updated = row_count;
    return v_updated = 1;
end;
$$;


ALTER FUNCTION "public"."admin_restore_cancelled_appointment_as_completed"("p_appointment_id" "uuid", "p_now" timestamp with time zone) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_swap_appointments"("p_first_appointment_id" "uuid", "p_second_appointment_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public', 'auth'
    AS $$
declare a public.appointments%rowtype; b public.appointments%rowtype; v_now timestamp := timezone('America/Sao_Paulo', now()); v_duration_a integer; v_duration_b integer;
begin
  if not public.is_admin() then raise exception 'Apenas administradores podem trocar horários.' using errcode = '42501'; end if;
  if p_first_appointment_id is null or p_second_appointment_id is null or p_first_appointment_id = p_second_appointment_id then raise exception 'Selecione dois agendamentos diferentes.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('admin-appointment-swap:' || least(p_first_appointment_id::text, p_second_appointment_id::text) || ':' || greatest(p_first_appointment_id::text, p_second_appointment_id::text), 0));
  lock table public.schedule_blocks in share mode;
  select * into a from public.appointments where id = p_first_appointment_id for update;
  select * into b from public.appointments where id = p_second_appointment_id for update;
  if a.id is null or b.id is null then raise exception 'Um dos agendamentos não foi encontrado.'; end if;
  if a.client_id is null or b.client_id is null or a.client_id = b.client_id then raise exception 'Os agendamentos precisam pertencer a clientes diferentes.'; end if;
  if a.status not in ('pending','confirmed') or b.status not in ('pending','confirmed') then raise exception 'Somente agendamentos pendentes ou confirmados podem ser trocados.'; end if;
  if (a.appointment_date::timestamp + a.start_time) <= v_now or (b.appointment_date::timestamp + b.start_time) <= v_now then raise exception 'Somente horários futuros podem ser trocados.'; end if;
  if a.appointment_date = b.appointment_date and a.start_time = b.start_time then raise exception 'Os agendamentos já estão no mesmo horário.'; end if;
  v_duration_a := case when btrim(a.service_name) = 'Reparo de Unha (Unitário)' then 30 else greatest(coalesce(a.duration_minutes, 0), 1) end;
  v_duration_b := case when btrim(b.service_name) = 'Reparo de Unha (Unitário)' then 30 else greatest(coalesce(b.duration_minutes, 0), 1) end;
  if exists (select 1 from public.schedule_blocks sb where sb.block_date = b.appointment_date and b.start_time < sb.end_time and b.start_time + make_interval(mins=>v_duration_a) > sb.start_time) then raise exception 'O novo horário de % está bloqueado.', b.client_name; end if;
  if exists (select 1 from public.schedule_blocks sb where sb.block_date = a.appointment_date and a.start_time < sb.end_time and a.start_time + make_interval(mins=>v_duration_b) > sb.start_time) then raise exception 'O novo horário de % está bloqueado.', a.client_name; end if;
  if exists (select 1 from public.appointments o where o.id not in (a.id,b.id) and o.status not in ('cancelled','canceled','cancelado','no_show','no-show') and o.appointment_date = b.appointment_date and b.start_time < o.start_time + make_interval(mins=>greatest(coalesce(o.duration_minutes,0),1)) and o.start_time < b.start_time + make_interval(mins=>v_duration_a)) then raise exception 'O novo horário de % conflita com outro atendimento.', a.client_name; end if;
  if exists (select 1 from public.appointments o where o.id not in (a.id,b.id) and o.status not in ('cancelled','canceled','cancelado','no_show','no-show') and o.appointment_date = a.appointment_date and a.start_time < o.start_time + make_interval(mins=>greatest(coalesce(o.duration_minutes,0),1)) and o.start_time < a.start_time + make_interval(mins=>v_duration_b)) then raise exception 'O novo horário de % conflita com outro atendimento.', b.client_name; end if;
  perform set_config('app.admin_swap_appointments', 'on', true);
  update public.appointments set appointment_date = b.appointment_date, start_time = b.start_time where id = a.id;
  update public.appointments set appointment_date = a.appointment_date, start_time = a.start_time where id = b.id;
  return jsonb_build_object('first_appointment_id', a.id, 'second_appointment_id', b.id, 'first_new_date', b.appointment_date, 'first_new_time', b.start_time, 'second_new_date', a.appointment_date, 'second_new_time', a.start_time);
end;
$$;


ALTER FUNCTION "public"."admin_swap_appointments"("p_first_appointment_id" "uuid", "p_second_appointment_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."apply_referral_discount_before_appointment"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
    v_reward public.referral_rewards%rowtype;
    v_original_price integer;
begin
    if tg_op = 'INSERT' then
        new.original_price_cents := null;
        new.referral_discount_percent := null;
        new.referral_reward_id := null;
    end if;

    if new.status not in ('pending', 'confirmed')
       or new.client_id is null then
        if new.referral_reward_id is not null
           and not exists (
               select 1
                 from public.referral_rewards rr
                where rr.id = new.referral_reward_id
                  and rr.client_id = new.client_id
           ) then
            new.original_price_cents := null;
            new.referral_discount_percent := null;
            new.referral_reward_id := null;
        end if;
        return new;
    end if;

    if tg_op = 'UPDATE'
       and new.referral_reward_id is not null then
        return new;
    end if;

    select rr.*
      into v_reward
      from public.referral_rewards rr
     where rr.client_id = new.client_id
       and rr.status = 'available'
     order by rr.earned_at
     limit 1
     for update skip locked;

    if v_reward.id is null then
        return new;
    end if;

    v_original_price := coalesce(
        new.original_price_cents,
        new.price_cents
    );

    if v_original_price is null or v_original_price <= 0 then
        return new;
    end if;

    new.original_price_cents := v_original_price;
    new.referral_discount_percent := v_reward.discount_percent;
    new.price_cents := round(
        v_original_price *
        (100 - v_reward.discount_percent)::numeric /
        100
    )::integer;
    new.referral_reward_id := v_reward.id;

    update public.referral_rewards
       set status = 'reserved',
           reserved_at = coalesce(reserved_at, now())
     where id = v_reward.id;

    return new;
end;
$$;


ALTER FUNCTION "public"."apply_referral_discount_before_appointment"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."audit_appointment_reschedule"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
    v_reopened boolean := old.status in ('completed', 'cancelled', 'no-show') and new.status in ('pending', 'confirmed');
begin
    if v_reopened or (old.appointment_date, old.start_time) is distinct from (new.appointment_date, new.start_time) then
        insert into public.appointment_reschedule_audit
            (appointment_id, actor_user_id, action, previous_state, new_state, reason)
        values (new.id, auth.uid(), case when v_reopened then 'reopened' else 'rescheduled' end,
            to_jsonb(old), to_jsonb(new),
            coalesce(nullif(current_setting('app.appointment_repair_reason', true), ''),
                case when v_reopened then 'explicit_admin_reopen' else 'schedule_changed' end));
    end if;
    return new;
end;
$$;


ALTER FUNCTION "public"."audit_appointment_reschedule"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."bump_waitlist_release_version"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$ begin if coalesce(old.status,'') not in ('cancelled','canceled','cancelado','no_show','no-show') and (coalesce(new.status,'') in ('cancelled','canceled','cancelado','no_show','no-show') or old.appointment_date is distinct from new.appointment_date or old.start_time is distinct from new.start_time) then new.waitlist_release_version:=coalesce(old.waitlist_release_version,0)+1; else new.waitlist_release_version:=coalesce(old.waitlist_release_version,0); end if; return new; end; $$;


ALTER FUNCTION "public"."bump_waitlist_release_version"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."can_manage_client_profile_photo"("p_profile_id" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public', 'auth'
    AS $$
  select p_profile_id is not null
    and auth.uid() is not null
    and exists (
      select 1
      from public.client_profiles as cp
      where cp.id::text = p_profile_id
        and (cp.user_id = auth.uid() or public.is_admin())
    );
$$;


ALTER FUNCTION "public"."can_manage_client_profile_photo"("p_profile_id" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cancel_my_appointment"("p_appointment_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'auth'
    AS $$
declare
    v_uid uuid := auth.uid();
    v_appointment public.appointments%rowtype;
    v_current_start timestamp;
begin
    if v_uid is null then
        raise exception 'Usuário não autenticado.';
    end if;

    select a.*
    into v_appointment
    from public.appointments a
    join public.client_profiles cp on cp.id = a.client_id
    where a.id = p_appointment_id
      and cp.user_id = v_uid
    for update;

    if not found then
        raise exception 'Agendamento não encontrado ou não pertence à cliente autenticada.';
    end if;

    if v_appointment.status not in ('pending', 'confirmed') then
        raise exception 'Este agendamento não pode mais ser cancelado.';
    end if;

    v_current_start := v_appointment.appointment_date::timestamp + v_appointment.start_time;

    if v_current_start <= timezone('America/Sao_Paulo', now()) then
        raise exception 'Este agendamento já iniciou ou passou.';
    end if;

    update public.appointments
    set status = 'cancelled',
        cancellation_requested_at = now(),
        cancellation_confirmed_at = now(),
        cancellation_reason = 'Cancelado pela cliente'
    where id = v_appointment.id;
end;
$$;


ALTER FUNCTION "public"."cancel_my_appointment"("p_appointment_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cancel_my_waitlist_request"("p_request_id" "uuid") RETURNS "public"."waiting_list_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$ declare v_request public.waiting_list_requests; begin delete from public.waiting_list_requests r using public.client_profiles cp where r.id = p_request_id and r.client_id = cp.id and cp.user_id = auth.uid() and r.status = 'active' returning r.* into v_request; if not found then raise exception 'Solicitação não encontrada ou não pertence à cliente.' using errcode = '42501'; end if; return v_request; end; $$;


ALTER FUNCTION "public"."cancel_my_waitlist_request"("p_request_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cancel_own_appointment"("appointment_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
    update public.appointments
       set status = 'cancelled',
           cancellation_requested_at = now()
     where id = appointment_id
       and client_id = auth.uid()
       and status <> 'cancelled'
       and (appointment_date + start_time) > (now() at time zone 'America/Sao_Paulo');

    if not found then
        raise exception 'Agendamento não encontrado ou cancelamento não permitido.';
    end if;
end;
$$;


ALTER FUNCTION "public"."cancel_own_appointment"("appointment_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."capture_client_appointment_notification"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
    v_date text;
    v_time text;
begin
    if new.client_id is null then return new; end if;
    v_date := to_char(new.appointment_date, 'DD/MM');
    v_time := to_char(new.start_time, 'HH24:MI');

    if tg_op = 'INSERT' and new.status in ('pending', 'confirmed') and new.appointment_date >= current_date then
        perform public.create_client_notification(
            new.client_id, 'appointment-created', 'Agendamento marcado',
            format('Seu agendamento para %s às %s foi marcado.', v_date, v_time),
            jsonb_build_object('appointment_id', new.id), 'appointment', new.id,
            'appointment-created:' || new.id::text
        );
        if coalesce(new.is_referred_first_appointment, false) then
            perform public.create_client_notification(
                (select referrer_client_id from public.client_referrals where referred_client_id = new.client_id limit 1),
                'referral-scheduled', 'Sua indicação agendou',
                'Sua indicação marcou um atendimento.',
                jsonb_build_object('appointment_id', new.id), 'appointment', new.id,
                'referral-scheduled:' || new.id::text
            );
        end if;
    end if;

    if tg_op = 'UPDATE' and new.status in ('pending', 'confirmed') and old.status in ('pending', 'confirmed') then
        if new.confirmation_sent_at is not null and old.confirmation_sent_at is null then
            perform public.create_client_notification(
                new.client_id, 'appointment-confirmed', 'Agendamento confirmado',
                format('Seu agendamento de %s às %s foi confirmado pela Mirian.', v_date, v_time),
                jsonb_build_object('appointment_id', new.id), 'appointment', new.id,
                'appointment-confirmed:' || new.id::text
            );
        elsif new.appointment_date is distinct from old.appointment_date
           or new.start_time is distinct from old.start_time then
            perform public.create_client_notification(
                new.client_id, 'appointment-rescheduled', 'Agendamento alterado',
                format('Seu agendamento foi atualizado para %s às %s.', v_date, v_time),
                jsonb_build_object('appointment_id', new.id), 'appointment', new.id,
                'appointment-rescheduled:' || new.id::text || ':' || new.appointment_date::text || ':' || v_time
            );
        end if;
    end if;

    if tg_op = 'UPDATE' and new.status = 'cancelled' and old.status in ('pending', 'confirmed') then
        perform public.create_client_notification(
            new.client_id, 'appointment-cancelled', 'Agendamento cancelado',
            format('Seu agendamento de %s às %s foi cancelado.', v_date, v_time),
            jsonb_build_object('appointment_id', new.id), 'appointment', new.id,
            'appointment-cancelled:' || new.id::text
        );
    end if;

    return new;
end;
$$;


ALTER FUNCTION "public"."capture_client_appointment_notification"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."capture_client_appointment_push_event"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$
declare
    v_actor uuid := auth.uid();
    v_admin uuid;
    v_event_type text;
begin
    select admin_user_id into v_admin
    from public.push_admin_config
    where singleton;

    -- Eventos sem usuário autenticado e mudanças feitas pela própria Mirian não notificam.
    if v_actor is null or v_actor = v_admin then
        return new;
    end if;

    if tg_op = 'INSERT' then
        v_event_type := 'created';
    elsif old.status is distinct from 'cancelled' and new.status = 'cancelled' then
        v_event_type := 'cancelled';
    elsif old.appointment_date is distinct from new.appointment_date
       or old.start_time is distinct from new.start_time then
        v_event_type := 'rescheduled';
    else
        return new;
    end if;

    insert into public.appointment_push_events (
        appointment_id, event_type, actor_user_id, client_name, service_name,
        old_date, old_time, new_date, new_time
    ) values (
        new.id, v_event_type, v_actor, new.client_name, new.service_name,
        case when tg_op = 'UPDATE' then old.appointment_date else null end,
        case when tg_op = 'UPDATE' then old.start_time else null end,
        new.appointment_date, new.start_time
    ) on conflict (appointment_id, event_type, source_transaction_id) do nothing;

    return new;
end;
$$;


ALTER FUNCTION "public"."capture_client_appointment_push_event"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."capture_client_maintenance_completion"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
begin
    if new.status = 'completed' and old.status is distinct from 'completed' then
        insert into public.client_maintenance_reminders(appointment_id, client_id, completed_at)
            values (new.id, new.client_id, now())
        on conflict (appointment_id) do update
            set status = 'pending', completed_at = excluded.completed_at, processed_at = null
            where client_maintenance_reminders.status = 'skipped';
    end if;
    return new;
end;
$$;


ALTER FUNCTION "public"."capture_client_maintenance_completion"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."capture_client_referral_notification"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
begin
    perform public.create_client_notification(new.referrer_client_id, 'referral-registered', 'Sua indicação se cadastrou', 'Sua amiga se cadastrou pelo seu convite.', jsonb_build_object('referral_id', new.id), 'referral', new.id, 'referral-registered:' || new.id::text);
    return new;
end;
$$;


ALTER FUNCTION "public"."capture_client_referral_notification"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."capture_new_client_push_event"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$
declare
    v_admin uuid;
begin
    select admin_user_id into v_admin
    from public.push_admin_config
    where singleton;

    -- O claim pode ser SECURITY DEFINER, portanto auth.uid() não é a fonte do ator.
    -- O primeiro vínculo do próprio perfil identifica o novo cadastro.
    if new.user_id is null or new.user_id = v_admin then
        return new;
    end if;

    -- Edições posteriores do perfil não são novos cadastros.
    if tg_op = 'UPDATE' and old.user_id is not null then
        return new;
    end if;

    insert into public.appointment_push_events (
        appointment_id, event_type, actor_user_id, client_name, service_name
    ) values (
        new.id, 'client_registered', new.user_id, new.full_name, ''
    ) on conflict do nothing;

    return new;
end;
$$;


ALTER FUNCTION "public"."capture_new_client_push_event"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."capture_waitlist_client_notification"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
begin
    -- Mantém o trigger compatível, sem criar notificação individual para uma
    -- vaga que ainda não tem cliente destinatária.
    return new;
end;
$$;


ALTER FUNCTION "public"."capture_waitlist_client_notification"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."capture_waitlist_released_slot"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$
declare
  v_released boolean := false;
  v_duration integer;
  v_service_id bigint;
  v_service_name text;
  v_swap boolean := current_setting('app.admin_swap_appointments', true) = 'on';
begin
  if tg_op = 'UPDATE' then
    v_released := coalesce(old.status, '') not in ('cancelled','canceled','cancelado','no_show','no-show') and (coalesce(new.status, '') in ('cancelled','canceled','cancelado','no_show','no-show') or old.appointment_date is distinct from new.appointment_date or old.start_time is distinct from new.start_time);
    if v_released and not v_swap then
      v_duration := coalesce(old.duration_minutes, 0); v_service_name := old.service_name;
      select s.id into v_service_id from public.services s where s.name = v_service_name order by s.is_active desc, s.id limit 1;
      if v_service_id is not null and public.waitlist_released_slot_is_eligible(old.appointment_date, old.start_time, v_duration, old.id) then
        insert into public.waitlist_opportunities(source_appointment_id, release_event_version, service_id, service_name_snapshot, appointment_date, start_time, duration_minutes, status, expires_at)
        values(old.id, new.waitlist_release_version, v_service_id, v_service_name, old.appointment_date, old.start_time, v_duration, 'open', (old.appointment_date::timestamp + old.start_time) at time zone 'America/Sao_Paulo') on conflict(source_appointment_id, release_event_version) do nothing;
      end if;
    end if;
    if coalesce(new.status, '') not in ('cancelled','canceled','cancelado','no_show','no-show') then
      update public.waitlist_opportunities o set status = 'cancelled', updated_at = now() where o.status = 'open' and o.appointment_date = new.appointment_date and o.start_time < new.start_time + make_interval(mins => greatest(coalesce(new.duration_minutes, 0), 1)) and o.start_time + make_interval(mins => greatest(o.duration_minutes, 1)) > new.start_time;
    end if;
  elsif tg_op = 'INSERT' and coalesce(new.status, '') not in ('cancelled','canceled','cancelado','no_show','no-show') then
    update public.waitlist_opportunities o set status = 'cancelled', updated_at = now() where o.status = 'open' and o.appointment_date = new.appointment_date and o.start_time < new.start_time + make_interval(mins => greatest(coalesce(new.duration_minutes, 0), 1)) and o.start_time + make_interval(mins => greatest(o.duration_minutes, 1)) > new.start_time;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."capture_waitlist_released_slot"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."capture_waitlist_released_slot"() IS 'Cria oportunidade open somente quando um slot futuro fica livre; não envia push.';



CREATE OR REPLACE FUNCTION "public"."claim_client_profile"("p_full_name" "text", "p_phone" "text", "p_email" "text" DEFAULT NULL::"text") RETURNS TABLE("id" "uuid", "full_name" "text", "phone" "text", "email" "text", "phone_digits" "text", "user_id" "uuid")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'auth', 'pg_temp'
    AS $$
declare
    v_uid uuid := auth.uid();
    v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
    v_profile public.client_profiles%rowtype;
    v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
begin
    if v_uid is null then
        raise exception 'Usuário não autenticado.' using errcode = '42501';
    end if;

    if nullif(trim(coalesce(p_full_name, '')), '') is null then
        raise exception 'Nome obrigatório.' using errcode = '22023';
    end if;

    if length(v_digits) < 10 or length(v_digits) > 11 then
        raise exception 'Telefone inválido.' using errcode = '22023';
    end if;

    -- Primeiro procura o perfil já vinculado a esta conta.
    select * into v_profile
      from public.client_profiles cp
     where cp.user_id = v_uid
     limit 1
     for update;

    if found then
        if exists (
            select 1
              from public.client_profiles other
             where other.phone_digits = v_digits
               and other.id <> v_profile.id
        ) then
            raise exception 'Este telefone já pertence a outro perfil.' using errcode = '23505';
        end if;

        update public.client_profiles
           set full_name = trim(p_full_name),
               phone = trim(p_phone),
               phone_digits = v_digits,
               email = v_email,
               updated_at = now()
         where client_profiles.id = v_profile.id
         returning * into v_profile;
    else
        -- Bloqueia a linha durante a decisão para evitar dois vínculos simultâneos.
        select * into v_profile
          from public.client_profiles cp
         where cp.phone_digits = v_digits
         limit 1
         for update;

        if found then
            if v_profile.user_id is not null and v_profile.user_id <> v_uid then
                raise exception 'Este telefone já está vinculado a outra conta.' using errcode = '23505';
            end if;

            -- O telefone sozinho não prova a identidade. O nome precisa coincidir
            -- com o cadastro administrativo; se houver e-mail salvo, ele também
            -- deve coincidir com o e-mail autenticado.
            if lower(trim(coalesce(v_profile.full_name, ''))) <> lower(trim(p_full_name)) then
                raise exception 'Os dados não conferem com o cadastro. Fale com a Mirian.' using errcode = '42501';
            end if;

            if nullif(lower(trim(coalesce(v_profile.email, ''))), '') is not null
               and nullif(lower(trim(coalesce(v_profile.email, ''))), '') <> coalesce(v_email, '') then
                raise exception 'O e-mail não confere com o cadastro. Fale com a Mirian.' using errcode = '42501';
            end if;

            update public.client_profiles
               set user_id = v_uid,
                   full_name = trim(p_full_name),
                   phone = trim(p_phone),
                   email = coalesce(v_email, email),
                   updated_at = now()
             where client_profiles.id = v_profile.id
             returning * into v_profile;
        else
            insert into public.client_profiles (
                full_name,
                phone,
                email,
                phone_digits,
                user_id
            ) values (
                trim(p_full_name),
                trim(p_phone),
                v_email,
                v_digits,
                v_uid
            ) returning * into v_profile;
        end if;
    end if;

    return query
    select
        v_profile.id,
        v_profile.full_name,
        v_profile.phone,
        v_profile.email,
        v_profile.phone_digits,
        v_profile.user_id;
end;
$$;


ALTER FUNCTION "public"."claim_client_profile"("p_full_name" "text", "p_phone" "text", "p_email" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."claim_waitlist_opportunity"("p_opportunity_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
declare
  v_uid uuid := auth.uid(); v_client uuid; v_o public.waitlist_opportunities%rowtype; v_r public.waiting_list_requests%rowtype;
  v_service public.services%rowtype; v_profile public.client_profiles%rowtype; v_id uuid; v_now timestamptz := now(); v_agenda_duration integer;
begin
  if v_uid is null then return jsonb_build_object('result','unauthorized'); end if;
  select id into v_client from public.client_profiles where user_id=v_uid limit 1;
  if v_client is null then return jsonb_build_object('result','unauthorized'); end if;
  select * into v_o from public.waitlist_opportunities where id=p_opportunity_id for update;
  if not found then return jsonb_build_object('result','invalid'); end if;
  if v_o.status='claimed' then
    if v_o.claimed_by_client_id=v_client then return jsonb_build_object('result','already_claimed_by_you','appointment_id',v_o.claimed_appointment_id);
    else return jsonb_build_object('result','already_claimed'); end if;
  end if;
  if v_o.status <> 'open' or v_o.expires_at is null or v_o.expires_at <= v_now then return jsonb_build_object('result','expired'); end if;
  select r.* into v_r from public.waiting_list_requests r where r.client_id=v_client and r.service_id=v_o.service_id and r.status='active' and v_o.appointment_date between r.week_start and r.week_end and exists (select 1 from public.waitlist_push_dispatches d where d.opportunity_id=v_o.id and d.client_id=v_client and d.status in ('sent','opened')) order by r.created_at desc limit 1;
  if not found then return jsonb_build_object('result','unauthorized'); end if;
  select * into v_service from public.services where id=v_o.service_id and is_active=true;
  if not found or coalesce(v_service.duration_minutes,0) <> v_o.duration_minutes then return jsonb_build_object('result','unavailable'); end if;
  v_agenda_duration := case when btrim(v_service.name) = 'Reparo de Unha (Unitário)' then 30 else v_o.duration_minutes end;
  if not public.client_booking_start_allowed(v_o.appointment_date,v_o.start_time,v_service.name,v_o.duration_minutes,v_o.source_appointment_id) then return jsonb_build_object('result','unavailable'); end if;
  perform pg_advisory_xact_lock(hashtextextended('appointment-date:'||v_o.appointment_date::text,0));
  if exists (select 1 from public.schedule_blocks b where b.block_date=v_o.appointment_date and b.start_time < v_o.start_time + make_interval(mins=>v_agenda_duration) and b.end_time > v_o.start_time) then return jsonb_build_object('result','unavailable'); end if;
  if exists (select 1 from public.appointments a where a.appointment_date=v_o.appointment_date and coalesce(a.status,'') not in ('cancelled','canceled','cancelado','no_show','no-show') and a.start_time < v_o.start_time + make_interval(mins=>v_agenda_duration) and v_o.start_time < a.start_time + make_interval(mins=>case when btrim(coalesce(a.service_name,''))='Reparo de Unha (Unitário)' then 30 else coalesce(a.duration_minutes,0) end)) then return jsonb_build_object('result','unavailable'); end if;
  select * into v_profile from public.client_profiles where id=v_client;
  insert into public.appointments(client_id,client_name,client_phone,client_email,service_name,appointment_date,start_time,duration_minutes,price_cents,status)
  values(v_client,v_profile.full_name,v_profile.phone,v_profile.email,v_service.name,v_o.appointment_date,v_o.start_time,v_service.duration_minutes,v_service.price_cents,'confirmed') returning id into v_id;
  update public.waitlist_opportunities set status='claimed',claimed_by_client_id=v_client,claimed_at=v_now,claimed_appointment_id=v_id,updated_at=v_now where id=v_o.id;
  update public.waiting_list_requests set status='fulfilled',updated_at=v_now where id=v_r.id;
  return jsonb_build_object('result','claimed','appointment_id',v_id);
exception when exclusion_violation or unique_violation then return jsonb_build_object('result','unavailable');
end; $$;


ALTER FUNCTION "public"."claim_waitlist_opportunity"("p_opportunity_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."client_booking_base_start_minutes"("p_date" "date") RETURNS integer[]
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
    select case
        when p_date is null then array[]::integer[]
        when p_date between date '2026-10-21' and date '2026-10-26' then array[]::integer[]
        when p_date >= date '2026-11-01' and extract(isodow from p_date) = 7 then array[]::integer[]
        when p_date >= date '2027-01-01' and extract(isodow from p_date) = 2 then
            array[510, 630, 810, 930, 1050, 1170]
        when extract(isodow from p_date) in (6,7) then array[420,540,660,780]
        when p_date < date '2026-10-02' then array[420,1170,1260]
        else array[420,540,660,780,1020,1140]
    end;
$$;


ALTER FUNCTION "public"."client_booking_base_start_minutes"("p_date" "date") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."client_booking_start_allowed"("p_date" "date", "p_start_time" time without time zone, "p_service_name" "text", "p_service_duration" integer, "p_excluded_appointment_id" "uuid" DEFAULT NULL::"uuid") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
    v_start_minutes integer;
    v_agenda_duration integer;
    v_is_fixed boolean := false;
    v_is_reachable boolean := false;
    v_next_fixed_minutes integer;
    v_last_public_start integer;
    v_protected_end integer;
begin
    if p_date is null or p_start_time is null or p_service_name is null
       or btrim(p_service_name) = '' or p_service_duration is null
       or p_service_duration <= 0 then
        return false;
    end if;

    if p_date between date '2026-10-21' and date '2026-10-26'
       or (p_date >= date '2026-11-01' and extract(isodow from p_date) = 7) then
        return false;
    end if;
    if extract(second from p_start_time) <> 0 then return false; end if;

    v_start_minutes := extract(hour from p_start_time)::integer * 60
                     + extract(minute from p_start_time)::integer;
    v_last_public_start := case
        when extract(isodow from p_date) = 6 then 780
        when p_date >= date '2027-01-01' and extract(isodow from p_date) = 2 then 1170
        else 1140
    end;
    if v_start_minutes > v_last_public_start then return false; end if;

    if v_start_minutes = 780
       and lower(btrim(p_service_name)) not like 'esmaltação%'
       and lower(btrim(p_service_name)) not like 'esmaltacao%'
       and lower(btrim(p_service_name)) not like 'alongamento%' then
        return false;
    end if;

    v_agenda_duration := greatest(30, p_service_duration);
    v_protected_end := case
        when not (p_date >= date '2027-01-01'
                  and extract(isodow from p_date) = 2
                  and v_start_minutes >= 780 and v_start_minutes < 1020)
             and v_start_minutes >= 780 and v_start_minutes < 1020 then 900
        when p_date >= date '2027-01-01' and extract(isodow from p_date) = 2
             and v_start_minutes >= 1170 and v_start_minutes < 1290 then 1290
        when v_start_minutes >= 1140 and v_start_minutes < 1260 then 1260
        else null
    end;
    if v_protected_end is not null
       and v_start_minutes + v_agenda_duration > v_protected_end then
        return false;
    end if;

    with recursive
    base_starts(start_minutes) as (
        select unnest(public.client_booking_base_start_minutes(p_date))
    ),
    removed_starts(start_minutes) as (
        select distinct extract(hour from o.start_time)::integer * 60
             + extract(minute from o.start_time)::integer
        from public.schedule_time_overrides o
        where o.override_date = p_date and not o.is_available
    ),
    added_starts(start_minutes) as (
        select distinct extract(hour from o.start_time)::integer * 60
             + extract(minute from o.start_time)::integer
        from public.schedule_time_overrides o
        where o.override_date = p_date and o.is_available
          and extract(hour from o.start_time)::integer * 60
              + extract(minute from o.start_time)::integer <= v_last_public_start
    ),
    fixed_starts(start_minutes) as (
        select b.start_minutes
        from base_starts b
        where not exists (select 1 from removed_starts r where r.start_minutes = b.start_minutes)
        union
        select a.start_minutes
        from added_starts a
        where not exists (select 1 from removed_starts r where r.start_minutes = a.start_minutes)
    ),
    appointment_ends(start_minutes, agenda_duration) as (
        select extract(hour from a.start_time)::integer * 60
                   + extract(minute from a.start_time)::integer,
               greatest(30, a.duration_minutes)
        from public.appointments a
        where a.appointment_date = p_date
          and (p_excluded_appointment_id is null or a.id <> p_excluded_appointment_id)
          and coalesce(a.status, '') not in ('cancelled','canceled','cancelado','no_show','no-show')
          and a.duration_minutes > 0
    ),
    reachable_starts(start_minutes) as (
        select start_minutes from fixed_starts
        union
        select r.start_minutes + a.agenda_duration
        from reachable_starts r
        join appointment_ends a on a.start_minutes = r.start_minutes
        where r.start_minutes + a.agenda_duration <= v_last_public_start
          and not exists (
              select 1 from removed_starts x
              where x.start_minutes = r.start_minutes + a.agenda_duration
          )
          and exists (select 1 from fixed_starts f where f.start_minutes > r.start_minutes)
          and (
              exists (select 1 from fixed_starts f where f.start_minutes = r.start_minutes)
              or r.start_minutes + a.agenda_duration <= (
                  select min(f.start_minutes) from fixed_starts f where f.start_minutes > r.start_minutes
              )
          )
    )
    select exists(select 1 from fixed_starts f where f.start_minutes = v_start_minutes),
           exists(select 1 from reachable_starts r where r.start_minutes = v_start_minutes),
           (select min(f.start_minutes) from fixed_starts f where f.start_minutes > v_start_minutes)
    into v_is_fixed, v_is_reachable, v_next_fixed_minutes;

    if v_is_fixed then return true; end if;
    if not v_is_reachable then return false; end if;
    return v_next_fixed_minutes is not null
       and v_start_minutes + v_agenda_duration <= v_next_fixed_minutes;
end;
$$;


ALTER FUNCTION "public"."client_booking_start_allowed"("p_date" "date", "p_start_time" time without time zone, "p_service_name" "text", "p_service_duration" integer, "p_excluded_appointment_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."complete_finished_appointments"("p_now" timestamp with time zone DEFAULT "now"()) RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$ declare v_count integer; begin update public.appointments a set status='completed' where a.status in ('pending','confirmed') and a.duration_minutes>0 and ((a.appointment_date+a.start_time) at time zone 'America/Sao_Paulo') + make_interval(mins=>a.duration_minutes) <= p_now; get diagnostics v_count=row_count; return v_count; end; $$;


ALTER FUNCTION "public"."complete_finished_appointments"("p_now" timestamp with time zone) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_client_notification"("p_client_id" "uuid", "p_type" "text", "p_title" "text", "p_message" "text", "p_data" "jsonb" DEFAULT '{}'::"jsonb", "p_entity_type" "text" DEFAULT NULL::"text", "p_entity_id" "uuid" DEFAULT NULL::"uuid", "p_dedupe_key" "text" DEFAULT NULL::"text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare v_id uuid;
begin
    if p_client_id is null or coalesce(nullif(trim(p_dedupe_key), ''), '') = '' then return null; end if;
    insert into public.client_notifications(client_id, type, title, message, data, entity_type, entity_id, dedupe_key)
    values (p_client_id, p_type, p_title, p_message, coalesce(p_data, '{}'::jsonb), p_entity_type, p_entity_id, p_dedupe_key)
    on conflict (dedupe_key) do nothing
    returning id into v_id;
    return v_id;
end;
$$;


ALTER FUNCTION "public"."create_client_notification"("p_client_id" "uuid", "p_type" "text", "p_title" "text", "p_message" "text", "p_data" "jsonb", "p_entity_type" "text", "p_entity_id" "uuid", "p_dedupe_key" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_my_appointment"("p_service_name" "text", "p_appointment_date" "date", "p_start_time" time without time zone) RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
    v_profile public.client_profiles%rowtype;
    v_service public.services%rowtype;
    v_today date := (timezone('America/Sao_Paulo', now()))::date;
    v_duration integer;
    v_agenda_duration integer;
    v_appointment_id text;
begin
    if auth.uid() is null then
        raise exception using errcode = '42501', message = 'É necessário estar autenticada para agendar.';
    end if;

    if p_service_name is null or btrim(p_service_name) = ''
        or p_appointment_date is null or p_start_time is null then
        raise exception using errcode = '22023', message = 'Serviço, data e horário são obrigatórios.';
    end if;

    select * into v_profile
      from public.client_profiles
     where user_id = auth.uid()
     limit 1;

    if v_profile.id is null then
        raise exception using errcode = 'P0002', message = 'Perfil da cliente não encontrado.';
    end if;

    select * into v_service
      from public.services
     where name = btrim(p_service_name)
     order by id
     limit 1;

    if v_service.id is null then
        raise exception using errcode = '22023', message = 'Serviço inválido.';
    end if;

    v_duration := coalesce(v_service.duration_minutes, 0);
    if v_duration <= 0 or v_duration > 1440 then
        raise exception using errcode = '22023', message = 'Duração do serviço inválida.';
    end if;

    v_agenda_duration := case
        when btrim(v_service.name) = 'Reparo de Unha (Unitário)' then 30
        else v_duration
    end;

    if p_appointment_date < v_today
       or ((p_appointment_date + p_start_time) at time zone 'America/Sao_Paulo') <= now() then
        raise exception using errcode = '22007', message = 'Não é possível agendar em data ou horário passado.';
    end if;

    if extract(second from p_start_time) <> 0 then
        raise exception using errcode = '22007', message = 'Horário inválido.';
    end if;

    -- Evita corrida entre duas clientes escolhendo o mesmo período.
    perform pg_advisory_xact_lock(
        hashtextextended('appointment-date:' || p_appointment_date::text, 0)
    );

    if not public.client_booking_start_allowed(
        p_appointment_date,
        p_start_time,
        v_service.name,
        v_duration,
        null
    ) then
        raise exception using
            errcode = '22023',
            message = 'Este horário não está disponível para o serviço selecionado.';
    end if;

    if exists (
        select 1
          from public.schedule_blocks b
         where b.block_date = p_appointment_date
           and b.start_time < (p_start_time + make_interval(mins => v_agenda_duration))
           and b.end_time > p_start_time
    ) then
        raise exception using errcode = '23P01', message = 'Este horário está bloqueado.';
    end if;

    if exists (
        select 1
          from public.appointments a
         where a.appointment_date = p_appointment_date
           and coalesce(a.status, '') not in (
               'cancelled', 'canceled', 'cancelado', 'no_show', 'no-show'
           )
           and a.start_time < (p_start_time + make_interval(mins => v_agenda_duration))
           and (
               a.start_time + make_interval(
                   mins => case
                       when btrim(coalesce(a.service_name, '')) = 'Reparo de Unha (Unitário)'
                           then 30
                       else coalesce(a.duration_minutes, 0)
                   end
               )
           ) > p_start_time
    ) then
        raise exception using errcode = '23P01', message = 'Este horário acabou de ser reservado por outra cliente.';
    end if;

    insert into public.appointments (
        client_id,
        client_name,
        client_phone,
        client_email,
        service_name,
        appointment_date,
        start_time,
        duration_minutes,
        price_cents,
        status
    ) values (
        v_profile.id,
        v_profile.full_name,
        v_profile.phone,
        v_profile.email,
        v_service.name,
        p_appointment_date,
        p_start_time,
        v_service.duration_minutes, -- mantém 20 min reais no cadastro do Reparo
        v_service.price_cents,
        'confirmed'
    ) returning id::text into v_appointment_id;

    return v_appointment_id;
end;
$$;


ALTER FUNCTION "public"."create_my_appointment"("p_service_name" "text", "p_appointment_date" "date", "p_start_time" time without time zone) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_my_waitlist_request"("p_service_id" bigint, "p_selected_date" "date") RETURNS "public"."waiting_list_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$ declare v_user_id uuid := auth.uid(); v_client_id uuid; v_service public.services%rowtype; v_week_start date; v_week_end date; v_request public.waiting_list_requests; begin if v_user_id is null then raise exception 'Sessão inválida.' using errcode = '42501'; end if; select cp.id into v_client_id from public.client_profiles cp where cp.user_id = v_user_id limit 1; if v_client_id is null then raise exception 'Perfil de cliente não encontrado.' using errcode = '42501'; end if; if p_selected_date is null or public.waitlist_date_is_closed(p_selected_date) then raise exception 'Esta data está fechada para a lista de espera.' using errcode = '22023'; end if; select s.* into v_service from public.services s where s.id = p_service_id and s.is_active = true; if not found then raise exception 'Serviço inválido ou indisponível.' using errcode = '22023'; end if; if p_selected_date < (now() at time zone 'America/Sao_Paulo')::date then raise exception 'A data selecionada já passou.' using errcode = '22023'; end if; v_week_start := public.waitlist_week_start(p_selected_date); v_week_end := v_week_start + 6; insert into public.waiting_list_requests (client_id, service_id, service_name_snapshot, selected_date, week_start, week_end, source, status, expires_at) values (v_client_id, v_service.id, v_service.name, p_selected_date, v_week_start, v_week_end, 'client', 'active', (v_week_end + 1)::timestamp at time zone 'America/Sao_Paulo') returning * into v_request; return v_request; exception when unique_violation then raise exception 'Já existe uma solicitação ativa para este serviço e semana.' using errcode = '23505'; end; $$;


ALTER FUNCTION "public"."create_my_waitlist_request"("p_service_id" bigint, "p_selected_date" "date") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."dismiss_waitlist_opportunity"("p_opportunity_id" "uuid") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$ declare v_client uuid; v_changed integer; begin select cp.id into v_client from public.client_profiles cp where cp.user_id=auth.uid(); if v_client is null then return false; end if; update public.waitlist_push_dispatches d set status='dismissed',updated_at=now() where d.opportunity_id=p_opportunity_id and d.client_id=v_client and d.status in ('sent','opened'); get diagnostics v_changed=row_count; return v_changed>0; end; $$;


ALTER FUNCTION "public"."dismiss_waitlist_opportunity"("p_opportunity_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."dispatch_client_maintenance_reminders"("p_now" timestamp with time zone DEFAULT "now"()) RETURNS TABLE("client_id" "uuid", "appointment_id" "uuid", "first_name" "text", "message" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare r record; v_message text; v_local date; v_local_time time;
begin
    v_local := (p_now at time zone 'America/Sao_Paulo')::date; v_local_time := (p_now at time zone 'America/Sao_Paulo')::time;
    if v_local_time < time '08:00' or v_local_time >= time '08:15' then return; end if;
    for r in select m.id, m.appointment_id, m.client_id, coalesce(nullif(split_part(cp.full_name, ' ', 1), ''), 'cliente') as first_name
        from public.client_maintenance_reminders m join public.appointments a on a.id = m.appointment_id join public.client_profiles cp on cp.id = m.client_id
        where m.status = 'pending' and a.status = 'completed' and (m.completed_at at time zone 'America/Sao_Paulo')::date = v_local - 1 for update of m skip locked loop
        if exists (select 1 from public.appointments a where a.client_id = r.client_id and a.status in ('pending', 'confirmed') and ((a.appointment_date::text || ' ' || a.start_time::text)::timestamp at time zone 'America/Sao_Paulo') > p_now) then
            update public.client_maintenance_reminders set status = 'skipped', processed_at = p_now where id = r.id; continue;
        end if;
        v_message := format('Olá, %s. Você está sem agendamento marcado para realizar sua próxima manutenção. Não deixe para cima da hora, pois a agenda está bem disputada.', r.first_name);
        perform public.create_client_notification(r.client_id, 'maintenance_booking_reminder', 'LEMBRETE', v_message, jsonb_build_object('appointment_id', r.appointment_id), 'appointment', r.appointment_id, 'maintenance-reminder:' || r.appointment_id::text);
        update public.client_maintenance_reminders set status = 'sent', processed_at = p_now where id = r.id;
        client_id := r.client_id; appointment_id := r.appointment_id; first_name := r.first_name; message := v_message; return next;
    end loop;
end;
$$;


ALTER FUNCTION "public"."dispatch_client_maintenance_reminders"("p_now" timestamp with time zone) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."finalize_referral_reward_after_appointment"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
    v_referral_id uuid;
    v_referrer_client_id uuid;
    v_discount_percent smallint;
    v_qualified_referral_id uuid;
begin
    if new.status = 'completed'
       and (tg_op = 'INSERT' or old.status is distinct from 'completed')
       and new.referral_reward_id is not null then
        update public.referral_rewards
           set status = 'used',
               used_at = coalesce(used_at, now())
         where id = new.referral_reward_id
           and client_id = new.client_id
           and status = 'reserved'
         returning referral_id, discount_percent
              into v_referral_id, v_discount_percent;

        if found then
            select referrer_client_id into v_referrer_client_id
              from public.client_referrals
             where id = v_referral_id;

            perform public.create_client_notification(
                v_referrer_client_id,
                'referral-reward-used',
                'Desconto utilizado 💖',
                format('Seu desconto de %s%% por indicação foi utilizado neste atendimento.', v_discount_percent),
                jsonb_build_object(
                    'appointment_id', new.id,
                    'reward_id', new.referral_reward_id,
                    'discount_percent', v_discount_percent
                ),
                'referral-reward',
                new.referral_reward_id,
                'referral-reward-used:' || new.referral_reward_id::text
            );
        end if;
    end if;

    if new.status = 'completed'
       and (tg_op = 'INSERT' or old.status is distinct from 'completed')
       and new.client_id is not null then
        v_qualified_referral_id := public.qualify_referral_after_completed_service(
            new.client_id,
            new.id
        );

        if v_qualified_referral_id is not null then
            select referrer_client_id into v_referrer_client_id
              from public.client_referrals
             where id = v_qualified_referral_id;

            perform public.create_client_notification(
                v_referrer_client_id,
                'referral-qualified',
                'Seu desconto foi liberado 🎉',
                'Sua indicação concluiu o atendimento. Seu desconto de 30% está disponível.',
                jsonb_build_object(
                    'appointment_id', new.id,
                    'referral_id', v_qualified_referral_id,
                    'discount_percent', 30
                ),
                'referral',
                v_qualified_referral_id,
                'referral-qualified:' || v_qualified_referral_id::text
            );
        end if;
    end if;

    return new;
end;
$$;


ALTER FUNCTION "public"."finalize_referral_reward_after_appointment"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_admin_referrals"() RETURNS TABLE("referrer_id" "uuid", "referrer_name" "text", "referral_id" "uuid", "referred_name" "text", "referral_status" "text", "reward_id" "uuid", "reward_status" "text", "discount_percent" integer, "qualified_at" timestamp with time zone)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
begin
    if auth.uid() is null or not public.is_mirian_admin() then
        raise exception 'not authorized' using errcode = '42501';
    end if;

    return query
    select cr.referrer_client_id,
           owner.full_name,
           cr.id,
           referred.full_name,
           case
             when rr.status in ('available', 'reserved') then 'REALIZADA'
             when exists (
                 select 1 from public.appointments a
                  where a.client_id = cr.referred_client_id
                    and a.status = 'completed'
                    and a.created_at >= cr.created_at
             ) then 'REALIZADA'
             when exists (
                 select 1 from public.appointments a
                  where a.client_id = cr.referred_client_id
                    and a.status in ('pending', 'confirmed')
                    and (a.appointment_date::timestamp + a.start_time
                         + make_interval(mins => coalesce(a.duration_minutes, 0)))
                        > timezone('America/Sao_Paulo', now())
             ) then 'AGENDADA'
             else 'CADASTRADA'
           end,
           rr.id,
           rr.status,
           rr.discount_percent::integer,
           cr.qualified_at
      from public.client_referrals cr
      join public.client_profiles owner on owner.id = cr.referrer_client_id
      join public.client_profiles referred on referred.id = cr.referred_client_id
      left join public.referral_rewards rr
        on rr.referral_id = cr.id and rr.status in ('available', 'reserved')
     where cr.status = 'pending' or rr.id is not null
     order by owner.full_name, cr.created_at, cr.id;
end;
$$;


ALTER FUNCTION "public"."get_admin_referrals"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_client_push_due_appointments"("p_from" timestamp with time zone, "p_to" timestamp with time zone) RETURNS TABLE("id" "uuid", "client_id" "uuid", "service_name" "text", "appointment_at" timestamp with time zone)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$ select a.id,a.client_id,a.service_name,((a.appointment_date::text||' '||a.start_time::text)::timestamp at time zone 'America/Sao_Paulo') from public.appointments a where a.status in ('pending','confirmed') and ((a.appointment_date::text||' '||a.start_time::text)::timestamp at time zone 'America/Sao_Paulo') between p_from and p_to; $$;


ALTER FUNCTION "public"."get_client_push_due_appointments"("p_from" timestamp with time zone, "p_to" timestamp with time zone) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_my_active_referrals"() RETURNS TABLE("referral_id" "uuid", "referred_name" "text", "referral_status" "text", "reward_id" "uuid", "reward_status" "text", "discount_percent" integer, "qualified_at" timestamp with time zone, "scheduled_at" timestamp with time zone)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
    select cr.id,
           referred.full_name,
           case
             when rr.status in ('available', 'reserved') then 'REALIZADA'
             when exists (
                 select 1 from public.appointments a
                  where a.client_id = cr.referred_client_id
                    and a.status = 'completed'
                    and a.created_at >= cr.created_at
             ) then 'REALIZADA'
             when exists (
                 select 1 from public.appointments a
                  where a.client_id = cr.referred_client_id
                    and a.status in ('pending', 'confirmed')
                    and (a.appointment_date::timestamp + a.start_time
                         + make_interval(mins => coalesce(a.duration_minutes, 0)))
                        > timezone('America/Sao_Paulo', now())
             ) then 'AGENDADA'
             else 'CADASTRADA'
           end,
           rr.id,
           rr.status,
           rr.discount_percent::integer,
           cr.qualified_at,
           (select (min(a.appointment_date::timestamp + a.start_time)
                    at time zone 'America/Sao_Paulo')::timestamptz
              from public.appointments a
             where a.client_id = cr.referred_client_id
               and a.status in ('pending', 'confirmed')
               and (a.appointment_date::timestamp + a.start_time
                    + make_interval(mins => coalesce(a.duration_minutes, 0)))
                   > timezone('America/Sao_Paulo', now()))
      from public.client_referrals cr
      join public.client_profiles owner
        on owner.id = cr.referrer_client_id and owner.user_id = auth.uid()
      join public.client_profiles referred on referred.id = cr.referred_client_id
      left join public.referral_rewards rr
        on rr.referral_id = cr.id and rr.status in ('available', 'reserved')
     where cr.status = 'pending' or rr.id is not null
     order by cr.created_at, cr.id;
$$;


ALTER FUNCTION "public"."get_my_active_referrals"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_my_client_appointments"() RETURNS TABLE("id" "uuid", "client_id" "uuid", "service_name" "text", "appointment_date" "date", "start_time" time without time zone, "duration_minutes" integer, "price_cents" integer, "status" "text", "created_at" timestamp with time zone)
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public', 'auth', 'pg_temp'
    AS $$
    select
        a.id,
        a.client_id,
        a.service_name,
        a.appointment_date,
        a.start_time,
        a.duration_minutes,
        a.price_cents,
        a.status,
        a.created_at
    from public.appointments a
    join public.client_profiles cp on cp.id = a.client_id
    where cp.user_id = auth.uid()
      and a.status in ('pending', 'confirmed')
    order by a.appointment_date desc, a.start_time desc;
$$;


ALTER FUNCTION "public"."get_my_client_appointments"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_my_client_appointments_v2"() RETURNS TABLE("id" "uuid", "client_id" "uuid", "service_name" "text", "appointment_date" "date", "start_time" time without time zone, "duration_minutes" integer, "price_cents" integer, "status" "text", "created_at" timestamp with time zone, "confirmation_sent_at" timestamp with time zone)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'auth', 'pg_temp'
    AS $$ select a.id,a.client_id,a.service_name,a.appointment_date,a.start_time,a.duration_minutes,a.price_cents,a.status,a.created_at,a.confirmation_sent_at from public.appointments a join public.client_profiles cp on cp.id=a.client_id where cp.user_id=auth.uid() order by a.appointment_date desc,a.start_time desc,a.id desc; $$;


ALTER FUNCTION "public"."get_my_client_appointments_v2"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_my_client_profile"() RETURNS TABLE("id" "uuid", "full_name" "text", "phone" "text", "email" "text", "phone_digits" "text", "user_id" "uuid", "profile_photo_path" "text")
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public', 'auth'
    AS $$
  select cp.id, cp.full_name, cp.phone, cp.email, cp.phone_digits, cp.user_id, cp.profile_photo_path
  from public.client_profiles cp
  where cp.user_id = auth.uid()
  limit 1;
$$;


ALTER FUNCTION "public"."get_my_client_profile"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_my_referral_summary"() RETURNS TABLE("referral_code" "text", "pending_referrals" bigint, "successful_referrals" bigint, "reward_status" "text", "discount_percent" integer, "discounted_appointment_id" "text", "original_price_cents" integer, "discounted_price_cents" integer)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
    select
        cp.referral_code,
        (
            select count(*)
            from public.client_referrals cr
            where cr.referrer_client_id = cp.id
              and cr.status = 'pending'
        )::bigint as pending_referrals,
        (
            select count(*)
            from public.client_referrals cr
            where cr.referrer_client_id = cp.id
              and cr.status in ('rewarded', 'qualified_without_reward')
        )::bigint as successful_referrals,
        coalesce(active_reward.status, 'none') as reward_status,
        coalesce(active_reward.discount_percent, 30)::integer as discount_percent,
        reserved_appointment.id::text as discounted_appointment_id,
        reserved_appointment.original_price_cents,
        reserved_appointment.price_cents as discounted_price_cents
    from public.client_profiles cp
    left join lateral (
        select rr.id, rr.status, rr.discount_percent
        from public.referral_rewards rr
        where rr.client_id = cp.id
          and rr.status in ('available', 'reserved')
        order by rr.earned_at desc
        limit 1
    ) active_reward on true
    left join lateral (
        select a.id, a.original_price_cents, a.price_cents
        from public.appointments a
        where a.referral_reward_id = active_reward.id
          and a.status in ('pending', 'confirmed')
        order by a.appointment_date, a.start_time
        limit 1
    ) reserved_appointment on true
    where cp.user_id = auth.uid()
    limit 1;
$$;


ALTER FUNCTION "public"."get_my_referral_summary"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_my_waitlist_opportunity"("p_opportunity_id" "uuid") RETURNS TABLE("id" "uuid", "service_name" "text", "appointment_date" "date", "start_time" time without time zone, "duration_minutes" integer, "available" boolean)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$ select o.id, o.service_name_snapshot, o.appointment_date, o.start_time, o.duration_minutes, (o.status='open' and o.expires_at>now() and public.client_booking_start_allowed(o.appointment_date,o.start_time,o.service_name_snapshot,o.duration_minutes,o.source_appointment_id) and not exists (select 1 from public.appointments a where a.appointment_date=o.appointment_date and a.id<>o.source_appointment_id and coalesce(a.status,'') not in ('cancelled','canceled','cancelado','no_show','no-show') and a.start_time < o.start_time + make_interval(mins=>o.duration_minutes) and o.start_time < a.start_time + make_interval(mins=>a.duration_minutes))) from public.waitlist_opportunities o where o.id=p_opportunity_id and exists (select 1 from public.waiting_list_requests r join public.client_profiles cp on cp.id=r.client_id where r.client_id=cp.id and r.client_id=(select id from public.client_profiles where user_id=auth.uid()) and r.service_id=o.service_id and r.status='active' and o.appointment_date between r.week_start and r.week_end) and not exists (select 1 from public.waitlist_push_dispatches d where d.opportunity_id=o.id and d.client_id=(select id from public.client_profiles where user_id=auth.uid()) and d.status='dismissed'); $$;


ALTER FUNCTION "public"."get_my_waitlist_opportunity"("p_opportunity_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_my_waitlist_requests"() RETURNS SETOF "public"."waiting_list_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
begin
  update public.waiting_list_requests r
     set status = 'expired', updated_at = now()
   where r.status = 'active'
     and r.week_end < (now() at time zone 'America/Sao_Paulo')::date
     and exists (select 1 from public.client_profiles cp where cp.id = r.client_id and cp.user_id = auth.uid());
  return query
    select r.* from public.waiting_list_requests r
    join public.client_profiles cp on cp.id = r.client_id
    where cp.user_id = auth.uid() and r.status = 'active'
    order by r.week_start, r.selected_date, r.created_at desc;
end;
$$;


ALTER FUNCTION "public"."get_my_waitlist_requests"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_waitlist_opportunity_dispatch_targets"() RETURNS TABLE("opportunity_id" "uuid", "client_id" "uuid", "service_id" bigint, "service_name" "text", "appointment_date" "date", "start_time" time without time zone, "duration_minutes" integer, "subscription_id" "uuid", "endpoint" "text", "p256dh" "text", "auth_key" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$ select o.id,r.client_id,o.service_id,o.service_name_snapshot,o.appointment_date,o.start_time,o.duration_minutes,s.id,s.endpoint,s.p256dh,s.auth_key from public.waitlist_opportunities o join public.waiting_list_requests r on r.service_id=o.service_id and r.status='active' and o.appointment_date between r.week_start and r.week_end join public.client_push_subscriptions s on s.client_id=r.client_id where o.status='open' and o.expires_at>now() and ((o.appointment_date::text||' '||o.start_time::text)::timestamp at time zone 'America/Sao_Paulo')>now() and public.client_booking_start_allowed(o.appointment_date,o.start_time,o.service_name_snapshot,o.duration_minutes,o.source_appointment_id) and not exists (select 1 from public.appointments a where a.appointment_date=o.appointment_date and coalesce(a.status,'') not in ('cancelled','canceled','cancelado','no_show','no-show') and a.id<>o.source_appointment_id and (a.start_time < o.start_time + make_interval(mins=>o.duration_minutes) and o.start_time < a.start_time + make_interval(mins=>a.duration_minutes))); $$;


ALTER FUNCTION "public"."get_waitlist_opportunity_dispatch_targets"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_waitlist_opportunity_notification_targets"() RETURNS TABLE("opportunity_id" "uuid", "client_id" "uuid", "service_name" "text", "appointment_date" "date", "start_time" time without time zone, "duration_minutes" integer)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
    select distinct o.id, r.client_id, o.service_name_snapshot,
        o.appointment_date, o.start_time, o.duration_minutes
    from public.waitlist_opportunities o
    join public.waiting_list_requests r
      on r.service_id = o.service_id
     and r.status = 'active'
     and o.appointment_date between r.week_start and r.week_end
    where o.status = 'open'
      and o.expires_at > now()
      and (o.appointment_date::text || ' ' || o.start_time::text)::timestamp
            at time zone 'America/Sao_Paulo' > now()
      and public.client_booking_start_allowed(
            o.appointment_date, o.start_time, o.service_name_snapshot,
            o.duration_minutes, o.source_appointment_id)
      and not exists (
        select 1 from public.appointments a
        where a.appointment_date = o.appointment_date
          and coalesce(a.status,'') not in ('cancelled','canceled','cancelado','no_show','no-show')
          and a.id <> o.source_appointment_id
          and (a.start_time < o.start_time + make_interval(mins => o.duration_minutes)
               and o.start_time < a.start_time + make_interval(mins => a.duration_minutes))
      );
$$;


ALTER FUNCTION "public"."get_waitlist_opportunity_notification_targets"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_appointment_reschedule_status"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
    v_moved boolean := false;
    v_reopened boolean := false;
    v_future boolean;
begin
    v_future := ((new.appointment_date + new.start_time) at time zone 'America/Sao_Paulo') > now();
    if new.status = 'completed' and v_future then
        raise exception 'Atendimento futuro não pode permanecer concluído. Confirme a reabertura para remarcar.' using errcode = '23514';
    end if;
    if tg_op = 'INSERT' then return new; end if;

    v_moved := (old.appointment_date, old.start_time) is distinct from (new.appointment_date, new.start_time);
    v_reopened := old.status in ('completed', 'cancelled', 'no-show') and new.status in ('pending', 'confirmed');
    if v_reopened and not (
        public.is_admin() or coalesce(auth.role(), '') = 'service_role'
        or session_user in ('postgres', 'supabase_admin')
    ) then
        raise exception 'A reabertura de um atendimento exige autorização administrativa.' using errcode = '42501';
    end if;
    if v_reopened and not v_future then
        raise exception 'Escolha um horário futuro para reabrir o atendimento.' using errcode = '23514';
    end if;

    if (v_moved or v_reopened) and new.status in ('pending', 'confirmed') then
        -- Old reminders/confirmation apply to the old slot, not the new visit.
        new.confirmation_sent_at := null;
        new.reminder_24h_sent_at := null;
        new.reminder_2h_sent_at := null;
        new.satisfaction_sent_at := null;
        new.cancellation_requested_at := null;
        new.cancellation_confirmed_at := null;
        new.cancellation_reason := null;
    end if;

    if v_reopened then
        -- Keep the old completion evidence; stop its pending follow-up from being
        -- sent for a visit which was explicitly reopened.
        update public.client_maintenance_reminders
            set status = 'skipped', processed_at = now()
            where appointment_id = new.id and status = 'pending';
    end if;
    return new;
end;
$$;


ALTER FUNCTION "public"."guard_appointment_reschedule_status"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."handle_new_client"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'auth', 'pg_temp'
    AS $$
declare
    v_full_name text := trim(coalesce(new.raw_user_meta_data ->> 'full_name', ''));
    v_phone text := trim(coalesce(new.raw_user_meta_data ->> 'phone', ''));
    v_email text := nullif(lower(trim(coalesce(new.email, ''))), '');
    v_digits text := regexp_replace(v_phone, '\D', '', 'g');
    v_existing public.client_profiles%rowtype;
begin
    if v_full_name = '' then
        raise exception 'Nome da cliente não informado.' using errcode = '22023';
    end if;

    if (length(v_digits) = 12 or length(v_digits) = 13)
       and left(v_digits, 2) = '55' then
        v_digits := substring(v_digits from 3);
    end if;

    if length(v_digits) < 10 or length(v_digits) > 11 then
        raise exception 'Telefone da cliente inválido.' using errcode = '22023';
    end if;

    select * into v_existing
      from public.client_profiles cp
     where cp.phone_digits = v_digits
     limit 1
     for update;

    if found then
        if v_existing.user_id is not null and v_existing.user_id <> new.id then
            raise exception 'Este telefone já está vinculado a outra conta.' using errcode = '23505';
        end if;

        -- O telefone sozinho não autoriza a reivindicação de um perfil criado
        -- previamente pela Mirian.
        if lower(trim(coalesce(v_existing.full_name, ''))) <> lower(v_full_name) then
            raise exception 'Os dados não conferem com o cadastro. Fale com a Mirian.' using errcode = '42501';
        end if;

        if nullif(lower(trim(coalesce(v_existing.email, ''))), '') is not null
           and nullif(lower(trim(coalesce(v_existing.email, ''))), '') <> coalesce(v_email, '') then
            raise exception 'O e-mail não confere com o cadastro. Fale com a Mirian.' using errcode = '42501';
        end if;

        update public.client_profiles
           set user_id = new.id,
               full_name = v_full_name,
               phone = v_phone,
               phone_digits = v_digits,
               email = coalesce(v_email, email),
               updated_at = now()
         where id = v_existing.id;
    else
        insert into public.client_profiles (
            full_name, phone, phone_digits, email, user_id
        ) values (
            v_full_name, v_phone, v_digits, v_email, new.id
        );
    end if;

    return new;
end;
$$;


ALTER FUNCTION "public"."handle_new_client"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_admin"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
    select exists (
        select 1
        from public.admin_users
        where user_id = auth.uid()
    );
$$;


ALTER FUNCTION "public"."is_admin"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_mirian_admin"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'auth', 'pg_temp'
    AS $$
    select
        public.is_admin()
        or lower(coalesce(auth.jwt() ->> 'email', '')) =
           lower('mirian-ai-structural-001@example.invalid');
$$;


ALTER FUNCTION "public"."is_mirian_admin"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_public_booking_holiday"("p_date" "date") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
    select exists (select 1 from public.booking_holidays h where h.holiday_date = p_date);
$$;


ALTER FUNCTION "public"."is_public_booking_holiday"("p_date" "date") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."manage_referral_reward_on_appointment_change"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
begin
    if tg_op = 'DELETE' then
        if old.referral_reward_id is not null
           and old.status in ('pending', 'confirmed') then
            update public.referral_rewards
               set status = 'available',
                   reserved_at = null
             where id = old.referral_reward_id
               and status = 'reserved';
        end if;
        return old;
    end if;

    if tg_op = 'UPDATE'
       and old.referral_reward_id is not null
       and old.status in ('pending', 'confirmed')
       and new.status in ('cancelled', 'no-show') then
        update public.referral_rewards
           set status = 'available',
               reserved_at = null
         where id = old.referral_reward_id
           and status = 'reserved';

        new.price_cents := coalesce(
            new.original_price_cents,
            new.price_cents
        );
        new.original_price_cents := null;
        new.referral_discount_percent := null;
        new.referral_reward_id := null;
    end if;

    return new;
end;
$$;


ALTER FUNCTION "public"."manage_referral_reward_on_appointment_change"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."mark_all_client_notifications_read"() RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
    update public.client_notifications
       set read_at = coalesce(read_at, now())
     where client_id = (select id from public.client_profiles where user_id = auth.uid() limit 1)
       and read_at is null;
$$;


ALTER FUNCTION "public"."mark_all_client_notifications_read"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."mark_appointment_confirmation_sent"("p_appointment_id" "uuid") RETURNS timestamp with time zone
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$ declare v_sent_at timestamptz; begin if not public.is_admin() then raise exception 'Acesso restrito ao Admin.' using errcode='42501'; end if; update public.appointments set confirmation_sent_at=coalesce(confirmation_sent_at,now()) where id=p_appointment_id returning confirmation_sent_at into v_sent_at; if v_sent_at is null then raise exception 'Agendamento não encontrado.' using errcode='P0002'; end if; return v_sent_at; end; $$;


ALTER FUNCTION "public"."mark_appointment_confirmation_sent"("p_appointment_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."mark_client_notification_read"("p_notification_id" "uuid") RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
    update public.client_notifications
       set read_at = coalesce(read_at, now())
     where id = p_notification_id
       and client_id = (select id from public.client_profiles where user_id = auth.uid() limit 1);
$$;


ALTER FUNCTION "public"."mark_client_notification_read"("p_notification_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."mark_referred_first_appointment_before_insert"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
    v_referral public.client_referrals%rowtype;
    v_has_previous_appointment boolean;
begin
    -- O valor sempre é calculado pelo banco, nunca aceito do navegador.
    new.is_referred_first_appointment := false;

    if new.client_id is null then
        return new;
    end if;

    select cr.*
      into v_referral
      from public.client_referrals cr
     where cr.referred_client_id = new.client_id
       and coalesce(new.created_at, now()) >= cr.created_at
     order by cr.created_at
     limit 1;

    if v_referral.id is null then
        return new;
    end if;

    select exists (
        select 1
          from public.appointments a
         where a.client_id = new.client_id
           and a.created_at >= v_referral.created_at
    )
      into v_has_previous_appointment;

    new.is_referred_first_appointment := not v_has_previous_appointment;
    return new;
end;
$$;


ALTER FUNCTION "public"."mark_referred_first_appointment_before_insert"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."mark_waitlist_opportunity_opened"("p_opportunity_id" "uuid") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$ declare v_client uuid; begin select id into v_client from public.client_profiles where user_id=auth.uid(); if v_client is null then return false; end if; update public.waitlist_push_dispatches set status='opened',opened_at=coalesce(opened_at,now()),updated_at=now() where opportunity_id=p_opportunity_id and client_id=v_client and status in ('sent','opened'); return found; end; $$;


ALTER FUNCTION "public"."mark_waitlist_opportunity_opened"("p_opportunity_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."prevent_past_appointments"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
    appointment_moment timestamp;
    sao_paulo_now timestamp;
begin
    if auth.uid() is not null and public.is_admin() then
        return new;
    end if;

    appointment_moment := new.appointment_date::timestamp + new.start_time;
    sao_paulo_now := timezone('America/Sao_Paulo', now());

    if appointment_moment <= sao_paulo_now then
        raise exception 'Não é possível criar ou mover um agendamento para uma data/horário que já passou.';
    end if;

    return new;
end;
$$;


ALTER FUNCTION "public"."prevent_past_appointments"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."qualify_referral_after_completed_service"("p_referred_client_id" "uuid", "p_appointment_id" "uuid") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
    v_referral public.client_referrals%rowtype;
    v_appointment_created_at timestamptz;
    v_reward_id uuid;
begin
    select a.created_at
      into v_appointment_created_at
      from public.appointments a
     where a.id = p_appointment_id
       and a.client_id = p_referred_client_id
       and a.status = 'completed';

    if v_appointment_created_at is null then
        return null;
    end if;

    select cr.*
      into v_referral
      from public.client_referrals cr
     where cr.referred_client_id = p_referred_client_id
       and cr.status = 'pending'
       and cr.created_at <= v_appointment_created_at
     order by cr.created_at, cr.id
     limit 1
     for update;

    if v_referral.id is null then
        return null;
    end if;

    -- Do not award a second time for legacy rows whose first completed
    -- service was missed by the old appointment-created marker.
    if exists (
        select 1
          from public.appointments a
         where a.client_id = p_referred_client_id
           and a.status = 'completed'
           and a.id <> p_appointment_id
           and a.created_at >= v_referral.created_at
    ) then
        return null;
    end if;

    insert into public.referral_rewards (client_id, referral_id, discount_percent)
    values (v_referral.referrer_client_id, v_referral.id, 30)
    on conflict (referral_id) do nothing
    returning id into v_reward_id;

    if v_reward_id is null then
        return null;
    end if;

    update public.client_referrals
       set status = 'rewarded', qualified_at = coalesce(qualified_at, now())
     where id = v_referral.id
       and status = 'pending';

    perform public.reserve_available_referral_reward(v_referral.referrer_client_id);
    return v_referral.id;
end;
$$;


ALTER FUNCTION "public"."qualify_referral_after_completed_service"("p_referred_client_id" "uuid", "p_appointment_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."queue_client_notification_push"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
begin
  if new.type in (
    'appointment-created',
    'appointment-confirmed',
    'appointment-rescheduled',
    'appointment-cancelled',
    'referral-registered',
    'referral-scheduled',
    'referral-qualified',
    'referral-reward-used'
  ) then
    insert into public.client_notification_push_dispatches(notification_id,subscription_id,client_id)
    select new.id,s.id,new.client_id
      from public.client_push_subscriptions s
     where s.client_id=new.client_id
    on conflict(notification_id,subscription_id) do nothing;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."queue_client_notification_push"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."record_deleted_booking_holiday_block"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
begin
    if old.reason like 'Feriado automático %' then
        insert into public.booking_holiday_block_exceptions (holiday_date, start_time, end_time, deleted_by)
        values (old.block_date, old.start_time, old.end_time, auth.uid())
        on conflict (holiday_date, start_time, end_time) do nothing;
    end if;
    return old;
end;
$$;


ALTER FUNCTION "public"."record_deleted_booking_holiday_block"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."register_my_referral"("p_referral_code" "text") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
    v_current_client_id uuid;
    v_referrer_client_id uuid;
    v_current_phone_digits text;
    v_referrer_phone_digits text;
    v_code text;
    v_existing_status text;
    v_inserted integer;
begin
    if auth.uid() is null then
        return 'not_authenticated';
    end if;

    select cp.id, cp.phone_digits
    into v_current_client_id, v_current_phone_digits
    from public.client_profiles cp
    where cp.user_id = auth.uid()
    limit 1;

    if v_current_client_id is null then
        return 'profile_not_found';
    end if;

    v_code := regexp_replace(upper(coalesce(p_referral_code, '')), '[^A-Z0-9]', '', 'g');

    if v_code = '' then
        return 'invalid_code';
    end if;

    select cp.id, cp.phone_digits
    into v_referrer_client_id, v_referrer_phone_digits
    from public.client_profiles cp
    where cp.referral_code = v_code
    limit 1;

    if v_referrer_client_id is null then
        return 'invalid_code';
    end if;

    if v_referrer_client_id = v_current_client_id
       or (
           nullif(v_referrer_phone_digits, '') is not null
           and nullif(v_referrer_phone_digits, '') = nullif(v_current_phone_digits, '')
       ) then
        return 'self_referral_not_allowed';
    end if;

    select cr.status
    into v_existing_status
    from public.client_referrals cr
    where cr.referred_client_id = v_current_client_id
    limit 1;

    if v_existing_status is not null then
        return 'already_registered';
    end if;

    -- Um cadastro que já teve atendimento concluído não pode ser convertido
    -- retroativamente em uma nova indicação.
    if exists (
        select 1
        from public.appointments a
        where a.client_id = v_current_client_id
          and (
              a.status = 'completed'
              or (
                  a.status in ('pending', 'confirmed')
                  and (a.appointment_date::timestamp + a.start_time + make_interval(mins => coalesce(a.duration_minutes, 0))) <= timezone('America/Sao_Paulo', now())
              )
          )
    ) then
        return 'existing_client';
    end if;

    insert into public.client_referrals (
        referrer_client_id,
        referred_client_id,
        referral_code
    ) values (
        v_referrer_client_id,
        v_current_client_id,
        v_code
    )
    on conflict (referred_client_id) do nothing;

    get diagnostics v_inserted = row_count;

    return case when v_inserted = 1 then 'registered' else 'already_registered' end;
end;
$$;


ALTER FUNCTION "public"."register_my_referral"("p_referral_code" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."reject_public_sunday_appointments"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
    if auth.uid() is not null and public.is_mirian_admin() then
        return new;
    end if;
    if new.appointment_date >= date '2026-11-01'
       and extract(isodow from new.appointment_date) = 7 then
        raise exception 'Agendamentos públicos não são permitidos aos domingos.'
            using errcode = 'P0001';
    end if;
    return new;
end;
$$;


ALTER FUNCTION "public"."reject_public_sunday_appointments"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."reschedule_my_appointment"("p_appointment_id" "uuid", "p_new_date" "date", "p_new_time" time without time zone) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'auth', 'pg_temp'
    AS $$
declare
    v_uid uuid := auth.uid();
    v_appointment public.appointments%rowtype;
    v_new_start timestamp;
    v_today date := timezone('America/Sao_Paulo', now())::date;
    v_duration integer;
    v_agenda_duration integer;
begin
    if v_uid is null then
        raise exception 'Usuário não autenticado.' using errcode = '42501';
    end if;

    if p_new_date is null or p_new_time is null then
        raise exception 'Data e horário são obrigatórios.' using errcode = '22023';
    end if;

    select a.* into v_appointment
      from public.appointments a
      join public.client_profiles cp on cp.id = a.client_id
     where a.id = p_appointment_id
       and cp.user_id = v_uid
     for update;

    if not found then
        raise exception 'Agendamento não encontrado ou não pertence à cliente autenticada.';
    end if;

    if v_appointment.status not in ('pending', 'confirmed') then
        raise exception 'Este agendamento não pode mais ser alterado.';
    end if;

    if extract(second from p_new_time) <> 0 then
        raise exception 'Horário inválido.' using errcode = '22007';
    end if;

    v_duration := coalesce(v_appointment.duration_minutes, 0);
    if v_duration <= 0 or v_duration > 1440 then
        raise exception 'Duração do serviço inválida.' using errcode = '22023';
    end if;

    v_agenda_duration := case
        when btrim(coalesce(v_appointment.service_name, '')) = 'Reparo de Unha (Unitário)' then 30
        else v_duration
    end;

    v_new_start := p_new_date::timestamp + p_new_time;

    if p_new_date < v_today or v_new_start <= timezone('America/Sao_Paulo', now()) then
        raise exception 'Não é possível reagendar para uma data ou horário que já passou.';
    end if;

    perform pg_advisory_xact_lock(
        hashtextextended('appointment-date:' || p_new_date::text, 0)
    );

    -- Exclui o próprio agendamento da cadeia de Reparos durante a validação,
    -- evitando que ele use o horário antigo para "criar" o novo encaixe.
    if not public.client_booking_start_allowed(
        p_new_date,
        p_new_time,
        v_appointment.service_name,
        v_duration,
        v_appointment.id
    ) then
        raise exception
            'Este horário não está disponível para o serviço selecionado.'
            using errcode = '22023';
    end if;

    if exists (
        select 1
          from public.schedule_blocks sb
         where sb.block_date = p_new_date
           and sb.start_time < p_new_time + make_interval(mins => v_agenda_duration)
           and sb.end_time > p_new_time
    ) then
        raise exception 'Este horário está bloqueado na agenda.';
    end if;

    if exists (
        select 1
          from public.appointments other
         where other.id <> v_appointment.id
           and coalesce(other.status, '') not in (
               'cancelled', 'canceled', 'cancelado', 'no_show', 'no-show'
           )
           and other.appointment_date = p_new_date
           and other.start_time < p_new_time + make_interval(mins => v_agenda_duration)
           and (
               other.start_time + make_interval(
                   mins => case
                       when btrim(coalesce(other.service_name, '')) = 'Reparo de Unha (Unitário)'
                           then 30
                       else coalesce(other.duration_minutes, 0)
                   end
               )
           ) > p_new_time
    ) then
        raise exception 'Este horário acabou de ficar indisponível.';
    end if;

    update public.appointments
       set appointment_date = p_new_date,
           start_time = p_new_time
     where id = v_appointment.id;
end;
$$;


ALTER FUNCTION "public"."reschedule_my_appointment"("p_appointment_id" "uuid", "p_new_date" "date", "p_new_time" time without time zone) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."reserve_available_referral_reward"("p_client_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
    v_reward public.referral_rewards%rowtype;
    v_appointment public.appointments%rowtype;
begin
    select rr.* into v_reward
      from public.referral_rewards rr
     where rr.client_id = p_client_id and rr.status = 'available'
     order by rr.earned_at, rr.id limit 1 for update skip locked;
    if v_reward.id is null then return; end if;

    select a.* into v_appointment
      from public.appointments a
     where a.client_id = p_client_id
       and a.status in ('pending', 'confirmed')
       and a.referral_reward_id is null
       and (a.appointment_date::timestamp + a.start_time + make_interval(mins => coalesce(a.duration_minutes, 0))) > timezone('America/Sao_Paulo', now())
     order by a.appointment_date, a.start_time, a.id limit 1 for update skip locked;
    if v_appointment.id is null then return; end if;

    update public.appointments
       set original_price_cents = coalesce(original_price_cents, price_cents),
           referral_discount_percent = v_reward.discount_percent,
           price_cents = round(coalesce(original_price_cents, price_cents) * (100 - v_reward.discount_percent)::numeric / 100)::integer,
           referral_reward_id = v_reward.id
     where id = v_appointment.id and referral_reward_id is null;

    update public.referral_rewards
       set status = 'reserved', reserved_at = coalesce(reserved_at, now())
     where id = v_reward.id and status = 'available';
end;
$$;


ALTER FUNCTION "public"."reserve_available_referral_reward"("p_client_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_client_profile_photo_path"("p_client_id" "uuid", "p_photo_path" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'auth'
    AS $_$
begin
  if auth.uid() is null then
    raise exception 'Autenticação necessária.' using errcode = '42501';
  end if;

  if p_photo_path is not null and p_photo_path !~ (
    '^' || p_client_id::text || '/(profile[.]jpg|photo-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.]jpg)$'
  ) then
    raise exception 'Caminho de foto inválido.' using errcode = '22023';
  end if;

  if not public.is_admin() and not exists (
    select 1 from public.client_profiles cp
    where cp.id = p_client_id and cp.user_id = auth.uid()
  ) then
    raise exception 'Você não pode alterar a foto desta cliente.' using errcode = '42501';
  end if;

  update public.client_profiles
  set profile_photo_path = p_photo_path, updated_at = now()
  where id = p_client_id;

  if not found then
    raise exception 'Perfil de cliente não encontrado.' using errcode = 'P0002';
  end if;
end;
$_$;


ALTER FUNCTION "public"."set_client_profile_photo_path"("p_client_id" "uuid", "p_photo_path" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_settings_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
begin
    new.updated_at = now();
    return new;
end;
$$;


ALTER FUNCTION "public"."set_settings_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_my_client_profile"("p_full_name" "text", "p_phone" "text", "p_email" "text") RETURNS TABLE("id" "uuid", "full_name" "text", "phone" "text", "email" "text", "phone_digits" "text", "user_id" "uuid")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'auth'
    AS $$
declare
    v_uid uuid := auth.uid();
    v_profile public.client_profiles%rowtype;
    v_digits text;
    v_name text;
    v_phone text;
    v_email text;
begin
    if v_uid is null then
        raise exception 'Usuário não autenticado.';
    end if;

    v_name := trim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
    v_phone := trim(coalesce(p_phone, ''));
    v_email := lower(trim(coalesce(p_email, '')));
    v_digits := regexp_replace(v_phone, '\D', '', 'g');

    if length(v_name) < 3 then
        raise exception 'Nome inválido.';
    end if;

    if length(v_digits) < 10 or length(v_digits) > 11 then
        raise exception 'Telefone inválido.';
    end if;

    if position('@' in v_email) <= 1 then
        raise exception 'E-mail inválido.';
    end if;

    select *
      into v_profile
      from public.client_profiles cp
     where cp.user_id = v_uid
     limit 1
     for update;

    if not found then
        raise exception 'Perfil da cliente não encontrado.';
    end if;

    -- Evita que a edição use o telefone de outro perfil.
    if exists (
        select 1
          from public.client_profiles other
         where other.id <> v_profile.id
           and (
               other.phone_digits = v_digits
               or regexp_replace(coalesce(other.phone, ''), '\D', '', 'g') = v_digits
           )
    ) then
        raise exception 'Este telefone já está vinculado a outro cadastro.';
    end if;

    -- Atualiza o MESMO perfil. Não existe INSERT nesta função.
    update public.client_profiles
       set full_name = v_name,
           phone = v_phone,
           email = v_email,
           phone_digits = v_digits,
           updated_at = now()
     where client_profiles.id = v_profile.id
     returning * into v_profile;

    -- Mantém os dados exibidos no painel da Mirian sincronizados,
    -- sem trocar client_id nem criar outro cliente.
    update public.appointments
       set client_name = v_profile.full_name,
           client_phone = v_profile.phone,
           client_email = v_profile.email
     where appointments.client_id = v_profile.id;

    return query
    select
        v_profile.id,
        v_profile.full_name,
        v_profile.phone,
        v_profile.email,
        v_profile.phone_digits,
        v_profile.user_id;
end;
$$;


ALTER FUNCTION "public"."update_my_client_profile"("p_full_name" "text", "p_phone" "text", "p_email" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."validate_client_anchor_boundaries"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
    v_start integer;
    v_end integer;
    v_last_public_start integer;
    v_name text;
    v_is_fixed boolean;
begin
    if auth.uid() is not null and public.is_mirian_admin() then return new; end if;

    v_start := extract(hour from new.start_time)::integer * 60
             + extract(minute from new.start_time)::integer;
    v_end := v_start + greatest(30, new.duration_minutes);
    v_name := lower(btrim(new.service_name));
    v_last_public_start := case
        when extract(isodow from new.appointment_date) = 6 then 780
        when new.appointment_date >= date '2027-01-01'
             and extract(isodow from new.appointment_date) = 2 then 1170
        else 1140
    end;

    if v_start > v_last_public_start then
        raise exception 'Horário posterior ao limite público da Cliente.';
    end if;

    select exists (
        select 1 from unnest(public.client_booking_base_start_minutes(new.appointment_date)) s
        where s = v_start
        union all
        select 1 from public.schedule_time_overrides o
        where o.override_date = new.appointment_date
          and o.start_time = new.start_time and o.is_available
          and v_start <= v_last_public_start
    ) into v_is_fixed;

    if v_start = 780 then
        if v_name not like 'esmaltação%' and v_name not like 'esmaltacao%'
           and v_name not like 'alongamento%' then
            raise exception 'Serviço não permitido às 13:00.';
        end if;
        if v_end > 900 then raise exception 'Horário das 13:00 não pode ultrapassar 15:00.'; end if;
    elsif v_start > 780 and v_start < 1020
          and not (new.appointment_date >= date '2027-01-01'
                   and extract(isodow from new.appointment_date) = 2) then
        raise exception 'Horário indisponível entre 13:30 e 16:30.';
    elsif new.appointment_date >= date '2027-01-01'
          and extract(isodow from new.appointment_date) = 2
          and v_start >= 1170 and v_start < 1290 and v_end > 1290 then
        raise exception 'Horário não pode ultrapassar 21:30.';
    elsif not (new.appointment_date >= date '2027-01-01'
               and extract(isodow from new.appointment_date) = 2)
          and v_start >= 1140 and v_start < 1260 and v_end > 1260 then
        raise exception 'Horário não pode ultrapassar 21:00.';
    end if;

    if not v_is_fixed and not public.client_booking_start_allowed(
        new.appointment_date, new.start_time, new.service_name, new.duration_minutes, new.id
    ) then
        raise exception 'Horário dinâmico inválido.';
    end if;

    if exists (
        select 1 from public.schedule_blocks b
        where b.block_date = new.appointment_date
          and b.start_time < new.start_time + make_interval(mins => greatest(30, new.duration_minutes))
          and b.end_time > new.start_time
    ) then
        raise exception 'Horário bloqueado.';
    end if;
    if exists (
        select 1 from public.appointments a
        where a.id <> new.id and a.appointment_date = new.appointment_date
          and coalesce(a.status, '') not in ('cancelled','canceled','cancelado','no_show','no-show')
          and a.start_time < new.start_time + make_interval(mins => greatest(30, new.duration_minutes))
          and new.start_time < a.start_time + make_interval(mins => greatest(30, a.duration_minutes))
    ) then
        raise exception 'Horário ocupado.';
    end if;
    return new;
end;
$$;


ALTER FUNCTION "public"."validate_client_anchor_boundaries"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."waitlist_date_is_closed"("p_selected_date" "date") RETURNS boolean
    LANGUAGE "sql" IMMUTABLE STRICT
    AS $$ select p_selected_date between date '2026-10-21' and date '2026-10-26'; $$;


ALTER FUNCTION "public"."waitlist_date_is_closed"("p_selected_date" "date") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."waitlist_released_slot_is_eligible"("p_appointment_date" "date", "p_start_time" time without time zone, "p_duration_minutes" integer, "p_excluded_appointment_id" "uuid" DEFAULT NULL::"uuid") RETURNS boolean
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$ declare v_start timestamp:=p_appointment_date::timestamp+p_start_time; v_end time:=p_start_time+make_interval(mins=>p_duration_minutes); begin if p_appointment_date is null or p_start_time is null or coalesce(p_duration_minutes,0)<=0 then return false; end if; if v_start <= (now() at time zone 'America/Sao_Paulo') then return false; end if; if exists(select 1 from public.schedule_blocks sb where sb.block_date=p_appointment_date and sb.start_time<v_end and sb.end_time>p_start_time) then return false; end if; if exists(select 1 from public.appointments a where a.id is distinct from p_excluded_appointment_id and coalesce(a.status,'') not in ('cancelled','canceled','cancelado','no_show','no-show') and a.appointment_date=p_appointment_date and a.start_time<v_end and a.start_time+make_interval(mins=>greatest(coalesce(a.duration_minutes,0),1))>p_start_time) then return false; end if; return true; end; $$;


ALTER FUNCTION "public"."waitlist_released_slot_is_eligible"("p_appointment_date" "date", "p_start_time" time without time zone, "p_duration_minutes" integer, "p_excluded_appointment_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."waitlist_week_start"("p_selected_date" "date") RETURNS "date"
    LANGUAGE "sql" IMMUTABLE STRICT
    AS $$ select p_selected_date-extract(dow from p_selected_date)::int $$;


ALTER FUNCTION "public"."waitlist_week_start"("p_selected_date" "date") OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."admin_push_subscriptions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "admin_user_id" "uuid" NOT NULL,
    "endpoint" "text" NOT NULL,
    "p256dh" "text" NOT NULL,
    "auth_key" "text" NOT NULL,
    "user_agent" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "last_success_at" timestamp with time zone
);


ALTER TABLE "public"."admin_push_subscriptions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."admin_users" (
    "user_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."admin_users" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."appointment_message_dispatches" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "appointment_id" "uuid" NOT NULL,
    "message_type" "text" NOT NULL,
    "sent_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "sent_by" "text"
);


ALTER TABLE "public"."appointment_message_dispatches" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."appointment_push_dispatches" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "uuid" NOT NULL,
    "subscription_id" "uuid" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "attempts" integer DEFAULT 0 NOT NULL,
    "last_error" "text",
    "last_attempt_at" timestamp with time zone,
    "sent_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "appointment_push_dispatches_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'processing'::"text", 'sent'::"text", 'failed'::"text", 'invalid'::"text"])))
);


ALTER TABLE "public"."appointment_push_dispatches" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."appointment_push_events" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "appointment_id" "uuid" NOT NULL,
    "event_type" "text" NOT NULL,
    "actor_user_id" "uuid" NOT NULL,
    "client_name" "text" NOT NULL,
    "service_name" "text" NOT NULL,
    "old_date" "date",
    "old_time" time without time zone,
    "new_date" "date",
    "new_time" time without time zone,
    "source_transaction_id" bigint DEFAULT "txid_current"() NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "attempts" integer DEFAULT 0 NOT NULL,
    "last_error" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "processed_at" timestamp with time zone,
    CONSTRAINT "appointment_push_events_event_type_check" CHECK (("event_type" = ANY (ARRAY['created'::"text", 'rescheduled'::"text", 'cancelled'::"text", 'client_registered'::"text"]))),
    CONSTRAINT "appointment_push_events_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'processing'::"text", 'processed'::"text", 'processed_with_errors'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."appointment_push_events" OWNER TO "postgres";


COMMENT ON TABLE "public"."appointment_push_events" IS 'Outbox idempotente para Web Push do Admin; preenchida pelo trigger de appointments.';



CREATE TABLE IF NOT EXISTS "public"."appointment_reschedule_audit" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "appointment_id" "uuid" NOT NULL,
    "actor_user_id" "uuid",
    "action" "text" NOT NULL,
    "previous_state" "jsonb" NOT NULL,
    "new_state" "jsonb" NOT NULL,
    "reason" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "appointment_reschedule_audit_action_check" CHECK (("action" = ANY (ARRAY['rescheduled'::"text", 'reopened'::"text"])))
);


ALTER TABLE "public"."appointment_reschedule_audit" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."appointments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "client_name" "text" NOT NULL,
    "client_phone" "text" NOT NULL,
    "client_email" "text",
    "service_name" "text" NOT NULL,
    "appointment_date" "date" NOT NULL,
    "start_time" time without time zone NOT NULL,
    "duration_minutes" integer NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "confirmation_sent_at" timestamp with time zone,
    "reminder_24h_sent_at" timestamp with time zone,
    "reminder_2h_sent_at" timestamp with time zone,
    "satisfaction_sent_at" timestamp with time zone,
    "cancellation_requested_at" timestamp with time zone,
    "cancellation_confirmed_at" timestamp with time zone,
    "cancellation_reason" "text",
    "client_id" "uuid",
    "price_cents" integer,
    "client_hidden" boolean DEFAULT false NOT NULL,
    "musical_taste" "text",
    "original_price_cents" integer,
    "referral_discount_percent" smallint,
    "referral_reward_id" "uuid",
    "is_referred_first_appointment" boolean DEFAULT false NOT NULL,
    "is_paid" boolean DEFAULT false NOT NULL,
    "waitlist_release_version" bigint DEFAULT 0 NOT NULL,
    CONSTRAINT "appointments_duration_minutes_check" CHECK (("duration_minutes" > 0)),
    CONSTRAINT "appointments_referral_discount_percent_check" CHECK ((("referral_discount_percent" IS NULL) OR (("referral_discount_percent" >= 0) AND ("referral_discount_percent" <= 100)))),
    CONSTRAINT "appointments_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'confirmed'::"text", 'completed'::"text", 'cancelled'::"text", 'no-show'::"text"])))
);


ALTER TABLE "public"."appointments" OWNER TO "postgres";


COMMENT ON COLUMN "public"."appointments"."is_referred_first_appointment" IS 'Identifica somente o primeiro agendamento criado após o vínculo de indicação.';



COMMENT ON COLUMN "public"."appointments"."is_paid" IS 'Indica se este agendamento específico já foi pago. O valor não é compartilhado com outros agendamentos da mesma cliente.';



CREATE TABLE IF NOT EXISTS "public"."booking_holiday_block_exceptions" (
    "holiday_date" "date" NOT NULL,
    "start_time" time without time zone NOT NULL,
    "end_time" time without time zone NOT NULL,
    "deleted_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "deleted_by" "uuid",
    CONSTRAINT "booking_holiday_block_exceptions_check" CHECK (("end_time" > "start_time"))
);


ALTER TABLE "public"."booking_holiday_block_exceptions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."booking_holidays" (
    "holiday_date" "date" NOT NULL,
    "holiday_name" "text" NOT NULL,
    "scope" "text" NOT NULL,
    "legal_basis" "text" NOT NULL,
    CONSTRAINT "booking_holidays_scope_check" CHECK (("scope" = ANY (ARRAY['Nacional'::"text", 'Estadual - Santa Catarina'::"text", 'Municipal - São José/SC'::"text"])))
);


ALTER TABLE "public"."booking_holidays" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."business_closures" (
    "id" bigint NOT NULL,
    "start_date" "date" NOT NULL,
    "end_date" "date" NOT NULL,
    "reason" "text" DEFAULT 'Indisponível'::"text" NOT NULL,
    "closure_type" "text" DEFAULT 'day_off'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "business_closures_date_check" CHECK (("end_date" >= "start_date")),
    CONSTRAINT "business_closures_type_check" CHECK (("closure_type" = ANY (ARRAY['day_off'::"text", 'holiday'::"text", 'vacation'::"text", 'other'::"text"])))
);


ALTER TABLE "public"."business_closures" OWNER TO "postgres";


ALTER TABLE "public"."business_closures" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."business_closures_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."business_hours" (
    "id" bigint NOT NULL,
    "day_of_week" smallint NOT NULL,
    "is_open" boolean DEFAULT true NOT NULL,
    "start_time" time without time zone,
    "end_time" time without time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "morning_enabled" boolean DEFAULT true NOT NULL,
    "morning_start_time" time without time zone,
    "morning_end_time" time without time zone,
    "morning_slot_interval_minutes" integer DEFAULT 30 NOT NULL,
    "afternoon_enabled" boolean DEFAULT false NOT NULL,
    "afternoon_start_time" time without time zone,
    "afternoon_end_time" time without time zone,
    "afternoon_slot_interval_minutes" integer DEFAULT 30 NOT NULL,
    CONSTRAINT "business_hours_day_check" CHECK ((("day_of_week" >= 0) AND ("day_of_week" <= 6))),
    CONSTRAINT "business_hours_times_check" CHECK ((("is_open" = false) OR (("start_time" IS NOT NULL) AND ("end_time" IS NOT NULL) AND ("start_time" < "end_time"))))
);


ALTER TABLE "public"."business_hours" OWNER TO "postgres";


ALTER TABLE "public"."business_hours" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."business_hours_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."client_anamnesis" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "client_id" "uuid" NOT NULL,
    "birth_date" "date",
    "referral" "text",
    "pregnant" "text",
    "diabetes" "text",
    "bariatric" "text",
    "chemotherapy" "text",
    "thyroid" "text",
    "nail_biting" "text",
    "allergies" "text",
    "mycosis" "text",
    "continuous_medication" "text",
    "cleaning_products" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "profession" "text",
    "work_schedule" "text"
);


ALTER TABLE "public"."client_anamnesis" OWNER TO "postgres";


COMMENT ON COLUMN "public"."client_anamnesis"."profession" IS 'Profissão informada na ficha de anamnese da cliente.';



CREATE TABLE IF NOT EXISTS "public"."client_maintenance_reminders" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "appointment_id" "uuid" NOT NULL,
    "client_id" "uuid" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "completed_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "processed_at" timestamp with time zone,
    CONSTRAINT "client_maintenance_reminders_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'sent'::"text", 'skipped'::"text"])))
);


ALTER TABLE "public"."client_maintenance_reminders" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."client_notification_push_dispatches" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "notification_id" "uuid" NOT NULL,
    "subscription_id" "uuid" NOT NULL,
    "client_id" "uuid" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "attempts" integer DEFAULT 0 NOT NULL,
    "last_error" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "sent_at" timestamp with time zone,
    CONSTRAINT "client_notification_push_dispatches_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'processing'::"text", 'sent'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."client_notification_push_dispatches" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."client_notifications" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "client_id" "uuid" NOT NULL,
    "type" "text" NOT NULL,
    "title" "text" NOT NULL,
    "message" "text" NOT NULL,
    "data" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "entity_type" "text",
    "entity_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "read_at" timestamp with time zone,
    "dedupe_key" "text" NOT NULL
);


ALTER TABLE "public"."client_notifications" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."client_password_reset_audit" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "admin_user_id" "uuid" NOT NULL,
    "client_user_id" "uuid" NOT NULL,
    "client_profile_id" "uuid" NOT NULL,
    "outcome" "text" DEFAULT 'requested'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "client_password_reset_audit_outcome_check" CHECK (("outcome" = ANY (ARRAY['requested'::"text", 'completed'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."client_password_reset_audit" OWNER TO "postgres";


COMMENT ON TABLE "public"."client_password_reset_audit" IS 'Auditoria de redefinições de senha de clientes; nunca armazena senhas.';



CREATE TABLE IF NOT EXISTS "public"."client_profiles" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "full_name" "text" NOT NULL,
    "phone" "text" NOT NULL,
    "email" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "user_id" "uuid",
    "phone_digits" "text" NOT NULL,
    "musical_taste" "text",
    "referral_code" "text" DEFAULT "upper"("substr"("replace"(("gen_random_uuid"())::"text", '-'::"text", ''::"text"), 1, 12)) NOT NULL,
    "whatsapp_opt_in" boolean DEFAULT false NOT NULL,
    "whatsapp_opt_in_at" timestamp with time zone,
    "whatsapp_opt_in_source" "text",
    "whatsapp_opt_in_version" integer,
    "whatsapp_opt_out_at" timestamp with time zone,
    "profile_photo_path" "text",
    "admin_hidden_at" timestamp with time zone
);


ALTER TABLE "public"."client_profiles" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."client_push_reminders" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "appointment_id" "uuid" NOT NULL,
    "client_id" "uuid" NOT NULL,
    "reminder_type" "text" DEFAULT 'two_hour'::"text" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "attempts" integer DEFAULT 0 NOT NULL,
    "last_error" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "processed_at" timestamp with time zone,
    "appointment_at" timestamp with time zone,
    CONSTRAINT "client_push_reminders_reminder_type_check" CHECK (("reminder_type" = 'two_hour'::"text")),
    CONSTRAINT "client_push_reminders_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'processing'::"text", 'processed'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."client_push_reminders" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."client_push_subscriptions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "client_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "endpoint" "text" NOT NULL,
    "p256dh" "text" NOT NULL,
    "auth_key" "text" NOT NULL,
    "user_agent" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "last_success_at" timestamp with time zone
);


ALTER TABLE "public"."client_push_subscriptions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."client_referrals" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "referrer_client_id" "uuid" NOT NULL,
    "referred_client_id" "uuid" NOT NULL,
    "referral_code" "text" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "qualified_at" timestamp with time zone,
    CONSTRAINT "client_referrals_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'rewarded'::"text", 'qualified_without_reward'::"text"])))
);


ALTER TABLE "public"."client_referrals" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."schedule_blocks" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "block_date" "date" NOT NULL,
    "start_time" time without time zone NOT NULL,
    "end_time" time without time zone NOT NULL,
    "reason" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "valid_block_time" CHECK (("end_time" > "start_time"))
);


ALTER TABLE "public"."schedule_blocks" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."client_schedule_blocks" WITH ("security_invoker"='false') AS
 SELECT "id",
    "block_date",
    "start_time",
    "end_time"
   FROM "public"."schedule_blocks";


ALTER VIEW "public"."client_schedule_blocks" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."loyalty_cards" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "client_id" "uuid" NOT NULL,
    "cycle_number" integer DEFAULT 1 NOT NULL,
    "stars" integer DEFAULT 0 NOT NULL,
    "program_started_at" "date" DEFAULT '2026-10-02'::"date" NOT NULL,
    "last_eligible_completed_at" "date",
    "reward_available" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "loyalty_cards_stars_check" CHECK ((("stars" >= 0) AND ("stars" <= 10)))
);


ALTER TABLE "public"."loyalty_cards" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."nail_record_photos" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "nail_record_id" "uuid" NOT NULL,
    "photo_path" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."nail_record_photos" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."nail_records" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "client_id" "uuid" NOT NULL,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."nail_records" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."occupied_appointments" WITH ("security_barrier"='true') AS
 SELECT "id",
    "appointment_date",
    "start_time",
    "duration_minutes",
    "status"
   FROM "public"."appointments"
  WHERE ("status" <> ALL (ARRAY['cancelled'::"text", 'no-show'::"text"]));


ALTER VIEW "public"."occupied_appointments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."push_admin_config" (
    "singleton" boolean DEFAULT true NOT NULL,
    "admin_user_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "push_admin_config_singleton_check" CHECK ("singleton")
);


ALTER TABLE "public"."push_admin_config" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."referral_rewards" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "client_id" "uuid" NOT NULL,
    "referral_id" "uuid" NOT NULL,
    "status" "text" DEFAULT 'available'::"text" NOT NULL,
    "discount_percent" smallint DEFAULT 30 NOT NULL,
    "earned_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "reserved_at" timestamp with time zone,
    "used_at" timestamp with time zone,
    CONSTRAINT "referral_rewards_discount_percent_check" CHECK ((("discount_percent" >= 1) AND ("discount_percent" <= 100))),
    CONSTRAINT "referral_rewards_status_check" CHECK (("status" = ANY (ARRAY['available'::"text", 'reserved'::"text", 'used'::"text"])))
);


ALTER TABLE "public"."referral_rewards" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."schedule_time_overrides" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "override_date" "date" NOT NULL,
    "start_time" time without time zone NOT NULL,
    "is_available" boolean NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."schedule_time_overrides" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."services" (
    "id" bigint NOT NULL,
    "name" "text" NOT NULL,
    "description" "text" DEFAULT ''::"text" NOT NULL,
    "duration_minutes" integer NOT NULL,
    "price_cents" integer NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "display_order" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "services_duration_positive" CHECK (("duration_minutes" > 0)),
    CONSTRAINT "services_name_not_empty" CHECK (("length"(TRIM(BOTH FROM "name")) >= 2)),
    CONSTRAINT "services_price_non_negative" CHECK (("price_cents" >= 0))
);


ALTER TABLE "public"."services" OWNER TO "postgres";


ALTER TABLE "public"."services" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."services_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."waiting_list" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "client_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "preferred_date" "date",
    "preferred_time" time without time zone,
    "preferred_dates" "date"[],
    "preferred_times" time without time zone[]
);


ALTER TABLE "public"."waiting_list" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."waitlist_opportunities" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "source_appointment_id" "uuid" NOT NULL,
    "service_id" bigint NOT NULL,
    "service_name_snapshot" "text" NOT NULL,
    "appointment_date" "date" NOT NULL,
    "start_time" time without time zone NOT NULL,
    "duration_minutes" integer NOT NULL,
    "status" "text" DEFAULT 'open'::"text" NOT NULL,
    "expires_at" timestamp with time zone,
    "claimed_by_client_id" "uuid",
    "claimed_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "release_event_version" bigint DEFAULT 0 NOT NULL,
    "claimed_appointment_id" "uuid",
    CONSTRAINT "waitlist_opportunities_duration_minutes_check" CHECK (("duration_minutes" > 0)),
    CONSTRAINT "waitlist_opportunities_status_check" CHECK (("status" = ANY (ARRAY['open'::"text", 'claimed'::"text", 'expired'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."waitlist_opportunities" OWNER TO "postgres";


COMMENT ON COLUMN "public"."waitlist_opportunities"."status" IS 'open enquanto o slot está livre; cancelled quando uma nova ocupação o invalida.';



CREATE TABLE IF NOT EXISTS "public"."waitlist_push_dispatches" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "opportunity_id" "uuid" NOT NULL,
    "client_id" "uuid" NOT NULL,
    "subscription_id" "uuid" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "sent_at" timestamp with time zone,
    "opened_at" timestamp with time zone,
    "last_error" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "waitlist_push_dispatches_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'processing'::"text", 'sent'::"text", 'failed'::"text", 'opened'::"text", 'expired'::"text", 'dismissed'::"text"])))
);


ALTER TABLE "public"."waitlist_push_dispatches" OWNER TO "postgres";


ALTER TABLE ONLY "public"."admin_push_subscriptions"
    ADD CONSTRAINT "admin_push_subscriptions_endpoint_key" UNIQUE ("endpoint");



ALTER TABLE ONLY "public"."admin_push_subscriptions"
    ADD CONSTRAINT "admin_push_subscriptions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."admin_users"
    ADD CONSTRAINT "admin_users_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."appointment_message_dispatches"
    ADD CONSTRAINT "appointment_message_dispatches_appointment_id_message_type_key" UNIQUE ("appointment_id", "message_type");



ALTER TABLE ONLY "public"."appointment_message_dispatches"
    ADD CONSTRAINT "appointment_message_dispatches_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."appointment_push_dispatches"
    ADD CONSTRAINT "appointment_push_dispatches_event_id_subscription_id_key" UNIQUE ("event_id", "subscription_id");



ALTER TABLE ONLY "public"."appointment_push_dispatches"
    ADD CONSTRAINT "appointment_push_dispatches_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."appointment_push_events"
    ADD CONSTRAINT "appointment_push_events_appointment_id_event_type_source_tr_key" UNIQUE ("appointment_id", "event_type", "source_transaction_id");



ALTER TABLE ONLY "public"."appointment_push_events"
    ADD CONSTRAINT "appointment_push_events_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."appointment_reschedule_audit"
    ADD CONSTRAINT "appointment_reschedule_audit_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."appointments"
    ADD CONSTRAINT "appointments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."booking_holiday_block_exceptions"
    ADD CONSTRAINT "booking_holiday_block_exceptions_pkey" PRIMARY KEY ("holiday_date", "start_time", "end_time");



ALTER TABLE ONLY "public"."booking_holidays"
    ADD CONSTRAINT "booking_holidays_pkey" PRIMARY KEY ("holiday_date");



ALTER TABLE ONLY "public"."business_closures"
    ADD CONSTRAINT "business_closures_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."business_hours"
    ADD CONSTRAINT "business_hours_day_of_week_key" UNIQUE ("day_of_week");



ALTER TABLE ONLY "public"."business_hours"
    ADD CONSTRAINT "business_hours_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."client_anamnesis"
    ADD CONSTRAINT "client_anamnesis_client_id_key" UNIQUE ("client_id");



ALTER TABLE ONLY "public"."client_anamnesis"
    ADD CONSTRAINT "client_anamnesis_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."client_maintenance_reminders"
    ADD CONSTRAINT "client_maintenance_reminders_appointment_id_key" UNIQUE ("appointment_id");



ALTER TABLE ONLY "public"."client_maintenance_reminders"
    ADD CONSTRAINT "client_maintenance_reminders_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."client_notification_push_dispatches"
    ADD CONSTRAINT "client_notification_push_disp_notification_id_subscription__key" UNIQUE ("notification_id", "subscription_id");



ALTER TABLE ONLY "public"."client_notification_push_dispatches"
    ADD CONSTRAINT "client_notification_push_dispatches_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."client_notifications"
    ADD CONSTRAINT "client_notifications_dedupe_key_key" UNIQUE ("dedupe_key");



ALTER TABLE ONLY "public"."client_notifications"
    ADD CONSTRAINT "client_notifications_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."client_password_reset_audit"
    ADD CONSTRAINT "client_password_reset_audit_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."client_profiles"
    ADD CONSTRAINT "client_profiles_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."client_push_reminders"
    ADD CONSTRAINT "client_push_reminders_occurrence_key" UNIQUE ("appointment_id", "reminder_type", "appointment_at");



ALTER TABLE ONLY "public"."client_push_reminders"
    ADD CONSTRAINT "client_push_reminders_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."client_push_subscriptions"
    ADD CONSTRAINT "client_push_subscriptions_endpoint_key" UNIQUE ("endpoint");



ALTER TABLE ONLY "public"."client_push_subscriptions"
    ADD CONSTRAINT "client_push_subscriptions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."client_referrals"
    ADD CONSTRAINT "client_referrals_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."client_referrals"
    ADD CONSTRAINT "client_referrals_referred_client_id_key" UNIQUE ("referred_client_id");



ALTER TABLE ONLY "public"."loyalty_cards"
    ADD CONSTRAINT "loyalty_cards_client_id_key" UNIQUE ("client_id");



ALTER TABLE ONLY "public"."loyalty_cards"
    ADD CONSTRAINT "loyalty_cards_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."nail_record_photos"
    ADD CONSTRAINT "nail_record_photos_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."nail_records"
    ADD CONSTRAINT "nail_records_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."push_admin_config"
    ADD CONSTRAINT "push_admin_config_admin_user_id_key" UNIQUE ("admin_user_id");



ALTER TABLE ONLY "public"."push_admin_config"
    ADD CONSTRAINT "push_admin_config_pkey" PRIMARY KEY ("singleton");



ALTER TABLE ONLY "public"."referral_rewards"
    ADD CONSTRAINT "referral_rewards_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."referral_rewards"
    ADD CONSTRAINT "referral_rewards_referral_id_key" UNIQUE ("referral_id");



ALTER TABLE ONLY "public"."schedule_blocks"
    ADD CONSTRAINT "schedule_blocks_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."schedule_time_overrides"
    ADD CONSTRAINT "schedule_time_overrides_date_time_unique" UNIQUE ("override_date", "start_time");



ALTER TABLE ONLY "public"."schedule_time_overrides"
    ADD CONSTRAINT "schedule_time_overrides_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."services"
    ADD CONSTRAINT "services_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."waiting_list"
    ADD CONSTRAINT "waiting_list_client_id_key" UNIQUE ("client_id");



ALTER TABLE ONLY "public"."waiting_list"
    ADD CONSTRAINT "waiting_list_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."waiting_list_requests"
    ADD CONSTRAINT "waiting_list_requests_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."waitlist_opportunities"
    ADD CONSTRAINT "waitlist_opportunities_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."waitlist_push_dispatches"
    ADD CONSTRAINT "waitlist_push_dispatches_opportunity_id_client_id_subscript_key" UNIQUE ("opportunity_id", "client_id", "subscription_id");



ALTER TABLE ONLY "public"."waitlist_push_dispatches"
    ADD CONSTRAINT "waitlist_push_dispatches_pkey" PRIMARY KEY ("id");



CREATE INDEX "appointment_push_dispatches_pending_idx" ON "public"."appointment_push_dispatches" USING "btree" ("status", "created_at");



CREATE UNIQUE INDEX "appointment_push_events_client_registered_uidx" ON "public"."appointment_push_events" USING "btree" ("appointment_id") WHERE ("event_type" = 'client_registered'::"text");



CREATE INDEX "appointment_push_events_status_created_idx" ON "public"."appointment_push_events" USING "btree" ("status", "created_at");



CREATE INDEX "appointment_reschedule_audit_appointment_created_idx" ON "public"."appointment_reschedule_audit" USING "btree" ("appointment_id", "created_at");



CREATE UNIQUE INDEX "appointments_active_client_slot_unique" ON "public"."appointments" USING "btree" ("client_id", "appointment_date", "start_time") WHERE ("status" = ANY (ARRAY['pending'::"text", 'confirmed'::"text"]));



CREATE INDEX "appointments_client_id_index" ON "public"."appointments" USING "btree" ("client_id");



CREATE INDEX "appointments_confirmation_sent_idx" ON "public"."appointments" USING "btree" ("confirmation_sent_at") WHERE ("confirmation_sent_at" IS NOT NULL);



CREATE INDEX "appointments_date_index" ON "public"."appointments" USING "btree" ("appointment_date");



CREATE INDEX "appointments_date_time_index" ON "public"."appointments" USING "btree" ("appointment_date", "start_time");



CREATE INDEX "appointments_referral_reward_idx" ON "public"."appointments" USING "btree" ("referral_reward_id");



CREATE INDEX "appointments_referred_first_idx" ON "public"."appointments" USING "btree" ("client_id", "created_at") WHERE ("is_referred_first_appointment" = true);



CREATE INDEX "business_closures_dates_idx" ON "public"."business_closures" USING "btree" ("start_date", "end_date");



CREATE INDEX "client_notification_push_dispatches_pending_idx" ON "public"."client_notification_push_dispatches" USING "btree" ("status", "created_at");



CREATE INDEX "client_notifications_client_created_idx" ON "public"."client_notifications" USING "btree" ("client_id", "created_at" DESC);



CREATE INDEX "client_notifications_unread_idx" ON "public"."client_notifications" USING "btree" ("client_id", "read_at") WHERE ("read_at" IS NULL);



CREATE UNIQUE INDEX "client_profiles_phone_digits_unique" ON "public"."client_profiles" USING "btree" ("phone_digits");



CREATE UNIQUE INDEX "client_profiles_referral_code_uidx" ON "public"."client_profiles" USING "btree" ("referral_code");



CREATE UNIQUE INDEX "client_profiles_user_id_unique" ON "public"."client_profiles" USING "btree" ("user_id") WHERE ("user_id" IS NOT NULL);



CREATE INDEX "client_push_reminders_status_idx" ON "public"."client_push_reminders" USING "btree" ("status", "created_at");



CREATE INDEX "client_push_subscriptions_client_idx" ON "public"."client_push_subscriptions" USING "btree" ("client_id");



CREATE INDEX "client_referrals_referrer_idx" ON "public"."client_referrals" USING "btree" ("referrer_client_id", "created_at" DESC);



CREATE INDEX "idx_appointment_message_dispatches_appointment" ON "public"."appointment_message_dispatches" USING "btree" ("appointment_id");



CREATE INDEX "idx_client_anamnesis_client_id" ON "public"."client_anamnesis" USING "btree" ("client_id");



CREATE INDEX "idx_nail_record_photos_record_id" ON "public"."nail_record_photos" USING "btree" ("nail_record_id");



CREATE INDEX "idx_nail_records_client_id" ON "public"."nail_records" USING "btree" ("client_id");



CREATE INDEX "idx_nail_records_created_at" ON "public"."nail_records" USING "btree" ("created_at" DESC);



CREATE INDEX "referral_rewards_client_status_earned_idx" ON "public"."referral_rewards" USING "btree" ("client_id", "status", "earned_at", "id");



CREATE UNIQUE INDEX "referral_rewards_one_per_referral_uidx" ON "public"."referral_rewards" USING "btree" ("referral_id");



CREATE INDEX "schedule_time_overrides_date_idx" ON "public"."schedule_time_overrides" USING "btree" ("override_date");



CREATE UNIQUE INDEX "services_name_unique" ON "public"."services" USING "btree" ("lower"(TRIM(BOTH FROM "name")));



CREATE INDEX "waiting_list_created_at_idx" ON "public"."waiting_list" USING "btree" ("created_at", "id");



CREATE UNIQUE INDEX "waiting_list_requests_active_unique" ON "public"."waiting_list_requests" USING "btree" ("client_id", "service_id", "week_start") WHERE ("status" = 'active'::"text");



CREATE INDEX "waiting_list_requests_client_idx" ON "public"."waiting_list_requests" USING "btree" ("client_id", "status", "week_start");



CREATE INDEX "waiting_list_requests_eligibility_idx" ON "public"."waiting_list_requests" USING "btree" ("status", "week_start", "week_end", "service_id");



CREATE INDEX "waitlist_opportunities_claimed_appointment_idx" ON "public"."waitlist_opportunities" USING "btree" ("claimed_appointment_id");



CREATE INDEX "waitlist_opportunities_dispatch_idx" ON "public"."waitlist_opportunities" USING "btree" ("status", "expires_at", "appointment_date", "start_time");



CREATE INDEX "waitlist_opportunities_open_idx" ON "public"."waitlist_opportunities" USING "btree" ("status", "appointment_date", "start_time");



CREATE UNIQUE INDEX "waitlist_opportunities_release_event_unique" ON "public"."waitlist_opportunities" USING "btree" ("source_appointment_id", "release_event_version");



CREATE INDEX "waitlist_opportunities_slot_idx" ON "public"."waitlist_opportunities" USING "btree" ("appointment_date", "start_time", "status");



CREATE INDEX "waitlist_opportunities_source_idx" ON "public"."waitlist_opportunities" USING "btree" ("source_appointment_id", "created_at" DESC);



CREATE INDEX "waitlist_push_dispatches_client_idx" ON "public"."waitlist_push_dispatches" USING "btree" ("client_id", "created_at" DESC);



CREATE INDEX "waitlist_push_dispatches_status_idx" ON "public"."waitlist_push_dispatches" USING "btree" ("status", "created_at");



CREATE OR REPLACE TRIGGER "admin-web-push" AFTER INSERT ON "public"."appointment_push_events" FOR EACH ROW EXECUTE FUNCTION "supabase_functions"."http_request"('http://127.0.0.1/disabled', 'POST', '{""Content-type"":""application/json"",""x-push-webhook-secret"":""disabled""}', '{}', '5000');



CREATE OR REPLACE TRIGGER "appointments_00_reschedule_status_integrity" BEFORE INSERT OR UPDATE OF "appointment_date", "start_time", "status" ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."guard_appointment_reschedule_status"();



CREATE OR REPLACE TRIGGER "appointments_apply_referral_discount" BEFORE INSERT OR UPDATE OF "status", "client_id" ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."apply_referral_discount_before_appointment"();



CREATE OR REPLACE TRIGGER "appointments_audit_reschedule" AFTER UPDATE OF "appointment_date", "start_time", "status" ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."audit_appointment_reschedule"();



CREATE OR REPLACE TRIGGER "appointments_bump_waitlist_release_version" BEFORE UPDATE OF "status", "appointment_date", "start_time" ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."bump_waitlist_release_version"();



CREATE OR REPLACE TRIGGER "appointments_capture_client_maintenance_completion" AFTER UPDATE OF "status" ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."capture_client_maintenance_completion"();



CREATE OR REPLACE TRIGGER "appointments_capture_client_notification" AFTER INSERT OR UPDATE OF "status", "appointment_date", "start_time", "confirmation_sent_at" ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."capture_client_appointment_notification"();



CREATE OR REPLACE TRIGGER "appointments_capture_client_push_event" AFTER INSERT OR UPDATE ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."capture_client_appointment_push_event"();



CREATE OR REPLACE TRIGGER "appointments_capture_waitlist_release" AFTER INSERT OR UPDATE OF "status", "appointment_date", "start_time" ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."capture_waitlist_released_slot"();



CREATE OR REPLACE TRIGGER "appointments_finalize_referral_reward" AFTER INSERT OR UPDATE OF "status" ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."finalize_referral_reward_after_appointment"();



CREATE OR REPLACE TRIGGER "appointments_manage_referral_reward" BEFORE DELETE OR UPDATE OF "status" ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."manage_referral_reward_on_appointment_change"();



CREATE OR REPLACE TRIGGER "appointments_mark_referred_first" BEFORE INSERT ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."mark_referred_first_appointment_before_insert"();



CREATE OR REPLACE TRIGGER "appointments_reject_public_sunday" BEFORE INSERT OR UPDATE OF "appointment_date", "start_time" ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."reject_public_sunday_appointments"();



CREATE OR REPLACE TRIGGER "appointments_validate_client_anchor_boundaries" BEFORE INSERT OR UPDATE OF "appointment_date", "start_time", "duration_minutes", "service_name" ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."validate_client_anchor_boundaries"();



CREATE OR REPLACE TRIGGER "client_notifications_queue_push" AFTER INSERT ON "public"."client_notifications" FOR EACH ROW EXECUTE FUNCTION "public"."queue_client_notification_push"();



CREATE OR REPLACE TRIGGER "client_profiles_capture_new_client_push_event" AFTER INSERT OR UPDATE OF "user_id" ON "public"."client_profiles" FOR EACH ROW EXECUTE FUNCTION "public"."capture_new_client_push_event"();



CREATE OR REPLACE TRIGGER "client_referrals_capture_notification" AFTER INSERT ON "public"."client_referrals" FOR EACH ROW EXECUTE FUNCTION "public"."capture_client_referral_notification"();



CREATE OR REPLACE TRIGGER "schedule_blocks_record_holiday_exception" AFTER DELETE ON "public"."schedule_blocks" FOR EACH ROW EXECUTE FUNCTION "public"."record_deleted_booking_holiday_block"();



CREATE OR REPLACE TRIGGER "set_business_closures_updated_at" BEFORE UPDATE ON "public"."business_closures" FOR EACH ROW EXECUTE FUNCTION "public"."set_settings_updated_at"();



CREATE OR REPLACE TRIGGER "set_business_hours_updated_at" BEFORE UPDATE ON "public"."business_hours" FOR EACH ROW EXECUTE FUNCTION "public"."set_settings_updated_at"();



CREATE OR REPLACE TRIGGER "set_services_updated_at" BEFORE UPDATE ON "public"."services" FOR EACH ROW EXECUTE FUNCTION "public"."set_settings_updated_at"();



CREATE OR REPLACE TRIGGER "trg_prevent_past_appointments" BEFORE INSERT OR UPDATE OF "appointment_date", "start_time" ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."prevent_past_appointments"();



CREATE OR REPLACE TRIGGER "waitlist_opportunities_capture_client_notification" AFTER INSERT ON "public"."waitlist_opportunities" FOR EACH ROW EXECUTE FUNCTION "public"."capture_waitlist_client_notification"();



ALTER TABLE ONLY "public"."admin_push_subscriptions"
    ADD CONSTRAINT "admin_push_subscriptions_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."admin_users"
    ADD CONSTRAINT "admin_users_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."appointment_message_dispatches"
    ADD CONSTRAINT "appointment_message_dispatches_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "public"."appointments"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."appointment_push_dispatches"
    ADD CONSTRAINT "appointment_push_dispatches_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."appointment_push_events"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."appointment_push_dispatches"
    ADD CONSTRAINT "appointment_push_dispatches_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "public"."admin_push_subscriptions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."appointments"
    ADD CONSTRAINT "appointments_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."client_profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."appointments"
    ADD CONSTRAINT "appointments_referral_reward_fk" FOREIGN KEY ("referral_reward_id") REFERENCES "public"."referral_rewards"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."booking_holiday_block_exceptions"
    ADD CONSTRAINT "booking_holiday_block_exceptions_holiday_date_fkey" FOREIGN KEY ("holiday_date") REFERENCES "public"."booking_holidays"("holiday_date");



ALTER TABLE ONLY "public"."client_anamnesis"
    ADD CONSTRAINT "client_anamnesis_client_fk" FOREIGN KEY ("client_id") REFERENCES "public"."client_profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."client_maintenance_reminders"
    ADD CONSTRAINT "client_maintenance_reminders_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "public"."appointments"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."client_maintenance_reminders"
    ADD CONSTRAINT "client_maintenance_reminders_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."client_profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."client_notification_push_dispatches"
    ADD CONSTRAINT "client_notification_push_dispatches_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."client_profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."client_notification_push_dispatches"
    ADD CONSTRAINT "client_notification_push_dispatches_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "public"."client_notifications"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."client_notification_push_dispatches"
    ADD CONSTRAINT "client_notification_push_dispatches_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "public"."client_push_subscriptions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."client_notifications"
    ADD CONSTRAINT "client_notifications_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."client_profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."client_password_reset_audit"
    ADD CONSTRAINT "client_password_reset_audit_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."client_password_reset_audit"
    ADD CONSTRAINT "client_password_reset_audit_client_profile_id_fkey" FOREIGN KEY ("client_profile_id") REFERENCES "public"."client_profiles"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."client_password_reset_audit"
    ADD CONSTRAINT "client_password_reset_audit_client_user_id_fkey" FOREIGN KEY ("client_user_id") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."client_profiles"
    ADD CONSTRAINT "client_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."client_push_reminders"
    ADD CONSTRAINT "client_push_reminders_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "public"."appointments"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."client_push_reminders"
    ADD CONSTRAINT "client_push_reminders_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."client_profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."client_push_subscriptions"
    ADD CONSTRAINT "client_push_subscriptions_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."client_profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."client_push_subscriptions"
    ADD CONSTRAINT "client_push_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."client_referrals"
    ADD CONSTRAINT "client_referrals_referred_client_id_fkey" FOREIGN KEY ("referred_client_id") REFERENCES "public"."client_profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."client_referrals"
    ADD CONSTRAINT "client_referrals_referrer_client_id_fkey" FOREIGN KEY ("referrer_client_id") REFERENCES "public"."client_profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."loyalty_cards"
    ADD CONSTRAINT "loyalty_cards_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."client_profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."nail_record_photos"
    ADD CONSTRAINT "nail_record_photos_nail_record_id_fkey" FOREIGN KEY ("nail_record_id") REFERENCES "public"."nail_records"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."nail_records"
    ADD CONSTRAINT "nail_records_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."client_profiles"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."push_admin_config"
    ADD CONSTRAINT "push_admin_config_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."referral_rewards"
    ADD CONSTRAINT "referral_rewards_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."client_profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."referral_rewards"
    ADD CONSTRAINT "referral_rewards_referral_id_fkey" FOREIGN KEY ("referral_id") REFERENCES "public"."client_referrals"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."waiting_list"
    ADD CONSTRAINT "waiting_list_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."client_profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."waiting_list_requests"
    ADD CONSTRAINT "waiting_list_requests_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."client_profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."waiting_list_requests"
    ADD CONSTRAINT "waiting_list_requests_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."waitlist_opportunities"
    ADD CONSTRAINT "waitlist_opportunities_claimed_appointment_id_fkey" FOREIGN KEY ("claimed_appointment_id") REFERENCES "public"."appointments"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."waitlist_opportunities"
    ADD CONSTRAINT "waitlist_opportunities_claimed_by_client_id_fkey" FOREIGN KEY ("claimed_by_client_id") REFERENCES "public"."client_profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."waitlist_opportunities"
    ADD CONSTRAINT "waitlist_opportunities_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."waitlist_opportunities"
    ADD CONSTRAINT "waitlist_opportunities_source_appointment_id_fkey" FOREIGN KEY ("source_appointment_id") REFERENCES "public"."appointments"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."waitlist_push_dispatches"
    ADD CONSTRAINT "waitlist_push_dispatches_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."client_profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."waitlist_push_dispatches"
    ADD CONSTRAINT "waitlist_push_dispatches_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "public"."waitlist_opportunities"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."waitlist_push_dispatches"
    ADD CONSTRAINT "waitlist_push_dispatches_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "public"."client_push_subscriptions"("id") ON DELETE CASCADE;



CREATE POLICY "ADM gerencia bloqueios" ON "public"."schedule_blocks" TO "authenticated" USING (( SELECT "public"."is_mirian_admin"() AS "is_mirian_admin")) WITH CHECK (( SELECT "public"."is_mirian_admin"() AS "is_mirian_admin"));



CREATE POLICY "ADM gerencia fotos das unhas" ON "public"."nail_record_photos" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());



CREATE POLICY "ADM gerencia horários excepcionais" ON "public"."schedule_time_overrides" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());



CREATE POLICY "ADM gerencia perfis de clientes" ON "public"."client_profiles" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());



CREATE POLICY "ADM gerencia registros das unhas" ON "public"."nail_records" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());



CREATE POLICY "ADM gerencia serviços" ON "public"."services" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());



CREATE POLICY "Admin pode atualizar envios de mensagens" ON "public"."appointment_message_dispatches" FOR UPDATE TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());



CREATE POLICY "Admin pode excluir registros de mensagens" ON "public"."appointment_message_dispatches" FOR DELETE TO "authenticated" USING ("public"."is_admin"());



CREATE POLICY "Admin pode registrar envios de mensagens" ON "public"."appointment_message_dispatches" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_admin"());



CREATE POLICY "Admin pode visualizar envios de mensagens" ON "public"."appointment_message_dispatches" FOR SELECT TO "authenticated" USING ("public"."is_admin"());



CREATE POLICY "Administrador pode consultar próprio cadastro" ON "public"."admin_users" FOR SELECT TO "authenticated" USING (("user_id" = "auth"."uid"()));



CREATE POLICY "Administradora gerencia fichas de anamnese" ON "public"."client_anamnesis" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());



CREATE POLICY "Administradora gerencia todos os agendamentos" ON "public"."appointments" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());



CREATE POLICY "Cliente visualiza os próprios agendamentos" ON "public"."appointments" FOR SELECT TO "authenticated" USING (("client_id" = "auth"."uid"()));



CREATE POLICY "Horarios excepcionais sao visiveis publicamente" ON "public"."schedule_time_overrides" FOR SELECT TO "authenticated", "anon" USING (true);



CREATE POLICY "Public can read active services" ON "public"."services" FOR SELECT TO "authenticated", "anon" USING ((("is_active" = true) OR ("auth"."role"() = 'authenticated'::"text")));



CREATE POLICY "Public can read business closures" ON "public"."business_closures" FOR SELECT TO "authenticated", "anon" USING (true);



CREATE POLICY "Public can read business hours" ON "public"."business_hours" FOR SELECT TO "authenticated", "anon" USING (true);



CREATE POLICY "Publico pode consultar bloqueios" ON "public"."schedule_blocks" FOR SELECT TO "authenticated", "anon" USING (true);



CREATE POLICY "Somente ADM gerencia fechamentos" ON "public"."business_closures" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());



CREATE POLICY "Somente ADM gerencia horários" ON "public"."business_hours" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());



ALTER TABLE "public"."admin_push_subscriptions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."admin_users" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."appointment_message_dispatches" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."appointment_push_dispatches" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."appointment_push_events" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."appointment_reschedule_audit" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."appointments" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."booking_holiday_block_exceptions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."booking_holidays" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."business_closures" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."business_hours" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."client_anamnesis" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."client_maintenance_reminders" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."client_notification_push_dispatches" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."client_notifications" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "client_notifications_select_own" ON "public"."client_notifications" FOR SELECT TO "authenticated" USING (("client_id" = ( SELECT "client_profiles"."id"
   FROM "public"."client_profiles"
  WHERE ("client_profiles"."user_id" = "auth"."uid"())
 LIMIT 1)));



ALTER TABLE "public"."client_password_reset_audit" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."client_profiles" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."client_push_reminders" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."client_push_subscriptions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."client_referrals" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."loyalty_cards" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "mirian_admin_delete_appointments" ON "public"."appointments" FOR DELETE TO "authenticated" USING ("public"."is_mirian_admin"());



CREATE POLICY "mirian_admin_insert_appointments" ON "public"."appointments" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_mirian_admin"());



CREATE POLICY "mirian_admin_select_appointments" ON "public"."appointments" FOR SELECT TO "authenticated" USING ("public"."is_mirian_admin"());



CREATE POLICY "mirian_admin_update_appointments" ON "public"."appointments" FOR UPDATE TO "authenticated" USING ("public"."is_mirian_admin"()) WITH CHECK ("public"."is_mirian_admin"());



ALTER TABLE "public"."nail_record_photos" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."nail_records" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."push_admin_config" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."referral_rewards" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."schedule_blocks" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."schedule_time_overrides" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."services" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."waiting_list" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "waiting_list_admin_delete" ON "public"."waiting_list" FOR DELETE TO "authenticated" USING (( SELECT "public"."is_admin"() AS "is_admin"));



CREATE POLICY "waiting_list_admin_insert" ON "public"."waiting_list" FOR INSERT TO "authenticated" WITH CHECK (( SELECT "public"."is_admin"() AS "is_admin"));



CREATE POLICY "waiting_list_admin_select" ON "public"."waiting_list" FOR SELECT TO "authenticated" USING (( SELECT "public"."is_admin"() AS "is_admin"));



ALTER TABLE "public"."waiting_list_requests" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "waiting_list_requests_admin_insert" ON "public"."waiting_list_requests" FOR INSERT TO "authenticated" WITH CHECK (( SELECT "public"."is_admin"() AS "is_admin"));



CREATE POLICY "waiting_list_requests_admin_select" ON "public"."waiting_list_requests" FOR SELECT TO "authenticated" USING (( SELECT "public"."is_admin"() AS "is_admin"));



CREATE POLICY "waiting_list_requests_admin_update" ON "public"."waiting_list_requests" FOR UPDATE TO "authenticated" USING (( SELECT "public"."is_admin"() AS "is_admin")) WITH CHECK (( SELECT "public"."is_admin"() AS "is_admin"));



ALTER TABLE "public"."waitlist_opportunities" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "waitlist_opportunities_admin_select" ON "public"."waitlist_opportunities" FOR SELECT TO "authenticated" USING (( SELECT "public"."is_admin"() AS "is_admin"));



ALTER TABLE "public"."waitlist_push_dispatches" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "waitlist_push_dispatches_admin_select" ON "public"."waitlist_push_dispatches" FOR SELECT TO "authenticated" USING (( SELECT "public"."is_admin"() AS "is_admin"));



GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



REVOKE ALL ON FUNCTION "public"."activate_referral_from_first_appointment"("p_referred_client_id" "uuid", "p_first_appointment_created_at" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."activate_referral_from_first_appointment"("p_referred_client_id" "uuid", "p_first_appointment_created_at" timestamp with time zone) TO "service_role";



GRANT ALL ON TABLE "public"."waiting_list_requests" TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_cancel_waitlist_request"("p_request_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_cancel_waitlist_request"("p_request_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_cancel_waitlist_request"("p_request_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_create_client_appointment"("p_client_profile_id" "uuid", "p_client_name" "text", "p_client_phone" "text", "p_client_email" "text", "p_service_name" "text", "p_appointment_date" "date", "p_start_time" time without time zone, "p_duration_minutes" integer, "p_price_cents" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_create_client_appointment"("p_client_profile_id" "uuid", "p_client_name" "text", "p_client_phone" "text", "p_client_email" "text", "p_service_name" "text", "p_appointment_date" "date", "p_start_time" time without time zone, "p_duration_minutes" integer, "p_price_cents" integer) TO "anon";
GRANT ALL ON FUNCTION "public"."admin_create_client_appointment"("p_client_profile_id" "uuid", "p_client_name" "text", "p_client_phone" "text", "p_client_email" "text", "p_service_name" "text", "p_appointment_date" "date", "p_start_time" time without time zone, "p_duration_minutes" integer, "p_price_cents" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_create_client_appointment"("p_client_profile_id" "uuid", "p_client_name" "text", "p_client_phone" "text", "p_client_email" "text", "p_service_name" "text", "p_appointment_date" "date", "p_start_time" time without time zone, "p_duration_minutes" integer, "p_price_cents" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_create_waitlist_request"("p_client_id" "uuid", "p_service_id" bigint, "p_selected_date" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_create_waitlist_request"("p_client_id" "uuid", "p_service_id" bigint, "p_selected_date" "date") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_create_waitlist_request"("p_client_id" "uuid", "p_service_id" bigint, "p_selected_date" "date") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_delete_appointment"("p_appointment_id" "uuid", "p_expected_status" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_delete_appointment"("p_appointment_id" "uuid", "p_expected_status" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_delete_appointment"("p_appointment_id" "uuid", "p_expected_status" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_list_waitlist_requests"("p_include_history" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_list_waitlist_requests"("p_include_history" boolean) TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_list_waitlist_requests"("p_include_history" boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_restore_cancelled_appointment_as_completed"("p_appointment_id" "uuid", "p_now" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_restore_cancelled_appointment_as_completed"("p_appointment_id" "uuid", "p_now" timestamp with time zone) TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_restore_cancelled_appointment_as_completed"("p_appointment_id" "uuid", "p_now" timestamp with time zone) TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_swap_appointments"("p_first_appointment_id" "uuid", "p_second_appointment_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_swap_appointments"("p_first_appointment_id" "uuid", "p_second_appointment_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_swap_appointments"("p_first_appointment_id" "uuid", "p_second_appointment_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."apply_referral_discount_before_appointment"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."apply_referral_discount_before_appointment"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."audit_appointment_reschedule"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."audit_appointment_reschedule"() TO "service_role";



GRANT ALL ON FUNCTION "public"."bump_waitlist_release_version"() TO "anon";
GRANT ALL ON FUNCTION "public"."bump_waitlist_release_version"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."bump_waitlist_release_version"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."can_manage_client_profile_photo"("p_profile_id" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."can_manage_client_profile_photo"("p_profile_id" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."cancel_my_appointment"("p_appointment_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cancel_my_appointment"("p_appointment_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."cancel_my_appointment"("p_appointment_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."cancel_my_appointment"("p_appointment_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."cancel_my_waitlist_request"("p_request_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cancel_my_waitlist_request"("p_request_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."cancel_my_waitlist_request"("p_request_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."cancel_own_appointment"("appointment_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cancel_own_appointment"("appointment_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."cancel_own_appointment"("appointment_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."cancel_own_appointment"("appointment_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."capture_client_appointment_notification"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."capture_client_appointment_notification"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."capture_client_appointment_push_event"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."capture_client_appointment_push_event"() TO "service_role";



GRANT ALL ON FUNCTION "public"."capture_client_maintenance_completion"() TO "anon";
GRANT ALL ON FUNCTION "public"."capture_client_maintenance_completion"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."capture_client_maintenance_completion"() TO "service_role";



GRANT ALL ON FUNCTION "public"."capture_client_referral_notification"() TO "anon";
GRANT ALL ON FUNCTION "public"."capture_client_referral_notification"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."capture_client_referral_notification"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."capture_new_client_push_event"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."capture_new_client_push_event"() TO "service_role";



GRANT ALL ON FUNCTION "public"."capture_waitlist_client_notification"() TO "anon";
GRANT ALL ON FUNCTION "public"."capture_waitlist_client_notification"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."capture_waitlist_client_notification"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."capture_waitlist_released_slot"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."capture_waitlist_released_slot"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."claim_client_profile"("p_full_name" "text", "p_phone" "text", "p_email" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."claim_client_profile"("p_full_name" "text", "p_phone" "text", "p_email" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."claim_client_profile"("p_full_name" "text", "p_phone" "text", "p_email" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."claim_client_profile"("p_full_name" "text", "p_phone" "text", "p_email" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."claim_waitlist_opportunity"("p_opportunity_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."claim_waitlist_opportunity"("p_opportunity_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."claim_waitlist_opportunity"("p_opportunity_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."client_booking_base_start_minutes"("p_date" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."client_booking_base_start_minutes"("p_date" "date") TO "anon";
GRANT ALL ON FUNCTION "public"."client_booking_base_start_minutes"("p_date" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."client_booking_base_start_minutes"("p_date" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."client_booking_start_allowed"("p_date" "date", "p_start_time" time without time zone, "p_service_name" "text", "p_service_duration" integer, "p_excluded_appointment_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."client_booking_start_allowed"("p_date" "date", "p_start_time" time without time zone, "p_service_name" "text", "p_service_duration" integer, "p_excluded_appointment_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."client_booking_start_allowed"("p_date" "date", "p_start_time" time without time zone, "p_service_name" "text", "p_service_duration" integer, "p_excluded_appointment_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."complete_finished_appointments"("p_now" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."complete_finished_appointments"("p_now" timestamp with time zone) TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_client_notification"("p_client_id" "uuid", "p_type" "text", "p_title" "text", "p_message" "text", "p_data" "jsonb", "p_entity_type" "text", "p_entity_id" "uuid", "p_dedupe_key" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_client_notification"("p_client_id" "uuid", "p_type" "text", "p_title" "text", "p_message" "text", "p_data" "jsonb", "p_entity_type" "text", "p_entity_id" "uuid", "p_dedupe_key" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_my_appointment"("p_service_name" "text", "p_appointment_date" "date", "p_start_time" time without time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_my_appointment"("p_service_name" "text", "p_appointment_date" "date", "p_start_time" time without time zone) TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_my_appointment"("p_service_name" "text", "p_appointment_date" "date", "p_start_time" time without time zone) TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_my_waitlist_request"("p_service_id" bigint, "p_selected_date" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_my_waitlist_request"("p_service_id" bigint, "p_selected_date" "date") TO "service_role";
GRANT ALL ON FUNCTION "public"."create_my_waitlist_request"("p_service_id" bigint, "p_selected_date" "date") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."dismiss_waitlist_opportunity"("p_opportunity_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."dismiss_waitlist_opportunity"("p_opportunity_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."dismiss_waitlist_opportunity"("p_opportunity_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."dispatch_client_maintenance_reminders"("p_now" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."dispatch_client_maintenance_reminders"("p_now" timestamp with time zone) TO "service_role";



REVOKE ALL ON FUNCTION "public"."finalize_referral_reward_after_appointment"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."finalize_referral_reward_after_appointment"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_admin_referrals"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_admin_referrals"() TO "service_role";
GRANT ALL ON FUNCTION "public"."get_admin_referrals"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_client_push_due_appointments"("p_from" timestamp with time zone, "p_to" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_client_push_due_appointments"("p_from" timestamp with time zone, "p_to" timestamp with time zone) TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_my_active_referrals"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_my_active_referrals"() TO "service_role";
GRANT ALL ON FUNCTION "public"."get_my_active_referrals"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_my_client_appointments"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_my_client_appointments"() TO "anon";
GRANT ALL ON FUNCTION "public"."get_my_client_appointments"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_my_client_appointments"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_my_client_appointments_v2"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_my_client_appointments_v2"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_my_client_appointments_v2"() TO "service_role";



GRANT ALL ON FUNCTION "public"."get_my_client_profile"() TO "anon";
GRANT ALL ON FUNCTION "public"."get_my_client_profile"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_my_client_profile"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_my_referral_summary"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_my_referral_summary"() TO "anon";
GRANT ALL ON FUNCTION "public"."get_my_referral_summary"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_my_referral_summary"() TO "service_role";



GRANT ALL ON FUNCTION "public"."get_my_waitlist_opportunity"("p_opportunity_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."get_my_waitlist_opportunity"("p_opportunity_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_my_waitlist_opportunity"("p_opportunity_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_my_waitlist_requests"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_my_waitlist_requests"() TO "service_role";
GRANT ALL ON FUNCTION "public"."get_my_waitlist_requests"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_waitlist_opportunity_dispatch_targets"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_waitlist_opportunity_dispatch_targets"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_waitlist_opportunity_notification_targets"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_waitlist_opportunity_notification_targets"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."guard_appointment_reschedule_status"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."guard_appointment_reschedule_status"() TO "service_role";



GRANT ALL ON FUNCTION "public"."handle_new_client"() TO "anon";
GRANT ALL ON FUNCTION "public"."handle_new_client"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."handle_new_client"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_admin"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_admin"() TO "anon";
GRANT ALL ON FUNCTION "public"."is_admin"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_admin"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_mirian_admin"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_mirian_admin"() TO "anon";
GRANT ALL ON FUNCTION "public"."is_mirian_admin"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_mirian_admin"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_public_booking_holiday"("p_date" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_public_booking_holiday"("p_date" "date") TO "anon";
GRANT ALL ON FUNCTION "public"."is_public_booking_holiday"("p_date" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_public_booking_holiday"("p_date" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."manage_referral_reward_on_appointment_change"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."manage_referral_reward_on_appointment_change"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."mark_all_client_notifications_read"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."mark_all_client_notifications_read"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."mark_all_client_notifications_read"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."mark_appointment_confirmation_sent"("p_appointment_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."mark_appointment_confirmation_sent"("p_appointment_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."mark_appointment_confirmation_sent"("p_appointment_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."mark_client_notification_read"("p_notification_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."mark_client_notification_read"("p_notification_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."mark_client_notification_read"("p_notification_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."mark_referred_first_appointment_before_insert"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."mark_referred_first_appointment_before_insert"() TO "service_role";



GRANT ALL ON FUNCTION "public"."mark_waitlist_opportunity_opened"("p_opportunity_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."mark_waitlist_opportunity_opened"("p_opportunity_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."mark_waitlist_opportunity_opened"("p_opportunity_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."prevent_past_appointments"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."prevent_past_appointments"() TO "service_role";
GRANT ALL ON FUNCTION "public"."prevent_past_appointments"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."qualify_referral_after_completed_service"("p_referred_client_id" "uuid", "p_appointment_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."qualify_referral_after_completed_service"("p_referred_client_id" "uuid", "p_appointment_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."queue_client_notification_push"() TO "anon";
GRANT ALL ON FUNCTION "public"."queue_client_notification_push"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."queue_client_notification_push"() TO "service_role";



GRANT ALL ON FUNCTION "public"."record_deleted_booking_holiday_block"() TO "anon";
GRANT ALL ON FUNCTION "public"."record_deleted_booking_holiday_block"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."record_deleted_booking_holiday_block"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."register_my_referral"("p_referral_code" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."register_my_referral"("p_referral_code" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."register_my_referral"("p_referral_code" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."register_my_referral"("p_referral_code" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."reject_public_sunday_appointments"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."reject_public_sunday_appointments"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."reschedule_my_appointment"("p_appointment_id" "uuid", "p_new_date" "date", "p_new_time" time without time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."reschedule_my_appointment"("p_appointment_id" "uuid", "p_new_date" "date", "p_new_time" time without time zone) TO "anon";
GRANT ALL ON FUNCTION "public"."reschedule_my_appointment"("p_appointment_id" "uuid", "p_new_date" "date", "p_new_time" time without time zone) TO "authenticated";
GRANT ALL ON FUNCTION "public"."reschedule_my_appointment"("p_appointment_id" "uuid", "p_new_date" "date", "p_new_time" time without time zone) TO "service_role";



REVOKE ALL ON FUNCTION "public"."reserve_available_referral_reward"("p_client_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."reserve_available_referral_reward"("p_client_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."set_client_profile_photo_path"("p_client_id" "uuid", "p_photo_path" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."set_client_profile_photo_path"("p_client_id" "uuid", "p_photo_path" "text") TO "authenticated";



GRANT ALL ON FUNCTION "public"."set_settings_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."set_settings_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_settings_updated_at"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."update_my_client_profile"("p_full_name" "text", "p_phone" "text", "p_email" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_my_client_profile"("p_full_name" "text", "p_phone" "text", "p_email" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."update_my_client_profile"("p_full_name" "text", "p_phone" "text", "p_email" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_my_client_profile"("p_full_name" "text", "p_phone" "text", "p_email" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."validate_client_anchor_boundaries"() TO "anon";
GRANT ALL ON FUNCTION "public"."validate_client_anchor_boundaries"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."validate_client_anchor_boundaries"() TO "service_role";



GRANT ALL ON FUNCTION "public"."waitlist_date_is_closed"("p_selected_date" "date") TO "anon";
GRANT ALL ON FUNCTION "public"."waitlist_date_is_closed"("p_selected_date" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."waitlist_date_is_closed"("p_selected_date" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."waitlist_released_slot_is_eligible"("p_appointment_date" "date", "p_start_time" time without time zone, "p_duration_minutes" integer, "p_excluded_appointment_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."waitlist_released_slot_is_eligible"("p_appointment_date" "date", "p_start_time" time without time zone, "p_duration_minutes" integer, "p_excluded_appointment_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."waitlist_week_start"("p_selected_date" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."waitlist_week_start"("p_selected_date" "date") TO "service_role";



GRANT ALL ON TABLE "public"."admin_push_subscriptions" TO "service_role";



GRANT ALL ON TABLE "public"."admin_users" TO "anon";
GRANT ALL ON TABLE "public"."admin_users" TO "authenticated";
GRANT ALL ON TABLE "public"."admin_users" TO "service_role";



GRANT ALL ON TABLE "public"."appointment_message_dispatches" TO "anon";
GRANT ALL ON TABLE "public"."appointment_message_dispatches" TO "authenticated";
GRANT ALL ON TABLE "public"."appointment_message_dispatches" TO "service_role";



GRANT ALL ON TABLE "public"."appointment_push_dispatches" TO "service_role";



GRANT ALL ON TABLE "public"."appointment_push_events" TO "service_role";



GRANT ALL ON TABLE "public"."appointment_reschedule_audit" TO "service_role";



GRANT REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE "public"."appointments" TO "anon";
GRANT SELECT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE "public"."appointments" TO "authenticated";
GRANT ALL ON TABLE "public"."appointments" TO "service_role";



GRANT ALL ON TABLE "public"."booking_holiday_block_exceptions" TO "anon";
GRANT ALL ON TABLE "public"."booking_holiday_block_exceptions" TO "authenticated";
GRANT ALL ON TABLE "public"."booking_holiday_block_exceptions" TO "service_role";



GRANT ALL ON TABLE "public"."booking_holidays" TO "anon";
GRANT ALL ON TABLE "public"."booking_holidays" TO "authenticated";
GRANT ALL ON TABLE "public"."booking_holidays" TO "service_role";



GRANT ALL ON TABLE "public"."business_closures" TO "anon";
GRANT ALL ON TABLE "public"."business_closures" TO "authenticated";
GRANT ALL ON TABLE "public"."business_closures" TO "service_role";



GRANT ALL ON SEQUENCE "public"."business_closures_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."business_closures_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."business_closures_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."business_hours" TO "anon";
GRANT ALL ON TABLE "public"."business_hours" TO "authenticated";
GRANT ALL ON TABLE "public"."business_hours" TO "service_role";



GRANT ALL ON SEQUENCE "public"."business_hours_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."business_hours_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."business_hours_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."client_anamnesis" TO "anon";
GRANT ALL ON TABLE "public"."client_anamnesis" TO "authenticated";
GRANT ALL ON TABLE "public"."client_anamnesis" TO "service_role";



GRANT ALL ON TABLE "public"."client_maintenance_reminders" TO "service_role";



GRANT ALL ON TABLE "public"."client_notification_push_dispatches" TO "service_role";



GRANT ALL ON TABLE "public"."client_notifications" TO "service_role";
GRANT SELECT ON TABLE "public"."client_notifications" TO "authenticated";



GRANT ALL ON TABLE "public"."client_password_reset_audit" TO "service_role";



GRANT ALL ON TABLE "public"."client_profiles" TO "anon";
GRANT ALL ON TABLE "public"."client_profiles" TO "authenticated";
GRANT ALL ON TABLE "public"."client_profiles" TO "service_role";



GRANT ALL ON TABLE "public"."client_push_reminders" TO "service_role";



GRANT ALL ON TABLE "public"."client_push_subscriptions" TO "service_role";



GRANT ALL ON TABLE "public"."client_referrals" TO "service_role";



GRANT INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE "public"."schedule_blocks" TO "anon";
GRANT ALL ON TABLE "public"."schedule_blocks" TO "authenticated";
GRANT ALL ON TABLE "public"."schedule_blocks" TO "service_role";



GRANT ALL ON TABLE "public"."client_schedule_blocks" TO "anon";
GRANT ALL ON TABLE "public"."client_schedule_blocks" TO "authenticated";
GRANT ALL ON TABLE "public"."client_schedule_blocks" TO "service_role";



GRANT ALL ON TABLE "public"."loyalty_cards" TO "anon";
GRANT ALL ON TABLE "public"."loyalty_cards" TO "authenticated";
GRANT ALL ON TABLE "public"."loyalty_cards" TO "service_role";



GRANT ALL ON TABLE "public"."nail_record_photos" TO "anon";
GRANT ALL ON TABLE "public"."nail_record_photos" TO "authenticated";
GRANT ALL ON TABLE "public"."nail_record_photos" TO "service_role";



GRANT ALL ON TABLE "public"."nail_records" TO "anon";
GRANT ALL ON TABLE "public"."nail_records" TO "authenticated";
GRANT ALL ON TABLE "public"."nail_records" TO "service_role";



GRANT ALL ON TABLE "public"."occupied_appointments" TO "anon";
GRANT ALL ON TABLE "public"."occupied_appointments" TO "authenticated";
GRANT ALL ON TABLE "public"."occupied_appointments" TO "service_role";



GRANT ALL ON TABLE "public"."push_admin_config" TO "service_role";



GRANT ALL ON TABLE "public"."referral_rewards" TO "service_role";



GRANT ALL ON TABLE "public"."schedule_time_overrides" TO "anon";
GRANT ALL ON TABLE "public"."schedule_time_overrides" TO "authenticated";
GRANT ALL ON TABLE "public"."schedule_time_overrides" TO "service_role";



GRANT ALL ON TABLE "public"."services" TO "anon";
GRANT ALL ON TABLE "public"."services" TO "authenticated";
GRANT ALL ON TABLE "public"."services" TO "service_role";



GRANT ALL ON SEQUENCE "public"."services_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."services_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."services_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."waiting_list" TO "service_role";
GRANT SELECT,INSERT,DELETE ON TABLE "public"."waiting_list" TO "authenticated";



GRANT ALL ON TABLE "public"."waitlist_opportunities" TO "service_role";



GRANT ALL ON TABLE "public"."waitlist_push_dispatches" TO "service_role";



ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";







