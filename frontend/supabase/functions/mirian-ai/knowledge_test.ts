import {
  isKnowledgeOnlyRequest,
  knowledgeQueryForRequest,
} from "../_shared/knowledge.ts";
import { isExplicitMutationRequest } from "../_shared/toolSelection.ts";

const denoTest = (globalThis as typeof globalThis & {
  Deno: { test(name: string, test: () => void): void };
}).Deno;

denoTest.test("retrieval query preserves specific topic terms and omits identifiers", () => {
  const query = knowledgeQueryForRequest(
    "Quais regras documentadas determinam horários disponíveis para Cliente Teste, telefone TELEFONE_TESTE?",
  );
  if (!query?.includes("agenda")) {
    throw new Error(`Unexpected domain RAG query: ${query}`);
  }
  if (query.includes("Cliente Teste") || query.includes("TELEFONE_TESTE")) {
    throw new Error("User identifiers must not be sent to embeddings.");
  }
  const clientNameQuery = knowledgeQueryForRequest(
    "Explique as regras documentadas para a cliente Claudete.",
  );
  if (clientNameQuery?.includes("Claudete")) {
    throw new Error("A customer name must not be sent to the embedding request.");
  }
  const canary = knowledgeQueryForRequest(
    "Explique os cuidados e a manutenção da esmaltação fictícia Azul-Teste.",
  );
  if (!canary?.toLocaleLowerCase("pt-BR").includes("azul-teste")) {
    throw new Error("The specific synthetic subject must reach vector retrieval.");
  }
});

denoTest.test("clear documentation questions do not require operational tools", () => {
  const knowledgeQuestions = [
    "Explique os cuidados e a manutenção da esmaltação fictícia Azul-Teste.",
    "Descreva os cuidados da técnica fictícia Violeta-Teste.",
    "Explique regras documentadas sobre o procedimento fictício Ônix-Lunar-Q7.",
    "Explique informações e regras documentadas de cuidados estéticos e manutenção das unhas.",
  ];
  if (knowledgeQuestions.some((message) => !isKnowledgeOnlyRequest(message))) {
    throw new Error("Explicit documentation-only intent should use RAG without forced tools.");
  }
  const mixedWrite = "Explique regras documentadas e agende uma cliente.";
  if (isKnowledgeOnlyRequest(mixedWrite) && !isExplicitMutationRequest(mixedWrite)) {
    throw new Error("A request that includes a write must not be classified as knowledge-only.");
  }
  if (isKnowledgeOnlyRequest("Explique as regras documentadas e quantas clientes tenho.")) {
    throw new Error("A mixed documentation and business-data request must still require its read tool.");
  }
  if (knowledgeQuestions.some((message) => isExplicitMutationRequest(message))) {
    throw new Error("Documentation-only questions must not be classified as mutations.");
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

denoTest.test("RAG context excludes weaker near-neighbor documents that can conflict with the best source", async () => {
  const { filterKnowledgeMatches } = await import("../_shared/knowledge.ts");
  const matches = filterKnowledgeMatches([
    { id: "target", similarity: 0.704 },
    { id: "close-supporting-source", similarity: 0.675 },
    { id: "conflicting-neighbor", similarity: 0.653 },
    { id: "unrelated", similarity: 0.542 },
    { id: "below-minimum", similarity: 0.21 },
  ]);
  if (matches.length !== 2 || matches[0].id !== "target" || matches[1].id !== "close-supporting-source") {
    throw new Error("Only the strongest source and its close supporting sources should enter the model context.");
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
