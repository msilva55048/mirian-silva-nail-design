import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";

const {SUPABASE_URL, SUPABASE_DB_URL, SUPABASE_PUBLISHABLE_KEY,
    MIRIAN_AI_TEST_ADMIN_EMAIL, MIRIAN_AI_TEST_ADMIN_PASSWORD} = process.env;
assert.equal(new URL(SUPABASE_URL).origin, "http://127.0.0.1:54321");
assert.match(MIRIAN_AI_TEST_ADMIN_EMAIL ?? "", /@homolog\.invalid$/);
const database = new URL(SUPABASE_DB_URL);
assert.equal(database.protocol, "postgresql:");
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.port, "54322");

const psql = spawnSync("psql", [
    "-h", database.hostname, "-p", database.port, "-U", decodeURIComponent(database.username),
    "-d", database.pathname.slice(1), "-wXAt", "-v", "ON_ERROR_STOP=1", "-c", `
        select json_build_object(
            'server', current_setting('server_encoding'),
            'client', current_setting('client_encoding'),
            'sample', 'Cliente Fictícia Aurora — Esmaltação em gel',
            'reply', (
                select client_name || ' — ' || service_name || ' — ' ||
                    to_char(appointment_date, 'DD/MM/YYYY') || ' às ' || left(start_time::text, 5)
                from public.appointments
                where status in ('pending', 'confirmed')
                  and appointment_date + start_time >= clock_timestamp() at time zone 'America/Sao_Paulo'
                order by appointment_date, start_time, id
                limit 1
            )
        )::text;
    `,
], {
    encoding: "utf8",
    env: {...process.env, PGPASSWORD: decodeURIComponent(database.password), PGCLIENTENCODING: "UTF8"},
    timeout: 15000,
});
assert.equal(psql.status, 0, "Falha ao ler a agenda do PostgreSQL isolado.");
const expected = JSON.parse(psql.stdout);
assert.equal(expected.server, "UTF8");
assert.equal(expected.client, "UTF8");
assert.equal(expected.sample, "Cliente Fictícia Aurora — Esmaltação em gel");
assert.equal(typeof expected.reply, "string", "O cenário precisa de um agendamento fictício futuro.");

const headers = {apikey: SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json; charset=utf-8"};
const auth = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST", headers, signal: AbortSignal.timeout(15000),
    body: JSON.stringify({email: MIRIAN_AI_TEST_ADMIN_EMAIL, password: MIRIAN_AI_TEST_ADMIN_PASSWORD}),
});
assert.equal(auth.status, 200, "Falha no login da administradora fictícia.");
const {access_token: token} = await auth.json();
assert.equal(typeof token, "string");

const result = await fetch(`${SUPABASE_URL}/functions/v1/mirian-ai`, {
    method: "POST", headers: {...headers, Authorization: `Bearer ${token}`},
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({mode: "chat", messages: [{role: "user", content: "Qual minha próxima cliente?"}]}),
});
const responseBytes = await result.arrayBuffer();
const responseText = new TextDecoder("utf-8", {fatal: true}).decode(responseBytes);
let response;
try { response = JSON.parse(responseText); } catch { response = null; }
const failureDetails = {
    status: result.status,
    contentType: result.headers.get("content-type"),
    bodyBytes: responseBytes.byteLength,
    jsonKeys: response && typeof response === "object" ? Object.keys(response).sort() : [],
    errorCode: typeof response?.code === "string" && /^[a-z0-9_-]{1,48}$/i.test(response.code) ? response.code : null,
    messageClass: typeof response?.message === "string" ? (/boot|start/i.test(response.message) ? "boot" : /runtime|worker/i.test(response.message) ? "runtime" : /non-2xx|function returned/i.test(response.message) ? "edge_non_2xx" : /timeout|timed out/i.test(response.message) ? "timeout" : "other") : null,
    errorPresent: typeof response?.error === "string",
    replyPresent: typeof response?.reply === "string",
};
assert.equal(result.status, 200, `A consulta direta à agenda isolada falhou: ${JSON.stringify(failureDetails)}`);
assert.match(result.headers.get("content-type") ?? "", /^application\/json;\s*charset=utf-8$/i);
assert.deepEqual(response, {reply: expected.reply, proposals: [], links: []});
for (let attempt = 2; attempt <= 10; attempt += 1) {
    const requestStarted = performance.now();
    const repeated = await fetch(SUPABASE_URL + "/functions/v1/mirian-ai", {
        method: "POST",
        headers: {...headers, Authorization: "Bearer " + token},
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({mode: "chat", messages: [{role: "user", content: "Qual minha próxima cliente?"}]}),
    });
    const repeatedBytes = await repeated.arrayBuffer();
    const repeatedText = new TextDecoder("utf-8", {fatal: true}).decode(repeatedBytes);
    assert.equal(repeated.status, 200, "Consulta autenticada consecutiva falhou na tentativa " + attempt + ".");
    assert.match(repeated.headers.get("content-type") ?? "", /^application\/json;\s*charset=utf-8$/i);
    assert.deepEqual(JSON.parse(repeatedText), {reply: expected.reply, proposals: [], links: []});
    console.log(JSON.stringify({scenarioId: "APPT-NEXT-001", request: attempt, testType: "real-isolated-integration", command: "Qual minha próxima cliente?", expected: expected.reply, obtained: JSON.parse(repeatedText).reply, independentSource: "PostgreSQL 17 SQL over fictitious fixture", httpStatus: repeated.status, latencyMs: Math.round(performance.now() - requestStarted), comparison: "exact-match"}));
}
console.log("A Edge Function passou dez consultas autenticadas consecutivas com JSON UTF-8.");
