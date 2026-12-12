import {randomBytes, randomUUID} from "node:crypto";
import {appendFileSync, readFileSync, writeFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {renderMirianAiGithubSeed} from "./mirian-ai-github-seed.mjs";

const statusPath = process.argv[2];
if (!statusPath) throw new Error("Supabase status environment file is required.");
const vars = Object.fromEntries(readFileSync(statusPath, "utf8").split(/\r?\n/).filter(Boolean).map((line) => {
  const index = line.indexOf("="); return index < 0 ? ["", ""] : [line.slice(0, index).trim(), line.slice(index + 1).trim().replace(/^['"]|['"]$/g, "")];
}));
const apiUrl = vars.API_URL ?? vars.SUPABASE_URL;
const dbUrl = vars.DB_URL ?? vars.SUPABASE_DB_URL;
const anonKey = vars.ANON_KEY ?? vars.PUBLISHABLE_KEY ?? vars.SUPABASE_ANON_KEY;
const serviceKey = vars.SERVICE_ROLE_KEY ?? vars.SUPABASE_SERVICE_ROLE_KEY;
if (![apiUrl, dbUrl, anonKey, serviceKey].every(Boolean)) throw new Error("Local Supabase status omitted one required URL or key; values were not printed.");
const githubEnv = process.env.GITHUB_ENV;
if (!githubEnv) throw new Error("GitHub Actions environment output is unavailable.");
const runSuffix = `${String(process.env.GITHUB_RUN_ID ?? "local").replace(/[^A-Za-z0-9-]/g, "")}-${randomBytes(5).toString("hex")}`;
const emails = [
  `mirian-ai-aurora-${runSuffix}@homolog.invalid`,
  `mirian-ai-brisa-${runSuffix}@homolog.invalid`,
];
const password = `${randomBytes(40).toString("base64url")}Aa1!`;
const syntheticAdminEmail = `mirian-ai-auth-admin-${runSuffix}@homolog.invalid`;
const fixture = {
  clientEmails: emails,
  clientNames: [`Cliente Ficticia Aurora ${runSuffix}`, `Cliente Ficticia Brisa ${runSuffix}`],
  clientPhones: [`0000${randomBytes(5).toString("hex").replace(/[a-f]/g, "1").slice(0, 8)}`, `0000${randomBytes(5).toString("hex").replace(/[a-f]/g, "2").slice(0, 8)}`],
  runId: runSuffix,
  serviceId: 9_100_000 + (randomBytes(4).readUInt32BE(0) % 899_999),
  serviceName: `Servico Ficticio de Homologacao ${runSuffix}`,
  appointmentIds: [randomUUID(), randomUUID()],
  notificationId: randomUUID(),
  referralId: randomUUID(),
  waitingListId: randomUUID(),
  waitingRequestId: randomUUID(),
  dedupeKey: `mirian-ai-${runSuffix}`,
  referralCode: `HML${randomBytes(8).toString("hex")}`,
};
const ids = [];
async function deleteCreatedAuthUsers() {
  const results = await Promise.allSettled([...ids].reverse().map((id) => fetch(`${apiUrl}/auth/v1/admin/users/${id}`, {
    method: "DELETE",
    headers: {apikey: serviceKey, authorization: `Bearer ${serviceKey}`},
    signal: AbortSignal.timeout(10_000),
  })));
  return results.filter((result) => result.status === "rejected" || !result.value.ok).length;
}
try {
  const adminCreate = await fetch(`${apiUrl}/auth/v1/admin/users`, {method: "POST", headers: {apikey: serviceKey, authorization: `Bearer ${serviceKey}`, "content-type": "application/json"}, body: JSON.stringify({email: syntheticAdminEmail, password, email_confirm: true})});
  if (!adminCreate.ok) {
    const failure = await adminCreate.json().catch(() => null);
    const safeCode = typeof failure?.code === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(failure.code)
      ? failure.code
      : "unavailable";
    throw new Error(`Fictitious local Auth admin creation failed (${adminCreate.status}, code ${safeCode}); response details withheld.`);
  }
  const adminUser = await adminCreate.json();
  if (!/^[0-9a-f-]{36}$/i.test(adminUser.id ?? "")) throw new Error("Local Auth returned an invalid test admin ID.");
  ids.push(adminUser.id);
  for (const email of emails) {
    const response = await fetch(`${apiUrl}/auth/v1/admin/users`, {method: "POST", headers: {apikey: serviceKey, authorization: `Bearer ${serviceKey}`, "content-type": "application/json"}, body: JSON.stringify({email, password, email_confirm: true})});
    if (!response.ok) throw new Error(`Fictitious local Auth user creation failed (${response.status}); response body withheld.`);
    const user = await response.json();
    if (!/^[0-9a-f-]{36}$/i.test(user.id ?? "")) throw new Error("Local Auth returned an invalid test user ID.");
    ids.push(user.id);
  }
} catch (error) {
  const cleanupFailures = await deleteCreatedAuthUsers();
  if (cleanupFailures) throw new Error(`Fictitious Auth setup failed; local Auth cleanup failures=${cleanupFailures}.`);
  throw error;
}
let seed = renderMirianAiGithubSeed(readFileSync("scripts/fixtures/mirian-ai-homologation-seed.sql", "utf8"), {ids, fixture});
seed = "\\set VERBOSITY verbose\n" + seed;
const psql = spawnSync("psql", [dbUrl, "--set", "ON_ERROR_STOP=1"], {input: seed, encoding: "utf8", timeout: 120000, maxBuffer: 16 * 1024 * 1024});
if (psql.status !== 0) {
  const processOutput = `${psql.stderr ?? ""}\n${psql.stdout ?? ""}`;
  const sqlState = processOutput.match(/(?:SQL state: |ERROR:\s*)([0-9A-Z]{5})(?::|\b)/i)?.[1] ?? "unknown";
  const errorLine = processOutput.split(/\r?\n/).find((line) => /ERROR:/i.test(line)) ?? "";
  const normalizedError = errorLine.replace(/^.*?ERROR:\s*(?:[0-9A-Z]{5}:\s*)?/i, "");
  const safePatterns = [
    [/column "([a-z0-9_]+)" of relation "([a-z0-9_]+)" does not exist/i, (_m, column, relation) => `missing-column:${relation}.${column}`],
    [/column "([a-z0-9_]+)" does not exist/i, (_m, column) => `missing-column:${column}`],
    [/relation "([a-z0-9_]+)" does not exist/i, (_m, relation) => `missing-relation:${relation}`],
    [/violates foreign key constraint "([a-z0-9_]+)"/i, (_m, constraint) => `foreign-key:${constraint}`],
    [/violates check constraint "([a-z0-9_]+)"/i, (_m, constraint) => `check-constraint:${constraint}`],
    [/violates not-null constraint/i, () => "not-null-constraint"],
    [/violates unique constraint "([a-z0-9_]+)"/i, (_m, constraint) => `unique-constraint:${constraint}`],
    [/function ([a-z0-9_.]+)\(/i, (_m, fn) => `function-error:${fn}`],
  ];
  const match = safePatterns.map(([pattern, format]) => {
    const found = normalizedError.match(pattern);
    return found ? format(...found) : null;
  }).find(Boolean) ?? "unclassified-sql-error";
  const safeSqlState = /^[0-9A-Z]{5}$/.test(sqlState) ? sqlState : "unknown";
  const cleanupFailures = await deleteCreatedAuthUsers();
  throw new Error(`Fictitious SQL seed failed (${psql.status ?? psql.error?.code ?? "unknown"}, SQLSTATE ${safeSqlState}, ${match}); Auth cleanup failures=${cleanupFailures}; SQL output withheld.`);
}
const outputs = {SUPABASE_URL: apiUrl, SUPABASE_DB_URL: dbUrl, SUPABASE_PUBLISHABLE_KEY: anonKey, SUPABASE_SERVICE_ROLE_KEY: serviceKey, MIRIAN_AI_TEST_ADMIN_EMAIL: syntheticAdminEmail, MIRIAN_AI_TEST_CLIENT_EMAIL: emails[0], MIRIAN_AI_TEST_NON_ADMIN_EMAIL: emails[1], MIRIAN_AI_TEST_ADMIN_PASSWORD: password, MIRIAN_AI_TEST_ADMIN_ID: ids[0], VITE_SUPABASE_URL: "https://homolog.invalid", VITE_SUPABASE_PUBLISHABLE_KEY: anonKey, VITE_WEB_PUSH_VAPID_PUBLIC_KEY: "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU", VITE_MAINTENANCE_MODE: "false"};
for (const value of Object.values(outputs)) console.log(`::add-mask::${value}`);
appendFileSync(githubEnv, Object.entries(outputs).map(([name, value]) => `${name}=${value}`).join("\n") + "\n");
const checkSql = `select count(*) from public.appointments where appointment_date = timezone('America/Sao_Paulo', now())::date + 1 and client_name = '${fixture.clientNames[0]}' and service_name = '${fixture.serviceName}'`;
const check = spawnSync("psql", [dbUrl, "--set", "ON_ERROR_STOP=1", "--tuples-only", "--no-align", "--command", checkSql], {encoding: "utf8", timeout: 30000, maxBuffer: 1024 * 1024});
if (check.status !== 0 || check.stdout.trim() !== "1") throw new Error("Expected exactly one fictional appointment for tomorrow in America/Sao_Paulo.");
console.log("Fictitious Auth users and one local appointment for tomorrow prepared.");
