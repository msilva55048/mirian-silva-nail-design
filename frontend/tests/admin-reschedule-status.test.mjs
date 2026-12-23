import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import ts from 'typescript';
import {formatDateForInput} from '../src/shared/domain.ts';

const db = new PGlite();
const schema = `
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
create function auth.role() returns text language sql as $$ select null::text $$;
create function public.is_admin() returns boolean language sql as $$ select true $$;
create table appointments(id uuid primary key default gen_random_uuid(), client_id uuid, appointment_date date, start_time time, status text, duration_minutes integer default 90,
 confirmation_sent_at timestamptz, reminder_24h_sent_at timestamptz, reminder_2h_sent_at timestamptz, satisfaction_sent_at timestamptz,
 cancellation_requested_at timestamptz,cancellation_confirmed_at timestamptz,cancellation_reason text);
create table client_maintenance_reminders(id uuid primary key default gen_random_uuid(),appointment_id uuid unique,client_id uuid,status text default 'pending',completed_at timestamptz default now(),processed_at timestamptz);
create table client_push_reminders(id uuid primary key default gen_random_uuid(),appointment_id uuid,client_id uuid,reminder_type text default 'two_hour',status text default 'pending',created_at timestamptz default now(),constraint client_push_reminders_appointment_id_reminder_type_key unique(appointment_id,reminder_type));
`;
await db.exec(schema);
const sql = await readFile(new URL('../supabase/migrations/20261114211439_admin_reschedule_status_integrity.sql', import.meta.url), 'utf8');
await db.exec(`
insert into appointments(id,appointment_date,start_time,status) values
('00000000-0000-4000-8000-000000000001','2099-01-02','09:00','confirmed'),
('00000000-0000-4000-8000-000000000002','2099-01-03','09:00','confirmed');
insert into client_push_reminders(appointment_id,status,created_at) values
('00000000-0000-4000-8000-000000000001','processed','2099-01-02T10:00:00Z'),
('00000000-0000-4000-8000-000000000002','processed','2099-01-02T10:00:00Z');`);
await db.exec(sql);
await db.exec(`create trigger appointments_capture_client_maintenance_completion after update of status on appointments for each row execute function capture_client_maintenance_completion();`);
after(() => db.close());
const insert = async (status, date = '2000-01-01') => (await db.query(`insert into appointments(appointment_date,start_time,status,confirmation_sent_at,reminder_2h_sent_at) values($1,'09:00',$2,now(),now()) returning id`, [date, status])).rows[0].id;
const row = async id => (await db.query('select * from appointments where id=$1', [id])).rows[0];
test('migration backfills only a proven original reminder occurrence and preserves changed-slot history', async()=>{
    const rows=(await db.query('select appointment_at,status from client_push_reminders order by appointment_id')).rows;
    assert.equal(rows.length,2);
    assert.equal(rows[0].appointment_at.toISOString(),'2099-01-02T12:00:00.000Z');
    assert.equal(rows[1].appointment_at,null);
    assert(rows.every(r=>r.status==='processed'));
});

test('active appointments moved before or after the original start remain scheduled and reset old markers', async () => {
    for (const status of ['pending', 'confirmed']) for (const date of ['2000-01-01', '2099-01-01']) {
        const id = await insert(status, date);
        await db.query(`update appointments set appointment_date='2099-01-02',start_time='13:00' where id=$1`, [id]);
        const saved = await row(id);
        assert.equal(saved.status, status);
        assert.equal(saved.confirmation_sent_at, null);
        assert.equal(saved.reminder_2h_sent_at, null);
        assert.equal((await db.query('select action from appointment_reschedule_audit where appointment_id=$1', [id])).rows[0].action, 'rescheduled');
    }
});
test('completed visits cannot move to a future date while retaining completed status', async () => {
    const id = await insert('completed');
    await assert.rejects(db.query(`update appointments set appointment_date='2099-01-02' where id=$1`, [id]), /reabertura/);
    assert.equal((await row(id)).status, 'completed');
    assert.equal((await row(id)).appointment_date.toISOString().slice(0, 10), '2000-01-01');
});
test('explicit reopening preserves the previous completion and updates exactly one existing row', async () => {
    const id = await insert('completed');
    await db.query(`insert into client_maintenance_reminders(appointment_id,status) values($1,'pending')`, [id]);
    await db.query(`update appointments set appointment_date='2099-01-02',start_time='13:00',status='confirmed' where id=$1`, [id]);
    assert.equal((await row(id)).status, 'confirmed');
    const audit = (await db.query('select * from appointment_reschedule_audit where appointment_id=$1', [id])).rows[0];
    assert.equal(audit.previous_state.status, 'completed');
    assert.equal(audit.new_state.status, 'confirmed');
    assert.equal(audit.action, 'reopened');
    assert.equal((await db.query('select count(*)::int as n from appointments where id=$1', [id])).rows[0].n, 1);
    assert.equal((await db.query('select status from client_maintenance_reminders where appointment_id=$1', [id])).rows[0].status, 'skipped');
});
test('cancelled/no-show stay terminal unless explicitly reopened', async () => {
    for (const status of ['cancelled', 'no-show']) {
        const id = await insert(status);
        await db.query(`update appointments set appointment_date='2099-01-02' where id=$1`, [id]);
        assert.equal((await row(id)).status, status);
        await db.query(`update appointments set status='confirmed' where id=$1`, [id]);
        assert.equal((await row(id)).status, 'confirmed');
    }
});
test('inserting a future completed visit is rejected, and reopening to the past is rejected', async () => {
    await assert.rejects(insert('completed', '2099-01-02'), /futuro/);
    const id = await insert('completed');
    await assert.rejects(db.query(`update appointments set status='confirmed' where id=$1`, [id]), /horário futuro/);
});
test('completion remains possible for finished appointments and does not close future reopened visits', async () => {
    const id = await insert('confirmed');
    await db.query(`update appointments set status='completed' where id=$1`, [id]);
    await db.query(`update appointments set appointment_date='2099-01-02',status='confirmed' where id=$1`, [id]);
    await db.exec(`update appointments set status='completed' where status in ('pending','confirmed') and ((appointment_date+start_time) at time zone 'America/Sao_Paulo')+make_interval(mins=>duration_minutes)<=now()`);
    assert.equal((await row(id)).status, 'confirmed');
});
test('a skipped completion follow-up is re-armed only when the reopened visit actually completes', async () => {
    const id = await insert('confirmed');
    await db.query(`insert into client_maintenance_reminders(appointment_id,status,completed_at,processed_at) values($1,'skipped','2000-01-01',now())`, [id]);
    await db.query(`update appointments set status='completed' where id=$1`, [id]);
    const reminder = (await db.query('select * from client_maintenance_reminders where appointment_id=$1', [id])).rows[0];
    assert.equal(reminder.status, 'pending');
    assert.equal(reminder.processed_at, null);
});
test('changing a service without rescheduling keeps completion evidence untouched', async () => {
    const id = await insert('completed');
    await db.query('update appointments set duration_minutes=120 where id=$1', [id]);
    assert.equal((await row(id)).status, 'completed');
    assert.notEqual((await row(id)).confirmation_sent_at, null);
    assert.equal((await db.query('select count(*)::int as n from appointment_reschedule_audit where appointment_id=$1', [id])).rows[0].n, 0);
});
test('an ordinary authenticated account cannot reopen a terminal appointment', async () => {
    const restricted = new PGlite();
    try {
        await restricted.exec(schema); await restricted.exec(sql);
        const id = (await restricted.query(`insert into appointments(appointment_date,start_time,status) values('2000-01-01','09:00','completed') returning id`)).rows[0].id;
        await restricted.exec(`grant usage on schema public to authenticated; grant select,update on appointments to authenticated;
            create or replace function public.is_admin() returns boolean language sql as $$ select false $$;
            set session authorization authenticated;`);
        await assert.rejects(restricted.query(`update appointments set appointment_date='2099-01-02',status='confirmed' where id=$1`,[id]), /autorização administrativa/);
        assert.equal((await restricted.query('select status from appointments where id=$1',[id])).rows[0].status,'completed');
    } finally { await restricted.close(); }
});
test('reminder uniqueness preserves old delivery rows and allows one reminder per new scheduled occurrence', async () => {
    const id = await insert('confirmed','2099-01-02');
    await db.query(`insert into client_push_reminders(appointment_id,status) values($1,'processed')`,[id]);
    for(const at of ['2099-01-02T12:00:00Z','2099-01-03T16:00:00Z']) {
        await db.query(`insert into client_push_reminders(appointment_id,appointment_at) values($1,$2)`,[id,at]);
        await assert.rejects(db.query(`insert into client_push_reminders(appointment_id,appointment_at) values($1,$2)`,[id,at]),/unique/);
    }
    const reminders=(await db.query('select status from client_push_reminders where appointment_id=$1',[id])).rows;
    assert.equal(reminders.length,3);
    assert.equal(reminders.filter(x=>x.status==='processed').length,1);
});

const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
const tree = ts.createSourceFile('App.tsx', app, 99, true, ts.ScriptKind.TSX);
function source(name) {let found;function walk(n) {if(ts.isFunctionDeclaration(n)&&n.name?.text===name)found=n.getText(tree);ts.forEachChild(n,walk);}walk(tree);assert(found);return ts.transpile(found);}
test('real ADM agenda and client display agree for a persisted reopened appointment, including Sunday', () => {
    const now = new Date('2026-11-14T12:00:00-03:00');
    const getDate = a => new Date(`${a.appointment_date}T${a.start_time}-03:00`);
    const show = new Function('adminNow', 'getAppointmentDateTime', source('shouldShowAppointmentInAdminAgenda')+';return shouldShowAppointmentInAdminAgenda;')(now,getDate);
    const display = new Function(source('getClientAppointmentDisplayStatus')+';return getClientAppointmentDisplayStatus;')();
    const a = {appointment_date: '2026-11-15', start_time: '13:00', status: 'confirmed', confirmation_sent_at: null};
    assert.equal(show(a), true);
    assert.equal(display(a).label, 'Agendado');
    assert.equal(show({...a,status:'completed'}), false);
});
test('actual save requires explicit terminal-state reopening and uses the row returned by the database', async () => {
    const calls = [], errors = [], asked = [];
    let persisted = null, agendaDate = null, reply;
    const selected = {id:'fixture',client_id:'c1',appointment_date:'2098-11-14',start_time:'09:00:00',status:'completed'};
    const response = {id:'fixture',appointment_date:'2099-11-15',start_time:'13:00:00',status:'confirmed',confirmation_sent_at:null};
    const params = {
        selectedAdminAppointment:selected,editSelectedService:{name:'Gel',duration_minutes:90},editAppointmentDate:'2099-11-15',editAppointmentTime:'13:00',
        editAppointmentName:'Cliente Teste',editAppointmentPhone:'48999999999',editAppointmentEmail:'',editAppointmentMusicTaste:'',
        appointmentConflicts:()=>false,formatDateForInput,formatBrazilianPhone:x=>x,getAppointmentDateTime:a=>new Date(`${a.appointment_date}T${a.start_time}`),
        setAppointmentEditError:value=>errors.push(value),setIsSavingAppointment:()=>{},setAppointmentConfirmation:value=>asked.push(value),
        supabase:{rpc:async(name,args)=>{calls.push([name,args]);return reply;}},
        setAppointments:update=>{persisted=update([selected])[0];},setSelectedAdminAppointment:()=>{},setAgendaDate:value=>{agendaDate=value;},
    };
    const save = new Function(...Object.keys(params),source('saveAppointmentChanges')+';return saveAppointmentChanges;')(...Object.values(params));

    // Reabrir um atendimento encerrado pede confirmação antes de gravar qualquer coisa.
    await save();
    assert.equal(calls.length,0);
    assert.equal(asked.find(Boolean).kind,'reopen');

    // Confirmado: grava com o estado esperado e usa a linha devolvida pelo banco.
    reply = {data:response,error:null};
    await save(true);
    assert.equal(calls[0][0],'admin_reschedule_appointment');
    assert.equal(calls[0][1].p_new_status,'confirmed');
    assert.equal(calls[0][1].p_expected_status,'completed');
    assert.equal(calls[0][1].p_expected_date,'2098-11-14');
    assert.equal(persisted,response);
    assert.equal(agendaDate,'2099-11-15');

    // Outra rotina mudou o agendamento: avisa e não altera a tela.
    persisted = null; errors.length = 0;
    reply = {data:null,error:{code:'PGRST116',message:'No rows updated'}};
    await save(true);
    assert.equal(persisted,null,'a concurrent completion/change must never be overwritten in local state');
    assert.match(errors.at(-1),/atualizado por outra rotina/);
});
