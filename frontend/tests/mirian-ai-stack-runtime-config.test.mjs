import assert from "node:assert/strict";
import {mkdtemp, readFile, rm} from "node:fs/promises";
import {spawnSync} from "node:child_process";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {test} from "node:test";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const prepareScript = path.join(repoRoot, "scripts/prepare-mirian-ai-github-stack.mjs");
const homologationWorkflow = await readFile(path.join(repoRoot, ".github/workflows/mirian-ai-functional-homologation.yml"), "utf8");

test("homologation CI starts Supabase Storage for profile-photo flows", () => {
  const startCommands = homologationWorkflow.match(/supabase start --exclude[^\n]+/g) ?? [];
  assert.ok(startCommands.length >= 2, "Both isolated CI stacks must declare their service set.");
  assert.ok(startCommands.every((command) => !command.includes("storage-api")),
    "CI must not exclude Storage while auditing profile-photo operations.");
});

test("rollback-only database audits accept only explicit isolated project IDs", async () => {
  const rlsAudit = await readFile(path.join(repoRoot, "scripts/test-mirian-ai-knowledge-rls-isolated.ps1"), "utf8");
  const budgetAudit = await readFile(path.join(repoRoot, "scripts/test-mirian-ai-neuron-budget-isolated.ps1"), "utf8");
  for (const script of [rlsAudit, budgetAudit]) {
    assert.match(script, /ProjectId\s*=\s*'mirian-ai-local-homolog'/);
    assert.match(script, /ProjectId -cnotin @\('mirian-ai-local-homolog', 'mirian-ai-functional-homologation'\)/);
    assert.match(script, /\$dbName = "supabase_db_\$ProjectId"/);
    assert.match(script, /Labels\.'com\.docker\.compose\.project'/);
  }
  assert.match(homologationWorkflow, /test-mirian-ai-knowledge-rls-isolated\.ps1 -DockerContext default -ProjectId mirian-ai-functional-homologation/);
  assert.match(homologationWorkflow, /test-mirian-ai-neuron-budget-isolated\.ps1 -DockerContext default -ProjectId mirian-ai-functional-homologation/);
});

test("isolated Supabase stack preserves Edge runtime config, source identity and lock", async () => {
  const runnerTemp = await mkdtemp(path.join(os.tmpdir(), "mirian-runtime-config-"));
  const stackRoot = path.join(runnerTemp, "mirian-ai-supabase");
  try {
    const result = spawnSync(process.execPath, [prepareScript, stackRoot], {
      cwd: repoRoot,
      encoding: "utf8",
      env: {...process.env, RUNNER_TEMP: runnerTemp},
      timeout: 30_000,
    });
    assert.equal(result.status, 0, result.stderr);
    const sourceRoot = path.join(repoRoot, "frontend/supabase/functions");
    const isolatedRoot = path.join(stackRoot, "supabase/functions");
    const supabaseConfig = await readFile(path.join(stackRoot, "supabase/config.toml"), "utf8");
    assert.match(supabaseConfig, /\[functions\.admin-reset-client-password\]\s+verify_jwt = true/,
      "The isolated password-reset Edge function must be declared and retain JWT verification.");
    for (const name of ["deno.json", "deno.lock", "sourceFingerprint.ts"]) {
      assert.deepEqual(
        await readFile(path.join(isolatedRoot, name)),
        await readFile(path.join(sourceRoot, name)),
        `${name} must be copied byte-for-byte into the isolated function root.`,
      );
    }
    const denoConfig = JSON.parse(await readFile(path.join(isolatedRoot, "deno.json"), "utf8"));
    assert.equal(denoConfig.imports["@supabase/supabase-js"], "npm:@supabase/supabase-js@2.110.8");
    const prerequisite = await readFile(path.join(stackRoot, "supabase/migrations/00000000000001_homolog_admin_prerequisite.sql"), "utf8");
    assert.match(prerequisite, /admin_hidden_at\s+timestamptz/,
      "The isolated client_profiles baseline must match the production field used by client visibility queries.");
    const anamnesis = prerequisite.match(/create table if not exists public\.client_anamnesis \(([\s\S]*?)\n\);/)?.[1] ?? "";
    for (const column of ["birth_date date", "referral text", "pregnant text", "diabetes text", "bariatric text", "chemotherapy text", "thyroid text", "nail_biting text", "allergies text", "mycosis text", "continuous_medication text", "cleaning_products text", "profession text", "work_schedule text"]) {
      assert.match(anamnesis, new RegExp(`\\b${column.replace(" ", "\\s+")}\\b`),
        `The isolated anamnesis baseline must include ${column} with the source schema type.`);
    }
    assert.deepEqual(
      await readFile(path.join(isolatedRoot, "admin-reset-client-password/index.ts")),
      await readFile(path.join(sourceRoot, "admin-reset-client-password/index.ts")),
      "The isolated stack must serve the real password-reset implementation, not omit the invoked function.",
    );
    const migrationReport = JSON.parse(await readFile(path.join(stackRoot, "migration-reconciliation.json"), "utf8"));
    assert.ok(migrationReport.currentMainBusinessDeltasAppliedOnce.some((item) => item.name === "20261212140000_admin_delete_appointment_expected_status.sql"),
      "The isolated migration plan must include the reviewed delete-status concurrency fix.");
  } finally {
    await rm(runnerTemp, {recursive: true, force: true});
  }
});
