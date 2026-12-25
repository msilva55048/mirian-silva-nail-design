import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
import {runnerImport} from 'vite';

const sql = (name) => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');
const ADMIN = '00000000-0000-4000-8000-0000000000a1';
const NOW = "timestamptz '2027-01-06T11:00:00Z'"; // quarta, 08:00 em São Paulo
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function setup() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create function public.is_mirian_admin() returns boolean language sql as $$ select false $$;
    create function public.is_admin() returns boolean language sql as $$ select coalesce(current_setting('test.admin', true) = 'true', false) $$;
    create table services(id bigint primary key, name text, duration_minutes integer, is_active boolean default true);
    insert into services values (1,'Esmaltação em Gel com Blindagem',90,true),(3,'Reparo de Unha (Unitário)',20,true);
    create table client_profiles(id uuid primary key, full_name text, admin_hidden_at timestamptz);
    create table appointments(id uuid primary key default gen_random_uuid(), client_id uuid, service_name text default 'x', appointment_date date, start_time time default '09:00', duration_minutes integer default 90, status text default 'confirmed');
    create view occupied_appointments as select id, appointment_date, start_time, duration_minutes, status from appointments where status not in ('cancelled','no-show');
    create table schedule_time_overrides(override_date date, start_time time, is_available boolean);
    create table schedule_blocks(block_date date, start_time time, end_time time);
    create table business_closures(start_date date, end_date date);
    create function is_public_booking_holiday(p date) returns boolean language sql as $$ select false $$;
    create table push_admin_config(singleton boolean primary key default true, admin_user_id uuid);
    insert into push_admin_config values (true,'${ADMIN}');
    create table appointment_push_events(id uuid primary key default gen_random_uuid(), appointment_id uuid not null, event_type text not null,
      actor_user_id uuid not null, client_name text not null, service_name text not null, detail text);
  `);
  await db.exec(await sql('20261101120000_tuesday_2027_public_schedule_anchors.sql'));
  const foundation = await sql('20261129180000_mirian_ai_foundation.sql');
  const start = foundation.search(/create or replace function public\.list_client_available_starts/i);
  await db.exec(foundation.slice(start, foundation.indexOf('$$;', foundation.indexOf('$$', start) + 2) + 3).replaceAll('now()', NOW));
  await db.exec((await sql('20261225013756_admin_daily_notices.sql')).replaceAll('now()', NOW));
  return db;
}
const rows = async (db, query, args) => (await db.query(query, args)).rows;
const client = async (db, n, name, last, status = 'completed') => {
  await db.query('insert into client_profiles values ($1,$2,null)', [id(n), name]);
  if (last) await db.query('insert into appointments(client_id,appointment_date,status) values ($1,$2,$3)', [id(n), last, status]);
};
const run = async (db, day) => {
  await db.exec('delete from appointment_push_events');
  const [{n}] = await rows(db, 'select notify_admin_inactive_clients($1) n', [day]);
  return {n, detail: (await rows(db, 'select detail from appointment_push_events')).map((row) => row.detail)};
};

test('avisa aos 30 dias, repete uma vez 7 dias depois e para', async () => {
  const db = await setup();
  await client(db, 1, 'Ana', '2026-12-01');
  assert.equal((await run(db, '2026-12-30')).n, 0, '29 dias');
  assert.deepEqual(await run(db, '2026-12-31'), {n: 1, detail: ['Ana (30 dias)']});
  assert.equal((await run(db, '2026-12-31')).n, 0, 'não repete no mesmo dia');
  assert.equal((await run(db, '2027-01-06')).n, 0, '6 dias depois');
  assert.deepEqual(await run(db, '2027-01-07'), {n: 1, detail: ['Ana (37 dias)']});
  assert.equal((await run(db, '2027-01-14')).n, 0, 'só dois avisos');
  await db.close();
});

test('quem agendou no intervalo sai, e um novo atendimento recomeça a contagem', async () => {
  const db = await setup();
  await client(db, 1, 'Ana', '2026-12-01');
  await run(db, '2026-12-31');
  await db.query("insert into appointments(client_id,appointment_date) values ($1,'2027-01-10')", [id(1)]);
  assert.equal((await run(db, '2027-01-07')).n, 0, 'tem horário marcado');
  await db.exec("update appointments set status='completed' where appointment_date='2027-01-10'");
  assert.equal((await run(db, '2027-02-08')).n, 0);
  assert.equal((await run(db, '2027-02-09')).n, 1);
  await db.close();
});

test('junta tudo em um aviso e ignora quem nunca foi atendida, cancelou ou foi retirada da lista', async () => {
  const db = await setup();
  await client(db, 1, 'Ana', '2026-12-01'); await client(db, 2, 'Bia', '2026-11-01'); await client(db, 3, 'Carla', '2026-11-20');
  await client(db, 4, 'Duda', '2026-10-01'); await client(db, 5, 'Nova', null); await client(db, 6, 'Cancelou', '2026-11-01', 'cancelled');
  await client(db, 7, 'Retirada', '2026-11-01'); await db.query('update client_profiles set admin_hidden_at=now() where id=$1', [id(7)]);
  assert.deepEqual(await run(db, '2026-12-31'), {n: 4, detail: ['Ana (30 dias), Carla (41 dias), Bia (60 dias) e mais 1']});
  await db.close();
});

test('horários livres: hoje e resto da semana, só âncoras e sem os ocupados', async () => {
  const db = await setup();
  await db.exec("insert into appointments(service_name,appointment_date,start_time,duration_minutes) values ('Esmaltação','2027-01-06','09:00',90),('Reparo','2027-01-06','17:00',20)");
  await db.exec("insert into schedule_blocks values ('2027-01-07','00:00','23:59'),('2027-01-08','00:00','18:00'),('2027-01-09','08:30','23:59')");
  assert.equal((await rows(db, 'select notify_admin_free_slots() n'))[0].n, 5);
  assert.equal((await rows(db, "select detail from appointment_push_events where event_type='free_slots'"))[0].detail, 'Hoje: 11:00, 13:00, 19:00. Resto da semana: sex 19:00; sáb 07:00');
  await assert.rejects(db.query('select * from admin_list_free_slots()'), /Acesso restrito/);
  await db.exec("set test.admin='true'");
  assert.equal((await rows(db, 'select * from admin_list_free_slots()')).length, 5);
  await db.exec("insert into schedule_blocks select date '2027-01-06' + n, '00:00', '23:59' from generate_series(0,3) n; delete from appointment_push_events");
  assert.equal((await rows(db, 'select notify_admin_free_slots() n'))[0].n, 0, 'sem vaga, sem aviso');
  assert.equal((await rows(db, 'select 1 from appointment_push_events')).length, 0);
  await db.close();
});

test('a mensagem da Mirian já aparece no dia do aviso e não passa pelo robô', async () => {
  const {module: {getClientReactivationWhatsAppUrl, getDaysSinceLastVisit}} = await runnerImport(fileURLToPath(new URL('../src/features/admin/clientReactivation.ts', import.meta.url)), {configFile: false, logLevel: 'silent'});
  const person = (date, next = null) => ({name: 'Ana Souza', phone: '48999990000', appointments: [], nextAppointment: next, lastAppointment: {appointment_date: date}});
  const today = new Date(2026, 11, 31, 9);
  assert.equal(getDaysSinceLastVisit(person('2026-12-01'), today), 30);
  assert.match(getClientReactivationWhatsAppUrl(person('2026-12-01'), today), /^https:\/\/wa\.me\/5548999990000\?text=.*30%20dias/);
  assert.equal(getClientReactivationWhatsAppUrl(person('2026-12-02'), today), null);
  assert.equal(getClientReactivationWhatsAppUrl(person('2026-12-01', {}), today), null);
  const migrations = await sql('20261225013756_admin_daily_notices.sql') + await sql('20261225013821_admin_daily_notices_schedule.sql');
  assert.doesNotMatch(migrations, /whatsapp-robot|whatsapp_robot|create_client_notification|client_push/);
});
