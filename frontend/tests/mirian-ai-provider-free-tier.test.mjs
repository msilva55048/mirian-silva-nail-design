import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {selectToolNames} from "../supabase/functions/_shared/toolSelection.ts";
import {createPrivacyContext} from "../supabase/functions/_shared/privacy.ts";
import {createMirianAiProvider} from "../supabase/functions/_shared/aiProvider.ts";

const providerSource = await readFile(new URL("../supabase/functions/_shared/aiProvider.ts", import.meta.url), "utf8");
const endpointSource = await readFile(new URL("../supabase/functions/mirian-ai/index.ts", import.meta.url), "utf8");
const migrationSource = await readFile(new URL("../supabase/migrations/20261129193000_mirian_ai_cloudflare_bge_m3_budget.sql", import.meta.url), "utf8");
const safetyMigrationSource = await readFile(new URL("../supabase/migrations/20261202150000_mirian_ai_execution_safety.sql", import.meta.url), "utf8");

test("provider is fixed to Cloudflare's free model pair and has no paid-provider fallback", () => {
  assert.match(providerSource, /@cf\/zai-org\/glm-4\.7-flash/);
  assert.match(providerSource, /@cf\/baai\/bge-m3/);
  assert.match(providerSource, /AI_EMBEDDING_DIMENSIONS = 1024/);
  assert.match(providerSource, /provider !== AI_PROVIDER_NAME/);
  assert.doesNotMatch(endpointSource, /ai-gateway\.vercel\.sh|AI_GATEWAY_API_KEY|openai\/text-embedding/);
  assert.match(providerSource, /method: "POST"/);
  assert.match(providerSource, /AbortSignal\.timeout\(45_000\)/);
  assert.doesNotMatch(providerSource, /maxRetries|retryDelay/);
  assert.match(endpointSource, /store:\s*false/);
});

test("Cloudflare adapter sends only one request to the fixed chat and embedding endpoints", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, init) => {
    requests.push({url: String(url), init});
    const body = String(url).endsWith("/embeddings")
      ? {data: [{embedding: [0.1, 0.2]}]}
      : {choices: [{message: {role: "assistant", content: "Há horários para Esmaltação."}}], usage: {prompt_tokens: 10, completion_tokens: 2}};
    return new Response(JSON.stringify(body), {status: 200, headers: {"Content-Type": "application/json"}});
  };
  try {
    const provider = createMirianAiProvider({
      get: (name) => ({
        MIRIAN_AI_PROVIDER: "cloudflare-workers-ai",
        CLOUDFLARE_ACCOUNT_ID: "abcdefabcdefabcdefabcdefabcdefab",
        CLOUDFLARE_API_TOKEN: "test-token-not-a-real-secret",
      })[name],
    });
    const chat = await provider.client.chat.completions.create({
      model: provider.model,
      messages: [{role: "user", content: "Quais são os horários?"}],
    });
    const embedding = await provider.client.embeddings.create({
      model: provider.embeddingModel,
      input: "horários e serviços",
    });
    assert.equal(chat.choices[0].message.content, "Há horários para Esmaltação.");
    assert.deepEqual(embedding.data[0].embedding, [0.1, 0.2]);
    assert.equal(requests.length, 2);
    assert.match(requests[0].url, /\/ai\/v1\/chat\/completions$/);
    assert.match(requests[1].url, /\/ai\/v1\/embeddings$/);
    assert.equal(requests[0].init.headers.Authorization, "Bearer test-token-not-a-real-secret");
    assert.equal(requests[0].init.headers["Content-Type"], "application/json; charset=utf-8");
    assert.equal(JSON.parse(requests[0].init.body).messages[0].content, "Quais são os horários?");
    assert.equal(JSON.parse(requests[1].init.body).input, "horários e serviços");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("clear operational intents select only relevant tool schemas while unknown requests retain full coverage", () => {
  const all = ["get_finance_summary", "list_appointments", "search_clients", "get_client_details", "create_appointment", "get_waitlist", "create_waitlist_request", "create_schedule_block", "get_services", "create_service", "get_pending_messages", "prepare_whatsapp_message", "get_referrals", "get_my_profile", "get_my_appointments", "get_my_notifications", "set_my_profile_photo"];
  const finance = selectToolNames("Consulte o faturamento do mês", all);
  assert.ok(finance.includes("get_finance_summary"));
  assert.ok(!finance.includes("create_service"));
  const combined = selectToolNames("Consulte a cliente Cliente Teste, veja os atendimentos e bloqueie a sexta", all);
  assert.ok(combined.includes("search_clients"));
  assert.ok(combined.includes("list_appointments"));
  assert.ok(combined.includes("create_schedule_block"));
  assert.ok(selectToolNames("Consulte o consumo da IA hoje", [...all, "get_mirian_ai_usage"]).includes("get_mirian_ai_usage"));
  assert.deepEqual(selectToolNames("Pode me explicar isso?", all), all);
});

test("provider prompts and tool results use reversible private aliases", () => {
  const privacy = createPrivacyContext();
  privacy.maskValue("Cliente Teste");
  const prompt = privacy.maskText("Localize Cliente Teste, telefone TELEFONE_TESTE, e-mail teste@example.invalid. A cliente Outra Cliente fez cadastro.");
  assert.doesNotMatch(prompt, /Cliente Teste|TELEFONE_TESTE|teste@example\.invalid|Outra Cliente/);
  assert.match(prompt, /\[DADO_PRIVADO_\d{4}\]/);
  const result = privacy.sanitizeToolResult({id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", client_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", client_name: "Cliente Teste", client_phone: "TELEFONE_TESTE", anamnesis: {allergies: "acrilato", diabetes: false}}, "get_client_details");
  const encoded = JSON.stringify(result);
  assert.doesNotMatch(encoded, /Cliente Teste|TELEFONE_TESTE|acrilato|false/);
  const restored = privacy.restoreText(`Cliente ${result.client_name} possui alergias ${result.anamnesis.allergies}.`);
  assert.match(restored, /Cliente Teste/);
  assert.match(restored, /acrilato/);
});

test("cost guard reserves before each completion and reports provider quota exhaustion without fallback", () => {
  assert.match(endpointSource, /reserve_mirian_ai_execution/);
  assert.match(endpointSource, /settle_mirian_ai_execution/);
  assert.match(endpointSource, /get_mirian_ai_neuron_usage/);
  assert.match(providerSource, /AI_NEURON_DAILY_SOFT_LIMIT = 7_000/);
  assert.match(migrationSource, /extensions\.vector\(1024\)/);
  assert.match(migrationSource, /v_budget constant integer := 7000/);
  assert.match(migrationSource, /get_mirian_ai_neuron_usage/);
  assert.match(migrationSource, /not public\.is_admin\(\)/);
  assert.match(migrationSource, /revoke all on public\.mirian_ai_neuron_daily_usage from public, anon, authenticated/);
  assert.match(safetyMigrationSource, /v_budget constant integer := 7000/);
  assert.match(safetyMigrationSource, /v_command_budget constant integer := 250/);
  assert.match(safetyMigrationSource, /daily_reset_window/);
  assert.match(safetyMigrationSource, /mirian_ai_one_running_admin_command_idx/);
  assert.match(endpointSource, /Nenhum provedor pago será utilizado/);
  assert.match(endpointSource, /MAX_TOOL_ROUNDS = 3/);
});
