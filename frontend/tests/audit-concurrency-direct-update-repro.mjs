import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";

const migration = new URL("../supabase/migrations/20261203190000_admin_personal_schedule_blocks.sql", import.meta.url);
const securityMigration = new URL("../supabase/migrations/20261203210000_close_personal_block_bypasses.sql", import.meta.url);
const db = new PGlite();

try {
    await db.exec(`
        create role anon;
        create role authenticated;
        create role service_role;
        create schema auth;
        create function auth.uid() returns uuid language sql as $$
            select case when current_setting('test.admin', true) = 'true'
                then '00000000-0000-4000-8000-000000000001'::uuid else null::uuid end
        $$;
        create function public.is_mirian_admin() returns boolean language sql as $$
            select coalesce(current_setting('test.admin', true) = 'true', false)
        $$;
        create table public.appointments (
            id uuid primary key default gen_random_uuid(),
            client_name text not null,
            service_name text not null,
            appointment_date date not null,
            start_time time without time zone not null,
            duration_minutes integer not null,
            status text not null default 'confirmed',
            client_phone text not null default '00000000000',
            client_email text,
            musical_taste text,
            client_hidden boolean not null default false,
            is_paid boolean not null default false,
            price_cents integer
        );
        create table public.schedule_blocks (
            id uuid primary key default gen_random_uuid(),
            block_date date not null,
            start_time time without time zone not null,
            end_time time without time zone not null,
            reason text,
            created_at timestamptz not null default now()
        );
        create table public.booking_holidays (holiday_date date primary key);
        create table public.booking_holiday_block_exceptions (
            holiday_date date not null references public.booking_holidays(holiday_date),
            start_time time without time zone not null,
            end_time time without time zone not null,
            deleted_at timestamptz not null default now(),
            deleted_by uuid,
            primary key (holiday_date, start_time, end_time),
            check (end_time > start_time)
        );
        create function public.record_deleted_booking_holiday_block()
        returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
        begin
            if old.reason like 'Feriado automático %' then
                insert into public.booking_holiday_block_exceptions(holiday_date,start_time,end_time,deleted_by)
                values(old.block_date,old.start_time,old.end_time,auth.uid())
                on conflict(holiday_date,start_time,end_time) do nothing;
            end if;
            return old;
        end; $$;
        create trigger schedule_blocks_record_holiday_exception after delete on public.schedule_blocks
        for each row execute function public.record_deleted_booking_holiday_block();
    `);
    await db.exec(await readFile(migration, "utf8"));

    // Exact function definition read from production pg_get_functiondef on 2026-12-03.
    await db.exec(`
        create or replace function public.validate_client_anchor_boundaries()
        returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
        declare
            v_start integer;
            v_end integer;
            v_last_public_start integer;
            v_name text;
            v_is_fixed boolean;
        begin
            if auth.uid() is not null and public.is_mirian_admin() then return new; end if;
            v_start := extract(hour from new.start_time)::integer * 60 + extract(minute from new.start_time)::integer;
            v_end := v_start + greatest(30, new.duration_minutes);
            v_name := lower(btrim(new.service_name));
            v_last_public_start := case
                when extract(isodow from new.appointment_date) = 6 then 780
                when new.appointment_date >= date '2027-01-01' and extract(isodow from new.appointment_date) = 2 then 1170
                else 1140 end;
            if v_start > v_last_public_start then raise exception 'Horário posterior ao limite público da Cliente.'; end if;
            select exists (
                select 1 from unnest(public.client_booking_base_start_minutes(new.appointment_date)) s where s = v_start
                union all
                select 1 from public.schedule_time_overrides o where o.override_date = new.appointment_date
                    and o.start_time = new.start_time and o.is_available and v_start <= v_last_public_start
            ) into v_is_fixed;
            if v_start = 780 then
                if v_name not like 'esmaltação%' and v_name not like 'esmaltacao%' and v_name not like 'alongamento%' then raise exception 'Serviço não permitido às 13:00.'; end if;
                if v_end > 900 then raise exception 'Horário das 13:00 não pode ultrapassar 15:00.'; end if;
            elsif v_start > 780 and v_start < 1020 and not (new.appointment_date >= date '2027-01-01' and extract(isodow from new.appointment_date) = 2) then
                raise exception 'Horário indisponível entre 13:30 e 16:30.';
            elsif new.appointment_date >= date '2027-01-01' and extract(isodow from new.appointment_date) = 2 and v_start >= 1170 and v_start < 1290 and v_end > 1290 then
                raise exception 'Horário não pode ultrapassar 21:30.';
            elsif not (new.appointment_date >= date '2027-01-01' and extract(isodow from new.appointment_date) = 2) and v_start >= 1140 and v_start < 1260 and v_end > 1260 then
                raise exception 'Horário não pode ultrapassar 21:00.';
            end if;
            if not v_is_fixed and not public.client_booking_start_allowed(new.appointment_date,new.start_time,new.service_name,new.duration_minutes,new.id) then
                raise exception 'Horário dinâmico inválido.';
            end if;
            if exists (select 1 from public.schedule_blocks b where b.block_date = new.appointment_date
                and b.start_time < new.start_time + make_interval(mins => greatest(30,new.duration_minutes))
                and b.end_time > new.start_time) then raise exception 'Horário bloqueado.'; end if;
            if exists (select 1 from public.appointments a where a.id <> new.id and a.appointment_date = new.appointment_date
                and coalesce(a.status,'') not in ('cancelled','canceled','cancelado','no_show','no-show')
                and a.start_time < new.start_time + make_interval(mins => greatest(30,new.duration_minutes))
                and new.start_time < a.start_time + make_interval(mins => greatest(30,a.duration_minutes))) then
                raise exception 'Horário ocupado.';
            end if;
            return new;
        end; $$;
        create trigger appointments_validate_client_anchor_boundaries
        before insert or update of appointment_date,start_time,duration_minutes,service_name
        on public.appointments for each row execute function public.validate_client_anchor_boundaries();
        alter table public.appointments enable row level security;
        create policy mirian_admin_select_appointments on public.appointments for select to authenticated
            using (public.is_mirian_admin());
        create policy mirian_admin_update_appointments on public.appointments for update to authenticated
            using (public.is_mirian_admin()) with check (public.is_mirian_admin());
        grant select, update on public.appointments to authenticated;
    `);
    await db.exec(await readFile(securityMigration, "utf8"));

    await db.exec(`
        select set_config('test.admin','true',false);
        insert into public.appointments(client_name,service_name,appointment_date,start_time,duration_minutes)
        values ('Cliente fictícia','Esmaltação em Gel com Blindagem','2030-01-07','09:00',90);
        set role authenticated;
    `);
    const created = await db.query(
        "select * from public.admin_create_personal_schedule_block('2030-01-07','10:30','11:30','Consulta fictícia')",
    );
    assert.equal(created.rows[0].is_personal_commitment, true);

    // Direct interval UPDATE remains available to compatible authenticated
    // admin clients, but the narrow database trigger now rejects personal
    // block conflicts transactionally.
    await assert.rejects(
        db.query("update public.appointments set start_time='10:45' where client_name='Cliente fictícia'"),
        /compromisso administrativo bloqueado/i,
    );
    await assert.rejects(
        db.query(`select * from public.admin_reschedule_appointment(
            (select id from public.appointments where client_name='Cliente fictícia'),
            'confirmed','2030-01-07','09:00','Cliente fictícia','00000000000',null,null,
            'Esmaltação em Gel com Blindagem','2030-01-07','10:45',90,null)`),
        /conflita com um compromisso administrativo bloqueado das 10:30 às 11:30/i,
    );
    await db.exec("reset role");
    const overlap = await db.query(`
        select a.start_time::text, b.start_time::text block_start, b.end_time::text block_end,
               a.start_time < b.end_time and a.start_time + make_interval(mins=>greatest(30,a.duration_minutes)) > b.start_time as conflicts
          from public.appointments a join public.schedule_blocks b on b.block_date=a.appointment_date
         where a.client_name='Cliente fictícia'
    `);
    assert.equal(overlap.rows.length, 1);
    assert.equal(overlap.rows[0].conflicts, false);
    assert.equal(overlap.rows[0].start_time, "09:00:00");
    console.log("FIX VERIFIED: direct authenticated UPDATE of appointment interval is guarded by the personal-block trigger; admin RPC rejects the same 10:45 overlap; the original 09:00 appointment remains unchanged.");
} finally {
    await db.close();
}
