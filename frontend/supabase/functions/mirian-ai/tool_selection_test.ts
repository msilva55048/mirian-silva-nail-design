import {
  contextualClientCountArgs,
  dateScopedReadTools,
  deterministicAdminReadPlan,
  hasOperationalIntent,
  isExplicitMutationRequest,
  needsAvailabilityDateClarification,
  needsScheduleDateClarification,
  selectToolNames,
} from "../_shared/toolSelection.ts";

const denoTest = (globalThis as typeof globalThis & {
  Deno: { test(name: string, test: () => void): void };
}).Deno;

const allowed = [
  "list_appointments",
  "get_available_times",
  "get_services",
  "get_schedule",
  "create_schedule_block",
];

denoTest.test("informal and misspelled relative schedule questions route to live reads", () => {
  const examples = [
    "qual minha primeira cliente de amanhã?",
    "quantas cliente tenho hj",
    "quem e minha proxima cliente",
    "tenho algum horario livre amanha?",
    "quantos atendimentos essa semana",
  ];
  for (const message of examples) {
    if (!hasOperationalIntent(message)) {
      throw new Error(`Not operational: ${message}`);
    }
    if (!dateScopedReadTools(message, allowed)?.length) {
      throw new Error(`No date read tool: ${message}`);
    }
    if (isExplicitMutationRequest(message)) {
      throw new Error(`Read question misclassified as write: ${message}`);
    }
  }
});

denoTest.test("availability and block status route to their read tools without exposing write tools", () => {
  const available = dateScopedReadTools("tem vaga livre amanhã?", allowed) ??
    [];
  const blocked =
    dateScopedReadTools("tenho horário bloqueado essa semana?", allowed) ?? [];
  if (
    !available.includes("get_available_times") ||
    !available.includes("get_services")
  ) throw new Error("Availability needs services and availability RPCs.");
  if (blocked.length !== 1 || blocked[0] !== "get_schedule") {
    throw new Error("Block question must query schedule only.");
  }
  if ([...available, ...blocked].includes("create_schedule_block")) {
    throw new Error("Read request exposed a mutation.");
  }
});

denoTest.test("named calendar month routes availability queries without asking for a day", () => {
  const message = "Quantos horarios disponiveis tenho em dezembro?";
  if (needsAvailabilityDateClarification(message)) {
    throw new Error("An explicit month should not require a specific date.");
  }
  const selected = dateScopedReadTools(message, allowed) ?? [];
  if (
    !selected.includes("get_available_times") ||
    !selected.includes("get_services")
  ) {
    throw new Error(
      "Named-month availability must use live availability tools.",
    );
  }
  if (
    needsAvailabilityDateClarification("Tem horario livre dia 12 de dezembro?")
  ) {
    throw new Error("A specific calendar day should not ask for another date.");
  }
});

denoTest.test("mutation access requires an action request", () => {
  if (
    !isExplicitMutationRequest("Por favor, cancele o agendamento de amanhã")
  ) throw new Error("Explicit cancel request not recognized.");
  if (isExplicitMutationRequest("Qual horário foi cancelado amanhã?")) {
    throw new Error("Historical cancellation question misclassified.");
  }
  const readOnly = selectToolNames(
    "tenho algum horário bloqueado nesta semana?",
    allowed,
  ).filter((name) => name !== "create_schedule_block");
  if (readOnly.length === 0) {
    throw new Error("Expected a read-only schedule tool selection.");
  }
});

denoTest.test("client registration counts can use the dedicated read tool", () => {
  const selected = selectToolNames(
    "quantas clientes tenho cadastradas no sistema?",
    ["count_clients", "query_clients", "search_clients", "get_client_details"],
  );
  if (
    !selected.includes("count_clients") || !selected.includes("query_clients")
  ) {
    throw new Error("Client registration count did not expose its read tool.");
  }
});

denoTest.test("administrative push reads route to a read-only tool", () => {
  const names = [
    "get_admin_push_status",
    "get_pending_messages",
    "prepare_whatsapp_message",
  ];
  for (
    const phrase of [
      "Tem algum push com erro?",
      "O lembrete da cliente das nove já saiu?",
      "O lembrete de Ana das nove foi processado?",
      "Quantas inscrições de Web Push estão ativas?",
    ]
  ) {
    const selected = selectToolNames(phrase, names);
    if (!selected.includes("get_admin_push_status")) {
      throw new Error(`Missing Web Push read routing: ${phrase}`);
    }
    if (isExplicitMutationRequest(phrase)) {
      throw new Error(
        `A status question was misclassified as a write: ${phrase}`,
      );
    }
  }
});

denoTest.test("context-dependent fragments preserve context or ask for a date", () => {
  const fragments = [
    "Na verdade não é sexta, é sábado.",
    "Qual Ana? Temos duas com esse nome?",
  ];
  for (const phrase of fragments) {
    if (!hasOperationalIntent(phrase)) {
      throw new Error(`Context correction was dropped: ${phrase}`);
    }
    if (isExplicitMutationRequest(phrase)) {
      throw new Error(`Context fragment was mistaken for write intent: ${phrase}`);
    }
  }
  const clientTools = selectToolNames(
    "Qual Ana? Temos duas com esse nome?",
    ["query_clients", "search_clients", "cancel_appointment"],
  );
  if (!clientTools.includes("query_clients") || clientTools.includes("cancel_appointment")) {
    throw new Error("Ambiguous client reference must offer read-only client search.");
  }
  if (!needsScheduleDateClarification("Tem alguém antes das sete?")) {
    throw new Error("A time-only schedule request must ask for its date.");
  }
  if (needsScheduleDateClarification("Quem vem amanhã antes das sete?")) {
    throw new Error("A schedule request with a date should proceed to lookup.");
  }
});


denoTest.test("required simple admin reads use deterministic database plans", () => {
  const cases = [
    ["Quem é minha primeira cliente de amanhã?", "list_appointments", "first"],
    ["Quantas clientes tenho hoje?", "list_appointments", "client_count"],
    ["Quantas clientes tenho cadastradas?", "query_clients", "count"],
    ["Quantos horários disponíveis tenho neste mês?", "get_available_times", "count"],
    ["Quantos horários tenho disponíveis em dezembro de 2026?", "get_available_times", "count"],
    ["Quantos horarios disponiveis tenho em dezembro de 2026?", "get_available_times", "count"],
    ["Tenho horários bloqueados nesta semana?", "get_schedule", "has_blocks"],
    ["Tenho algum horário bloqueado esta semana?", "get_schedule", "has_blocks"],
  ] as const;
  for (const [question, name, focus] of cases) {
    const plan = deterministicAdminReadPlan([{ role: "user", content: question }]);
    if (plan?.name !== name || plan.args.response_focus !== focus) {
      throw new Error("Deterministic read plan failed.");
    }
    if (question.includes("dezembro de 2026") && (plan.args.date_from !== "2026-12-01" || plan.args.date_to !== "2026-12-31")) {
      throw new Error("Named-month availability lost its independent calendar boundaries.");
    }
  }
});

denoTest.test("contextual no-future count reuses a prior registered-client cohort", () => {
  const messages = [
    { role: "user", content: "Quantas clientes tenho cadastradas?" },
    { role: "assistant", content: "Você tem clientes cadastradas." },
    { role: "user", content: "Entre elas, quantas estão sem agendamento?" },
  ];
  const args = contextualClientCountArgs(messages);
  if (args?.segment !== "without_future_appointments" || args.response_focus !== "count") {
    throw new Error("Contextual follow-up lost its registered-client cohort.");
  }
  if ("registered_period" in args) {
    throw new Error("An unscoped registered-client count gained an invented date filter.");
  }
});
