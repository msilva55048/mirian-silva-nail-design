import {randomBytes} from "node:crypto";
import {appendFileSync, readFileSync, writeFileSync} from "node:fs";
import {spawnSync} from "node:child_process";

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
const emails = [
  `mirian-ai-aurora-${process.env.GITHUB_RUN_ID}@homolog.invalid`,
  `mirian-ai-brisa-${process.env.GITHUB_RUN_ID}@homolog.invalid`,
];
const password = `${randomBytes(40).toString("base64url")}Aa1!`;
const syntheticAdminEmail = `mirian-ai-auth-admin-${process.env.GITHUB_RUN_ID}@homolog.invalid`;
const ids = [];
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
let seed = readFileSync("scripts/fixtures/mirian-ai-homologation-seed.sql", "utf8");
seed = seed.replace("\\set ON_ERROR_STOP on", "\\set ON_ERROR_STOP on");
seed = "\\set VERBOSITY verbose\n" + seed;
seed = seed.replaceAll("__ADMIN_AUTH_ID__", ids[0]).replaceAll("__CLIENT_A_AUTH_ID__", ids[1]).replaceAll("__CLIENT_B_AUTH_ID__", ids[2]);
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
  throw new Error(`Fictitious SQL seed failed (${psql.status ?? psql.error?.code ?? "unknown"}, SQLSTATE ${safeSqlState}, ${match}); SQL output withheld.`);
}
const githubEnv = process.env.GITHUB_ENV;
if (!githubEnv) throw new Error("GitHub Actions environment output is unavailable.");
const outputs = {SUPABASE_URL: apiUrl, SUPABASE_DB_URL: dbUrl, SUPABASE_PUBLISHABLE_KEY: anonKey, SUPABASE_SERVICE_ROLE_KEY: serviceKey, MIRIAN_AI_TEST_ADMIN_EMAIL: syntheticAdminEmail, MIRIAN_AI_TEST_CLIENT_EMAIL: emails[0], MIRIAN_AI_TEST_NON_ADMIN_EMAIL: emails[1], MIRIAN_AI_TEST_ADMIN_PASSWORD: password, MIRIAN_AI_TEST_ADMIN_ID: ids[0], VITE_SUPABASE_URL: "https://homolog.invalid", VITE_SUPABASE_PUBLISHABLE_KEY: anonKey, VITE_WEB_PUSH_VAPID_PUBLIC_KEY: "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU", VITE_MAINTENANCE_MODE: "false"};
for (const value of Object.values(outputs)) console.log(`::add-mask::${value}`);
appendFileSync(githubEnv, Object.entries(outputs).map(([name, value]) => `${name}=${value}`).join("\n") + "\n");
const check = spawnSync("psql", [dbUrl, "--set", "ON_ERROR_STOP=1", "--tuples-only", "--no-align", "--command", "select count(*) from public.appointments where appointment_date = timezone('America/Sao_Paulo', now())::date + 1 and client_name = 'Cliente Ficticia Aurora' and service_name = 'Servico Ficticio de Homologacao'"], {encoding: "utf8", timeout: 30000, maxBuffer: 1024 * 1024});
if (check.status !== 0 || check.stdout.trim() !== "1") throw new Error("Expected exactly one fictional appointment for tomorrow in America/Sao_Paulo.");
console.log("Fictitious Auth users and one local appointment for tomorrow prepared.");
