import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {getWaitlistTimeGroups, keepWaitlistTimes} from '../src/shared/waitlistTimes.ts';

const sql = (name) => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');
const CLIENT = '00000000-0000-4000-8000-0000000000c1';
const ADMIN = '00000000-0000-4000-8000-0000000000a1';
const NOW = "timestamptz '2027-01-01T12:00:00Z'"; // relógio fixo: sexta, 01/01/2027, 09:00 em São Paulo

async function setup() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create function public.is_mirian_admin() returns boolean language sql as $$ select false $$;
    create function public.is_admin() returns boolean language sql as $$ select coalesce(current_setting('test.admin', true) = 'true', false) $$;
    create table services(id bigint primary key, name text, duration_minutes integer, is_active boolean default true);
    insert into services values (1,'Esmaltação em Gel com Blindagem',90,true),(3,'Reparo de Unha (Unitário)',20,true);
    create table client_profiles(id uuid primary key, full_name text, user_id uuid);
    create function waitlist_date_is_closed(date) returns boolean language sql as $$ select false $$;
    create function waitlist_week_start(p date) returns date language sql as $$ select p - extract(dow from p)::int $$;
    create function create_my_waitlist_request(bigint, date) returns int language sql as $$ select 1 $$;
    create function admin_create_waitlist_request(uuid, bigint, date) returns int language sql as $$ select 1 $$;
    insert into client_profiles values ('${CLIENT}','Cliente Teste','${CLIENT}');
    create table appointments(id uuid primary key default gen_random_uuid(), client_id uuid, service_name text, appointment_date date, start_time time,
      duration_minutes integer, status text default 'confirmed', waitlist_release_version bigint default 0);
    create view occupied_appointments as select id, appointment_date, start_time, duration_minutes, status from appointments where status not in ('cancelled','no-show');
    create table schedule_time_overrides(override_date date, start_time time, is_available boolean);
    create table schedule_blocks(block_date date, start_time time, end_time time);
    create table business_closures(start_date date, end_date date);
    create function is_public_booking_holiday(p date) returns boolean language sql as $$ select p = date '2027-01-01' $$;
    create table waiting_list_requests(id uuid primary key default gen_random_uuid(), client_id uuid, service_id bigint,
      service_name_snapshot text, selected_date date, week_start date, week_end date, source text, expires_at timestamptz, status text default 'active', updated_at timestamptz default now());
    create table waitlist_opportunities(id uuid primary key default gen_random_uuid(), source_appointment_id uuid, release_event_version bigint,
      service_id bigint, service_name_snapshot text, appointment_date date, start_time time, duration_minutes integer, status text,
      expires_at timestamptz, updated_at timestamptz default now(), unique(source_appointment_id, release_event_version));
    create table push_admin_config(singleton boolean primary key default true, admin_user_id uuid);
    insert into push_admin_config values (true,'${ADMIN}');
    create table appointment_push_events(id uuid primary key default gen_random_uuid(), appointment_id uuid not null, event_type text not null,
      actor_user_id uuid not null, client_name text not null, service_name text not null, source_transaction_id bigint not null default txid_current(),
      constraint appointment_push_events_event_type_check check (event_type in ('created')),
      unique(appointment_id, event_type, source_transaction_id));
    create function waitlist_released_slot_is_eligible(date, time, integer, uuid default null) returns boolean language sql as $$ select true $$;
  `);
  await db.exec(await sql('20261101120000_tuesday_2027_public_schedule_anchors.sql'));
  const foundation = await sql('20261129180000_mirian_ai_foundation.sql');
  const start = foundation.search(/create or replace function public\.list_client_available_starts/i);
  const bodyEnd = foundation.indexOf('$$;', foundation.indexOf('$$', start) + 2) + 3;
  await db.exec(foundation.slice(start, bodyEnd).replaceAll('now()', NOW));
  await db.exec((await sql('20261224235824_waitlist_admin_matches.sql')).replaceAll('now()', NOW));
  await db.exec((await sql('20261225012014_waitlist_preferred_times.sql')).replaceAll('now()', NOW));
  await db.exec(await sql('20261225000715_waitlist_fulfilled_by_any_booking.sql'));
  await db.exec(`create trigger release after insert or update of status, appointment_date, start_time on appointments
    for each row execute function capture_waitlist_released_slot();`);
  return db;
}
const rows = async (db, query, args) => (await db.query(query, args)).rows;
const notify = async (db) => (await rows(db, 'select notify_admin_waitlist_matches() n'))[0].n;
const fillWeek = (db) => db.exec("insert into schedule_blocks select date '2027-01-03' + n, '00:00', '23:59' from generate_series(0,6) n");
const ALL_TIMES = ['07:00','08:30','09:00','10:30','11:00','13:00','13:30','15:30','17:00','17:30','19:00','19:30'];
const ask = (db, service = 1, from = '2027-01-03', times = ALL_TIMES) => db.query(
  'insert into waiting_list_requests(client_id,service_id,week_start,week_end,preferred_times) values ($1,$2,$3::date,$3::date+6,$4::time[])', [CLIENT, service, from, times && `{${times}}`]);

test('vaga cancelada volta a ser registrada fora de uma troca, e a troca continua ignorada', async () => {
  const db = await setup();
  await db.exec("insert into appointments(service_name,appointment_date,start_time,duration_minutes) values ('Esmaltação em Gel com Blindagem','2027-01-06','09:00',90),('Esmaltação em Gel com Blindagem','2027-01-06','11:00',90)");
  await db.exec("update appointments set status='cancelled' where start_time='09:00'");
  assert.equal((await rows(db, "select 1 from waitlist_opportunities where status='open'")).length, 1);
  await db.exec("begin; select set_config('app.admin_swap_appointments','on',true); update appointments set status='cancelled' where start_time='11:00'; commit;");
  assert.equal((await rows(db, 'select 1 from waitlist_opportunities')).length, 1);
  await db.close();
});

test('avisa a Mirian uma vez por vaga, conta vaga já livre e avisa de novo se ela reabrir', async () => {
  const db = await setup();
  await fillWeek(db);
  await db.exec("delete from schedule_blocks where block_date='2027-01-06'; insert into schedule_blocks values ('2027-01-06','10:30','23:59'),('2027-01-06','00:00','09:00')");
  await ask(db);
  assert.equal(await notify(db), 1);
  const [event] = await rows(db, 'select event_type, client_name, detail, actor_user_id from appointment_push_events');
  assert.deepEqual(event, {event_type: 'waitlist_match', client_name: 'Cliente Teste', detail: '06/01 às 09:00', actor_user_id: ADMIN});
  assert.equal(await notify(db), 0, 'não repete');
  await db.exec("insert into appointments(service_name,appointment_date,start_time,duration_minutes) values ('Esmaltação em Gel Básica','2027-01-06','09:00',90)");
  assert.equal(await notify(db), 0);
  await db.exec("update appointments set status='cancelled'");
  assert.equal(await notify(db), 1, 'serviço com nome antigo também libera a vaga');
  await db.close();
});

test('muitas vagas viram um único aviso resumido', async () => {
  const db = await setup();
  await ask(db);
  assert.equal(await notify(db), 1);
  const [{detail}] = await rows(db, 'select detail from appointment_push_events');
  assert.match(detail, /^04\/01 às 07:00, 04\/01 às 09:00, 04\/01 às 11:00, 04\/01 às 13:00 e mais \d+$/);
  await db.close();
});

test('esmaltação só entra em âncora; reparo aceita horário dinâmico', async () => {
  const db = await setup();
  await db.exec("insert into appointments(service_name,appointment_date,start_time,duration_minutes) values ('Reparo de Unha (Unitário)','2027-01-06','17:00',20)");
  await ask(db, 1); await ask(db, 3);
  const at = async (service) => (await rows(db, "select slot_time::text t from waitlist_slot_matches() where slot_date='2027-01-06' and service_name like $1", [service])).map((r) => r.t.slice(0, 5));
  assert.ok((await at('Reparo%')).includes('17:30'));
  assert.ok((await rows(db, "select 1 from list_client_available_starts('2027-01-06','Esmaltação em Gel com Blindagem',90) where start_time='17:30'")).length === 1, 'a grade geral permitiria');
  assert.deepEqual(await at('Esmalta%'), ['07:00', '09:00', '11:00', '13:00', '19:00']);
  await db.close();
});

test('pedido vencido é encerrado sem aviso e só o ADM consulta as vagas', async () => {
  const db = await setup();
  await ask(db, 1, '2026-12-20');
  assert.equal(await notify(db), 0);
  assert.equal((await rows(db, 'select status from waiting_list_requests'))[0].status, 'expired');
  await assert.rejects(db.query('select * from admin_list_waitlist_matches()'), /Acesso restrito/);
  await db.exec("set test.admin='true'");
  assert.equal((await rows(db, 'select * from admin_list_waitlist_matches()')).length, 0);
  await db.close();
});

test('marcar o mesmo serviço na semana, por qualquer caminho, tira a cliente da lista', async () => {
  const db = await setup();
  const status = async () => (await rows(db, 'select status from waiting_list_requests'))[0].status;
  const book = async (service, date, client = CLIENT, state = 'confirmed') => (await rows(db,
    "insert into appointments(client_id,service_name,appointment_date,start_time,duration_minutes,status) values ($1,$2,$3,'09:00',90,$4) returning id", [client, service, date, state]))[0].id;
  const gel = 'Esmaltação em Gel com Blindagem';
  const before = await book(gel, '2027-01-08');
  await ask(db);
  await db.query("update appointments set status='completed' where id=$1", [before]);
  assert.equal(await status(), 'active', 'horário anterior ao pedido não conta');
  await book('Reparo de Unha (Unitário)', '2027-01-06');
  assert.equal(await status(), 'active', 'outro serviço');
  await book(gel, '2027-01-06', ADMIN);
  assert.equal(await status(), 'active', 'outra cliente');
  await book(gel, '2027-01-07', CLIENT, 'cancelled');
  assert.equal(await status(), 'active', 'cancelado');
  const other = await book(gel, '2027-01-12');
  assert.equal(await status(), 'active', 'outra semana');
  await db.query("update appointments set appointment_date='2027-01-05' where id=$1", [other]);
  assert.equal(await status(), 'fulfilled', 'remarcado para a semana pedida');
  await db.exec('delete from waiting_list_requests'); await ask(db);
  await book(gel, '2027-01-09');
  assert.equal(await status(), 'fulfilled', 'novo horário');
  assert.equal(await notify(db), 0, 'não avisa mais');
  await db.close();
});

test('só avisa vaga no horário escolhido, em qualquer dia da semana', async () => {
  const db = await setup();
  const slots = async () => (await rows(db, "select to_char(slot_date,'DD/MM') || ' ' || to_char(slot_time,'HH24:MI') s from waitlist_slot_matches() order by slot_date, slot_time")).map((r) => r.s);
  await ask(db, 1, '2027-01-03', ['17:00']);
  assert.deepEqual(await slots(), ['04/01 17:00', '06/01 17:00', '07/01 17:00', '08/01 17:00']);
  await db.exec("insert into schedule_blocks select date '2027-01-03' + n, '16:00', '19:00' from generate_series(0,6) n");
  assert.equal(await notify(db), 0, 'há vagas em outros horários, mas não no dela');
  await db.exec("delete from schedule_blocks where block_date='2027-01-07'");
  assert.equal(await notify(db), 1);
  assert.equal((await rows(db, 'select detail from appointment_push_events'))[0].detail, '07/01 às 17:00');
  await db.close();
});

test('pedido sem horário não avisa até a Mirian informar', async () => {
  const db = await setup();
  await ask(db, 1, '2027-01-03', null);
  assert.equal(await notify(db), 0);
  const [{id}] = await rows(db, 'select id from waiting_list_requests');
  await assert.rejects(db.query("select admin_set_waitlist_times($1, '{09:00}')", [id]), /Acesso restrito/);
  await db.exec("set test.admin='true'");
  await assert.rejects(db.query("select admin_set_waitlist_times($1, '{}')", [id]), /pelo menos um horário/);
  await db.query("select admin_set_waitlist_times($1, '{09:00}')", [id]);
  assert.equal(await notify(db), 1);
  await db.close();
});

test('cadastro grava a semana e os horários, e continua aceitando a chamada antiga', async () => {
  const db = await setup();
  await db.exec("set test.admin='true'");
  const [row] = await rows(db, "select week_start::text, week_end::text, preferred_times::text from admin_create_waitlist_request(p_client_id => $1, p_service_id => 1, p_selected_date => '2027-01-06', p_preferred_times => '{17:00,19:00}')", [CLIENT]);
  assert.deepEqual(row, {week_start: '2027-01-03', week_end: '2027-01-09', preferred_times: '{17:00:00,19:00:00}'});
  await assert.rejects(db.query("select admin_create_waitlist_request($1, 1, '2027-01-13', '{}')", [CLIENT]), /pelo menos um horário/);
  assert.equal((await rows(db, "select preferred_times from admin_create_waitlist_request(p_client_id => $1, p_service_id => 3, p_selected_date => '2027-01-06')", [CLIENT]))[0].preferred_times, null);
  await db.close();
});

test('tela oferece os horários da semana e separa a terça de 2027', () => {
  assert.deepEqual(getWaitlistTimeGroups('2027-01-06', '2026-12-24'), [
    {label: 'Segunda, quarta, quinta, sexta e sábado', times: ['07:00', '09:00', '11:00', '13:00', '17:00', '19:00']},
    {label: 'Terça-feira', times: ['08:30', '10:30', '13:30', '15:30', '17:30', '19:30']},
  ]);
  assert.deepEqual(getWaitlistTimeGroups('2026-12-26', '2026-12-26').map((g) => g.times), [['07:00', '09:00', '11:00', '13:00']], 'só restou o sábado');
  assert.deepEqual(keepWaitlistTimes(['09:00', '10:30'], '2026-12-29', '2026-12-24'), ['09:00']);
});

test('agendamento da rotina troca o aviso às clientes pelo aviso à Mirian', async () => {
  const schedule = await sql('20261224235913_waitlist_admin_alerts_schedule.sql');
  assert.match(schedule, /cron\.unschedule\(jobid\)[^;]*'waitlist-opportunity-push'/);
  assert.match(schedule, /cron\.schedule\('waitlist-admin-alerts', '\*\/5 \* \* \* \*'/);
  const edge = await readFile(new URL('../supabase/functions/admin-web-push/index.ts', import.meta.url), 'utf8');
  assert.match(edge, /event_type === "waitlist_match"[\s\S]*Vaga para a lista de espera/);
});
