import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {fileURLToPath} from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const e2ePath = path.join(repositoryRoot, "scripts/mirian-ai-next-appointment-e2e.mjs");
const diagnosticPath = path.join(repositoryRoot, "scripts/mirian-ai-runtime-diagnostic.mjs");

test("stability E2E performs ten sequential authenticated reads without retrying failed queries", async () => {
  const source = await readFile(e2ePath, "utf8");
  assert.match(source, /for\s*\(let sequence = 1; sequence <= 10; sequence \+= 1\)/);
  assert.match(source, /AbortSignal\.timeout\(10000\)/);
  assert.match(source, /record\.httpStatus = response\.status/);
  assert.match(source, /latencyMs/);
  assert.match(source, /independentSource,/);
  assert.match(source, /record\.comparison = matches \? "exact-match" : "mismatch"/);
  assert.match(source, /check\("APPT-FIRST-TOMORROW"/);
  assert.match(source, /check\("CLIENT-REGISTERED-COUNT"/);
  assert.match(source, /check\("CTX-NO-FUTURE-CLIENTS"/);
  assert.match(source, /check\("AVAILABILITY-NAMED-MONTH"/);
  assert.match(source, /check\("BLOCKS-THIS-WEEK"/);
  assert.match(source, /type: "mirian-ai-e2e-summary", total: requests\.length/);
  assert.match(source, /12-chat-commands-per-minute/);
  assert.match(source, /61_000/);
  assert.match(source, /type:"mirian-ai-reference-query-failure"/);
  assert.match(source, /queryFailureClass/);
  assert.doesNotMatch(source, /console\.(?:log|error)\([^\n]*(?:query\.stderr|diagnostics)/);
  assert.match(source, /assert\.equal\(failures\.length, 0/);
});

test("stability diagnostic restarts three Edge processes and runs one rate-safe ten-read E2E battery", async () => {
  const source = await readFile(diagnosticPath, "utf8");
  assert.match(source, /for\s*\(let initialization = 1; initialization <= 3; initialization \+= 1\)/);
  assert.match(source, /if \(initialization === 1\)/);
  assert.match(source, /not-run-to-preserve-chat-rate-limit/);
  assert.match(source, /result\?\.requests\?\.filter\(\(item\) => item\.scenarioId === "APPT-NEXT-CONSECUTIVE"\)\.length/);
  assert.match(source, /assert\.equal\(initializationResults\.length, 3/);
  assert.match(source, /await stop\(child\);\s*processes\.delete\(child\)/);
  assert.match(source, /failedRequestClasses/);
  assert.match(source, /directReadFailures/);
  assert.match(source, /MIRIAN_AI_CHAT_DIRECT_READ_FAILURE/);
  assert.match(source, /referenceQueryFailure/);
  assert.match(source, /initializationResults\.push\(record\)/);
  assert.match(source, /initializationResults,/);
});
