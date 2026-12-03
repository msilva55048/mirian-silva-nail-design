import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {getPublicBaseStartMinutes} from '../src/shared/publicSchedule.ts';

test('corrective SQL and real create/reschedule RPCs follow official dates and repair rules',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create role anon;
   create role authenticated;
   create role service_role;
   create schema auth;
   create function auth.uid() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
   create function public.is_admin() returns boolean language sql as $$ select false $$;
   create table client_profiles(id uuid primary key,user_id uuid,full_name text,phone text,email text);
   insert into client_profiles values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','Teste','synthetic','synthetic');
   create table services(id bigint primary key,name text,duration_minutes integer,price_cents integer);
   insert into services values(1,'Normal',30,100),(2,'Reparo de Unha (Unitário)',20,100),(3,'Esmaltação Básica',30,100);
   create table appointments(id uuid primary key default gen_random_uuid(),client_id uuid,client_name text,client_phone text,client_email text,service_name text,appointment_date date,start_time time,duration_minutes integer,price_cents integer,status text);
   create table schedule_time_overrides(override_date date,start_time time,is_available boolean);
   create table schedule_blocks(block_date date,start_time time,end_time time);
   create function public.waitlist_released_slot_is_eligible(date, time without time zone, integer, uuid default null)
    returns boolean language sql stable security definer as $$ select true $$;
   create table public.waitlist_opportunities(status text, start_time time, updated_at timestamptz default now());
   insert into services values(80,'Longo',90,100),(81,'Uma hora',60,100);`);
  const old=await readFile(new URL('../supabase/migrations/20260908180000_dynamic_repair_slots.sql',import.meta.url),'utf8');
  // Only this synthetic database freezes the clock for repeatable 2026 fixtures.
  await db.exec(old.replaceAll('now()',"timestamptz '2026-09-08T12:00:00Z'"));
  await db.exec(await readFile(new URL('../supabase/migrations/20260908200000_correct_public_booking_schedule.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20260908220000_final_public_booking_schedule.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20260908230000_dynamic_appointment_end_slots.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20260916120000_start_client_grid_on_october_2.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261203160000_reserve_dynamic_lunch_slot.sql',import.meta.url),'utf8'));
  const allowed=async(date,time,duration=30,name='Normal')=>(await db.query('select client_booking_start_allowed($1,$2,$3,$4,null) as ok',[date,time,name,duration])).rows[0].ok;
  const create=async(date,time,name='Normal')=>(await db.query('select create_my_appointment($1,$2,$3) as id',[name,date,time])).rows[0].id;
  let lastId;
  for(const date of ['2026-10-18','2026-10-19','2026-10-20','2026-10-21','2026-10-22','2026-10-23','2026-10-24','2026-10-25','2026-10-26','2026-10-27','2026-10-31','2026-11-01','2026-11-02','2026-11-07','2026-11-08']){
   const expected=getPublicBaseStartMinutes(date);
   assert.deepEqual((await db.query('select client_booking_base_start_minutes($1) as starts',[date])).rows[0].starts,expected);
   for(const min of [420,540,660,780,1020,1140,1170,1260]){
    await db.exec('truncate appointments');
    const time=String(Math.floor(min/60)).padStart(2,'0')+':'+String(min%60).padStart(2,'0');
    const expectedAtAnchor = expected.includes(min);
    const serviceName = min === 780 ? 'Esmaltação Básica' : 'Normal';
    assert.equal(await allowed(date,time,30,serviceName),expectedAtAnchor,`${date} ${time}`);
    if(expected.includes(min)){
     lastId=await create(date,time,serviceName);
     await db.query('select reschedule_my_appointment($1,$2,$3)',[lastId,date,time]);
    } else await assert.rejects(create(date,time));
   }
  }
  lastId=await create('2026-10-27','07:00');
  for (const closedDate of ['2026-10-21','2026-10-22','2026-10-23','2026-10-24','2026-10-25','2026-10-26','2026-11-01','2026-11-08']) {
   await db.query('insert into schedule_time_overrides values($1,$2,true)',[closedDate,'09:00']);
   await db.query("insert into appointments(service_name,appointment_date,start_time,duration_minutes,status) values('Reparo de Unha (Unitário)',$1,'09:00',20,'confirmed')",[closedDate]);
   assert.equal(await allowed(closedDate,'09:00'),false);
   assert.equal(await allowed(closedDate,'09:30',20,'Reparo de Unha (Unitário)'),false);
   await assert.rejects(create(closedDate,'09:00'));
   await assert.rejects(db.query('select reschedule_my_appointment($1,$2,$3)',[lastId,closedDate,'09:00']));
  }
  await assert.rejects(db.query('select reschedule_my_appointment($1,$2,$3)',[lastId,'2026-11-01','07:00']));
  await db.exec("insert into schedule_time_overrides values('2026-11-01','07:00',true)");
  assert.equal(await allowed('2026-11-01','07:00'),false);
  await db.exec('truncate appointments,schedule_time_overrides');
  await create('2026-10-27','19:00','Reparo de Unha (Unitário)');
   assert.equal(await allowed('2026-10-27','19:30',30),true);
  await create('2026-10-27','19:30','Reparo de Unha (Unitário)');
   assert.equal(await allowed('2026-10-27','20:00'),true);
  await db.exec("insert into schedule_time_overrides values('2026-10-27','20:00',true)");
   assert.equal(await allowed('2026-10-27','19:30'),true);
  await db.exec('truncate appointments,schedule_time_overrides');
  const repair=await create('2026-10-31','09:00','Reparo de Unha (Unitário)');
  assert.equal((await db.query('select duration_minutes from appointments where id=$1',[repair])).rows[0].duration_minutes,20);
  assert.equal(await allowed('2026-10-31','09:20'),false);
  await assert.rejects(db.query('select reschedule_my_appointment($1,$2,$3)',[repair,'2026-10-31','09:30'])); // no self-generated move
  await create('2026-10-31','09:30','Reparo de Unha (Unitário)');
  assert.equal(await allowed('2026-10-31','10:00',60),true);
  assert.equal(await allowed('2026-10-31','10:00',120),false);
  await db.exec("insert into schedule_time_overrides values('2026-10-31','10:30',true)");
  assert.equal(await allowed('2026-10-31','10:00',60),false);
  assert.equal(await allowed('2026-10-31','10:00',30),true);

   await db.exec("insert into services values(8,'Esmaltação',90,100),(4,'Longo',150,100),(5,'Futuro',180,100),(6,'Duas horas',120,100),(7,'Uma hora',60,100)");
  for (const [name,end,fit,tooLong] of [['Esmaltação','08:30','Normal','Esmaltação'],['Longo','09:30','Esmaltação','Duas horas'],['Futuro','10:00','Uma hora','Esmaltação']]) {
   await db.exec('truncate appointments,schedule_time_overrides');
   await create('2026-10-27','07:00',name);
   assert.equal(await allowed('2026-10-27',end),true);
   await assert.rejects(create('2026-10-27',end,tooLong));
    if (tooLong === 'Duas horas') await assert.rejects(create('2026-10-27','13:00',tooLong));
    else await create('2026-10-27','13:00',tooLong);
   await create('2026-10-27',end,fit);
   if (end!=='08:30') await assert.rejects(create('2026-10-27','09:00'));
   await create('2026-10-27','11:00');
  }
  await db.exec('truncate appointments,schedule_time_overrides');
  await create('2026-10-27','09:00');
  await create('2026-10-27','09:30','Uma hora');
  assert.equal(await allowed('2026-10-27','10:30',30),true);
  assert.equal(await allowed('2026-10-27','10:30',60),false);
  const movable=await create('2026-10-27','17:00');
  await db.query('select reschedule_my_appointment($1,$2,$3)',[movable,'2026-10-27','10:30']);
  await db.exec("insert into schedule_time_overrides values('2026-10-27','10:30',true)");
  assert.equal(await allowed('2026-10-27','10:30',120),true);
  await db.exec("update schedule_time_overrides set is_available=false");
  assert.equal(await allowed('2026-10-27','10:30',30),false);
  assert.equal(await allowed('2026-10-27','12:30',30),false);
  await create('2026-10-27','11:00','Longo');
  await assert.rejects(create('2026-10-27','12:30','Normal'));
  const rescheduleTarget = await create('2026-10-27','07:00','Normal');
  await assert.rejects(db.query('select reschedule_my_appointment($1,$2,$3)',[rescheduleTarget,'2026-10-27','12:30']));
  await db.exec('truncate appointments,schedule_time_overrides');
  await create('2026-10-27','11:00','Uma hora');
  assert.equal(await allowed('2026-10-27','12:00',30),true);
 } finally {await db.close();}
});
