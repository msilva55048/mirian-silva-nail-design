import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const migrationUrl = new URL('../supabase/migrations/20261203160000_reserve_dynamic_lunch_slot.sql', import.meta.url);

test('database blocks public 12:30 booking, rescheduling and waitlist offers but preserves admin booking', async () => {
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
            create function public.is_admin() returns boolean language sql as $$
                select coalesce(current_setting('test.admin', true) = 'true', false)
            $$;
            create function public.client_booking_start_allowed(date, time without time zone, text, integer, uuid default null)
                returns boolean language sql security definer as $$ select true $$;
            create function public.waitlist_released_slot_is_eligible(date, time without time zone, integer, uuid default null)
                returns boolean language sql stable security definer as $$ select true $$;
            create table public.appointments(
                id bigint generated always as identity primary key,
                appointment_date date not null,
                start_time time not null,
                status text not null default 'confirmed'
            );
            create table public.waitlist_opportunities(
                id bigint generated always as identity primary key,
                status text not null,
                start_time time not null,
                updated_at timestamptz not null default now()
            );
            insert into public.waitlist_opportunities(status, start_time)
            values ('open', '12:30'), ('open', '13:00');
            insert into public.appointments(appointment_date, start_time)
            values ('2026-12-07', '12:30');
        `);

        await db.exec(await readFile(migrationUrl, 'utf8'));

        for (const date of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']) {
            for (const duration of [20, 30, 60, 90, 120, 180]) {
                const blocked = await db.query(
                    'select public.client_booking_start_allowed($1, $2, $3, $4, null) as allowed',
                    [date, '12:30', 'Qualquer serviço', duration],
                );
                assert.equal(blocked.rows[0].allowed, false, `${date} ${duration}m`);
            }
            const regular = await db.query(
                'select public.client_booking_start_allowed($1, $2, $3, $4, null) as allowed',
                [date, '12:00', 'Serviço regular', 30],
            );
            assert.equal(regular.rows[0].allowed, true, `${date} other dynamic time`);
        }

        const waitlistBlocked = await db.query(
            'select public.waitlist_released_slot_is_eligible($1, $2, $3, null) as allowed',
            ['2026-12-09', '12:30', 60],
        );
        const waitlistPreserved = await db.query(
            'select public.waitlist_released_slot_is_eligible($1, $2, $3, null) as allowed',
            ['2026-12-09', '13:00', 60],
        );
        assert.equal(waitlistBlocked.rows[0].allowed, false);
        assert.equal(waitlistPreserved.rows[0].allowed, true);

        await db.exec("select set_config('test.admin', 'false', false)");
        await assert.rejects(db.query(
            "insert into public.appointments(appointment_date, start_time) values ('2026-12-08', '12:30')",
        ), /reservado para o almoco/);
        await db.exec("insert into public.appointments(appointment_date, start_time) values ('2026-12-08', '12:00')");

        await db.exec("select set_config('test.admin', 'true', false)");
        await db.exec("insert into public.appointments(appointment_date, start_time) values ('2026-12-08', '12:30')");
        await db.exec("insert into public.waitlist_opportunities(status, start_time) values ('open', '12:30')");

        const opportunities = await db.query('select start_time::text, status from public.waitlist_opportunities order by id');
        assert.deepEqual(opportunities.rows, [
            {start_time: '12:30:00', status: 'cancelled'},
            {start_time: '13:00:00', status: 'open'},
            {start_time: '12:30:00', status: 'cancelled'},
        ]);
        const appointments = await db.query('select appointment_date::text, start_time::text from public.appointments order by id');
        assert.deepEqual(appointments.rows, [
            {appointment_date: '2026-12-07', start_time: '12:30:00'},
            {appointment_date: '2026-12-08', start_time: '12:00:00'},
            {appointment_date: '2026-12-08', start_time: '12:30:00'},
        ]);
    } finally {
        await db.close();
    }
});
