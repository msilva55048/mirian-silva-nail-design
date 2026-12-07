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

  const price = formatConciseVerifiedReadReply("get_services", {
    response_focus: "price",
  }, [{ name: "Manutenção", price_cents: 7000 }]);
  if (price !== "R$ 70,00.") throw new Error(`Unexpected price: ${price}`);
});

denoTest.test("simple waitlist, availability and finance answers stay concise", () => {
  const waitlist = formatConciseVerifiedReadReply("get_waitlist", {
    response_focus: "count",
  }, { count: 6 });
  if (waitlist !== "6 clientes na lista de espera.") {
    throw new Error(`Unexpected waitlist count: ${waitlist}`);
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
    __request_text: "Quantos horários tenho disponíveis em dezembro?",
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

denoTest.test("Web Push answers stay concise and distinguish acceptance from delivery", () => {
  const subscriptions = formatConciseVerifiedReadReply(
    "get_admin_push_status",
    { response_focus: "subscriptions" },
    { focus: "subscriptions", count: 1 },
  );
  if (subscriptions !== "1 dispositivo inscrito.") {
    throw new Error(`Unexpected subscription answer: ${subscriptions}`);
  }

  const noFailures = formatConciseVerifiedReadReply(
    "get_admin_push_status",
    { response_focus: "failures" },
    { focus: "failures", event_failures: [], dispatch_failures: [] },
  );
  if (noFailures !== "Nenhuma falha de Web Push nesse período.") {
    throw new Error(`Unexpected failure answer: ${noFailures}`);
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
