import test from "node:test";
import assert from "node:assert/strict";
import {knowledgeQueryForRequest} from "../supabase/functions/_shared/knowledge.ts";

test("RAG embeds fixed topic queries and never embeds operational names or phone numbers", () => {
  const request = "Quais regras documentadas determinam os horários disponíveis para Cliente Teste, telefone TELEFONE_TESTE?";
  const query = knowledgeQueryForRequest(request);

  assert.match(query ?? "", /agenda/);
  assert.equal(query?.includes("Ana"), false);
  assert.equal(query?.includes("TELEFONE_TESTE"), false);
});

test("routine transactional requests skip RAG and unnecessary embedding calls", () => {
  assert.equal(knowledgeQueryForRequest("Consulte o faturamento deste mês e compare com o anterior"), null);
  assert.equal(knowledgeQueryForRequest("Remarque o primeiro agendamento para sexta-feira às 9h"), null);
  assert.equal(knowledgeQueryForRequest("Bloqueie sábado por compromisso pessoal"), null);
});

test("policy and catalog questions select fixed Portuguese retrieval topics while live price lookup remains operational", () => {
  assert.match(knowledgeQueryForRequest("Quais regras documentadas existem para lista de espera?") ?? "", /lista de espera/);
  assert.equal(knowledgeQueryForRequest("Quanto custa e qual a duração de um serviço?"), null);
  assert.match(knowledgeQueryForRequest("Como funciona o benefício de indicação?") ?? "", /indica/);
});