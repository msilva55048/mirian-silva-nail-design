import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Client} from 'pg';

const here = new URL('.', import.meta.url);
const baselineUrl = new URL('../supabase/baseline/20261201_public_consolidated.sql', here);
const migrations = [
    new URL('../supabase/migrations/20261203160000_reserve_dynamic_lunch_slot.sql', here),
    new URL('../supabase/migrations/20261203190000_admin_personal_schedule_blocks.sql', here),
    new URL('../supabase/migrations/20261203210000_close_personal_block_bypasses.sql', here),
];
const expectedBaselineSha256 = 'ad84a030f2da414ecf0f382a0d61e777a16f6eb89ee5e2286169fb1f3b150d4d';
const adminId = '00000000-0000-4000-8000-000000000001';
const clientId = '00000000-0000-4000-8000-000000000002';
const profileId = '00000000-0000-4000-8000-000000000003';
const fakeEmail = 'personal-blocks-ci@example.invalid';
const clientPhone = '00000000000';
const connection = {
    host: process.env.PGHOST ?? '127.0.0.1',
    port: Number(process.env.PGPORT ?? 5432),
    database: process.env.PGDATABASE ?? 'postgres',
    user: process.env.PGUSER ?? 'postgres',
    password: process.env.PGPASSWORD,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 20_000,
};

function makeClient(applicationName) {
    return new Client({...connection, application_name: applicationName});
}

async function withClient(fn, applicationName = 'personal-blocks-ci') {
    const client = makeClient(applicationName);
    await client.connect();
    try {
        return await fn(client);
    } finally {
        await client.end().catch(() => {});
    }
}

async function query(text, applicationName) {
    return withClient((client) => client.query(text), applicationName);
}

function credentials(userId, email) {
    const claims = JSON.stringify({sub: userId, email, role: 'authenticated'}).replaceAll("'", "''");
    return `select set_config('request.jwt.claim.sub','${userId}',false);
select set_config('request.jwt.claim.role','authenticated',false);
select set_config('request.jwt.claims','${claims}',false);
set role authenticated;`;
}

const adminSetup = credentials(adminId, 'mirian-admin-homolog@example.invalid');
const clientSetup = credentials(clientId, fakeEmail);
const adminCall = (sql) => `${adminSetup}\n${sql}`;
const clientCall = (sql) => `${clientSetup}\n${sql}`;

function isoDate(date) {
    return date.toISOString().slice(0, 10);
}

const monday = new Date(Date.UTC(2041, 0, 1));
while (monday.getUTCDay() !== 1) monday.setUTCDate(monday.getUTCDate() + 1);
// A deterministic future week keeps the test reproducible and outside seeded holidays.
monday.setUTCDate(monday.getUTCDate() + 52 * 7);
const date = (offset) => {
    const value = new Date(monday);
    value.setUTCDate(value.getUTCDate() + offset);
    return isoDate(value);
};
const fixture = {
    publicCreate: date(0),
    blockFirst: date(1),
    adminCreate: date(10),
    adminReschedule: date(2),
    twoBlocks: date(3),
    blockEdit: date(4),
    blockRemoval: date(5),
    publicReschedule: date(7),
    blockOtherDate: date(8),
    appointmentOtherDate: date(9),
    holiday: date(11),
};
const appointmentIds = {
    adminReschedule: '10000000-0000-4000-8000-000000000001',
    blockEdit: '10000000-0000-4000-8000-000000000002',
    blockRemoval: '10000000-0000-4000-8000-000000000003',
    publicReschedule: '10000000-0000-4000-8000-000000000004',
    differentDate: '10000000-0000-4000-8000-000000000005',
};

async function waitForSleep(monitor, applicationName) {
    for (let attempt = 0; attempt < 100; attempt += 1) {
        const result = await monitor.query(
            `select count(*)::int as n
               from pg_stat_activity
              where application_name = $1
                and state = 'active'
                and query ilike '%pg_sleep%'`,
            [applicationName],
        );
        if (result.rows[0].n === 1) return;
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`Holder session ${applicationName} did not reach the synchronization point.`);
}

async function race({label, holderSetupSql, holderActionSql, contenderSql, contenderMustFail, errorPattern = /conflict|conflit|indispon|dispon.vel|bloquead/i}) {
    const appName = `pb_${label.replaceAll('-', '_')}_holder`;
    const holder = makeClient(appName);
    const monitor = makeClient(`pb_${appName}_monitor`);
    await holder.connect();
    await monitor.connect();
    let holderTransaction = false;
    let holderFailure;
    try {
        await holder.query(adminId === '' ? 'select 1' : `select set_config('application_name','${appName}',false)`);
        await holder.query(holderSetupSql);
        await holder.query('BEGIN');
        holderTransaction = true;
        await holder.query(holderActionSql);
        const holderCompletion = (async () => {
            await holder.query('select pg_sleep(2)');
            await holder.query('COMMIT');
            holderTransaction = false;
        })().catch((error) => {
            holderFailure = error;
            throw error;
        });
        await waitForSleep(monitor, appName);

        let contenderError;
        try {
            await query(contenderSql, `pb_${label.replaceAll('-', '_')}_contender`);
        } catch (error) {
            contenderError = error;
        }
        await holderCompletion;
        if (holderFailure) throw holderFailure;

        if (contenderMustFail) {
            assert.ok(contenderError, `${label}: expected the competing transaction to be rejected`);
            assert.match(contenderError.message, errorPattern, `${label}: unexpected conflict reason`);
        } else if (contenderError) {
            throw new Error(`${label}: legitimate competing operation was rejected: ${contenderError.message}`);
        }
        console.log(`PASS ${label}`);
    } catch (error) {
        if (holderTransaction) await holder.query('ROLLBACK').catch(() => {});
        throw error;
    } finally {
        await Promise.all([holder.end().catch(() => {}), monitor.end().catch(() => {})]);
    }
}

async function assertCount(label, sql, expected) {
    const result = await query(sql);
    assert.equal(Number(result.rows[0].n), expected, label);
}

async function bootstrap() {
    const baseline = await readFile(baselineUrl, 'utf8');
    const baselineHash = createHash('sha256').update(baseline).digest('hex');
    assert.equal(baselineHash, expectedBaselineSha256, 'approved structural baseline SHA-256');

    const triggerPattern = /^CREATE OR REPLACE TRIGGER "admin-web-push".*$/gm;
    const triggerMatches = baseline.match(triggerPattern) ?? [];
    assert.equal(triggerMatches.length, 1, 'exactly one external notification trigger is present for neutralization');
    const safeTrigger = `CREATE OR REPLACE TRIGGER "admin-web-push" AFTER INSERT ON "public"."appointment_push_events" FOR EACH ROW EXECUTE FUNCTION "supabase_functions"."http_request"('http://127.0.0.1/disabled', 'POST', '{"Content-type":"application/json","x-push-webhook-secret":"disabled"}', '{}', '5000');`;
    const safeBaseline = baseline.replace(triggerPattern, safeTrigger);
    assert.notEqual(safeBaseline, baseline, 'the staged baseline neutralizes notification delivery');

    await query(`create extension if not exists pgcrypto;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select nullif(current_setting('request.jwt.claim.role', true), '')
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid(), auth.role(), auth.jwt() to anon, authenticated, service_role;
create schema supabase_functions;
create function supabase_functions.http_request() returns trigger language plpgsql as $$ begin return new; end $$;`);
    await query(safeBaseline, 'personal-blocks-baseline-import');
    for (const [index, migrationUrl] of migrations.entries()) {
        await query(await readFile(migrationUrl, 'utf8'), `personal-blocks-migration-${index + 1}`);
    }

    const preflight = await query(`select json_build_object(
      'server_version', current_setting('server_version'),
      'server_major', split_part(current_setting('server_version'), '.', 1)::integer,
      'webhook_noop_stub', exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='supabase_functions' and p.proname='http_request' and pg_get_functiondef(p.oid) like '%return new%'),
      'webhook_trigger_neutralized', exists (select 1 from pg_trigger where tgname='admin-web-push' and pg_get_triggerdef(oid) like '%127.0.0.1/disabled%' and not tgisinternal),
      'lunch_booking_guard', exists (select 1 from pg_proc where oid=to_regprocedure('public.client_booking_start_allowed(date,time without time zone,text,integer,uuid)') and pg_get_functiondef(oid) like '%12:30%'),
      'lunch_trigger', exists (select 1 from pg_trigger where tgrelid='public.appointments'::regclass and tgname='appointments_reject_public_lunch_start' and not tgisinternal),
      'waitlist_lunch_guard', exists (select 1 from pg_proc where oid=to_regprocedure('public.waitlist_released_slot_is_eligible(date,time without time zone,integer,uuid)') and pg_get_functiondef(oid) like '%12:30%'),
      'personal_column', exists (select 1 from information_schema.columns where table_schema='public' and table_name='schedule_blocks' and column_name='is_personal_commitment' and is_nullable='NO'),
      'personal_create_rpc', to_regprocedure('public.admin_create_personal_schedule_block(date,time without time zone,time without time zone,text)') is not null,
      'personal_update_rpc', to_regprocedure('public.admin_update_personal_schedule_block(uuid,date,time without time zone,time without time zone,text)') is not null,
      'personal_delete_rpc', to_regprocedure('public.admin_delete_personal_schedule_block(uuid)') is not null,
      'personal_list_rpc', to_regprocedure('public.admin_list_schedule_blocks(date)') is not null,
      'appointment_interval_lock_trigger', exists (select 1 from pg_trigger where tgrelid='public.appointments'::regclass and tgname='appointments_lock_personal_block_writes' and not tgisinternal),
      'appointment_conflict_guard_trigger', exists (select 1 from pg_trigger where tgrelid='public.appointments'::regclass and tgname='appointments_guard_personal_block_conflict' and not tgisinternal),
      'admin_reschedule_has_personal_check', exists (select 1 from pg_proc where proname='admin_reschedule_appointment' and pg_get_functiondef(oid) like '%is_personal_commitment%'),
      'anon_reason_private', not has_column_privilege('anon','public.schedule_blocks','reason','SELECT'),
      'authenticated_reason_column_for_admin', has_column_privilege('authenticated','public.schedule_blocks','reason','SELECT'),
      'public_schedule_blocks_policy_absent', not exists (select 1 from pg_policy where polrelid='public.schedule_blocks'::regclass and polname='Publico pode consultar bloqueios'),
      'admin_schedule_blocks_policy_retained', exists (select 1 from pg_policy where polrelid='public.schedule_blocks'::regclass and polname='ADM gerencia bloqueios' and pg_get_expr(polqual, polrelid) like '%is_mirian_admin%'),
      'authenticated_block_date_read', has_column_privilege('authenticated','public.schedule_blocks','block_date','SELECT'),
      'authenticated_status_update', has_column_privilege('authenticated','public.appointments','status','UPDATE'),
      'authenticated_interval_update', has_column_privilege('authenticated','public.appointments','appointment_date','UPDATE')
    ) as checks`);
    const checks = preflight.rows[0].checks;
    assert.equal(checks.server_major, 17, `PostgreSQL major version: ${checks.server_version}`);
    console.log(`PASS PostgreSQL ${checks.server_version}`);
    const required = Object.entries(checks).filter(([key]) => key !== 'server_version' && key !== 'server_major');
    const failed = required.filter(([, value]) => value !== true).map(([key]) => key);
    assert.deepEqual(failed, [], `migration definitions, triggers, or privileges missing: ${failed.join(', ')}`);
    console.log('PASS migration definitions, conflict triggers, and administrative/privacy privileges');
    console.log(`PASS structural baseline SHA-256 ${baselineHash}`);
    console.log('PASS notification webhook neutralized; no production URL or credential configured');

    const emptyTables = await query(`select
      (select count(*) from auth.users)::int as users,
      (select count(*) from public.client_profiles)::int as profiles,
      (select count(*) from public.admin_users)::int as admins,
      (select count(*) from public.services)::int as services,
      (select count(*) from public.appointments)::int as appointments,
      (select count(*) from public.schedule_blocks)::int as blocks,
      (select count(*) from public.booking_holidays)::int as holidays`);
    assert.deepEqual(Object.values(emptyTables.rows[0]).map(Number), [0, 0, 0, 0, 0, 0, 0], 'schema-only baseline has no business rows');
    console.log('PASS empty structural baseline; no production records loaded');
    await query(`insert into auth.users(id) values ('${adminId}'),('${clientId}');
insert into public.client_profiles(id,user_id,full_name,phone,phone_digits)
values ('${profileId}','${clientId}','Cliente Concorrencia Ficticia','${clientPhone}','${clientPhone}');
insert into public.admin_users(user_id) values ('${adminId}');
insert into public.services(name,description,duration_minutes,price_cents,is_active)
values ('Servico Homologacao','Servico ficticio de laboratorio',60,0,true);`, 'personal-blocks-fictional-seed');
}

async function verifyScenarios() {
    await race({
        label: 'public-create-before-block',
        holderSetupSql: clientSetup,
        holderActionSql: `select public.create_my_appointment('Servico Homologacao','${fixture.publicCreate}','09:00');`,
        contenderSql: adminCall(`select * from public.admin_create_personal_schedule_block('${fixture.publicCreate}','09:30','10:30','Teste ficticio concorrente');`),
        contenderMustFail: true,
        errorPattern: /conflit/i,
    });
    await race({
        label: 'block-before-public-create',
        holderSetupSql: adminSetup,
        holderActionSql: `select * from public.admin_create_personal_schedule_block('${fixture.blockFirst}','09:00','10:00','Teste ficticio concorrente');`,
        contenderSql: clientCall(`select public.create_my_appointment('Servico Homologacao','${fixture.blockFirst}','09:00');`),
        contenderMustFail: true,
        errorPattern: /dispon.vel|bloquead|conflit/i,
    });
    await race({
        label: 'admin-create-before-block',
        holderSetupSql: adminSetup,
        holderActionSql: `select * from public.admin_create_client_appointment('${profileId}','Cliente Concorrencia Ficticia','${clientPhone}',null,'Servico Homologacao','${fixture.adminCreate}','09:00',60,0);`,
        contenderSql: adminCall(`select * from public.admin_create_personal_schedule_block('${fixture.adminCreate}','09:00','10:00','Teste ficticio concorrente');`),
        contenderMustFail: true,
        errorPattern: /conflit/i,
    });
    await query(adminCall(`insert into public.appointments(id,client_name,client_phone,service_name,appointment_date,start_time,duration_minutes,status) values ('${appointmentIds.adminReschedule}','Admin Ficticia','${clientPhone}','Esmaltacao em gel','${fixture.adminReschedule}','09:00',60,'confirmed');`));
    await race({
        label: 'admin-reschedule-before-block',
        holderSetupSql: adminSetup,
        holderActionSql: `select * from public.admin_reschedule_appointment('${appointmentIds.adminReschedule}','confirmed','${fixture.adminReschedule}','09:00','Admin Ficticia','${clientPhone}',null,null,'Esmaltacao em gel','${fixture.adminReschedule}','10:30',60,null);`,
        contenderSql: adminCall(`select * from public.admin_create_personal_schedule_block('${fixture.adminReschedule}','10:30','11:30','Teste ficticio concorrente');`),
        contenderMustFail: true,
        errorPattern: /conflit/i,
    });
    await race({
        label: 'two-personal-blocks',
        holderSetupSql: adminSetup,
        holderActionSql: `select * from public.admin_create_personal_schedule_block('${date(3)}','08:00','09:00','Primeiro bloqueio ficticio');`,
        contenderSql: adminCall(`select * from public.admin_create_personal_schedule_block('${date(3)}','10:00','11:00','Segundo bloqueio ficticio');`),
        contenderMustFail: false,
    });
    await query(adminCall(`select * from public.admin_create_personal_schedule_block('${fixture.blockEdit}','12:00','13:00','Bloqueio a editar');`));
    const blockId = (await query(`select id from public.schedule_blocks where block_date='${fixture.blockEdit}' and is_personal_commitment`)).rows[0].id;
    await race({
        label: 'block-edit-before-appointment',
        holderSetupSql: adminSetup,
        holderActionSql: `select * from public.admin_update_personal_schedule_block('${blockId}','${fixture.blockEdit}','12:30','13:30','Bloqueio editado');`,
        contenderSql: adminCall(`insert into public.appointments(id,client_name,client_phone,service_name,appointment_date,start_time,duration_minutes,status) values ('${appointmentIds.blockEdit}','Admin Ficticia','${clientPhone}','Gel','${fixture.blockEdit}','12:30',30,'confirmed');`),
        contenderMustFail: true,
        errorPattern: /dispon.vel|bloquead|conflit/i,
    });
    await query(adminCall(`select * from public.admin_create_personal_schedule_block('${fixture.blockRemoval}','14:00','15:00','Bloqueio a remover');`));
    const removalId = (await query(`select id from public.schedule_blocks where block_date='${fixture.blockRemoval}' and is_personal_commitment`)).rows[0].id;
    await race({
        label: 'block-remove-before-appointment',
        holderSetupSql: adminSetup,
        holderActionSql: `select public.admin_delete_personal_schedule_block('${removalId}');`,
        contenderSql: adminCall(`insert into public.appointments(id,client_name,client_phone,service_name,appointment_date,start_time,duration_minutes,status) values ('${appointmentIds.blockRemoval}','Admin Ficticia','${clientPhone}','Gel','${fixture.blockRemoval}','14:00',60,'confirmed');`),
        contenderMustFail: false,
    });
    await query(adminCall(`insert into public.appointments(id,client_id,client_name,client_phone,service_name,appointment_date,start_time,duration_minutes,status) values ('${appointmentIds.publicReschedule}','${profileId}','Cliente Concorrencia Ficticia','${clientPhone}','Esmaltacao em gel','${fixture.publicReschedule}','09:00',60,'pending');`));
    await race({
        label: 'public-reschedule-before-block',
        holderSetupSql: clientSetup,
        holderActionSql: `select public.reschedule_my_appointment('${appointmentIds.publicReschedule}','${fixture.publicReschedule}','11:00');`,
        contenderSql: adminCall(`select * from public.admin_create_personal_schedule_block('${fixture.publicReschedule}','11:00','12:00','Teste ficticio concorrente');`),
        contenderMustFail: true,
        errorPattern: /conflit/i,
    });
    await race({
        label: 'different-dates',
        holderSetupSql: adminSetup,
        holderActionSql: `select * from public.admin_create_personal_schedule_block('${fixture.blockOtherDate}','08:00','09:00','Outro dia ficticio');`,
        contenderSql: adminCall(`insert into public.appointments(id,client_name,client_phone,service_name,appointment_date,start_time,duration_minutes,status) values ('${appointmentIds.differentDate}','Admin Ficticia','${clientPhone}','Gel','${fixture.appointmentOtherDate}','09:00',60,'confirmed');`),
        contenderMustFail: false,
    });
    await query(`insert into public.booking_holidays(holiday_date,holiday_name,scope,legal_basis) values ('${fixture.holiday}','Feriado ficticio','Nacional','Fixture de homologacao');
insert into public.schedule_blocks(block_date,start_time,end_time,reason) values ('${fixture.holiday}','00:00','23:59','Feriado automatico ficticio');`);
    await query(adminCall(`select * from public.admin_create_personal_schedule_block('${fixture.holiday}','17:00','18:00','Compromisso pessoal ficticio');`));
    const holidayState = await query(`select count(*) filter(where is_personal_commitment)::int as personal,count(*)::int as total from public.schedule_blocks where block_date='${fixture.holiday}'`);
    assert.deepEqual(holidayState.rows[0], {personal: 1, total: 2}, 'holiday and personal block rows remain distinct');
    console.log('PASS conventional-holiday-and-personal-blocks');

    await assertCount('scenario 1 keeps the winning appointment and rejects overlapping block', `select count(*)::int as n from public.appointments where appointment_date='${fixture.publicCreate}' and start_time='09:00' and status not in ('cancelled','canceled','cancelado','no_show','no-show')`, 1);
    await assertCount('scenario 2 keeps block and has no rejected appointment', `select count(*)::int as n from public.appointments where appointment_date='${fixture.blockFirst}'`, 0);
    await assertCount('scenario 3 preserves legitimate admin appointment', `select count(*)::int as n from public.appointments where appointment_date='${fixture.adminCreate}' and start_time='09:00'`, 1);
    await assertCount('scenario 4 preserves legitimate administrative reschedule', `select count(*)::int as n from public.appointments where id='${appointmentIds.adminReschedule}' and appointment_date='${fixture.adminReschedule}' and start_time='10:30'`, 1);
    await assertCount('scenario 5 keeps both non-overlapping blocks', `select count(*)::int as n from public.schedule_blocks where block_date='${date(3)}' and is_personal_commitment`, 2);
    await assertCount('scenario 6 keeps edited block without inserting conflicting appointment', `select count(*)::int as n from public.schedule_blocks where block_date='${fixture.blockEdit}' and start_time='12:30' and end_time='13:30' and is_personal_commitment`, 1);
    await assertCount('scenario 6 did not insert rejected appointment', `select count(*)::int as n from public.appointments where id='${appointmentIds.blockEdit}'`, 0);
    await assertCount('scenario 7 preserves removal and legitimate appointment', `select count(*)::int as n from public.appointments where id='${appointmentIds.blockRemoval}' and start_time='14:00'`, 1);
    await assertCount('scenario 8 preserves legitimate public reschedule', `select count(*)::int as n from public.appointments where id='${appointmentIds.publicReschedule}' and start_time='11:00'`, 1);
    await assertCount('scenario 9 keeps independent operations on different dates', `select count(*)::int as n from public.schedule_blocks where block_date='${fixture.blockOtherDate}' and is_personal_commitment`, 1);
    await assertCount('scenario 9 preserves unrelated appointment', `select count(*)::int as n from public.appointments where id='${appointmentIds.differentDate}'`, 1);
    const finalChecks = await query(`select
      (select count(*)::int from public.appointments a join public.schedule_blocks b on b.block_date=a.appointment_date and b.is_personal_commitment and coalesce(a.status,'') not in ('cancelled','canceled','cancelado','no_show','no-show') and a.start_time < b.end_time and a.start_time + make_interval(mins=>greatest(30,coalesce(a.duration_minutes,0))) > b.start_time) as overlaps,
      (select count(*)::int from pg_stat_activity where wait_event_type='Lock' and datname=current_database() and pid<>pg_backend_pid()) as lock_waiters`);
    assert.deepEqual(finalChecks.rows[0], {overlaps: 0, lock_waiters: 0}, 'no overlapping appointments or persistent lock waits');
    console.log('PASS no-overlap-no-stuck-locks');
    console.log('PASS no lost appointments, no involuntary updates, and legitimate reschedules preserved');
    console.log('RESULT PostgreSQL 17 concurrency scenarios: 11/11 passed');
}

await bootstrap();

const rlsProbeDate = '2098-11-17';
await query(adminCall(`select * from public.admin_create_personal_schedule_block('${rlsProbeDate}','10:00','11:00','Fictitious lab reason');`));
const adminCanReadReason = await withClient(async (client) => {
    await client.query(adminSetup);
    return client.query(`select count(*)::int as n from public.schedule_blocks where block_date='${rlsProbeDate}' and reason='Fictitious lab reason'`);
}, 'personal-blocks-admin-rls-probe');
const clientCanReadReason = await withClient(async (client) => {
    await client.query(clientSetup);
    return client.query(`select count(*)::int as n from public.schedule_blocks where block_date='${rlsProbeDate}'`);
}, 'personal-blocks-client-rls-probe');
assert.equal(adminCanReadReason.rows[0].n, 1, 'admin RLS permits the administrator to read the reason');
assert.equal(clientCanReadReason.rows[0].n, 0, 'ordinary authenticated user cannot read personal block or reason');
console.log('PASS RLS keeps block reasons visible to the admin and private from ordinary clients');
await verifyScenarios();
