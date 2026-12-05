import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {selectToolNames} from "../supabase/functions/_shared/toolSelection.ts";
import {createPrivacyContext} from "../supabase/functions/_shared/privacy.ts";
import {classifyCloudflareFailure, createMirianAiProvider, parseCloudflareErrorCode} from "../supabase/functions/_shared/aiProvider.ts";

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
      : {choices: [{message: {role: "assistant", content: "Oi"}}], usage: {prompt_tokens: 10, completion_tokens: 2}};
    return new Response(JSON.stringify(body), {status: 200, headers: {"Content-Type": "application/json"}});
  };
  try {
    const provider = createMirianAiProvider({
      get: (name) => ({
        MIRIAN_AI_PROVIDER: "cloudflare-workers-ai",
        CLOUDFLARE_ACCOUNT_ID: "1234567890abcdef1234567890abcdef",
        CLOUDFLARE_API_TOKEN: "x",
      })[name],
    });
    const chat = await provider.client.chat.completions.create({
      model: provider.model,
      messages: [{role: "user", content: "Oi"}],
    });
    const embedding = await provider.client.embeddings.create({
      model: provider.embeddingModel,
      input: "horários e serviços",
    });
    assert.equal(chat.choices[0].message.content, "Oi");
    assert.deepEqual(embedding.data[0].embedding, [0.1, 0.2]);
    assert.equal(requests.length, 2);
    assert.match(requests[0].url, /\/ai\/v1\/chat\/completions$/);
    assert.match(requests[1].url, /\/ai\/v1\/embeddings$/);
    assert.equal(requests[0].init.headers.Authorization, "Bearer x");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Cloudflare errors retain only safe status/code and classify quota separately from capacity", async () => {
  assert.equal(parseCloudflareErrorCode(JSON.stringify({errors: [{code: 3036, message: "private detail"}]})), 3036);
  assert.equal(parseCloudflareErrorCode(JSON.stringify({errors: [{code: "3040"}]})), 3040);
  assert.equal(parseCloudflareErrorCode("not-json"), null);
  assert.equal(classifyCloudflareFailure(429, 3036), "daily_quota");
  assert.equal(classifyCloudflareFailure(429, 3040), "capacity");
  assert.equal(classifyCloudflareFailure(429, null), "rate_limit");
  assert.equal(classifyCloudflareFailure(503, null), "upstream");

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: false,
    errors: [{code: 3040, message: "Capacity temporarily exceeded", detail: "private response body"}],
  }), {status: 429});
  try {
    const provider = createMirianAiProvider({
      get: (name) => ({
        MIRIAN_AI_PROVIDER: "cloudflare-workers-ai",
        CLOUDFLARE_ACCOUNT_ID: "1234567890abcdef1234567890abcdef",
        CLOUDFLARE_API_TOKEN: "local-test-token",
      })[name],
    });
    await assert.rejects(
      provider.client.chat.completions.create({
        model: provider.model,
        messages: [{role: "user", content: "synthetic"}],
      }),
      (error) => {
        assert.equal(error.status, 429);
        assert.equal(error.cloudflareErrorCode, 3040);
        assert.equal(error.cloudflareFailureKind, "capacity");
        assert.doesNotMatch(error.message, /Capacity temporarily exceeded|private response body/);
        return true;
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("clear operational intents select only relevant tool schemas while unknown requests retain full coverage", () => {
  const all = ["get_finance_summary", "list_appointments", "search_clients", "get_client_details", "create_appointment", "get_waitlist", "create_waitlist_request", "create_schedule_block", "get_services", "create_service", "get_pending_messages", "prepare_whatsapp_message", "get_referrals", "get_my_profile", "get_my_appointments", "get_my_notifications", "set_my_profile_photo"];
  const finance = selectToolNames("Consulte o faturamento do mês", all);
  assert.ok(finance.includes("get_finance_summary"));
  assert.ok(!finance.includes("create_service"));
  const combined = selectToolNames("Consulte a cliente Ana, veja os atendimentos e bloqueie a sexta", all);
  assert.ok(combined.includes("search_clients"));
  assert.ok(combined.includes("list_appointments"));
  assert.ok(combined.includes("create_schedule_block"));
  assert.ok(selectToolNames("Consulte o consumo da IA hoje", [...all, "get_mirian_ai_usage"]).includes("get_mirian_ai_usage"));
  assert.deepEqual(selectToolNames("Pode me explicar isso?", all), all);
});

test("provider prompts and tool results use reversible private aliases", () => {
  const privacy = createPrivacyContext();
  privacy.maskValue("Aurora Ficticia");
  const prompt = privacy.maskText("Localize Aurora Ficticia, telefone 00000000000, e-mail aurora-ficticia@example.invalid. A cliente Brisa Ficticia fez cadastro.");
  assert.doesNotMatch(prompt, /Aurora Ficticia|99999-8888|aurora-ficticia@example\.invalid|Brisa Ficticia/);
  assert.match(prompt, /\[DADO_PRIVADO_\d{4}\]/);
  const result = privacy.sanitizeToolResult({id: "12345678-1234-1234-1234-123456789012", client_id: "12345678-1234-1234-1234-123456789013", client_name: "Aurora Ficticia", client_phone: "00000000000", anamnesis: {allergies: "acrilato", diabetes: false}}, "get_client_details");
  const encoded = JSON.stringify(result);
  assert.doesNotMatch(encoded, /CLIENTE_FICTICIO_HOMOLOGACAO|00000000000|acrilato|false/);
  const restored = privacy.restoreText(`Cliente ${result.client_name} possui alergias ${result.anamnesis.allergies}.`);
  assert.match(restored, /Aurora Ficticia/);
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
