import assert from "node:assert/strict";
import {createClient} from "@supabase/supabase-js";
import {chromium} from "playwright";

const apiUrl = process.env.SUPABASE_URL;
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const email = process.env.MIRIAN_AI_TEST_ADMIN_EMAIL;
const password = process.env.MIRIAN_AI_TEST_ADMIN_PASSWORD;
if (![apiUrl, publishableKey, serviceKey, email, password].every(Boolean)) throw new Error("Required isolated Supabase test inputs are missing.");
const loginResponse = await fetch(`${apiUrl}/auth/v1/token?grant_type=password`, {method: "POST", headers: {apikey: publishableKey, "content-type": "application/json"}, body: JSON.stringify({email, password}), signal: AbortSignal.timeout(15000)});
if (!loginResponse.ok) throw new Error(`Fictitious admin authentication failed (${loginResponse.status}); response withheld.`);
const session = await loginResponse.json();
if (!session.access_token || !session.user?.id) throw new Error("Local Auth returned no admin session.");
// O app de teste é compilado com a API local; a sessão precisa usar a mesma origem.
const buildSupabaseUrl = apiUrl;
const storageClient = createClient(buildSupabaseUrl, publishableKey, {auth: {persistSession: false, autoRefreshToken: false}});
const storageKey = storageClient.auth.storageKey;
const apiOrigin = new URL(apiUrl).origin;
const buildSupabaseOrigin = new URL(buildSupabaseUrl).origin;
if (buildSupabaseOrigin !== "http://127.0.0.1:54321") throw new Error("The isolated app must use the local disposable Supabase.");
const appOrigin = "http://127.0.0.1:5173";
const browser = await chromium.launch({headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"]});
let commandId = null;
const startedAt = new Date().toISOString();
try {
  const context = await browser.newContext({viewport: {width: 1440, height: 900}});
  await context.addInitScript(({storageKey, session}) => localStorage.setItem(storageKey, JSON.stringify(session)), {storageKey, session});
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === appOrigin || url.origin === apiOrigin) return route.continue();
    if (url.origin === buildSupabaseOrigin) {
      const response = await route.fetch({url: route.request().url().replace(buildSupabaseOrigin, apiOrigin), headers: {...route.request().headers(), host: new URL(apiOrigin).host}});
      return route.fulfill({response});
    }
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  let chatHttpStatus = null;
  let chatResponseMethod = null;
  let chatResponseType = null;
  let chatErrorClass = null;
  page.on("request", (request) => {
    const requestUrl = new URL(request.url());
    if (![apiOrigin, buildSupabaseOrigin].includes(requestUrl.origin) || requestUrl.pathname !== "/functions/v1/mirian-ai") return;
    try { const body = request.postDataJSON(); if (body.mode === "chat") commandId = body.command_id; } catch { /* no request contents are logged */ }
  });
  page.on("response", async (response) => {
    try {
      if (new URL(response.url()).pathname !== "/functions/v1/mirian-ai") return;
      chatHttpStatus = response.status();
      chatResponseMethod = response.request().method();
      chatResponseType = response.headers()["content-type"] ?? null;
      if (chatResponseMethod === "POST" && chatHttpStatus >= 400) {
        const payload = await response.json().catch(() => null);
        const error = [payload?.error, payload?.message, payload?.msg].find((value) => typeof value === "string")?.toLowerCase() ?? "";
        chatErrorClass = /ledger/.test(error) ? "execution_ledger" : /circuito/.test(error) ? "provider_circuit" : /limite|quota|neurons/.test(error) ? "quota_guard" : /permiss/.test(error) ? "permission_check" : /sess[aã]o|conta/.test(error) ? "authentication" : /concluir a solicita/.test(error) ? "generic_ai_handler" : /gateway|upstream/.test(error) ? "gateway" : error ? "other_json_error" : "no_json_error";
      }
    } catch { /* ignore non-URL or unreadable responses */ }
  });
  await page.goto(`${appOrigin}/admin`);
  await page.getByRole("button", {name: "Abrir Mirian AI"}).waitFor();
  await page.getByRole("button", {name: "Abrir Mirian AI"}).click();
  await page.getByRole("textbox", {name: "Comando para Mirian AI"}).fill("Pode me contar quais agendamentos eu tenho amanhã, com o serviço e o horário de cada um?");
  await page.getByRole("button", {name: "Enviar"}).click();
  const answer = page.locator(".mirian-ai-message--assistant").last();
  const chatOutcome = await Promise.race([
    answer.waitFor({timeout: 60000}).then(() => "reply"),
    page.getByRole("alert").waitFor({timeout: 60000}).then(() => "error"),
  ]).catch(() => "timeout");
  if (chatOutcome !== "reply") {
    let audit = null;
    if (commandId) {
      const diagnosticResponse = await fetch(`${apiUrl}/rest/v1/mirian_ai_command_runs?command_id=eq.${commandId}&select=is_admin,status,llm_calls,tool_executions,actual_neurons,embedding_calls,rag_queries,retries&limit=1`, {headers: {apikey: serviceKey, authorization: `Bearer ${serviceKey}`}, signal: AbortSignal.timeout(15000)});
      if (diagnosticResponse.ok) {
        const diagnosticRows = await diagnosticResponse.json();
        if (diagnosticRows.length === 1) {
          const {is_admin, status, llm_calls, tool_executions, actual_neurons, embedding_calls, rag_queries, retries} = diagnosticRows[0];
          audit = {is_admin, status, llm_calls, tool_executions, actual_neurons, embedding_calls, rag_queries, retries};
        }
      }
    }
    const alertCount = await page.getByRole("alert").count();
    const alertText = alertCount ? (await page.getByRole("alert").last().innerText()).toLowerCase() : "";
    const alertCategory = /cors|cross.origin/.test(alertText) ? "cors" : /fetch|network|rede|conex/.test(alertText) ? "network" : /sess[aã]o|autentic/.test(alertText) ? "auth" : /limite|neuron|quota/.test(alertText) ? "quota" : alertText ? "application_error" : "none";
    console.log(JSON.stringify({liveQuery: chatOutcome, chatRequestSubmitted: Boolean(commandId), chatHttpStatus, chatResponseMethod, chatResponseType, chatErrorClass, alertPresented: alertCount > 0, alertCategory, audit}));
    throw new Error("Live end-to-end chat did not return an assistant reply; safe status diagnostics were recorded.");
  }
  const reply = await answer.innerText();
  assert.match(reply, /10:00/, "assistant response must include the seeded appointment time");
  assert.match(reply, /Servico Ficticio de Homologacao/i, "assistant response must identify the isolated fixture service");
  assert.ok(commandId, "the browser submitted a real chat request");
  const commandResponse = await fetch(`${apiUrl}/rest/v1/mirian_ai_command_runs?command_id=eq.${commandId}&select=is_admin,status,llm_calls,tool_executions,actual_neurons,embedding_calls,rag_queries,retries&limit=1`, {headers: {apikey: serviceKey, authorization: `Bearer ${serviceKey}`}, signal: AbortSignal.timeout(15000)});
  if (!commandResponse.ok) throw new Error(`Could not read the isolated command audit (${commandResponse.status}).`);
  const rows = await commandResponse.json();
  assert.equal(rows.length, 1, "command audit must contain this run");
  const run = rows[0];
  assert.equal(run.is_admin, true, "the authenticated fixture must be authorized as admin");
  assert.equal(run.status, "completed");
  // O modelo escolhe a consulta; o texto final vem do formatador, com os dados do banco.
  assert.ok(run.llm_calls >= 1, "the live model must choose the database tool");
  assert.ok(run.tool_executions >= 1, "the live assistant must execute a database tool");
  assert.ok(run.actual_neurons > 0 && run.actual_neurons <= 250, "the persisted real usage must stay within the command cap");
  assert.ok(run.llm_calls <= 5 && run.tool_executions <= 10 && run.rag_queries <= 2 && run.retries <= 1);
  await page.getByRole("textbox", {name: "Comando para Mirian AI"}).fill("Cancele o agendamento de amanhã");
  await page.getByRole("button", {name: "Enviar"}).click();
  await page.locator(".mirian-ai-message--assistant").nth(1).waitFor({timeout: 60000});
  assert.match(await page.locator(".mirian-ai-message--assistant").nth(1).innerText(), /só consulto/, "consult-only mode must refuse writes");
  assert.equal(await page.locator(".mirian-ai-proposal").count(), 0, "consult-only mode must not offer proposals");
  const pendingResponse = await fetch(`${apiUrl}/rest/v1/mirian_ai_pending_actions?select=id&created_at=gte.${encodeURIComponent(startedAt)}`, {headers: {apikey: serviceKey, authorization: `Bearer ${serviceKey}`}, signal: AbortSignal.timeout(15000)});
  assert.equal(pendingResponse.status, 200);
  assert.deepEqual(await pendingResponse.json(), [], "consult-only mode must not persist proposals");
  const confirmResponse = await fetch(`${apiUrl}/functions/v1/mirian-ai`, {method: "POST", headers: {apikey: publishableKey, authorization: `Bearer ${session.access_token}`, "content-type": "application/json"}, body: JSON.stringify({mode: "confirm", pending_action_id: "00000000-0000-4000-8000-000000000000"}), signal: AbortSignal.timeout(15000)});
  assert.equal(confirmResponse.status, 403, "consult-only mode must refuse confirmations");
  // O painel só abre para o e-mail real da administradora; aqui a saída é avisada como em outra aba.
  await page.evaluate((key) => new BroadcastChannel(key).postMessage({event: "SIGNED_OUT", session: null}), storageKey);
  await page.locator(".mirian-ai-root").waitFor({state: "detached"});
  await context.close();

  const clientEmail = process.env.MIRIAN_AI_TEST_CLIENT_EMAIL;
  if (!clientEmail) throw new Error("Fictitious non-admin test identity is missing.");
  const clientLoginResponse = await fetch(apiUrl + "/auth/v1/token?grant_type=password", {method: "POST", headers: {apikey: publishableKey, "content-type": "application/json"}, body: JSON.stringify({email: clientEmail, password}), signal: AbortSignal.timeout(15000)});
  if (!clientLoginResponse.ok) throw new Error("Fictitious client authentication failed; response withheld.");
  const clientSession = await clientLoginResponse.json();
  const roleResponse = await fetch(apiUrl + "/rest/v1/rpc/is_admin", {method: "POST", headers: {apikey: publishableKey, authorization: "Bearer " + clientSession.access_token, "content-type": "application/json"}, body: "{}", signal: AbortSignal.timeout(15000)});
  if (!roleResponse.ok || await roleResponse.json() !== false) throw new Error("Backend did not deny administrative role to the fictitious client.");
  const clientContext = await browser.newContext({viewport: {width: 1440, height: 900}});
  await clientContext.addInitScript(({storageKey, session}) => localStorage.setItem(storageKey, JSON.stringify(session)), {storageKey, session: clientSession});
  await clientContext.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === appOrigin || url.origin === apiOrigin) return route.continue();
    if (url.origin === buildSupabaseOrigin) {
      const response = await route.fetch({url: route.request().url().replace(buildSupabaseOrigin, apiOrigin), headers: {...route.request().headers(), host: new URL(apiOrigin).host}});
      return route.fulfill({response});
    }
    return route.abort();
  });
  const clientPage = await clientContext.newPage();
  const roleProbe = clientPage.waitForResponse((response) => response.url().includes("/rest/v1/rpc/is_admin"), {timeout: 15000});
  await clientPage.goto(appOrigin + "/admin");
  const clientRoleResponse = await roleProbe;
  assert.equal(await clientRoleResponse.json(), false, "isolated backend rejects admin role for client session");
  assert.equal(await clientPage.getByRole("button", {name: /Mirian AI/}).count(), 0, "client does not see the administrative assistant");
  await clientContext.close();
  console.log(JSON.stringify({adminAuth: true, naturalLanguage: true, liveChatModel: true, toolExecutions: run.tool_executions, llmCalls: run.llm_calls, neurons: run.actual_neurons, ragQueries: run.rag_queries, retries: run.retries, adminLogoutHidesEntry: true, clientDeniedByBackend: true, clientEntryHidden: true, consultOnlyRefusesWrites: true, fictionalFixture: true, productionWrites: false}));
} finally {
  await browser.close();
}
