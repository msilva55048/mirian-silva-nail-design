import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {canServiceUseClientStart, getClientBookingStartContext} from '../src/shared/dynamicSchedule.ts';

const booked = (date) => [{id: '1', date, startTime: '10:30', durationMinutes: 90, status: 'confirmed'}];
const gel = 'Esmaltação em Gel no Pé';
const offered = (date, name, minutes) => canServiceUseClientStart(720, minutes, getClientBookingStartContext(date, booked(date)), name);

test('site: no service can start at 12:00 on Tuesdays from 2027', () => {
  assert.equal(offered('2027-01-05', gel, 90), false);
  assert.equal(offered('2027-01-05', 'Esmaltação em Gel com Blindagem', 90), false);
  assert.equal(offered('2027-01-05', 'Reparo de Unha (Unitário)', 20), false);
  assert.equal(offered('2027-01-06', gel, 90), offered('2027-01-13', gel, 90), 'other weekdays unchanged');
});

test('database: same rule for booking, direct writes and waitlist', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth; create role anon; create role authenticated; create role service_role;
      create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
      create function public.is_admin() returns boolean language sql as $$ select false $$;
      create function public.client_booking_start_allowed_before_lunch_reservation(date,time,text,integer,uuid)
        returns boolean language sql as $$ select true $$;
      create function public.waitlist_released_slot_is_eligible_before_lunch_reservation(date,time,integer,uuid)
        returns boolean language sql as $$ select true $$;
      create table public.appointments(appointment_date date, start_time time, service_name text);
    `);
    await db.exec(await readFile(new URL('../supabase/migrations/20261229234000_close_tuesday_noon.sql', import.meta.url), 'utf8'));
    const allowed = async (date, time, name) => (await db.query(
      'select client_booking_start_allowed($1,$2,$3,90,null) as ok', [date, time, name])).rows[0].ok;
    assert.equal(await allowed('2027-01-05', '12:00', gel), false);
    assert.equal(await allowed('2027-01-05', '13:30', gel), true);
    assert.equal(await allowed('2027-01-06', '12:00', gel), true);
    assert.equal(await allowed('2026-12-29', '12:00', gel), true);
    assert.equal(await allowed('2027-01-05', '12:00', 'Reparo de Unha (Unitário)'), false);
    assert.equal(await allowed('2027-01-05', '12:30', gel), false, 'lunch stays reserved');
    const insert = (date, name) => db.query('insert into public.appointments values ($1,$2,$3)', [date, '12:00', name]);
    await assert.rejects(insert('2027-01-05', gel), /terças/);
    await assert.rejects(insert('2027-01-05', 'Reparo de Unha (Unitário)'), /terças/);
    await insert('2027-01-06', gel);
    const eligible = async (date, minutes) => (await db.query(
      `select waitlist_released_slot_is_eligible($1,'12:00',$2,null) as ok`, [date, minutes])).rows[0].ok;
    assert.equal(await eligible('2027-01-05', 90), false);
    assert.equal(await eligible('2027-01-05', 20), false);
  } finally { await db.close(); }
});
