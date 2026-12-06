import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {test} from "node:test";

const source = await readFile(new URL("../supabase/functions/mirian-ai/index.ts", import.meta.url), "utf8");
const formatter = await readFile(new URL("../supabase/functions/_shared/responseFormatter.ts", import.meta.url), "utf8");

test("the agent keeps natural language as the only operation selector", () => {
  assert.match(source, /const MAX_TOOL_ROUNDS = 3/);
  assert.match(source, /for \(let round = 0; round < MAX_TOOL_ROUNDS; round \+= 1\)/);
  assert.match(source, /modelMessages\.push\(assistant\)/);
  assert.match(source, /modelMessages\.push\(\.\.\.toolResults\)/);
  assert.match(source, /tool_choice: requiresTool \? "required" : "auto"/);
  assert.doesNotMatch(source, /function_selector|operation_menu|select_operation/);
});

test("read results can feed a later natural-language tool round; writes stop at an explicit proposal", () => {
  const loop = source.slice(source.indexOf("for (let round = 0; round < MAX_TOOL_ROUNDS"), source.indexOf("async function handleConfirmation"));
  assert.match(loop, /runReadTool\(name, args, client, isAdmin, userId, guard\.signal\)/);
  assert.match(loop, /modelMessages\.push\(\.\.\.toolResults\)/);
  assert.match(loop, /if \(proposals\.length\)[\s\S]*?Confira os detalhes da proposta e confirme/);
  assert.match(source, /update_client_anamnesis:\s*\{\s*description:/);
});

test("sensitive anamnese changes require an admin tool proposal and revalidate the client and fields", () => {
  assert.match(source, /"update_client_anamnesis"/);
  assert.match(source, /Dados de saúde são sensíveis; use somente quando a administradora solicitar explicitamente/);
  assert.match(source, /if \(name === "update_client_anamnesis"\)[\s\S]*?if \(!isAdmin\)/);
  assert.match(source, /upsert\(\s*updates,\s*\{\s*onConflict: "client_id"\s*\},?\s*\)/);
});

test("the Mirian AI waitlist tools map to the current shared-waitlist RPCs", () => {
  assert.match(source, /"get_waitlist"[\s\S]*?"create_waitlist_request"[\s\S]*?"cancel_waitlist_request"/);
  assert.match(source, /admin_list_waitlist_requests/);
  assert.match(source, /admin_create_waitlist_request/);
  assert.match(source, /admin_cancel_waitlist_request/);
  assert.match(source, /create_my_waitlist_request/);
  assert.match(source, /cancel_my_waitlist_request/);
});

test("global answer style is concise and simple read tools have deterministic proportional replies", () => {
  assert.match(source, /Padrão global: responda apenas ao pedido, com o mínimo de palavras/);
  assert.match(source, /retorne apenas os dados necessários ao pedido/);
  assert.match(source, /formatConciseVerifiedReadReply\(name, args, value\)/);
  assert.match(formatter, /response_focus/);
  assert.match(formatter, /Não há horários disponíveis/);
  assert.match(formatter, /atendimentos realizados/);
  assert.match(formatter, /na lista de espera/);
});
