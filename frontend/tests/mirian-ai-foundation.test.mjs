import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
import {PGlite} from "@electric-sql/pglite";

const migrationPath = new URL("../supabase/migrations/20261129180000_mirian_ai_foundation.sql", import.meta.url);
const migration = await readFile(migrationPath, "utf8");
const functionStart = migration.indexOf("create or replace function public.list_admin_available_starts(");
const functionEnd = migration.indexOf("\n$$;", functionStart) + "\n$$;".length;
assert.ok(functionStart >= 0 && functionEnd > functionStart, "admin availability RPC exists in the migration");
const adminAvailabilityFunction = migration.slice(functionStart, functionEnd);

function saoPauloDate(offsetDays = 0) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date()).filter((part) => part.type !== "literal").map(({ type, value }) => [type, value]));
  const date = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + offsetDays));
  return date.toISOString().slice(0, 10);
}

function nextDateMatching(predicate, startOffset = 1, endOffset = 14) {
  for (let offset = startOffset; offset <= endOffset; offset += 1) {
    const date = saoPauloDate(offset);
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (predicate(weekday, date)) return date;
  }
  throw new Error("Could not find a future date for this schedule test.");
}

const nextRegularWeekday = () => nextDateMatching((day, date) => day >= 1 && day <= 5 && !(date >= "2027-01-01" && day === 2));
const nextSaturday = () => nextDateMatching((day) => day === 6);
const nextSunday = () => nextDateMatching((day) => day === 0);
const next2027Tuesday = () => nextDateMatching((day, date) => day === 2 && date >= "2027-01-01", 1, 3_700);
const pastSaoPauloDate = () => saoPauloDate(-7);

test("schedule regression fixtures stay ahead of São Paulo time and avoid the Tuesday override", () => {
  const today = saoPauloDate();
  const weekday = nextRegularWeekday();
  const saturday = nextSaturday();
  const sunday = nextSunday();
  const tuesday = next2027Tuesday();
  assert.ok(weekday > today);
  assert.ok(saturday > today);
  assert.ok(sunday > today);
  assert.ok(tuesday > today && tuesday >= "2027-01-01");
  assert.notEqual(new Date(`${weekday}T12:00:00Z`).getUTCDay(), 2);
  assert.equal(new Date(`${saturday}T12:00:00Z`).getUTCDay(), 6);
  assert.equal(new Date(`${sunday}T12:00:00Z`).getUTCDay(), 0);
  assert.equal(new Date(`${tuesday}T12:00:00Z`).getUTCDay(), 2);
  assert.ok(pastSaoPauloDate() < today);
});

async function createDatabase() {
  const db = new PGlite();
  await db.exec(`
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select '11111111-1111-1111-1111-111111111111'::uuid $$;
    create table public.test_admin (allowed boolean not null);
    insert into public.test_admin values (true);
    create function public.is_admin() returns boolean language sql stable as $$ select allowed from public.test_admin limit 1 $$;
    create table public.business_closures (start_date date, end_date date);
    create table public.schedule_time_overrides (override_date date, start_time time, is_available boolean);
    create table public.occupied_appointments (id uuid, appointment_date date, start_time time, duration_minutes integer, status text);
    create table public.schedule_blocks (block_date date, start_time time, end_time time);
  `);
  await db.exec(adminAvailabilityFunction);
  return db;
}

async function starts(db, date, service = "Esmaltação em gel", duration = 60, excluded = null) {
  const result = await db.query(`
    select to_char(start_time, 'HH24:MI') as start_time
    from public.list_admin_available_starts($1::date, $2::text, $3::integer, $4::uuid)
  `, [date, service, duration, excluded]);
  return result.rows.map((row) => row.start_time);
}

test("Mirian AI admin schedule RPC mirrors weekday, weekend and 13:00 service limits", async () => {
  const db = await createDatabase();
  try {
    const weekdayDate = nextRegularWeekday();
    const weekday = await starts(db, weekdayDate);
    assert.deepEqual(weekday.slice(0, 2), ["07:00", "07:30"]);
    assert.ok(weekday.includes("13:00"));
    assert.deepEqual(weekday.slice(-5), ["17:00", "17:30", "18:00", "18:30", "19:00"]);
    assert.equal((await starts(db, nextSaturday())).at(-1), "13:00");
    assert.equal((await starts(db, nextSunday())).at(-1), "13:00", "Sunday remains available for manual admin bookings");
    assert.ok(!(await starts(db, weekdayDate, "Reparo", 30)).includes("13:00"));
    assert.ok(!(await starts(db, weekdayDate, "Alongamento", 150)).includes("13:00"));
    assert.ok((await starts(db, weekdayDate, "Alongamento", 120)).includes("13:00"));
  } finally {
    await db.close();
  }
});

test("Mirian AI admin schedule RPC respects the Tuesday 2027 schedule through 21:30", async () => {
  const db = await createDatabase();
  try {
    const date = next2027Tuesday();
    const tuesday = await starts(db, date, "Esmaltação em gel", 30);
    assert.ok(tuesday.includes("08:30"));
    assert.ok(tuesday.includes("10:30"));
    assert.ok(tuesday.includes("13:30"));
    assert.ok(tuesday.includes("15:30"));
    assert.ok(tuesday.includes("17:30"));
    assert.ok(tuesday.includes("19:30"));
    assert.ok(tuesday.includes("21:00"));
    assert.ok(!tuesday.includes("07:00"));
    assert.ok(!tuesday.includes("21:30"), "an appointment must finish by 21:30");
    const longService = await starts(db, date, "Alongamento", 120);
    assert.ok(longService.includes("19:30"));
    assert.ok(!longService.includes("20:00"));
  } finally {
    await db.close();
  }
});

test("Mirian AI admin schedule RPC respects overrides, appointments and blocks", async () => {
  const db = await createDatabase();
  try {
    const date = nextRegularWeekday();
    await db.exec(`
      insert into public.schedule_time_overrides values ('${date}', '14:30', true), ('${date}', '09:00', false);
      insert into public.occupied_appointments values ('22222222-2222-2222-2222-222222222222', '${date}', '07:00', 30, 'confirmed');
      insert into public.schedule_blocks values ('${date}', '17:00', '18:00');
    `);
    const available = await starts(db, date);
    assert.ok(!available.includes("07:00"));
    assert.ok(!available.includes("09:00"));
    assert.ok(available.includes("14:30"));
    assert.ok(!available.includes("17:00"));
    assert.ok(!available.includes("17:30"));
    const excludingCurrent = await starts(db, date, "Esmaltação em gel", 60, "22222222-2222-2222-2222-222222222222");
    assert.ok(excludingCurrent.includes("07:00"));
  } finally {
    await db.close();
  }
});

test("Mirian AI admin schedule RPC treats a 20-minute repair as a 30-minute slot", async () => {
  const db = await createDatabase();
  try {
    const date = nextRegularWeekday();
    await db.exec(`
      insert into public.occupied_appointments values ('33333333-3333-3333-3333-333333333333', '${date}', '08:00', 20, 'confirmed');
      insert into public.schedule_time_overrides values ('${date}', '08:20', true);
    `);
    const available = await starts(db, date, "Reparo de unha", 20);
    assert.ok(!available.includes("08:20"), "the repair slot overlaps the occupied 08:00-08:30 interval");
    assert.ok(available.includes("08:30"), "the slot beginning at the exact end remains available");
  } finally {
    await db.close();
  }
});

test("Mirian AI admin schedule RPC denies non-admin users and past dates", async () => {
  const db = await createDatabase();
  try {
    await db.exec("update public.test_admin set allowed = false");
    await assert.rejects(() => starts(db, "2026-12-01"), /Acesso restrito/);
    await db.exec("update public.test_admin set allowed = true");
    const past = await starts(db, pastSaoPauloDate());
    assert.deepEqual(past, []);
  } finally {
    await db.close();
  }
});
