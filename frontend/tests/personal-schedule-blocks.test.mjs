import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
import {PGlite} from "@electric-sql/pglite";

const migrationUrl = new URL("../supabase/migrations/20261203190000_admin_personal_schedule_blocks.sql", import.meta.url);
const securityMigrationUrl = new URL("../supabase/migrations/20261203210000_close_personal_block_bypasses.sql", import.meta.url);

async function createDatabase({applyMigration = true} = {}) {
    const db = new PGlite();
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
        alter table public.appointments enable row level security;
        create policy mirian_admin_select_appointments on public.appointments for select to authenticated
            using (public.is_mirian_admin());
        create policy mirian_admin_update_appointments on public.appointments for update to authenticated
            using (public.is_mirian_admin()) with check (public.is_mirian_admin());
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
        alter table public.schedule_blocks enable row level security;
        create policy "Publico pode consultar bloqueios" on public.schedule_blocks for select to anon, authenticated using (true);
        create policy "ADM gerencia bloqueios" on public.schedule_blocks for all to authenticated
            using ((select public.is_mirian_admin()))
            with check ((select public.is_mirian_admin()));
        grant select, insert, update, delete on public.schedule_blocks to anon, authenticated;
        grant select, update on public.appointments to authenticated;
        create view public.client_schedule_blocks as
            select id, block_date, start_time, end_time from public.schedule_blocks;
        grant select on public.client_schedule_blocks to anon, authenticated;
    `);
    if (applyMigration) {
        await db.exec(await readFile(migrationUrl, "utf8"));
        await db.exec(await readFile(securityMigrationUrl, "utf8"));
    }
    return db;
}

async function asAdmin(db) {
    await db.exec("select set_config('test.admin', 'true', false)");
}

async function insertAppointment(db, date, start, duration, status = "confirmed") {
    await db.query(
        "insert into public.appointments(client_name,service_name,appointment_date,start_time,duration_minutes,status) values ('Cliente fictícia','Gel',$1,$2,$3,$4)",
        [date, start, duration, status],
    );
}

async function createBlock(db, date, start, end, reason = "Compromisso fictício") {
    return db.query("select * from public.admin_create_personal_schedule_block($1,$2,$3,$4)", [date, start, end, reason]);
}

test("aceita qualquer minuto, data e dia sem abrir horário público", async () => {
    const db = await createDatabase();
    try {
        await asAdmin(db);
        const cases = [
            ["2026-12-07", "08:15", "08:45"],
            ["2026-12-07", "10:20", "11:50"],
            ["2026-12-12", "12:30", "13:15"],
            ["2026-12-07", "14:20", "16:10"],
            ["2026-12-12", "17:45", "18:25"],
            ["2026-12-13", "02:05", "02:35"],
            ["2027-01-01", "06:10", "06:40"],
            ["2027-01-05", "15:45", "16:05"],
        ];
        for (const [date, start, end] of cases) {
            const result = await createBlock(db, date, start, end);
            assert.equal(new Date(result.rows[0].block_date).toISOString().slice(0, 10), date);
            assert.equal(String(result.rows[0].start_time).slice(0, 5), start);
            assert.equal(String(result.rows[0].end_time).slice(0, 5), end);
            assert.equal(result.rows[0].is_personal_commitment, true);
        }
        assert.equal((await db.query("select count(*)::int as n from public.appointments")).rows[0].n, 0);
        const clientBlockRows = await db.query("select block_date,start_time::text from public.client_schedule_blocks where start_time in ('17:45','02:05')");
        assert.equal(clientBlockRows.rows.length, 2, JSON.stringify(clientBlockRows.rows));
        const publicColumns = (await db.query("select column_name from information_schema.columns where table_schema='public' and table_name='client_schedule_blocks'")).rows.map((row) => row.column_name);
        assert(!publicColumns.includes("reason"));
        assert(!publicColumns.includes("is_personal_commitment"));
        const policies = (await db.query("select policyname from pg_policies where schemaname='public' and tablename='schedule_blocks'")).rows;
        assert.equal(policies.length, 1);
        assert(policies.some((policy) => policy.policyname === "ADM gerencia bloqueios"));
    } finally {
        await db.close();
    }
});

test("rejeita justificativa vazia, intervalo inválido e segundos", async () => {
    const db = await createDatabase();
    try {
        await asAdmin(db);
        await assert.rejects(createBlock(db, "2026-12-07", "10:20", "11:50", "   "), /justificativa/i);
        await assert.rejects(createBlock(db, "2026-12-07", "11:50", "10:20"), /posterior/i);
        await assert.rejects(createBlock(db, "2026-12-07", "10:20:15", "11:50:00"), /precisão de minutos/i);
        assert.equal((await db.query("select count(*)::int as n from public.schedule_blocks")).rows[0].n, 0);
    } finally {
        await db.close();
    }
});

test("protege atendimentos com intervalos semiabertos e não altera o agendamento conflitante", async () => {
    const db = await createDatabase();
    try {
        await asAdmin(db);
        await insertAppointment(db, "2026-12-07", "10:00", 90);
        await createBlock(db, "2026-12-07", "08:15", "10:00");
        await createBlock(db, "2026-12-07", "11:30", "12:30");
        await assert.rejects(createBlock(db, "2026-12-07", "09:15", "10:20"), /10:00 às 11:30/i);
        await assert.rejects(createBlock(db, "2026-12-07", "10:00", "11:30"), /10:00 às 11:30/i);
        const appointments = await db.query("select client_name, appointment_date, start_time, duration_minutes, status from public.appointments");
        assert.deepEqual(appointments.rows.map((row) => ({...row, appointment_date: new Date(row.appointment_date).toISOString().slice(0, 10)})), [{client_name: "Cliente fictícia", appointment_date: "2026-12-07", start_time: "10:00:00", duration_minutes: 90, status: "confirmed"}]);
        assert.equal((await db.query("select count(*)::int as n from public.schedule_blocks")).rows[0].n, 2);
    } finally {
        await db.close();
    }
});

test("altera justificativa e intervalo, preserva o registro se a edição conflitar, e remove explicitamente", async () => {
    const db = await createDatabase();
    try {
        await asAdmin(db);
        await insertAppointment(db, "2026-12-07", "11:00", 90);
        const created = await createBlock(db, "2026-12-07", "14:20", "16:10", "Consulta");
        const id = created.rows[0].id;
        const updated = await db.query("select * from public.admin_update_personal_schedule_block($1,$2,$3,$4,$5)", [id, "2026-12-07", "16:10", "16:40", "Compromisso atualizado"]);
        assert.equal(updated.rows[0].reason, "Compromisso atualizado");
        await assert.rejects(db.query("select * from public.admin_update_personal_schedule_block($1,$2,$3,$4,$5)", [id, "2026-12-07", "12:00", "12:30", "Edição conflitante"]), /11:00 às 12:30/i);
        const unchanged = await db.query("select start_time, end_time, reason from public.schedule_blocks where id=$1", [id]);
        assert.deepEqual(unchanged.rows, [{start_time: "16:10:00", end_time: "16:40:00", reason: "Compromisso atualizado"}]);
        await db.query("select public.admin_delete_personal_schedule_block($1)", [id]);
        assert.equal((await db.query("select count(*)::int as n from public.schedule_blocks")).rows[0].n, 0);
        assert.equal((await db.query("select count(*)::int as n from public.appointments")).rows[0].n, 1);
    } finally {
        await db.close();
    }
});

test("RPC exige autorização administrativa e a migration preserva RLS", async () => {
    const db = await createDatabase();
    try {
        await db.exec("select set_config('test.admin', 'false', false)");
        await assert.rejects(createBlock(db, "2026-12-07", "08:15", "08:45"), /Acesso administrativo obrigatório/i);
        assert.equal((await db.query("select relrowsecurity from pg_class where oid='public.schedule_blocks'::regclass")).rows[0].relrowsecurity, true);
        const grants = await db.query("select grantee, privilege_type from information_schema.role_routine_grants where routine_schema='public' and routine_name='admin_create_personal_schedule_block'");
        assert(grants.rows.some((row) => row.grantee === "authenticated" && row.privilege_type === "EXECUTE"));
        assert(!grants.rows.some((row) => row.grantee === "anon" && row.privilege_type === "EXECUTE"));
        await db.exec("select set_config('test.admin', 'true', false)");
        await createBlock(db, "2026-12-07", "08:15", "08:45", "Consulta fictícia confidencial");
        await db.exec("select set_config('test.admin', 'false', false)");
        await db.exec("set role anon");
        const publicViewRows = await db.query("select * from public.client_schedule_blocks");
        assert.equal(publicViewRows.rows.length, 1, "public view exposes the blocked interval for availability");
        assert.deepEqual(Object.keys(publicViewRows.rows[0]).sort(), ["block_date", "end_time", "id", "start_time"]);
        assert(!("reason" in (publicViewRows.rows[0] ?? {})));
        const publicColumns = (await db.query("select column_name from information_schema.columns where table_schema='public' and table_name='client_schedule_blocks'")).rows.map((row) => row.column_name);
        assert(!publicColumns.includes("reason"));
        assert(!publicColumns.includes("is_personal_commitment"));
        await assert.rejects(
            db.query("select reason from public.schedule_blocks"),
            /permission denied|not authorized/i,
            "anonymous role cannot select private reason even from the base table",
        );
        await assert.rejects(db.query("select block_date,start_time,end_time from public.schedule_blocks"), /permission denied|not authorized/i);
    } finally {
        await db.close();
    }
});

test("personal blocks can only be created, edited, or removed through the admin RPCs", async () => {
    const db = await createDatabase();
    try {
        await asAdmin(db);
        await assert.rejects(
            db.exec("insert into public.schedule_blocks(block_date,start_time,end_time,reason,is_personal_commitment) values ('2026-12-07','08:15','08:45','direct',true)"),
            /opera\u00e7\u00e3o administrativa de bloqueio pessoal/i,
        );
        const created = await createBlock(db, "2026-12-07", "08:15", "08:45");
        const id = created.rows[0].id;
        await assert.rejects(
            db.query("update public.schedule_blocks set is_personal_commitment=false where id=$1", [id]),
            /opera\u00e7\u00e3o administrativa de bloqueio pessoal/i,
        );
        await assert.rejects(
            db.query("delete from public.schedule_blocks where id=$1", [id]),
            /opera\u00e7\u00e3o administrativa de bloqueio pessoal/i,
        );
        assert.equal((await db.query("select count(*)::int as n from public.schedule_blocks where is_personal_commitment")).rows[0].n, 1);
    } finally {
        await db.close();
    }
});

test("removing a personal block cannot create a holiday-unblock exception, while automatic blocks retain it", async () => {
    const db = await createDatabase();
    try {
        await asAdmin(db);
        await db.exec("insert into public.booking_holidays values ('2027-01-01')");
        const automatic = await db.query("insert into public.schedule_blocks(block_date,start_time,end_time,reason) values ('2027-01-01','00:00','23:59','Feriado automático teste') returning id");
        const personal = await createBlock(db, "2027-01-01", "12:30", "13:15", "Feriado automático: compromisso pessoal fictício");

        await db.query("select public.admin_delete_personal_schedule_block($1)", [personal.rows[0].id]);
        assert.equal((await db.query("select count(*)::int as n from public.booking_holiday_block_exceptions")).rows[0].n, 0);

        await db.query("delete from public.schedule_blocks where id=$1", [automatic.rows[0].id]);
        const exceptions = await db.query("select holiday_date,start_time,end_time from public.booking_holiday_block_exceptions");
        assert.equal(exceptions.rows.length, 1);
        assert.equal(new Date(exceptions.rows[0].holiday_date).toISOString().slice(0, 10), "2027-01-01");
        assert.equal(exceptions.rows[0].start_time, "00:00:00");
        assert.equal(exceptions.rows[0].end_time, "23:59:00");
    } finally {
        await db.close();
    }
});

test("usa locks por data nas RPCs e protege writes diretos contra bloqueios pessoais", async () => {
    const sql = await readFile(migrationUrl, "utf8");
    assert.doesNotMatch(sql, /appointments_00_lock_availability_date/);
    assert.match(sql, /schedule_blocks_guard_appointment_conflict/);
    assert.match(sql, /hashtextextended\('appointment-date:'/);
    assert.match(sql, /pg_advisory_xact_lock/);
    const createBody = sql.slice(sql.indexOf("create or replace function public.admin_create_personal_schedule_block"), sql.indexOf("create or replace function public.admin_update_personal_schedule_block"));
    const updateBody = sql.slice(sql.indexOf("create or replace function public.admin_update_personal_schedule_block"), sql.indexOf("create or replace function public.admin_delete_personal_schedule_block"));
    const deleteBody = sql.slice(sql.indexOf("create or replace function public.admin_delete_personal_schedule_block"));
    assert(createBody.indexOf("pg_advisory_xact_lock") < createBody.indexOf("insert into public.schedule_blocks"), "create locks date before table write");
    assert(updateBody.indexOf("pg_advisory_xact_lock") < updateBody.indexOf("update public.schedule_blocks"), "edit locks dates before table write");
    assert(deleteBody.indexOf("pg_advisory_xact_lock") < deleteBody.indexOf("delete from public.schedule_blocks"), "delete locks date before table write");
    const securitySql = await readFile(securityMigrationUrl, "utf8");
    assert.match(securitySql, /appointments_guard_personal_block_conflict/);
    assert.match(securitySql, /before insert or update of appointment_date, start_time, duration_minutes\s+on public\.appointments\s+for each statement/i);
    assert.match(securitySql, /before insert or update of appointment_date, start_time, duration_minutes, status\s+on public\.appointments\s+for each row/i);
    assert.match(securitySql, /service_name, price_cents,[\s\S]*appointment_date, start_time, duration_minutes/i);
});

test("a migration preserva registros de agenda preexistentes byte a byte nos campos antigos", async () => {
    const db = await createDatabase({applyMigration: false});
    try {
        await db.exec(`
            insert into public.appointments(client_name,service_name,appointment_date,start_time,duration_minutes,status)
            values
              ('Futura', 'Gel', '2027-01-09', '17:00', 90, 'confirmed'),
              ('Realizada', 'Gel', '2026-11-01', '15:00', 90, 'completed'),
              ('Cancelada', 'Reparo', '2027-01-10', '19:00', 30, 'cancelled'),
              ('Remarcada fictícia', 'Alongamento', '2027-01-11', '08:30', 120, 'confirmed'),
              ('ADM extraordinário', 'Gel', '2027-01-12', '06:15', 45, 'pending');
            insert into public.schedule_blocks(block_date,start_time,end_time,reason)
            select date '2026-12-05' + (n * 7),
                   case when n % 2 = 0 then time '17:00' else time '19:00' end,
                   case when n % 2 = 0 then time '17:30' else time '19:30' end,
                   case when n % 3 = 0 then null else 'Bloqueio manual fictício de sábado' end
              from generate_series(0,68) as g(n);
            insert into public.schedule_blocks(block_date,start_time,end_time,reason)
            values ('2027-01-01','00:00','23:59','Feriado automático fictício');
            create table public.holiday_exceptions(date date primary key, is_open boolean not null);
            insert into public.holiday_exceptions values ('2027-01-01', true), ('2027-04-21', false);
        `);
        const beforeAppointments = await db.query("select * from public.appointments order by client_name");
        const beforeBlocks = await db.query("select id,block_date,start_time,end_time,reason,created_at from public.schedule_blocks order by id");
        const beforeHolidayExceptions = await db.query("select * from public.holiday_exceptions order by date");
        assert.equal(beforeBlocks.rows.length, 70);

        await db.exec(await readFile(migrationUrl, "utf8"));
        await db.exec(await readFile(securityMigrationUrl, "utf8"));

        const afterAppointments = await db.query("select * from public.appointments order by client_name");
        const afterBlocks = await db.query("select id,block_date,start_time,end_time,reason,created_at from public.schedule_blocks order by id");
        const afterHolidayExceptions = await db.query("select * from public.holiday_exceptions order by date");
        assert.deepEqual(afterAppointments.rows, beforeAppointments.rows);
        assert.deepEqual(afterBlocks.rows, beforeBlocks.rows);
        assert.deepEqual(afterHolidayExceptions.rows, beforeHolidayExceptions.rows);
        assert.equal((await db.query("select count(*)::int as n from public.schedule_blocks where is_personal_commitment")).rows[0].n, 0);
        assert.equal((await db.query("select count(*)::int as n from public.schedule_blocks")).rows[0].n, 70);
        assert.equal((await db.query("select count(*)::int as n from public.appointments")).rows[0].n, 5);
    } finally {
        await db.close();
    }
});

test("RPC administrativa bloqueia sobreposição pessoal e mantém horários extraordinários", async () => {
    const db = await createDatabase();
    try {
        await asAdmin(db);
        const appointment = await db.query(`
            insert into public.appointments(client_name,service_name,appointment_date,start_time,duration_minutes)
            values ('Cliente teste','Esmaltação em gel','2030-01-08','09:00',60) returning id
        `);
        await createBlock(db, "2030-01-08", "12:00", "13:00", "Consulta fictícia");
        const params = [
            appointment.rows[0].id, "confirmed", "2030-01-08", "09:00",
            "Cliente teste", "00000000000", null, null, "Esmaltação em gel",
            "2030-01-08", "12:30", 60, null,
        ];
        await assert.rejects(
            db.query("select * from public.admin_reschedule_appointment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)", params),
            /conflita com um compromisso administrativo bloqueado das 12:00 às 13:00/i,
        );

        const moved = await db.query(
            "select * from public.admin_reschedule_appointment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",
            [
                appointment.rows[0].id, "confirmed", "2030-01-08", "09:00",
                "Cliente teste", "00000000000", null, null, "Esmaltação em gel",
                "2030-01-06", "22:15", 60, null,
            ],
        );
        assert.equal(new Date(moved.rows[0].appointment_date).toISOString().slice(0, 10), "2030-01-06");
        assert.equal(String(moved.rows[0].start_time).slice(0, 5), "22:15");

        const legacy = await db.query(`
            insert into public.appointments(client_name,service_name,appointment_date,start_time,duration_minutes,status)
            values ('Legado','Gel','2030-01-07','15:00',60,'cancelled') returning id
        `);
        await createBlock(db, "2030-01-07", "15:00", "16:00", "Bloqueio fictício posterior");
        const unchangedInterval = await db.query(
            "select * from public.admin_reschedule_appointment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",
            [legacy.rows[0].id, "cancelled", "2030-01-07", "15:00", "Legado atualizado", "00000000000", null, null, "Gel", "2030-01-07", "15:00", 60, null],
        );
        assert.equal(unchangedInterval.rows[0].client_name, "Legado atualizado", "edições sem mudança do intervalo preservam o legado bloqueado");
        assert.equal(unchangedInterval.rows[0].status, "cancelled");
    } finally {
        await db.close();
    }
});

test("intervalo não pode ser atualizado diretamente e justificativas ficam invisíveis para clientes", async () => {
    const db = await createDatabase();
    try {
        await asAdmin(db);
        const created = await createBlock(db, "2030-01-07", "10:15", "11:45", "Consulta médica fictícia");
        await db.query(`insert into public.appointments(client_name,service_name,appointment_date,start_time,duration_minutes)
            values ('Cliente teste','Gel','2030-01-07','08:00',60)`);
        const acl = await db.query(`select
            has_table_privilege('anon','public.schedule_blocks','select') as anon_table_select,
            has_table_privilege('authenticated','public.schedule_blocks','select') as auth_table_select,
            has_column_privilege('authenticated','public.appointments','appointment_date','update') as auth_date_update,
            has_column_privilege('authenticated','public.appointments','service_name','update') as auth_service_update`);
        assert.deepEqual(acl.rows[0], {anon_table_select: false, auth_table_select: false, auth_date_update: true, auth_service_update: true});

        await db.exec("reset role; select set_config('test.admin','false',false); set role authenticated;");
        assert.equal((await db.query("select id,reason from public.schedule_blocks")).rows.length, 0, "RLS retorna zero justificativas para cliente autenticada comum");
        await assert.rejects(db.query("select * from public.admin_list_schedule_blocks(null)"), /permission denied|Acesso administrativo obrigat[oó]rio/i);
        assert.equal((await db.query("select id,block_date,start_time,end_time from public.schedule_blocks")).rows.length, 0, "RLS retorna zero bloqueios da tabela base para cliente comum");
        await db.query("update public.appointments set status='cancelled'");
        await db.exec("reset role");
        assert.equal((await db.query("select status from public.appointments")).rows[0].status, "confirmed", "RLS impede que cliente atualize status");
        await db.exec("reset role; select set_config('test.admin','true',false); set role authenticated;");
        const aiRows = await db.query("select id,block_date,start_time,end_time,reason from public.schedule_blocks");
        assert.equal(aiRows.rows.length, 1, "administradora autenticada conserva a leitura usada pela Mirian AI");
        assert.equal(aiRows.rows[0].reason, "Consulta médica fictícia");
        await assert.rejects(db.query("update public.appointments set start_time='10:30'"), /compromisso administrativo bloqueado/i);
        await db.query("update public.appointments set service_name='Servico legado editado', price_cents=7000, client_name='Cliente atualizado' where client_name='Cliente teste'");
        await db.query("update public.appointments set start_time='08:30' where client_name='Cliente atualizado'");
        await db.query("update public.appointments set status='cancelled'");
        await db.query("update public.appointments set start_time='10:30' where client_name='Cliente atualizado'");
        await assert.rejects(db.query("update public.appointments set status='confirmed' where client_name='Cliente atualizado'"), /compromisso administrativo bloqueado/i);

        await db.exec("reset role; set role anon;");
        await assert.rejects(db.query("select reason from public.schedule_blocks"), /permission denied|not authorized/i);
        await assert.rejects(db.query("select block_date,start_time,end_time from public.schedule_blocks"), /permission denied|not authorized/i);
        await assert.rejects(db.query("select * from public.admin_list_schedule_blocks(null)"), /permission denied|Acesso administrativo obrigat[oó]rio/i);
        const publicRows = await db.query("select * from public.client_schedule_blocks");
        assert.equal(publicRows.rows.length, 1);
        assert(!Object.hasOwn(publicRows.rows[0], "reason"));

        await db.exec("reset role; select set_config('test.admin','true',false); set role authenticated;");
        const adminDirectRows = await db.query("select reason from public.schedule_blocks where id=$1", [created.rows[0].id]);
        assert.equal(adminDirectRows.rows[0].reason, "Consulta médica fictícia");
        const adminRows = await db.query("select * from public.admin_list_schedule_blocks($1)", ["2030-01-07"]);
        assert.equal(adminRows.rows[0].reason, "Consulta médica fictícia");
    } finally {
        await db.close();
    }
});

test("interfaces usam RPC administrativa ou view pública sem assinar linhas privadas no Realtime", async () => {
    const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
    const legacyClient = await readFile(new URL("../src/features/public/PublicSite.tsx", import.meta.url), "utf8");
    const legacyAdmin = await readFile(new URL("../src/features/admin/AdminPanel.tsx", import.meta.url), "utf8");
    assert.match(app, /rpc\("admin_list_schedule_blocks"/);
    assert.doesNotMatch(app, /table:\s*"schedule_blocks"/);
    assert.doesNotMatch(app, /public-schedule-blocks-updates/);
    assert.doesNotMatch(app, /admin-schedule-blocks-updates/);
    assert.match(legacyClient, /from\("client_schedule_blocks"\)/);
    assert.doesNotMatch(legacyClient, /from\("client_schedule_blocks"\)[\s\S]{0,150}select\([^)]*reason/);
    assert.match(legacyAdmin, /rpc\("admin_list_schedule_blocks"/);
    assert.doesNotMatch(legacyAdmin, /from\("schedule_blocks"\)[\s\S]{0,120}select\(/);
});
