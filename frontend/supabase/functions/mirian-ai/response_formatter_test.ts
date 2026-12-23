import { formatConciseVerifiedReadReply } from "../_shared/responseFormatter.ts";

const denoTest = (globalThis as typeof globalThis & {
  Deno: { test(name: string, test: () => void): void };
}).Deno;

denoTest.test("simple agenda, count and price answers contain only requested facts", () => {
  const next = formatConciseVerifiedReadReply("list_appointments", {
    response_focus: "upcoming",
  }, {
    focus: "upcoming",
    appointment: {
      client_name: "Cliente Teste",
      service_name: "Esmaltação em Gel com Blindagem",
      appointment_date: "2026-12-08",
      start_time: "10:00:00",
    },
  });
  if (
    next !==
      "Cliente Teste — Esmaltação em Gel com Blindagem — 08/12/2026 às 10:00"
  ) {
    throw new Error(`Unexpected next appointment format: ${next}`);
  }

  const count = formatConciseVerifiedReadReply("list_appointments", {
    response_focus: "appointment_count",
    period: "today",
  }, {
    focus: "appointment_count",
    count: 5,
    period: { from: "2026-12-06", to: "2026-12-06" },
  });
  if (count !== "Você tem 5 atendimentos hoje.") {
    throw new Error(`Unexpected count: ${count}`);
  }

  const confirmedCount = formatConciseVerifiedReadReply("list_appointments", {
    response_focus: "appointment_count",
    status: "confirmed",
  }, {focus:"appointment_count",count:3,period:null});
  if (confirmedCount !== "Você tem 3 agendamentos confirmados.") {
    throw new Error(`Unexpected confirmed count: ${confirmedCount}`);
  }

  const price = formatConciseVerifiedReadReply("get_services", {
    response_focus: "price",
  }, [{ name: "Manutenção", price_cents: 7000 }]);
  if (price !== "R$ 70,00.") throw new Error(`Unexpected price: ${price}`);

  const serviceStates = formatConciseVerifiedReadReply("get_services", {
    response_focus: "list",
    include_inactive: true,
  }, [
    {name:"Serviço ativo",is_active:true},
    {name:"Serviço inativo",is_active:false},
  ]);
  if (serviceStates !== "Serviços cadastrados: Serviço ativo — ativo, Serviço inativo — inativo.") {
    throw new Error(`Unexpected service statuses: ${serviceStates}`);
  }
});

denoTest.test("client data quality summaries expose aggregate counts only", () => {
  const reply = formatConciseVerifiedReadReply("get_client_data_quality", {}, {
    duplicate_groups: 0,
    incomplete_profiles: 1,
    scanned_profiles: 4,
    truncated: false,
  });
  if (reply !== "Cadastros: 0 grupos duplicados e 1 incompletos.") {
    throw new Error(`Unexpected client data quality summary: ${reply}`);
  }
  const truncated = formatConciseVerifiedReadReply("get_client_data_quality", {}, {
    duplicate_groups: 0, incomplete_profiles: 0, truncated: true,
  });
  if (truncated !== "A auditoria de cadastros excedeu o limite seguro; não consegui confirmar os totais.") {
    throw new Error("A truncated client-data scan must not report definitive totals.");
  }
});

denoTest.test("simple waitlist, availability and finance answers stay concise", () => {
  const waitlist = formatConciseVerifiedReadReply("get_waitlist", {
    response_focus: "count",
  }, { count: 6 });
  if (waitlist !== "6 clientes na lista de espera.") {
    throw new Error(`Unexpected waitlist count: ${waitlist}`);
  }
  const integrity=formatConciseVerifiedReadReply("get_waitlist",{response_focus:"integrity"},
    {focus:"integrity",active_count:2,expired_count:1,duplicate_groups:0});
  if(integrity!=="Lista de espera: 2 solicitações ativas, 1 expiradas e 0 duplicidades. A ordem ativa segue semana, data solicitada e criação."){
    throw new Error(`Unexpected waitlist integrity answer: ${integrity}`);
  }

  const availability = formatConciseVerifiedReadReply("get_available_times", {
    response_focus: "availability",
    period: "tomorrow",
  }, { date: "2026-12-07", any_available: false });
  if (availability !== "Não há horários disponíveis amanhã.") {
    throw new Error(`Unexpected availability: ${availability}`);
  }

  const revenue = formatConciseVerifiedReadReply("get_finance_summary", {
    response_focus: "completed_revenue",
  }, {
    completed: {
      count: 28,
      total_cents: 175900,
      paid_cents: 100000,
      unpaid_cents: 75900,
    },
    scheduled: { count: 2, total_cents: 12000 },
    period: { from: "2026-12-01", to: "2026-12-31" },
  });
  if (revenue !== "R$ 1.759,00 em atendimentos realizados.") {
    throw new Error(`Unexpected revenue: ${revenue}`);
  }

  const comparison = formatConciseVerifiedReadReply("get_finance_comparison", {}, {
    current: {
      period: { from: "2026-12-01", to: "2026-12-31" },
      count: 1,
      revenue_cents: 9000,
      average_ticket_cents: 9000,
      truncated: false,
    },
    previous: {
      period: { from: "2026-11-01", to: "2026-11-30" },
      count: 2,
      revenue_cents: 14000,
      average_ticket_cents: 7000,
      truncated: false,
    },
  });
  if (comparison !== "Faturamento de dezembro de 2026: R$ 90,00 em 1 atendimento concluído; ticket médio R$ 90,00. Mês anterior (novembro de 2026): R$ 140,00 em 2 atendimentos concluídos; ticket médio R$ 70,00.") {
    throw new Error(`Unexpected monthly finance comparison: ${comparison}`);
  }
});

denoTest.test("all-time unpaid receivables format only a verified total", () => {
  const answer = formatConciseVerifiedReadReply("get_finance_summary", {
    response_focus: "pending_all_time",
  }, {focus:"pending_all_time",pending_total_cents:12345,truncated:false});
  if (answer !== "R$ 123,45 pendentes.") throw new Error(`Unexpected unpaid total: ${answer}`);
  const truncated = formatConciseVerifiedReadReply("get_finance_summary", {
    response_focus: "pending_all_time",
  }, {focus:"pending_all_time",truncated:true});
  if (truncated !== "O total pendente excedeu o limite seguro e não consegui confirmá-lo.") {
    throw new Error(`Unexpected truncated financial answer: ${truncated}`);
  }
});

denoTest.test("client counts and lists stay limited to requested fields", () => {
  const total = formatConciseVerifiedReadReply("count_clients", {}, {
    count: 147,
  });
  if (total !== "147 clientes cadastradas.") {
    throw new Error(`Unexpected total client count: ${total}`);
  }

  const count = formatConciseVerifiedReadReply("query_clients", {
    response_focus: "count",
    segment: "all",
  }, { focus: "count", count: 147 });
  if (count !== "147 clientes cadastradas.") {
    throw new Error(`Unexpected client count: ${count}`);
  }

  const list = formatConciseVerifiedReadReply("query_clients", {
    response_focus: "list",
    segment: "all",
    fields: ["phone"],
  }, {
    clients: [
      {
        id: "internal-id",
        full_name: "Cliente Teste",
        phone: "TELEFONE_TESTE",
        email: "teste@example.invalid",
      },
    ],
    count: 1,
    has_more: false,
  });
  if (list !== "Cliente Teste — TELEFONE_TESTE") {
    throw new Error(`Unexpected client list: ${list}`);
  }

  const clarification = formatConciseVerifiedReadReply("query_clients", {
    response_focus: "count",
    segment: "inactive_period",
  }, {
    clarification_required:
      "Há quanto tempo sem atendimento devo considerar uma cliente inativa?",
  });
  if (
    clarification !==
      "Há quanto tempo sem atendimento devo considerar uma cliente inativa?"
  ) {
    throw new Error(
      "Ambiguous inactivity criteria should be clarified briefly.",
    );
  }
});

denoTest.test("monthly availability answers use the complete queried range concisely", () => {
  const count = formatConciseVerifiedReadReply("get_available_times", {
    response_focus: "count",
    period: "this_month",
  }, {
    from: "2026-12-06",
    to: "2026-12-31",
    total_count: 12,
    any_available: true,
  });
  if (count !== "Você tem 12 horários disponíveis neste mês.") {
    throw new Error(`Unexpected monthly availability count: ${count}`);
  }

  const namedMonth = formatConciseVerifiedReadReply("get_available_times", {
    response_focus: "count",
    period: "custom",
    date_from: "2026-12-01",
    date_to: "2026-12-31",
  }, {
    from: "2026-12-06",
    to: "2026-12-31",
    total_count: 59,
    any_available: true,
  });
  if (namedMonth !== "Você tem 59 horários disponíveis em dezembro.") {
    throw new Error(
      `Unexpected named-month availability answer: ${namedMonth}`,
    );
  }
  const days = formatConciseVerifiedReadReply("get_available_times", {
    response_focus: "days",
    period: "custom",
  }, {
    from: "2026-12-06",
    to: "2026-12-31",
    days: [{ date: "2026-12-07", count: 2 }, { date: "2026-12-09", count: 1 }],
  });
  if (days !== "07/12/2026 — 2 horários\n09/12/2026 — 1 horário") {
    throw new Error(`Unexpected availability day list: ${days}`);
  }

  const past = formatConciseVerifiedReadReply("get_available_times", {
    response_focus: "count",
  }, { historical_unavailable: true });
  if (
    past !==
      "A disponibilidade passada não pode ser consultada no calendário atual."
  ) {
    throw new Error(
      "Historical availability must not be presented as zero slots.",
    );
  }
});

denoTest.test("block queries answer counts and reasons without extra reporting", () => {
  const count = formatConciseVerifiedReadReply("get_schedule", {
    response_focus: "block_count",
  }, { count: 2 });
  if (count !== "2 bloqueios.") {
    throw new Error(`Unexpected block count: ${count}`);
  }

  const reason = formatConciseVerifiedReadReply("get_schedule", {
    response_focus: "reason",
  }, {
    reasons: [{ reason: "Compromisso pessoal" }, {
      reason: "Compromisso pessoal",
    }],
  });
  if (reason !== "Compromisso pessoal") {
    throw new Error(`Unexpected reason: ${reason}`);
  }

  const emptyReason = formatConciseVerifiedReadReply("get_schedule", {
    response_focus: "reason",
  }, { reasons: [] });
  if (emptyReason !== "Não há bloqueio registrado para esse horário.") {
    throw new Error(
      "Missing schedule records must not produce a fabricated blocking reason.",
    );
  }
});

denoTest.test("base schedule formatter labels each weekday and states availability caveat", () => {
  const reply = formatConciseVerifiedReadReply("get_schedule", {response_focus:"hours"}, {
    focus:"hours",base_hours:[
      {date:"2026-12-14",starts:["07:00","09:00"]},
      {date:"2026-12-20",starts:[]},
    ],exceptions:{unavailable_overrides:0,closures:0,business_holidays:0},
  });
  if (reply !== "Horários-base da próxima semana:\nsegunda-feira: 07:00, 09:00\ndomingo: fechado\nEstes são os horários-base; a disponibilidade depende da agenda e de exceções.") {
    throw new Error(`Unexpected base schedule reply: ${reply}`);
  }
});

denoTest.test("Web Push answers stay concise and distinguish acceptance from delivery", () => {
  const subscriptions = formatConciseVerifiedReadReply(
    "get_admin_push_status",
    { response_focus: "subscriptions" },
    { focus: "subscriptions", count: 1 },
  );
  if (subscriptions !== "1 dispositivo inscrito.") {
    throw new Error(`Unexpected subscription answer: ${subscriptions}`);
  }

  const pending = formatConciseVerifiedReadReply(
    "get_admin_push_status",
    { response_focus: "pending" },
    { focus: "pending", count: 2 },
  );
  if (pending !== "2 notificações Web Push pendentes.") {
    throw new Error(`Unexpected pending push answer: ${pending}`);
  }

  const reminders = formatConciseVerifiedReadReply(
    "get_admin_push_status",
    { response_focus: "reminders" },
    { focus: "reminders", status_counts: { processed: 2, pending: 1 } },
  );
  if (reminders !== "Lembretes: 1 pendentes, 2 processados.") {
    throw new Error(`Unexpected reminder status answer: ${reminders}`);
  }

  const noFailures = formatConciseVerifiedReadReply(
    "get_admin_push_status",
    { response_focus: "failures" },
    { focus: "failures", duplicate_dispatch_groups: 0, event_failures: [], dispatch_failures: [] },
  );
  if (noFailures !== "Nenhuma duplicação de dispatch ou falha de Web Push nesse período.") {
    throw new Error(`Unexpected failure answer: ${noFailures}`);
  }

  const opportunities = formatConciseVerifiedReadReply(
    "get_admin_push_status",
    {response_focus:"opportunities"},
    {focus:"opportunities",count:2},
  );
  if (opportunities !== "2 oportunidades de agendamento na fila.") {
    throw new Error(`Unexpected waitlist opportunity answer: ${opportunities}`);
  }

  const accepted = formatConciseVerifiedReadReply(
    "get_admin_push_status",
    { response_focus: "events" },
    {
      focus: "events",
      events: [{
        client_name: "Cliente teste",
        service_name: "Serviço teste",
        new_date: "2026-12-06",
        new_time: "10:00:00",
        status: "processed",
        dispatch_statuses: { sent: 1 },
        endpoint: "https://private.example.invalid/push-token",
      }],
    },
  );
  if (
    accepted !== "Cliente teste - Serviço teste 06/12/2026 10:00 — processado — push aceito pelo serviço" ||
    accepted.includes("private.example.invalid") ||
    accepted.toLowerCase().includes("entregue")
  ) {
    throw new Error(`Unexpected push event answer: ${accepted}`);
  }

  const reminder = formatConciseVerifiedReadReply(
    "get_admin_push_status",
    { response_focus: "reminders", client_query: "Cliente Teste" },
    {
      focus: "reminders",
      reminders: [{
        client_name: "Cliente Teste",
        service_name: "Esmaltação em gel",
        appointment_date: "2026-12-07",
        start_time: "09:00:00",
        status: "processed",
      }],
      endpoint: "https://private.example.invalid/push-token",
    },
  );
  if (
    reminder !== "Cliente Teste - Esmaltação em gel 07/12/2026 09:00 - lembrete processado" ||
    reminder.includes("private.example.invalid") ||
    reminder.toLowerCase().includes("entregue")
  ) {
    throw new Error(`Unexpected filtered reminder answer: ${reminder}`);
  }

  const reminderSummary = formatConciseVerifiedReadReply(
    "get_admin_push_status",
    { response_focus: "reminders" },
    { focus: "reminders", status_counts: { pending: 1, processed: 4 } },
  );
  if (reminderSummary !== "Lembretes: 1 pendentes, 4 processados.") {
    throw new Error(`Unexpected reminder summary: ${reminderSummary}`);
  }
});

denoTest.test("service list returns the names only", () => {
  const reply = formatConciseVerifiedReadReply("get_services", {
    response_focus: "list",
  }, [{ name: "Esmaltação" }, { name: "Blindagem" }]);
  if (reply !== "Serviços cadastrados: Esmaltação, Blindagem.") {
    throw new Error(`Unexpected service list: ${reply}`);
  }
});
