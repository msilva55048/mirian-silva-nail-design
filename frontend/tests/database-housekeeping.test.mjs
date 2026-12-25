import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const sql = readFileSync(new URL("../supabase/migrations/20261225213836_database_housekeeping.sql", import.meta.url), "utf8");

test("arrumação do banco mantém a unicidade e os gatilhos", async () => {
  const db = new PGlite();
  const tables = new Map();
  for (const [, table, column] of sql.matchAll(/on public\.(\w+) \((\w+)\);/g)) {
    tables.set(table, [...(tables.get(table) ?? []), `${column} int`]);
  }
  for (const [table, columns] of tables) await db.exec(`create table public.${table} (${columns.join(", ")});`);
  await db.exec(`
    create role anon; create role authenticated;
    grant usage on schema public to anon, authenticated;
    create table public.referral_rewards (referral_id int constraint referral_rewards_referral_id_key unique);
    create unique index referral_rewards_one_per_referral_uidx on public.referral_rewards (referral_id);
    create function public.waitlist_week_start(p_selected_date date) returns date language sql as 'select p_selected_date';
    create function public.waitlist_date_is_closed(p_selected_date date) returns boolean language sql as 'select false';
    create table public.probe (id int, touched boolean default false);
  `);
  for (const [, name] of sql.matchAll(/revoke execute on function public\.(\w+)\(\)/g)) {
    await db.exec(`create function public.${name}() returns trigger language plpgsql security definer as $$ begin new.touched := true; return new; end $$;`);
  }
  await db.exec(`
    create trigger probe_touch before insert on public.probe for each row execute function public.handle_new_client();
    grant insert, select on public.probe to authenticated;
  `);

  await db.exec(sql);
  await db.exec(sql.replace(/^(alter|revoke).*$/gm, "")); // repetir não quebra

  await assert.rejects(db.exec("insert into public.referral_rewards values (1), (1);"), /referral_rewards_referral_id_key/);
  await db.exec("set role authenticated; insert into public.probe (id) values (1);");
  const { rows } = await db.query("select touched from public.probe");
  assert.equal(rows[0].touched, true);
  const access = await db.query("select has_function_privilege('anon', 'public.handle_new_client()', 'execute') as allowed");
  assert.equal(access.rows[0].allowed, false);
});
