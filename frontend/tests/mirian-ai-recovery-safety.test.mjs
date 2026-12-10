import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {fileURLToPath} from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const recoveryPath = path.join(root, "scripts/restore-mirian-ai-isolated-stack.ps1");
const fixturePath = path.join(root, "scripts/mirian-ai-local-fixture-e2e.mjs");

test("isolated fallback validates the original Edge backup before stopping the container", async () => {
  const source = await readFile(recoveryPath, "utf8");
  const backup = source.indexOf("# Backup is made and hash-validated before stopping/recreating Edge.");
  const validation = source.indexOf("$script:Report.backupValidated = $true", backup);
  const stop = source.indexOf("Invoke-Docker -DockerArgs @('stop', $script:EdgeName)", validation);
  assert.ok(backup >= 0 && validation > backup && stop > validation);
  assert.match(source, /\$beforeManifest -join "`n".*\$afterManifest -join "`n"/s);
  assert.match(source, /Get-FileHash \(Join-Path \$backupFunctions \$name\) -Algorithm SHA256/);
});

test("fallback only replaces the isolated Edge source and preserves volume state", async () => {
  const source = await readFile(recoveryPath, "utf8");
  assert.match(source, /\$script:ProjectId = 'mirian-ai-local-homolog'/);
  assert.match(source, /\$script:EdgeName = 'supabase_edge_runtime_mirian-ai-local-homolog'/);
  assert.match(source, /Replace-DirectoryContents -Source \(Join-Path \$sourceFunctions \$name\) -Destination \(Join-Path \$oldFunctions \$name\)/);
  assert.match(source, /\$null = Invoke-Docker -DockerArgs @\('start', \$script:EdgeName\)/);
  assert.doesNotMatch(source, /(?:volume\s+(?:rm|prune)|compose\s+down\s+-v|system\s+prune)/i);
});

test("rollback restores source/configuration and verifies the original mount and run state", async () => {
  const source = await readFile(recoveryPath, "utf8");
  assert.match(source, /function Restore-FunctionBackup/);
  assert.match(source, /Restore-FunctionBackup -BackupFunctions \$backupFunctions -DestinationFunctions \$oldFunctions/);
  assert.match(source, /Original Edge mount\/run-state could not be verified after rollback/);
  assert.match(source, /\$script:Report\.rollback = 'completed; original Edge mount and running state verified; data volumes were not removed'/);
});

test("recovery requires isolated budget headroom and validates runtime source identity", async () => {
  const source = await readFile(recoveryPath, "utf8");
  assert.match(source, /remainingAfterWorstCase = 7000 - \[int\]\$budgetSummary\.used - \(16 \* 250\)/);
  assert.match(source, /exact source tree SHA-256/);
  assert.match(source, /all 16 SQL comparisons passed/);
  assert.match(source, /productionTouched = \$false/);
});

test("provider-free recovery proves deterministic reads without changing Vector or calling inference", async () => {
  const source = await readFile(recoveryPath, "utf8");
  assert.match(source, /ValidateSet\('Diagnose', 'Apply', 'ProviderFreeApply'\)/);
  assert.match(source, /\$Mode -eq 'ProviderFreeApply'[\s\S]{0,220}zero inference, embedding, RAG and Neuron deltas/);
  assert.match(source, /\$Mode -eq 'Apply' -and \$script:VectorWasRunning/);
  assert.match(source, /\$Mode -eq 'Apply' -and \$script:VectorWasRunning -and \$script:VectorName/);
  assert.match(source, /\[int\]\$metrics\.llm_calls -ne 0/);
  assert.match(source, /\[int\]\$metrics\.embedding_calls -ne 0/);
  assert.match(source, /\[int\]\$metrics\.rag_queries -ne 0/);
});

test("local fixtures use only generated Auth identities, loopback Supabase and isolated PostgreSQL", async () => {
  const source = await readFile(fixturePath, "utf8");
  assert.match(source, /127\.0\.0\.1:54321/);
  assert.match(source, /assert\.equal\(database\.port, "54322"\)/);
  assert.match(source, /com\.docker\.compose\.project/);
  assert.match(source, /baselineCounts\.auth_users\+3/);
  assert.match(source, /baselineCounts\.homolog_users\+3/);
  assert.match(source, /baselineAuthIds/);
  assert.match(source, /Generated fixture phone collision detected before writes/);
  assert.match(source, /randomUUID\(\)/);
  assert.match(source, /homolog\.invalid/);
  assert.match(source, /mirian-ai-next-appointment-e2e\.mjs/);
  assert.match(source, /llm_calls/);
  assert.match(source, /embedding_calls/);
  assert.match(source, /rag_queries/);
  assert.match(source, /proven by the isolated DB ledger/);
  assert.match(source, /dailyUsageBeforeCampaign/);
  assert.doesNotMatch(source, /fetch\([^\n]*workers-ai/i);
  assert.match(source, /GITHUB_SHA:functionVersion/);
  assert.match(source, /rollbackSyntheticSeed\(ids\)/);
  assert.match(source, /cleanupVerified:verified/);
  assert.match(source, /__FIXTURE_RUN_ID__/);
  assert.match(source, /Authenticated non-admin cross-profile RLS query failed/);
  assert.match(source, /otherProfileRows, \[\]/);
  assert.match(source, /GITHUB_SHA:functionVersion/);
  const fixtureSeed = await readFile(path.join(root, "scripts/fixtures/mirian-ai-homologation-seed.sql"), "utf8");
  assert.doesNotMatch(fixtureSeed, /session_replication_role/);
  assert.match(source, /Original isolated push-admin configuration was not restored/);
  assert.match(fixtureSeed, /UPDATE public.push_admin_config SET admin_user_id='__CLIENT_A_AUTH_ID__'/);
  assert.match(fixtureSeed, /UPDATE public.push_admin_config SET admin_user_id='__CLIENT_B_AUTH_ID__'/);
  assert.match(source, /Original isolated push-admin configuration was not restored/);
});
