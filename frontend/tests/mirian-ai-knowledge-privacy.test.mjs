import test from "node:test";
import assert from "node:assert/strict";
import {knowledgeQueryForRequest} from "../supabase/functions/_shared/knowledge.ts";

test("RAG embeds fixed topic queries and never embeds operational names or phone numbers", () => {
  const request = "Localize CLIENTE_FICTICIO_HOMOLOGACAO, telefone 00000000000, e consulte seus horários disponíveis";
  const query = knowledgeQueryForRequest(request);

  assert.equal(query, "regras de funcionamento, horarios e feriados");
  assert.equal(query?.includes("CLIENTE_FICTICIO_HOMOLOGACAO"), false);
  assert.equal(query?.includes("00000000000"), false);
});

test("routine transactional requests skip RAG and unnecessary embedding calls", () => {
  assert.equal(knowledgeQueryForRequest("Consulte o faturamento deste mês e compare com o anterior"), null);
  assert.equal(knowledgeQueryForRequest("Remarque o primeiro agendamento para sexta-feira às 9h"), null);
  assert.equal(knowledgeQueryForRequest("Bloqueie sábado por compromisso pessoal"), null);
});

test("policy and catalog questions select fixed Portuguese retrieval topics", () => {
  assert.equal(knowledgeQueryForRequest("Quais são as regras da lista de espera?"), "regras de lista de espera e encaixes");
  assert.equal(knowledgeQueryForRequest("Qual o preço e duração dos serviços?"), "catalogo de servicos, precos e duracoes");
  assert.equal(knowledgeQueryForRequest("Como funciona o benefício de indicação?"), "regras de indicacao e recompensas");
});
