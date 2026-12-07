import assert from "node:assert/strict";
import {mkdtemp, readFile, rm} from "node:fs/promises";
import {spawnSync} from "node:child_process";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {test} from "node:test";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const prepareScript = path.join(repoRoot, "scripts/prepare-mirian-ai-github-stack.mjs");

test("isolated Supabase stack preserves Edge Runtime Deno import map and lock", async () => {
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
    for (const name of ["deno.json", "deno.lock"]) {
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
  } finally {
    await rm(runnerTemp, {recursive: true, force: true});
  }
});
