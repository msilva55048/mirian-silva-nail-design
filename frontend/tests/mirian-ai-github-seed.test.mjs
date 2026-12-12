import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { renderMirianAiGithubSeed } from "../../scripts/mirian-ai-github-seed.mjs";

const source = await readFile(new URL("../../scripts/fixtures/mirian-ai-homologation-seed.sql", import.meta.url), "utf8");
const ids = ["10000000-0000-4000-8000-000000000001", "10000000-0000-4000-8000-000000000002", "10000000-0000-4000-8000-000000000003"];
const fixture = {
  clientEmails: ["aurora@homolog.invalid", "brisa@homolog.invalid"],
  clientNames: ["Cliente Ficticia Aurora run-1", "Cliente Ficticia Brisa run-1"],
  clientPhones: ["000012345678", "000087654321"],
  runId: "run-1",
  serviceId: 9_100_001,
  serviceName: "Servico Ficticio Homologacao run-1",
  appointmentIds: ["20000000-0000-4000-8000-000000000001", "20000000-0000-4000-8000-000000000002"],
  notificationId: "30000000-0000-4000-8000-000000000001",
  referralId: "40000000-0000-4000-8000-000000000001",
  waitingListId: "50000000-0000-4000-8000-000000000001",
  waitingRequestId: "60000000-0000-4000-8000-000000000001",
  dedupeKey: "mirian-ai-run-1",
  referralCode: "HML12345678",
};

test("GitHub seed renders every fixture marker and runs atomically", () => {
  const rendered = renderMirianAiGithubSeed(source, {ids, fixture});
  assert.doesNotMatch(rendered, /__[A-Z0-9_]+__/);
  assert.match(rendered, /\\set ON_ERROR_STOP on\nBEGIN;/);
  assert.match(rendered, /\nCOMMIT;\s*$/);
  assert.match(rendered, /Cliente Ficticia Aurora run-1/);
  assert.match(rendered, /9_100_001|9100001/);
  assert.doesNotMatch(rendered, /__FINANCE_APPOINTMENT_ROW__|__CONTEXTUAL_CORRECTION_APPOINTMENT_ROW__/);
});

test("GitHub seed renderer fails closed for unresolved and malformed fixture data", () => {
  assert.throws(() => renderMirianAiGithubSeed(`${source}\nSELECT '__UNKNOWN_MARKER__';`, {ids, fixture}), /unresolved fixture marker/);
  assert.throws(() => renderMirianAiGithubSeed(source, {ids: ["not-a-uuid"], fixture}), /three valid local Auth UUIDs/);
  assert.throws(() => renderMirianAiGithubSeed(source, {ids, fixture: {...fixture, serviceName: "'; DROP TABLE appointments; --"}}), /unsafe SQL text/);
});

test("GitHub seed preparation uses the validated renderer and removes Auth users after SQL failure", async () => {
  const prepare = await readFile(new URL("../../scripts/mirian-ai-github-prepare.mjs", import.meta.url), "utf8");
  const renderer = await readFile(new URL("../../scripts/mirian-ai-github-seed.mjs", import.meta.url), "utf8");
  assert.match(prepare, /renderMirianAiGithubSeed\(/);
  assert.match(renderer, /BEGIN;/);
  assert.match(prepare, /method: "DELETE"/);
  assert.match(prepare, /cleanupFailures/);
});
