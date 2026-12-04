import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Client} from 'pg';

const here = new URL('.', import.meta.url);
const baselineUrl = new URL('../supabase/baseline/20261201_public_consolidated.sql', here);
const lunchMigrationUrl = new URL('../supabase/migrations/20261203160000_reserve_dynamic_lunch_slot.sql', here);
const personalMigrations = [
    new URL('../supabase/migrations/20261203190000_admin_personal_schedule_blocks.sql', here),
    new URL('../supabase/migrations/20261203210000_close_personal_block_bypasses.sql', here),
];
const expectedBaselineSha256 = 'ad84a030f2da414ecf0f382a0d61e777a16f6eb89ee5e2286169fb1f3b150d4d';
const adminId = '00000000-0000-4000-8000-000000000001';
const clientId = '00000000-0000-4000-8000-000000000002';
const profileId = '00000000-0000-4000-8000-000000000003';
const phone = '00000000000';
const fakeEmail = 'reversal-client@example.invalid';
const db = {
    host: process.env.PGHOST ?? '127.0.0.1',
    port: Number(process.env.PGPORT ?? 5432),
    database: process.env.PGDATABASE ?? 'postgres',
    user: process.env.PGUSER ?? 'postgres',
    password: process.env.PGPASSWORD,
    connectionTimeoutMillis: 10000,
    statement_timeout: 20000,
};
const date0 = new Date(Date.UTC(2042, 0, 1));
while (date0.getUTCDay() !== 1) date0.setUTCDate(date0.getUTCDate() + 1);
const dateAt = (days) => {
    const d = new Date(date0);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
};
const publicDate = dateAt(0);
const personalDate = dateAt(2);
const newAppointmentDate = dateAt(3);
const oldBlockDate = dateAt(5);
const holidayDate = dateAt(11);

async function query(sql, applicationName = 'personal-blocks-reversal') {
    const client = new Client({...db, application_name: applicationName});
    await client.connect();
    try { return await client.query(sql); }
    finally { await client.end(); }
}

async function asAuthenticated(userId, email, sql, applicationName) {
    const client = new Client({...db, application_name: applicationName});
    await client.connect();
    try {
        await client.query("select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claim.role','authenticated',false), set_config('request.jwt.claims',$2,false)",
            [userId, JSON.stringify({sub:userId,email,role:'authenticated'})]);
        await client.query('set role authenticated');
        return await client.query(sql);
    } finally { await client.end(); }
}
const admin = (sql, label='reversal-admin') => asAuthenticated(adminId,'mirian-admin-reversal@example.invalid',sql,label);
const customer = (sql, label='reversal-client') => asAuthenticated(clientId,fakeEmail,sql,label);

async function bootstrap() {
    const baseline = await readFile(baselineUrl,'utf8');
    const baselineHash = createHash('sha256').update(baseline).digest('hex');
    assert.equal(baselineHash,expectedBaselineSha256,'approved schema-only baseline hash');
    const webhookPattern = /^CREATE OR REPLACE TRIGGER "admin-web-push".*$/gm;
    assert.equal((baseline.match(webhookPattern) ?? []).length,1,'expected CI webhook trigger');
    const safeTrigger = 'CREATE OR REPLACE TRIGGER "admin-web-push" AFTER INSERT ON "public"."appointment_push_events" FOR EACH ROW EXECUTE FUNCTION "supabase_functions"."http_request"(' +
      "'http://127.0.0.1/disabled', 'POST', '{\"Content-type\":\"application/json\",\"x-push-webhook-secret\":\"disabled\"}', '{}', '5000');";
    const safeBaseline = baseline.replace(webhookPattern,safeTrigger);
    await query("create extension if not exists pgcrypto;\n" +
      "do $$ begin\n" +
      " if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;\n" +
      " if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;\n" +
      " if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;\n" +
      "end $$;\ncreate schema auth;\ncreate table auth.users(id uuid primary key);\n" +
      "create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;\n" +
      "create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role',true),'') $$;\n" +
      "create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;\n" +
      "grant usage on schema auth to anon,authenticated,service_role;\n" +
      "grant execute on function auth.uid(),auth.role(),auth.jwt() to anon,authenticated,service_role;\n" +
      "create schema supabase_functions;\ncreate function supabase_functions.http_request() returns trigger language plpgsql as $$ begin return new; end $$;");
    await query(safeBaseline,'reversal-baseline-import');
    // Reconstruct the already-published 12:30 state only inside this disposable CI database.
    await query(await readFile(lunchMigrationUrl,'utf8'),'reversal-fixture-existing-lunch-rule');
    await query("insert into auth.users(id) values ('"+adminId+"'),('"+clientId+"');\n" +
      "insert into public.client_profiles(id,user_id,full_name,phone,phone_digits) values ('"+profileId+"','"+clientId+"','Cliente de Reversao Ficticio','"+phone+"','"+phone+"');\n" +
      "insert into public.admin_users(user_id) values ('"+adminId+"');\n" +
      "insert into public.services(name,description,duration_minutes,price_cents,is_active) values ('Servico Homologacao','Servico ficticio de CI',60,0,true);",'reversal-fictional-seed');
    console.log('PASS PostgreSQL 17 schema bootstrap; baseline '+baselineHash);
}

async function ruleSnapshot() {
    const r = await query("select jsonb_build_object(" +
      "'functions',(select jsonb_agg(jsonb_build_object('identity',p.oid::regprocedure::text,'definition',pg_get_functiondef(p.oid)) order by p.oid) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('client_booking_start_allowed','waitlist_released_slot_is_eligible','validate_client_anchor_boundaries','reject_public_lunch_start','reject_public_sunday_appointments'))," +
      "'triggers',(select jsonb_agg(jsonb_build_object('name',t.tgname,'definition',pg_get_triggerdef(t.oid,true)) order by t.tgname) from pg_trigger t where not t.tgisinternal and t.tgrelid='public.appointments'::regclass and t.tgname in ('appointments_reject_public_lunch_start','appointments_reject_public_sunday','appointments_validate_client_anchor_boundaries'))) as rules");
    return JSON.stringify(r.rows[0].rules);
}

async function applyMigrations() {
    const rulesBefore = await ruleSnapshot();
    for (let i=0;i<personalMigrations.length;i++) await query(await readFile(personalMigrations[i],'utf8'),'reversal-personal-migration-'+(i+1));
    assert.equal(await ruleSnapshot(),rulesBefore,'existing 12:30, Sunday, anchor, and waitlist definitions remain unchanged');
    const version = await query("select split_part(current_setting('server_version'),'.',1)::int as major");
    assert.equal(version.rows[0].major,17);
    console.log('PASS only the two personal-block migrations; scheduling and waitlist rules unchanged');
}

async function snapshot() {
    const r=await query("select jsonb_build_object("+
      "'appointments',(select coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]'::jsonb) from public.appointments a),"+
      "'blocks',(select coalesce(jsonb_agg(to_jsonb(b) order by b.id),'[]'::jsonb) from public.schedule_blocks b),"+
      "'holidays',(select coalesce(jsonb_agg(to_jsonb(h) order by h.holiday_date),'[]'::jsonb) from public.booking_holidays h),"+
      "'unlocks',(select coalesce(jsonb_agg(to_jsonb(e) order by e.holiday_date,e.start_time,e.end_time),'[]'::jsonb) from public.booking_holiday_block_exceptions e)) as data");
    return JSON.stringify(r.rows[0].data);
}

async function run() {
    await bootstrap();
    await applyMigrations();

    await admin("select * from public.admin_create_personal_schedule_block('"+personalDate+"','10:00','11:00','Compromisso pessoal ficticio');",'reversal-create-personal');
    await customer("select public.create_my_appointment('Servico Homologacao','"+publicDate+"','09:00');",'reversal-public-booking');
    await admin("select * from public.admin_create_client_appointment('"+profileId+"','Cliente de Reversao Ficticio','"+phone+"',null,'Servico Homologacao','"+newAppointmentDate+"','09:00',60,0);",'reversal-admin-booking');

    await assert.rejects(customer("select public.create_my_appointment('Servico Homologacao','"+personalDate+"','10:30');",'reversal-public-conflict'),/bloque|dispon|conflit|hor.rio/i);
    await assert.rejects(admin("insert into public.appointments(client_id,client_name,client_phone,service_name,appointment_date,start_time,duration_minutes,status) values ('"+profileId+"','Tentativa Ficticia','"+phone+"','Servico Homologacao','"+personalDate+"','10:30',60,'confirmed');",'reversal-admin-conflict'),/conflit|compromisso|bloque/i);
    console.log('PASS legitimate appointments created; overlapping customer/admin bookings rejected');

    await admin("insert into public.schedule_blocks(block_date,start_time,end_time,reason) values ('"+oldBlockDate+"','14:00','15:00','Bloqueio convencional ficticio');",'reversal-old-block-create');
    await admin("delete from public.schedule_blocks where block_date='"+oldBlockDate+"' and reason='Bloqueio convencional ficticio';",'reversal-old-block-delete');
    await admin("update public.appointments set musical_taste='Alteracao administrativa ficticia' where appointment_date='"+newAppointmentDate+"' and start_time='09:00';",'reversal-old-admin-update');
    const updateCheck=await query("select count(*)::int as n from public.appointments where appointment_date='"+newAppointmentDate+"' and musical_taste='Alteracao administrativa ficticia'");
    assert.equal(updateCheck.rows[0].n,1,'previous admin update operation remains available');

    await query("insert into public.booking_holidays(holiday_date,holiday_name,scope,legal_basis) values ('"+holidayDate+"','Feriado ficticio','Nacional','Fixture de CI');\n"+
      "insert into public.schedule_blocks(block_date,start_time,end_time,reason) values ('"+holidayDate+"','00:00','23:59','Feriado automatico ficticio');");
    await admin("select * from public.admin_create_personal_schedule_block('"+holidayDate+"','17:00','18:00','Feriado automatico compromisso pessoal ficticio');",'reversal-holiday-personal');
    await admin("delete from public.schedule_blocks where block_date='"+holidayDate+"' and reason='Feriado automatico ficticio';",'reversal-holiday-unlock');
    const holidayState=await query("select (select count(*)::int from public.booking_holidays where holiday_date='"+holidayDate+"') as holiday_count,"+
      "(select count(*)::int from public.booking_holiday_block_exceptions where holiday_date='"+holidayDate+"') as unlock_count,"+
      "(select count(*)::int from public.schedule_blocks where block_date='"+holidayDate+"' and is_personal_commitment) as personal_count");
    assert.deepEqual(holidayState.rows[0],{holiday_count:1,unlock_count:1,personal_count:1});
    await customer("select public.create_my_appointment('Servico Homologacao','"+holidayDate+"','09:00');",'reversal-book-unlocked-holiday');
    console.log('PASS holiday and explicit unlock retained alongside personal commitment');

    const publicRows=await customer("select * from public.client_schedule_blocks where block_date='"+personalDate+"' order by start_time",'reversal-previous-public-view');
    assert.ok(publicRows.rows.some((r)=>r.start_time==='10:00'&&r.end_time==='11:00'),'previous public UI still sees the blocked interval');
    assert.ok(publicRows.rows.every((r)=>!Object.hasOwn(r,'reason')&&!Object.hasOwn(r,'is_personal_commitment')),'public view omits private reason and category');
    const privateRows=await customer("select id,block_date,start_time,end_time,reason from public.schedule_blocks where block_date='"+personalDate+"'",'reversal-private-base-table');
    assert.equal(privateRows.rowCount,0,'ordinary authenticated client cannot read private reason');
    await admin("select id,block_date,start_time,end_time,reason,created_at from public.schedule_blocks where block_date='"+personalDate+"'",'reversal-previous-admin-select');
    const grants=await query("select has_column_privilege('anon','public.schedule_blocks','reason','SELECT') as anon_reason,has_column_privilege('authenticated','public.schedule_blocks','is_personal_commitment','SELECT') as category_to_clients");
    assert.deepEqual(grants.rows[0],{anon_reason:false,category_to_clients:false});
    console.log('PASS old frontend reads, admin paths, and reason privacy');

    const beforeRollback=await snapshot();
    const schema=await query("select exists(select 1 from information_schema.columns where table_schema='public' and table_name='schedule_blocks' and column_name='is_personal_commitment') as personal_column,"+
      "exists(select 1 from pg_trigger where tgname='appointments_guard_personal_block_conflict') as conflict_guard,"+
      "exists(select 1 from pg_policy where polrelid='public.schedule_blocks'::regclass and polname='Publico pode consultar bloqueios') as public_reason_policy");
    assert.deepEqual(schema.rows[0],{personal_column:true,conflict_guard:true,public_reason_policy:false});
    console.log('SIMULATED frontend rollback: keep DB migrations; no DELETE, DROP, data restore, or insecure grant');

    const adminReads=await admin('select id,block_date,start_time,end_time,reason,created_at from public.schedule_blocks order by block_date,start_time','reversal-after-rollback-admin');
    assert.ok(adminReads.rowCount>=2,'old admin still sees personal and conventional blocks');
    await customer("select * from public.client_schedule_blocks where block_date='"+personalDate+"'",'reversal-after-rollback-public');
    assert.equal(await snapshot(),beforeRollback,'appointments, blocks, holidays, and unlocks are unchanged by frontend rollback');

    const overlaps=await query("select count(*)::int as n from public.appointments a join public.schedule_blocks b on b.block_date=a.appointment_date and b.is_personal_commitment "+
      "and coalesce(a.status,'') not in ('cancelled','canceled','cancelado','no_show','no-show') and a.start_time<b.end_time "+
      "and a.start_time+make_interval(mins=>greatest(30,coalesce(a.duration_minutes,0)))>b.start_time");
    assert.equal(overlaps.rows[0].n,0,'no appointment overlap');
    assert.equal((await query("select count(*)::int as n from public.appointments where appointment_date in ('"+publicDate+"','"+newAppointmentDate+"','"+holidayDate+"')")).rows[0].n,3);
    assert.equal((await query("select count(*)::int as n from public.schedule_blocks where is_personal_commitment")).rows[0].n,2);
    console.log('PASS all appointments, personal blocks, holiday and unlock preserved; no overlap');
    console.log('RESULT isolated PostgreSQL 17 frontend-reversal test: PASS');
}
await run();
