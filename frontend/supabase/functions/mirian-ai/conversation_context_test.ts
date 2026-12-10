import {
  activeClarificationRequest,
  contextualClientCountArgs,
  contextualAppointmentCountAfterDateCorrection,
  deterministicAdminReadPlan,
  hasOperationalIntent,
  isExplicitMutationRequest,
  selectToolNames,
} from "../_shared/toolSelection.ts";

const denoTest = (globalThis as typeof globalThis & {
  Deno: { test(name: string, test: () => void): void };
}).Deno;

denoTest.test("a service answer retains the pending appointment request", () => {
  const request = activeClarificationRequest([
    { role: "user", content: "Agende Cliente Teste dia 18 de fevereiro às 11h." },
    { role: "assistant", content: "Qual serviço deseja agendar para Cliente Teste?" },
    { role: "user", content: "Esmaltação em gel." },
  ]);
  const allowed = [
    "search_clients",
    "get_services",
    "get_available_times",
    "create_appointment",
  ];
  const selected = selectToolNames(request, allowed);
  if (!hasOperationalIntent(request) || !isExplicitMutationRequest(request)) {
    throw new Error(
      "The clarification answer lost the original action intent.",
    );
  }
  for (
    const expected of [
      "search_clients",
      "get_services",
      "get_available_times",
      "create_appointment",
    ]
  ) {
    if (!selected.includes(expected)) {
      throw new Error(`Pending appointment flow omitted ${expected}.`);
    }
  }
});

denoTest.test("a clarification answer does not revive a completed request", () => {
  const request = activeClarificationRequest([
    { role: "user", content: "Agende Cliente Teste dia 18 de fevereiro às 11h." },
    { role: "assistant", content: "Agendamento proposto para confirmação." },
    { role: "user", content: "Esmaltação em gel." },
  ]);
  if (request !== "Esmaltação em gel.") {
    throw new Error("A completed request was incorrectly carried forward.");
  }
});

denoTest.test("an explicit correction to the day after tomorrow survives a client-count follow-up", () => {
  const messages = [
    { role: "user", content: "Vou corrigir a data: quis dizer depois de amanhã." },
    { role: "assistant", content: "Entendi a correção." },
    { role: "user", content: "Quantas clientes vêm?" },
  ];
  const now = new Date("2026-12-10T12:00:00.000Z");
  const plan = contextualAppointmentCountAfterDateCorrection(messages, now);
  const expected = {
    name: "list_appointments",
    args: { response_focus: "client_count", period: "custom", date_from: "2026-12-12", date_to: "2026-12-12" },
  };
  if (JSON.stringify(plan) !== JSON.stringify(expected)) {
    throw new Error(`Explicit date correction was not preserved: ${JSON.stringify(plan)}`);
  }
  if (JSON.stringify(deterministicAdminReadPlan(messages, now)) !== JSON.stringify(expected)) {
    throw new Error("Corrected contextual count did not select the deterministic read route.");
  }
  const ambiguous = [
    { role: "user", content: "Vou corrigir a data: quis dizer depois de amanhã." },
    { role: "assistant", content: "Certo." },
    { role: "user", content: "Quantas clientes vêm?" },
  ];
  if (contextualAppointmentCountAfterDateCorrection(ambiguous, now) !== null) {
    throw new Error("A non-matching acknowledgement must not activate contextual date inference.");
  }
});

denoTest.test("contextual client count retains its cohort and selects the missing-future-booking filter", () => {
  const request = activeClarificationRequest([
    { role: "user", content: "Liste as clientes novas cadastradas em novembro." },
    { role: "assistant", content: "Ana e Bia." },
    { role: "user", content: "Entre elas, quantas estão sem agendamento?" },
  ]);
  if (
    !request.includes("cadastradas em novembro") ||
    !request.includes("response_focus=count") ||
    !request.includes("segment=without_future_appointments") ||
    !request.includes("preservando os filtros anteriores")
  ) {
    throw new Error("A consulta contextual perdeu o grupo ou os filtros anteriores.");
  }
  const allowed = ["query_clients", "count_clients", "list_appointments"];
  const selected = selectToolNames(request, allowed);
  if (!selected.includes("query_clients") || selected.includes("list_appointments")) {
    throw new Error("A consulta contextual não foi direcionada à consulta de clientes.");
  }
  const args = contextualClientCountArgs([
    { role: "user", content: "Liste as clientes novas cadastradas em novembro." },
    { role: "assistant", content: "Ana e Bia." },
    { role: "user", content: "Entre elas, quantas estão sem agendamento?" },
  ], new Date("2026-12-07T12:00:00-03:00"));
  if (JSON.stringify(args) !== JSON.stringify({
    response_focus: "count",
    segment: "without_future_appointments",
    registered_period: "custom",
    registered_from: "2026-11-01",
    registered_to: "2026-11-30",
  })) {
    throw new Error("A consulta contextual não resolveu os argumentos determinísticos do período e da coorte.");
  }
});

denoTest.test("contextual client cohort is not carried across a change of subject", () => {
  const request = activeClarificationRequest([
    { role: "user", content: "Liste as clientes novas cadastradas em novembro." },
    { role: "assistant", content: "Ana e Bia." },
    { role: "user", content: "Quais serviços estão ativos?" },
    { role: "assistant", content: "Esmaltação e manutenção." },
    { role: "user", content: "Entre elas, quantas estão sem agendamento?" },
  ]);
  if (request.includes("cadastradas em novembro")) {
    throw new Error("Uma mudança de assunto reutilizou um grupo antigo indevidamente.");
  }
  if (contextualClientCountArgs([
    { role: "user", content: "Liste as clientes novas cadastradas em novembro." },
    { role: "assistant", content: "Ana e Bia." },
    { role: "user", content: "Quais serviços estão ativos?" },
    { role: "assistant", content: "Esmaltação e manutenção." },
    { role: "user", content: "Entre elas, quantas estão sem agendamento?" },
  ], new Date("2026-12-07T12:00:00-03:00")) !== null) {
    throw new Error("Uma mudança de assunto produziu uma consulta determinística sobre o grupo anterior.");
  }
});

denoTest.test("client history questions retain appointment and nail history reads", () => {
  const allowed = [
    "search_clients",
    "get_client_details",
    "get_client_nail_history",
    "list_appointments",
    "get_services",
  ];
  const appointmentHistory = selectToolNames(
    "Consulte o histórico de atendimentos da cliente Cliente Teste.",
    allowed,
  );
  const nailHistory = selectToolNames(
    "Mostre as fotos do histórico de unhas da cliente Cliente Teste.",
    allowed,
  );
  const contextualHistory = selectToolNames(
    "Quais procedimentos a Cliente Teste já realizou?",
    allowed,
  );
  if (!hasOperationalIntent("Quais procedimentos a Cliente Teste já realizou?")) {
    throw new Error("Contextual client history was not marked operational.");
  }
  if (
    !appointmentHistory.includes("get_client_details") ||
    !appointmentHistory.includes("list_appointments")
  ) {
    throw new Error(
      "Appointment history reads were pruned from client history.",
    );
  }
  if (!nailHistory.includes("get_client_nail_history")) {
    throw new Error(
      "Nail history read was pruned from the client history intent.",
    );
  }
  for (
    const required of [
      "search_clients",
      "get_client_details",
      "list_appointments",
    ]
  ) {
    if (!contextualHistory.includes(required)) {
      throw new Error(`Contextual client history omitted ${required}.`);
    }
  }
});
