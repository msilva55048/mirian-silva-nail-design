import { knowledgeQueryForRequest } from "../_shared/knowledge.ts";

const denoTest = (globalThis as typeof globalThis & {
  Deno: { test(name: string, test: () => void): void };
}).Deno;

denoTest.test("retrieval query omits names and phone numbers from an operational command", () => {
  const query = knowledgeQueryForRequest(
    "Quais regras documentadas determinam horários disponíveis para Cliente Teste, telefone TELEFONE_TESTE?",
  );
  if (!query?.includes("agenda")) {
    throw new Error(`Unexpected fixed RAG query: ${query}`);
  }
  if (query.includes("Cliente Teste") || query.includes("TELEFONE_TESTE")) {
    throw new Error("User identifiers must not be sent to embeddings.");
  }
});

denoTest.test("irrelevant semantic matches are excluded and documented care can be explicitly unknown", async () => {
  const { filterKnowledgeMatches, knowledgeQueryForRequest } = await import(
    "../_shared/knowledge.ts"
  );
  if (
    !knowledgeQueryForRequest(
      "Quais regras documentadas existem sobre manutenção das unhas?",
    )
  ) {
    throw new Error(
      "A documentation request should perform semantic retrieval.",
    );
  }
  const matches = filterKnowledgeMatches([
    { id: "near", similarity: 0.72 },
    { id: "irrelevant", similarity: 0.21 },
  ]);
  if (matches.length !== 1 || matches[0].id !== "near") {
    throw new Error(
      "Irrelevant top-k documents must not be treated as evidence.",
    );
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
