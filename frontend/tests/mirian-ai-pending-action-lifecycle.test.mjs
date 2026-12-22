import assert from "node:assert/strict";
import {readdir, readFile} from "node:fs/promises";
import {test} from "node:test";
import {PGlite} from "@electric-sql/pglite";

const dir = new URL("../supabase/migrations/", import.meta.url);
const ADMIN = "11111111-1111-1111-1111-111111111111";
const CLIENT = "22222222-2222-2222-2222-222222222222";
const block = {name: "create_schedule_block", args: {date: "2027-01-05", start: "10:30"}, summary: "Bloquear"};
const key = "a".repeat(64);

// Aplica, na ordem real, todas as migrations que tocam a tabela de propostas.
async function database() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key);
    insert into auth.users values ('${ADMIN}'), ('${CLIENT}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.is_admin() returns boolean language sql stable as $$ select auth.uid() = '${ADMIN}'::uuid $$;
    grant usage on schema auth to authenticated;
    create table public.mirian_ai_knowledge_chunks (id int, audience text);
    alter table public.mirian_ai_knowledge_chunks enable row level security;
    grant select on public.mirian_ai_knowledge_chunks to authenticated;
    insert into public.mirian_ai_knowledge_chunks values (1, 'public'), (2, 'client'), (3, 'admin');
    create table public.mirian_ai_neuron_daily_usage (usage_date date primary key);
    create table public.mirian_ai_neuron_reservations (id uuid primary key, owner_user_id uuid);
    create function public.reserve_mirian_ai_neuron_budget(integer) returns jsonb language sql as $$ select '{}'::jsonb $$;
    create function public.record_mirian_ai_neuron_usage(uuid, integer) returns boolean language sql as $$ select true $$;
  `);
  const foundation = await readFile(new URL("20261129180000_mirian_ai_foundation.sql", dir), "utf8");
  const start = foundation.indexOf("create table if not exists public.mirian_ai_pending_actions");
  const end = foundation.indexOf("create or replace function public.search_mirian_ai_knowledge");
  assert.ok(start > 0 && end > start);
  await db.exec(foundation.slice(start, end));
  for (const name of (await readdir(dir)).sort()) {
    if (/execution_safety|private_table_privilege_hardening|pending_action_lifecycle|admin_only/.test(name)) {
      await db.exec(await readFile(new URL(name, dir), "utf8"));
    }
  }
  return db;
}
const as = (db, uid) => db.exec(`reset role; select set_config('test.uid', '${uid}', false); set role authenticated;`);
const asOwner = async (db, sql) => { await db.exec("reset role"); await db.exec(sql); await db.exec("set role authenticated"); };
const create = async (db, payload = block, k = key) => (await db.query("select public.create_mirian_ai_pending_action($1::jsonb,$2) r", [JSON.stringify(payload), k])).rows[0].r;
const claim = async (db, id) => (await db.query("select public.claim_mirian_ai_pending_action($1::uuid) r", [id])).rows[0].r;
const finish = async (db, id, status) => (await db.query("select public.finish_mirian_ai_pending_action($1::uuid,$2,'{}'::jsonb,'ok') r", [id, status])).rows[0].r;

async function scenario(run) {
  const db = await database();
  try { await as(db, ADMIN); await run(db); } finally { await db.close(); }
}

test("bloquear, desbloquear e bloquear de novo gera nova proposta e executa de verdade", () => scenario(async (db) => {
  const first = await create(db);
  assert.equal((await claim(db, first.id)).status, "claimed");
  assert.equal(await finish(db, first.id, "succeeded"), true);
  const again = await create(db);
  assert.notEqual(again.id, first.id);
  assert.equal((await claim(db, again.id)).status, "claimed");
  assert.equal((await claim(db, first.id)).status, "succeeded", "a proposta antiga não executa outra vez");
}));

test("toque duplo e pedido repetido não duplicam proposta aberta", () => scenario(async (db) => {
  const first = await create(db);
  assert.equal((await create(db)).id, first.id);
  assert.equal((await claim(db, first.id)).status, "claimed");
  assert.equal((await claim(db, first.id)).status, "processing");
  assert.equal((await create(db)).id, first.id, "em execução continua sendo a mesma");
}));

test("proposta vencida não prende o mesmo pedido", () => scenario(async (db) => {
  const first = await create(db);
  await asOwner(db, "update public.mirian_ai_pending_actions set expires_at = now() - interval '1 minute'");
  const again = await create(db);
  assert.notEqual(again.id, first.id);
  assert.equal((await claim(db, first.id)).status, "expired");
  assert.equal((await claim(db, again.id)).status, "claimed");
}));

test("execução interrompida vira indeterminada e não é repetida sozinha", () => scenario(async (db) => {
  const first = await create(db);
  await claim(db, first.id);
  await asOwner(db, "update public.mirian_ai_pending_actions set processing_started_at = now() - interval '11 minutes'");
  assert.equal((await claim(db, first.id)).status, "indeterminate");
  const again = await create(db);
  assert.notEqual(again.id, first.id);
  assert.equal((await claim(db, first.id)).status, "indeterminate");
}));

test("falha antes da gravação permite confirmar de novo a mesma proposta", () => scenario(async (db) => {
  const first = await create(db);
  await claim(db, first.id);
  assert.equal(await finish(db, first.id, "pending"), true);
  assert.equal((await claim(db, first.id)).status, "claimed");
}));

test("cliente não grava propostas direto na tabela nem cria ou vê ações da ADM", () => scenario(async (db) => {
  const own = await create(db);
  await as(db, CLIENT);
  await assert.rejects(create(db), /admin access required/);
  await assert.rejects(db.query("insert into public.mirian_ai_pending_actions(owner_user_id,payload) values ($1,'{}')", [CLIENT]), /permission denied/);
  await assert.rejects(db.query("delete from public.mirian_ai_pending_actions"), /permission denied/);
  await assert.rejects(db.query("update public.mirian_ai_pending_actions set status='pending'"), /permission denied/);
  assert.equal((await db.query("select count(*)::int n from public.mirian_ai_pending_actions")).rows[0].n, 0);
  await assert.rejects(claim(db, own.id), /admin access required/);
}));

test("payload sem argumentos é recusado", () => scenario(async (db) => {
  await assert.rejects(create(db, {name: "create_schedule_block"}), /invalid pending action/);
}));

test("a Mirian AI é exclusiva da administradora no banco", () => scenario(async (db) => {
  const command = "select public.start_mirian_ai_command(gen_random_uuid()) r";
  const logs = "insert into public.mirian_ai_operation_logs(request_id,actor_user_id,event_type,outcome) values (gen_random_uuid(), auth.uid(), 'chat', 'succeeded')";
  const chunks = "select count(*)::int n from public.mirian_ai_knowledge_chunks";
  assert.equal((await db.query(command)).rows[0].r.allowed, true);
  await db.query(logs);
  assert.equal((await db.query(chunks)).rows[0].n, 3);
  await as(db, CLIENT);
  await assert.rejects(db.query(command), /admin access required/);
  await assert.rejects(create(db, {name: "create_appointment", args: {}}), /admin access required/);
  await assert.rejects(db.query(logs), /row-level security/);
  assert.equal((await db.query(chunks)).rows[0].n, 0);
}));

test("a função recusa clientes antes de abrir comando ou chamar o provider", async () => {
  const endpoint = await readFile(new URL("../supabase/functions/mirian-ai/index.ts", import.meta.url), "utf8");
  const handler = endpoint.slice(endpoint.indexOf("const handleRequest = async"));
  const gate = handler.search(/if \(!isAdmin\) \{\s*return responseJson\(\{ error: "A Mirian AI é exclusiva da administradora\." \}, 403\);/);
  assert.ok(gate > 0);
  for (const later of ['"start_mirian_ai_command"', '"cancel_mirian_ai_command"', "SUPABASE_SERVICE_ROLE_KEY", "await handleChat(", "await handleConfirmation("]) {
    assert.ok(handler.indexOf(later) > gate, later);
  }
});
