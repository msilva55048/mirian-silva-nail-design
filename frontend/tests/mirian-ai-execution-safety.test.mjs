import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
import {PGlite} from "@electric-sql/pglite";
import {MIRIAN_AI_EXECUTION_LIMITS} from "../supabase/functions/_shared/executionGuard.ts";

const migration = await readFile(new URL("../supabase/migrations/20261202150000_mirian_ai_execution_safety.sql", import.meta.url), "utf8");
const endpoint = await readFile(new URL("../supabase/functions/mirian-ai/index.ts", import.meta.url), "utf8");
const provider = await readFile(new URL("../supabase/functions/_shared/aiProvider.ts", import.meta.url), "utf8");
const assistant = await readFile(new URL("../src/features/shared/MirianAIAssistant.tsx", import.meta.url), "utf8");

async function database() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    insert into auth.users values ('11111111-1111-1111-1111-111111111111');
    create function auth.uid() returns uuid language sql stable as $$ select '11111111-1111-1111-1111-111111111111'::uuid $$;
    create function public.is_admin() returns boolean language sql stable as $$ select true $$;
    create table public.mirian_ai_neuron_daily_usage (
      usage_date date primary key, reserved_neurons integer not null default 0,
      actual_neurons integer not null default 0, request_count integer not null default 0,
      updated_at timestamptz not null default now()
    );
    create table public.mirian_ai_neuron_reservations (
      id uuid primary key default gen_random_uuid(), usage_date date not null references public.mirian_ai_neuron_daily_usage(usage_date) on delete cascade,
      owner_user_id uuid not null references auth.users(id) on delete cascade,
      reserved_neurons integer not null, actual_neurons integer, created_at timestamptz not null default now(), settled_at timestamptz
    );
    create table public.mirian_ai_pending_actions (
      id uuid primary key default gen_random_uuid(), owner_user_id uuid not null references auth.users(id) on delete cascade,
      payload jsonb not null, created_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '10 minutes'
    );
    create function public.reserve_mirian_ai_neuron_budget(integer) returns jsonb language sql as $$ select '{}'::jsonb $$;
    create function public.record_mirian_ai_neuron_usage(uuid, integer) returns boolean language sql as $$ select true $$;
  `);
  await db.exec(migration);
  return db;
}

async function start(db, id) {
  return (await db.query("select public.start_mirian_ai_command($1::uuid) as result", [id])).rows[0].result;
}

async function reserve(db, commandId, neurons, kind, retry = false) {
  return (await db.query("select public.reserve_mirian_ai_execution($1::uuid,$2::integer,$3::text,$4::boolean) as result", [commandId, neurons, kind, retry])).rows[0].result;
}

test("live command constants are the requested hard limits", () => {
  assert.deepEqual(MIRIAN_AI_EXECUTION_LIMITS, {
    dailyNeurons: 7000, commandNeurons: 250, llmCalls: 5, toolExecutions: 10,
    ragQueries: 2, embeddingCalls: 12, retries: 1, timeoutMs: 45000,
    maxContextCharacters: 12000, maxOutputTokens: 250,
  });
  assert.match(endpoint, /reserve_mirian_ai_execution/);
  assert.match(endpoint, /start_mirian_ai_command/);
  assert.match(provider, /max_completion_tokens\?: number/);
  assert.match(endpoint, /max_completion_tokens:\s*(?:knowledgeOnlyRequest\s*\?\s*Math\.min\(120,\s*)?MIRIAN_AI_EXECUTION_LIMITS\.maxOutputTokens/);
});

test("concurrent administrator commands are rejected across invocations", async () => {
  const db = await database();
  try {
    assert.equal((await start(db, "00000000-0000-0000-0000-000000000001")).allowed, true);
    const blocked = await start(db, "00000000-0000-0000-0000-000000000002");
    assert.deepEqual(blocked, {allowed: false, reason: "administrator_command_already_running"});
    await db.query("select public.finish_mirian_ai_command($1::uuid,'completed')", ["00000000-0000-0000-0000-000000000001"]);
    assert.equal((await start(db, "00000000-0000-0000-0000-000000000002")).allowed, true);
  } finally { await db.close(); }
});

test("persistent command ledger enforces call, tool, RAG, retry and per-command Neuron caps", async () => {
  const db = await database();
  const id = "00000000-0000-0000-0000-000000000011";
  try {
    await start(db, id);
    for (let i = 0; i < 5; i += 1) assert.equal((await reserve(db, id, 1, "llm")).allowed, true);
    assert.equal((await reserve(db, id, 1, "llm")).reason, "llm_call_limit");
    for (let i = 0; i < 10; i += 1) assert.equal((await reserve(db, id, 0, "tool")).allowed, true);
    assert.equal((await reserve(db, id, 0, "tool")).reason, "tool_execution_limit");
    for (let i = 0; i < 2; i += 1) assert.equal((await reserve(db, id, 0, "rag")).allowed, true);
    assert.equal((await reserve(db, id, 0, "rag")).reason, "rag_query_limit");
    assert.equal((await reserve(db, id, 0, "embedding", true)).allowed, true);
    assert.equal((await reserve(db, id, 0, "embedding", true)).reason, "retry_limit");
    await db.query("select public.finish_mirian_ai_command($1::uuid,'failed')", [id]);

    const budgetId = "00000000-0000-0000-0000-000000000012";
    await start(db, budgetId);
    const full = await reserve(db, budgetId, 250, "llm");
    assert.equal(full.allowed, true);
    assert.equal((await reserve(db, budgetId, 1, "embedding")).reason, "command_neuron_budget_exhausted");
    await db.query("select public.settle_mirian_ai_execution($1::uuid,250)", [full.reservation_id]);
    assert.equal((await reserve(db, budgetId, 1, "embedding")).reason, "command_neuron_budget_exhausted");
  } finally { await db.close(); }
});

test("daily ledger survives a fresh command after interruption and blocks above 7,000", async () => {
  const db = await database();
  try {
    const crashedId = "00000000-0000-0000-0000-000000000021";
    await start(db, crashedId);
    const abandoned = await reserve(db, crashedId, 250, "llm");
    assert.equal(abandoned.allowed, true);
    await db.query("update public.mirian_ai_command_runs set expires_at=now()-interval '1 second' where command_id=$1", [crashedId]);
    const nextId = "00000000-0000-0000-0000-000000000022";
    assert.equal((await start(db, nextId)).allowed, true, "an expired command lease recovers after an Edge runtime restart");
    await db.query("select public.finish_mirian_ai_command($1::uuid,'failed')", [nextId]);
    for (let i = 0; i < 27; i += 1) {
      const commandId = `00000000-0000-0000-0000-${String(i + 30).padStart(12, "0")}`;
      await start(db, commandId);
      const held = await reserve(db, commandId, 250, "llm");
      assert.equal(held.allowed, true);
      await db.query("select public.settle_mirian_ai_execution($1::uuid,250)", [held.reservation_id]);
      await db.query("select public.finish_mirian_ai_command($1::uuid,'completed')", [commandId]);
    }
    const lastId = "00000000-0000-0000-0000-000000000099";
    await start(db, lastId);
    assert.equal((await reserve(db, lastId, 1, "embedding")).reason, "daily_neuron_budget_exhausted");
  } finally { await db.close(); }
});

test("a completed or uncertain pending action cannot run twice and returns its persisted result", async () => {
  const db = await database();
  const commandId = "00000000-0000-0000-0000-000000000031";
  const payload = {name: "create_appointment", args: {appointment_date: "2026-12-20"}, summary: "test"};
  const key = "a".repeat(64);
  try {
    const first = (await db.query("select public.create_mirian_ai_pending_action($1::jsonb,$2::text) as result", [JSON.stringify(payload), key])).rows[0].result;
    const duplicate = (await db.query("select public.create_mirian_ai_pending_action($1::jsonb,$2::text) as result", [JSON.stringify(payload), key])).rows[0].result;
    assert.equal(first.id, duplicate.id);
    const claimed = (await db.query("select public.claim_mirian_ai_pending_action($1::uuid) as result", [first.id])).rows[0].result;
    assert.equal(claimed.status, "claimed");
    const concurrentClaim = (await db.query("select public.claim_mirian_ai_pending_action($1::uuid) as result", [first.id])).rows[0].result;
    assert.equal(concurrentClaim.status, "processing");
    const result = {appointment: {id: "22222222-2222-2222-2222-222222222222"}};
    await db.query("select public.finish_mirian_ai_pending_action($1::uuid,'succeeded',$2::jsonb,$3::text)", [first.id, JSON.stringify(result), "Agendamento criado."]);
    const replay = (await db.query("select public.claim_mirian_ai_pending_action($1::uuid) as result", [first.id])).rows[0].result;
    assert.equal(replay.status, "succeeded");
    assert.deepEqual(replay.result, result);
    assert.equal(replay.message, "Agendamento criado.");
    const sameOperation = (await db.query("select public.create_mirian_ai_pending_action($1::jsonb,$2::text) as result", [JSON.stringify(payload), key])).rows[0].result;
    assert.equal(sameOperation.id, first.id, "same normalized operation reuses the completed durable action");
    const replayAfterNewProposal = (await db.query("select public.claim_mirian_ai_pending_action($1::uuid) as result", [sameOperation.id])).rows[0].result;
    assert.equal(replayAfterNewProposal.status, "succeeded");
    assert.deepEqual(replayAfterNewProposal.result, result);
  } finally { await db.close(); }
});

test("a crash after a write becomes indeterminate while a pre-write failure can safely return to pending", async () => {
  const db = await database();
  const payload = {name: "create_appointment", args: {appointment_date: "2026-12-21"}, summary: "test"};
  try {
    const action = (await db.query("select public.create_mirian_ai_pending_action($1::jsonb,$2::text) as result", [JSON.stringify(payload), "b".repeat(64)])).rows[0].result;
    const claim = (await db.query("select public.claim_mirian_ai_pending_action($1::uuid) as result", [action.id])).rows[0].result;
    assert.equal(claim.status, "claimed");
    await db.query("select public.finish_mirian_ai_pending_action($1::uuid,'pending',null,'pre-write failure')", [action.id]);
    assert.equal((await db.query("select public.claim_mirian_ai_pending_action($1::uuid) as result", [action.id])).rows[0].result.status, "claimed");
    await db.query("select public.finish_mirian_ai_pending_action($1::uuid,'indeterminate',null,'write may have completed')", [action.id]);
    assert.equal((await db.query("select public.claim_mirian_ai_pending_action($1::uuid) as result", [action.id])).rows[0].result.status, "indeterminate");
  } finally { await db.close(); }
});

test("provider circuit and cancellation use persistent states; pending-action direct inserts are revoked", async () => {
  const db = await database();
  const commandId = "00000000-0000-0000-0000-000000000041";
  try {
    await start(db, commandId);
    assert.equal((await db.query("select public.cancel_mirian_ai_command($1::uuid) as cancelled", [commandId])).rows[0].cancelled, true);
    assert.equal((await reserve(db, commandId, 1, "llm")).reason, "command_missing_or_expired");
    const gateBefore = (await db.query("select public.mirian_ai_provider_circuit_gate() as result")).rows[0].result;
    assert.equal(gateBefore.allowed, true);
    await db.query("select public.record_mirian_ai_provider_failure('quota')");
    const gateAfter = (await db.query("select public.mirian_ai_provider_circuit_gate() as result")).rows[0].result;
    assert.equal(gateAfter.allowed, false);
    const privilege = (await db.query("select has_table_privilege('authenticated','public.mirian_ai_pending_actions','INSERT') as allowed")).rows[0].allowed;
    assert.equal(privilege, false);
  } finally { await db.close(); }
});

test("runtime provides an explicit user cancel action and binds cancellation to the request signal", () => {
  assert.match(assistant, /Interromper comando/);
  assert.match(assistant, /mode: "cancel", command_id/);
  assert.match(endpoint, /const signals = \[\s*request\.signal,\s*guard\.signal,\s*init\.signal,[\s\S]*?AbortSignal\.any\(signals\)/);
  assert.match(endpoint, /cancel_mirian_ai_command/);
  assert.match(migration, /cancel_requested_at/);
});

test("ledger failure is fail-closed and migrations preserve authorization and RLS", () => {
  assert.match(endpoint, /execution-ledger-unavailable/);
  assert.match(endpoint, /Bloqueei novas chamadas por segurança/);
  assert.match(migration, /alter table public\.mirian_ai_command_runs enable row level security/);
  assert.match(migration, /revoke all on public\.mirian_ai_command_runs from public, anon, authenticated/);
  assert.match(migration, /claim_mirian_ai_pending_action/);
  assert.match(migration, /create unique index if not exists mirian_ai_one_running_admin_command_idx/);
});
