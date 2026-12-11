import assert from "node:assert/strict";
import { randomBytes, createHmac } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const project = "mirian-ai-local-homolog";
const api = "http://127.0.0.1:54321";
const dbContainer = "supabase_db_mirian-ai-local-homolog";
const authContainer = "supabase_auth_mirian-ai-local-homolog";
const edgeContainer = "supabase_edge_runtime_mirian-ai-local-homolog";
const dockerContext = "desktop-linux";
const sourceDigest = "d48bef4c63598522feca04114055de1a1fd9ceeb5b1ab6bf42576f952bb01f07";
const evidencePath = path.join(root, ".codex-checkpoints/mirian-ai-avail-007-010-targeted-e2e-20261211.ndjson");
const command = (file, args, options = {}) => {
  const result = spawnSync(file, args, { encoding: "utf8", timeout: 30_000, ...options });
  if (result.error || result.status !== 0) {
    throw new Error(`${file} failed (${result.status ?? result.error?.name ?? "unknown"}).`);
  }
  return result.stdout.trim();
};
const inspect = (name) => JSON.parse(command("docker", ["--context", dockerContext, "inspect", name]))[0];
const edgeInfo = inspect(edgeContainer);
for (const name of [dbContainer, authContainer, edgeContainer]) {
  assert.equal(inspect(name).Config.Labels["com.docker.compose.project"], project);
}
const functionMounts = edgeInfo.Mounts.filter((mount) => /\/supabase\/functions\/?$/.test(mount.Destination));
assert.equal(functionMounts.length, 1);
assert.equal(functionMounts[0].RW, false);
const dockerMount = functionMounts[0].Source;
const hostMount = dockerMount.match(/^\/run\/desktop\/mnt\/host\/([a-z])\/(.*)$/i);
assert.ok(hostMount, "Edge mount is not a verifiable local Windows path.");
const stackRoot = path.win32.resolve(`${hostMount[1].toUpperCase()}:\\${hostMount[2].replaceAll("/", "\\")}`, "..", "..");
const stackConfig = readFileSync(path.win32.join(stackRoot, "supabase", "config.toml"), "utf8");
assert.match(stackConfig, /project_id\s*=\s*"mirian-ai-local-homolog"/);
assert.equal(new URL(api).origin, "http://127.0.0.1:54321");
const authHealth = await fetch(`${api}/auth/v1/health`, { signal: AbortSignal.timeout(8_000) });
assert.equal(authHealth.status, 200);

const authEnv = inspect(authContainer).Config.Env;
const jwtSecret = authEnv.find((value) => value.startsWith("GOTRUE_JWT_SECRET="))?.split("=").slice(1).join("=")
  ?? authEnv.find((value) => value.startsWith("JWT_SECRET="))?.split("=").slice(1).join("=");
assert.ok(jwtSecret, "Isolated Auth signing key is unavailable.");
const b64url = (value) => Buffer.from(value).toString("base64url");
function localJwt(role) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(JSON.stringify({ iss: "supabase", aud: "authenticated", role, iat: now - 5, exp: now + 3600 }));
  const signingInput = `${header}.${payload}`;
  const signature = createHmac("sha256", jwtSecret).update(signingInput).digest("base64url");
  return `${signingInput}.${signature}`;
}
const anonKey = localJwt("anon");
const serviceKey = localJwt("service_role");
const testSuffix = randomBytes(10).toString("hex");
const email = `mirian-avail-${testSuffix}@homolog.invalid`;
const password = `Aa1!${randomBytes(24).toString("base64url")}`;
let userId = null;
let adminMappingCreated = false;
let runnerStatus = null;

const sql = (query) => command("docker", [
  "--context", dockerContext, "exec", dbContainer, "psql", "-U", "postgres", "-d", "postgres",
  "-XAt", "-v", "ON_ERROR_STOP=1", "-c", query,
]);
const apiHeaders = (key) => ({ apikey: key, Authorization: `Bearer ${key}` });
try {
  assert.equal(sql(`select count(*) from auth.users where email='${email}'`), "0");
  const created = await fetch(`${api}/auth/v1/admin/users`, {
    method: "POST",
    headers: { ...apiHeaders(serviceKey), "content-type": "application/json" },
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { homologation_fixture: true, role: "admin" } }),
    signal: AbortSignal.timeout(15_000),
  });
  assert.ok([200, 201].includes(created.status), `Synthetic isolated Auth create returned HTTP ${created.status}.`);
  const user = await created.json();
  userId = user.id;
  assert.match(userId ?? "", /^[0-9a-f-]{36}$/i);
  assert.equal(user.user_metadata?.homologation_fixture, true);
  assert.equal(sql(`select count(*) from public.admin_users where user_id='${userId}'::uuid`), "0");
  sql(`insert into public.admin_users(user_id) values ('${userId}'::uuid)`);
  adminMappingCreated = true;

  const env = {
    ...process.env,
    SUPABASE_URL: api,
    SUPABASE_DB_URL: "postgresql://postgres:isolated@127.0.0.1:54322/postgres",
    SUPABASE_PUBLISHABLE_KEY: anonKey,
    MIRIAN_AI_TEST_ADMIN_EMAIL: email,
    MIRIAN_AI_TEST_ADMIN_PASSWORD: password,
    GITHUB_SHA: `worktree-a8fea356-${sourceDigest}`,
    MIRIAN_AI_LOCAL_DB_CONTAINER: dbContainer,
    MIRIAN_AI_DOCKER_CONTEXT: dockerContext,
    MIRIAN_AI_CAMPAIGN_SCENARIO_IDS: "AVAIL-007,AVAIL-008,AVAIL-009,AVAIL-010",
    MIRIAN_AI_RETEST_APPROVED: "true",
    MIRIAN_AI_EVIDENCE_PATH: evidencePath,
  };
  delete env.MIRIAN_AI_CAMPAIGN_PROVIDER_MODE;
  delete env.MIRIAN_AI_CONFIRMED_FREE_REMAINING;
  const run = spawnSync(process.execPath, ["scripts/mirian-ai-provider-free-observation-campaign.mjs"], {
    cwd: root, env, encoding: "utf8", timeout: 240_000,
  });
  runnerStatus = run.status;
  const lines = (run.stdout ?? "").split(/\r?\n/).filter((line) => /"type":"campaign-(start|batch|summary)"/.test(line));
  for (const line of lines) console.log(line);
  if (run.error || run.status !== 0) {
    const tail = (run.stderr ?? run.stdout ?? "").split(/\r?\n/).slice(-6).join("\n");
    throw new Error(`Targeted isolated campaign failed (${run.status ?? run.error?.name}). ${tail}`);
  }
} finally {
  if (userId) {
    assert.equal(sql(`select count(*) from auth.users where id='${userId}'::uuid and raw_user_meta_data->>'homologation_fixture'='true'`), "1",
      "Refusing cleanup because the synthetic identity marker does not match.");
    if (adminMappingCreated) {
      sql(`delete from public.admin_users where user_id='${userId}'::uuid and exists(select 1 from auth.users where id='${userId}'::uuid and raw_user_meta_data->>'homologation_fixture'='true')`);
    }
    const deleted = await fetch(`${api}/auth/v1/admin/users/${userId}`, {
      method: "DELETE", headers: apiHeaders(serviceKey), signal: AbortSignal.timeout(15_000),
    });
    assert.ok([200, 204].includes(deleted.status), `Synthetic Auth cleanup returned HTTP ${deleted.status}.`);
    assert.equal(sql(`select count(*) from auth.users where id='${userId}'::uuid`), "0");
    assert.equal(sql(`select count(*) from public.admin_users where user_id='${userId}'::uuid`), "0");
    console.log(JSON.stringify({ syntheticIdentityRemoved: true, adminMappingRemoved: true, businessFixturesCreated: 0, providerCalls: 0, runnerStatus }));
  }
}
