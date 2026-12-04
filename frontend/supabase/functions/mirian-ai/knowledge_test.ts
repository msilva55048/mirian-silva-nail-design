import { knowledgeQueryForRequest } from "../_shared/knowledge.ts";

const denoTest = (globalThis as typeof globalThis & {
  Deno: { test(name: string, test: () => void): void };
}).Deno;

denoTest.test("retrieval query omits names and phone numbers from an operational command", () => {
  const query = knowledgeQueryForRequest(
    "Localize CLIENTE_FICTICIO_HOMOLOGACAO, telefone 00000000000, e consulte seus horários disponíveis",
  );
  if (query !== "regras de funcionamento, horarios e feriados") {
    throw new Error(`Unexpected fixed RAG query: ${query}`);
  }
  if (query.includes("CLIENTE_FICTICIO_HOMOLOGACAO") || query.includes("00000000000")) {
    throw new Error("User identifiers must not be sent to embeddings.");
  }
});

denoTest.test("routine transaction commands skip semantic retrieval", () => {
  const examples = [
    "Consulte o faturamento deste mês e compare com o anterior",
    "Remarque o primeiro agendamento para sexta-feira às 9h",
    "Bloqueie sábado por compromisso pessoal",
  ];
  if (examples.some((message) => knowledgeQueryForRequest(message) !== null)) {
    throw new Error(
      "Routine transaction commands should not trigger RAG embeddings.",
    );
  }
});
