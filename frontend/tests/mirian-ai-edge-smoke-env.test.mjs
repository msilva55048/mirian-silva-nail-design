import assert from "node:assert/strict";
import {test} from "node:test";
import {mkdtemp, readFile, rm, stat, writeFile} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const script = path.join(repoRoot, "scripts/mirian-ai-write-edge-smoke-env.mjs");

test("isolated Edge smoke env includes service role key without printing credentials", async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), "mirian-edge-env-"));
  try {
    const runnerTemp = path.join(temp, "runner");
    const output = path.join(runnerTemp, "edge.env");
    await import("node:fs/promises").then(({mkdir}) => mkdir(runnerTemp));
    const status = path.join(temp, "status.env");
    const serviceKey = "test-service-role-secret";
    await writeFile(status, [
      'API_URL="http://127.0.0.1:54321"',
      'ANON_KEY="test-publishable-key"',
      `SERVICE_ROLE_KEY="${serviceKey}"`,
    ].join("\n") + "\n");

    const result = spawnSync(process.execPath, [script, status, output], {
      encoding: "utf8",
      env: {...process.env, RUNNER_TEMP: runnerTemp, GITHUB_SHA: "local-source"},
    });
    assert.equal(result.status, 0, result.stderr);
    const visibleOutput = result.stdout.split(/\r?\n/).filter((line) => !line.startsWith("::add-mask::")).join("\n");
    assert.equal(visibleOutput.includes(serviceKey), false);
    const content = await readFile(output, "utf8");
    assert.equal(content, [
      "SUPABASE_URL=http://127.0.0.1:54321",
      "SUPABASE_ANON_KEY=test-publishable-key",
      `SUPABASE_SERVICE_ROLE_KEY=${serviceKey}`,
      "MIRIAN_AI_FUNCTION_VERSION=local-source",
      "MIRIAN_AI_WRITES_ENABLED=true",
      "",
    ].join("\n"));
    if (process.platform !== "win32") assert.equal((await stat(output)).mode & 0o777, 0o600);
  } finally {
    await rm(temp, {recursive: true, force: true});
  }
});
