import { inferNamedCalendarMonth } from "./timePeriod.ts";

type ToolArgs = Record<string, unknown>;

function formatDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function money(cents: unknown) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
    .format(Number(cents ?? 0) / 100).replace(/[\u00a0\u202f]/g, " ");
}

function monthLabel(period: unknown) {
  if (!period || typeof period !== "object") return null;
  const from = (period as Record<string, unknown>).from;
  if (typeof from !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(from)) return null;
  return new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(`${from}T12:00:00Z`));
}

export function formatNextAppointment(appointment: Record<string, unknown> | null) {
  if (!appointment) return "Não há próximas clientes.";
  const name = appointment.client_name;
  const service = appointment.service_name;
  const date = appointment.appointment_date;
  const time = appointment.start_time;
  if (
    typeof name !== "string" || !name.trim() ||
    typeof service !== "string" || !service.trim() ||
    typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    typeof time !== "string" || !/^\d{2}:\d{2}/.test(time)
  ) return "Não consegui confirmar os dados da próxima cliente.";
  return `${name} — ${service} — ${formatDate(date)} às ${time.slice(0, 5)}`;
}

function periodLabel(period: unknown) {
  const labels: Record<string, string> = {
    today: "hoje",
    tomorrow: "amanhã",
    yesterday: "ontem",
    this_week: "nesta semana",
    last_week: "na semana passada",
    next_week: "na próxima semana",
    this_month: "neste mês",
    last_month: "no mês passado",
    next_month: "no próximo mês",
    upcoming: "",
  };
  return typeof period === "string" ? labels[period] ?? "" : "";
}

function fullCalendarMonthRangeLabel(args: ToolArgs) {
  const from = typeof args.date_from === "string" ? args.date_from : "";
  const to = typeof args.date_to === "string" ? args.date_to : "";
  const match = /^(\d{4})-(\d{2})-01$/.exec(from);
  if (!match || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const lastDay = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  if (to !== lastDay) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(`${from}T12:00:00Z`));
}

export function formatConciseVerifiedReadReply(
  name: string,
  args: ToolArgs,
  value: unknown,
): string | null {
  const data = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
  const focus = args.response_focus;

  if (name === "get_finance_comparison" && data) {
    const current = data.current && typeof data.current === "object"
      ? data.current as Record<string, unknown>
      : null;
    const previous = data.previous && typeof data.previous === "object"
      ? data.previous as Record<string, unknown>
      : null;
    if (!current || !previous) return null;
    if (current.truncated === true || previous.truncated === true) {
      return "A comparação financeira excedeu o limite; não consegui confirmar os valores.";
    }
    const currentMonth = monthLabel(current.period);
    const previousMonth = monthLabel(previous.period);
    if (!currentMonth || !previousMonth) return null;
    const periodSummary = (period: Record<string, unknown>) => {
      const count = Number(period.count);
      if (!Number.isInteger(count) || count < 0) return null;
      const average = period.average_ticket_cents;
      return `${money(period.revenue_cents)} em ${count} ${count === 1 ? "atendimento concluído" : "atendimentos concluídos"}; ticket médio ${average === null ? "indisponível sem atendimentos concluídos" : money(average)}`;
    };
    const currentSummary = periodSummary(current);
    const previousSummary = periodSummary(previous);
    if (!currentSummary || !previousSummary) return null;
    return `Faturamento de ${currentMonth}: ${currentSummary}. Mês anterior (${previousMonth}): ${previousSummary}.`;
  }

  if (name === "count_clients" && data && Number.isFinite(Number(data.count))) {
    const count = Number(data.count);
    return `${count} cliente${count === 1 ? "" : "s"} cadastrada${count === 1 ? "" : "s"}.`;
  }

  if (name === "query_clients" && data) {
    if (typeof data.clarification_required === "string") {
      return data.clarification_required;
    }
    if (data.truncated === true) {
      return "A consulta ultrapassou o limite seguro; não consegui confirmar o resultado completo.";
    }
    const count = Number(data.count);
    const segmentLabels: Record<string, [string, string]> = {
      all: ["cliente cadastrada", "clientes cadastradas"],
      new: ["cliente nova", "clientes novas"],
      recurring: ["cliente recorrente", "clientes recorrentes"],
      never_attended: ["cliente sem atendimento", "clientes sem atendimento"],
      without_future_appointments: [
        "cliente sem agendamento futuro",
        "clientes sem agendamentos futuros",
      ],
      without_photo: ["cliente sem foto", "clientes sem foto"],
      without_anamnesis: ["cliente sem anamnese", "clientes sem anamnese"],
      inactive_period: [
        "cliente inativa no período",
        "clientes inativas no período",
      ],
      cancelled: ["cliente com cancelamento", "clientes com cancelamentos"],
    };
    if (focus === "count" && Number.isFinite(count)) {
      const registeredPeriod = periodLabel(args.registered_period);
      const labels = segmentLabels[String(args.segment)] ?? segmentLabels.all;
      const subject = labels[count === 1 ? 0 : 1];
      return `${count} ${subject}${
        registeredPeriod ? ` ${registeredPeriod}` : ""
      }.`;
    }
    if (Array.isArray(data.clients)) {
      const rows = data.clients as Array<Record<string, unknown>>;
      const requestedFields = new Set(
        Array.isArray(args.fields)
          ? args.fields.filter((item): item is string =>
            typeof item === "string"
          )
          : [],
      );
      if (!rows.length) return "Não encontrei clientes com esses filtros.";
      const lines = rows.map((row) => {
        const name = String(row.full_name ?? "Cliente sem nome");
        if (focus === "frequency") {
          const visits = Number(row.visit_count ?? 0);
          const lastDate = typeof row.last_attendance_date === "string"
            ? `; último atendimento ${formatDate(row.last_attendance_date)}`
            : "";
          return `${name} — ${visits} ${
            visits === 1 ? "atendimento" : "atendimentos"
          }${lastDate}`;
        }
        const fields = [
          requestedFields.has("phone") && typeof row.phone === "string"
            ? row.phone
            : null,
          requestedFields.has("email") && typeof row.email === "string"
            ? row.email
            : null,
          requestedFields.has("created_at") &&
            typeof row.created_at === "string"
            ? formatDate(row.created_at.slice(0, 10))
            : null,
          requestedFields.has("has_photo") && typeof row.has_photo === "boolean"
            ? (row.has_photo ? "com foto" : "sem foto")
            : null,
          requestedFields.has("has_anamnesis") &&
            typeof row.has_anamnesis === "boolean"
            ? (row.has_anamnesis ? "com anamnese" : "sem anamnese")
            : null,
          requestedFields.has("visit_count") &&
            typeof row.visit_count === "number"
            ? `${row.visit_count} atendimentos`
            : null,
          requestedFields.has("last_attendance_date") &&
            typeof row.last_attendance_date === "string"
            ? formatDate(row.last_attendance_date)
            : null,
          requestedFields.has("future_appointments") &&
            typeof row.future_appointments === "number"
            ? `${row.future_appointments} futuros`
            : null,
          requestedFields.has("cancellation_count") &&
            typeof row.cancellation_count === "number"
            ? `${row.cancellation_count} cancelamentos`
            : null,
        ].filter((item): item is string => Boolean(item));
        return fields.length ? `${name} — ${fields.join(" — ")}` : name;
      });
      const paging = data.has_more === true
        ? `Mostrando ${rows.length} de ${Number(data.total)} clientes.\n`
        : "";
      return `${paging}${lines.join("\n")}`;
    }
  }

  if (name === "get_client_data_quality" && data) {
    if (data.truncated === true) return "A auditoria de cadastros excedeu o limite seguro; não consegui confirmar os totais.";
    const duplicateGroups = Number(data.duplicate_groups);
    const incompleteProfiles = Number(data.incomplete_profiles);
    if (!Number.isInteger(duplicateGroups) || duplicateGroups < 0 || !Number.isInteger(incompleteProfiles) || incompleteProfiles < 0) return null;
    return `Cadastros: ${duplicateGroups} grupos duplicados e ${incompleteProfiles} incompletos.`;
  }

  if (name === "list_appointments" && data) {
    const appointment = data.appointment && typeof data.appointment === "object"
      ? data.appointment as Record<string, unknown>
      : null;
    if (focus === "upcoming") return formatNextAppointment(appointment);
    if (focus === "first" && appointment) return formatNextAppointment(appointment);
    if (focus === "first" || focus === "last") {
      if (!appointment) {
        return "Não há atendimentos nesse período.";
      }
      return `${
        String(appointment.client_name ?? "Cliente não identificada")
      }\nServiço: ${
        String(appointment.service_name ?? "Não informado")
      }\nHorário: ${String(appointment.start_time ?? "").slice(0, 5)}`;
    }
    if (focus === "appointment_count" || focus === "client_count") {
      if (data.truncated === true) {
        return "A consulta excedeu o limite; não consegui confirmar a quantidade.";
      }
      if (!Number.isFinite(Number(data.count))) return null;
      const count = Number(data.count);
      if (focus === "appointment_count" && args.status === "confirmed") {
        return `Você tem ${count} ${count === 1 ? "agendamento confirmado" : "agendamentos confirmados"}.`;
      }
      const subject = focus === "client_count" ? "cliente" : "atendimento";
      const plural = count === 1
        ? subject
        : focus === "client_count"
        ? "clientes"
        : "atendimentos";
      const period = periodLabel(args.period);
      return `Você tem ${count} ${plural}${period ? ` ${period}` : ""}.`;
    }
    if (focus === "list" && Array.isArray(data.appointments)) {
      const lines = data.appointments.map((raw) => {
        if (!raw || typeof raw !== "object") return "";
        const row = raw as Record<string, unknown>;
        return `${row.client_name ?? "Cliente"} — ${
          row.service_name ?? "Serviço não informado"
        }, ${formatDate(String(row.appointment_date ?? ""))} às ${
          String(row.start_time ?? "").slice(0, 5)
        }`;
      }).filter(Boolean);
      const summary = data.summary as Record<string, unknown> | undefined;
      const notice = summary?.truncated === true
        ? `\nMostrando só os ${lines.length} primeiros; peça um período menor para ver todos.`
        : "";
      return lines.length ? `${lines.join("\n")}${notice}` : "Não há atendimentos nesse período.";
    }
  }

  if (name === "get_finance_summary" && data) {
    if (focus === "pending_all_time") {
      if (data.truncated === true) return "O total pendente excedeu o limite seguro e não consegui confirmá-lo.";
      if (!Number.isFinite(Number(data.pending_total_cents))) return null;
      return `${money(data.pending_total_cents)} pendentes.`;
    }
    const completed = data.completed as Record<string, unknown> | undefined;
    const scheduled = data.scheduled as Record<string, unknown> | undefined;
    if (!completed || !scheduled) return null;
    if (data.truncated === true) {
      return "A consulta financeira excedeu o limite; não consegui confirmar o valor.";
    }
    switch (focus) {
      case "paid_completed":
        return `${money(completed.paid_cents)} recebidos.`;
      case "pending_completed":
        return `${money(completed.unpaid_cents)} pendentes.`;
      case "scheduled_forecast":
        return `${money(scheduled.total_cents)} previstos.`;
      case "report":
        return `${completed.count} atendimentos concluídos: ${
          money(completed.total_cents)
        }; recebidos ${money(completed.paid_cents)}; pendentes ${
          money(completed.unpaid_cents)
        }. Previsão agendada: ${money(scheduled.total_cents)}.`;
      default:
        return `${money(completed.total_cents)} em atendimentos realizados.`;
    }
  }

  if (name === "get_available_times" && data) {
    if (data.historical_unavailable === true) {
      return "A disponibilidade passada não pode ser consultada no calendário atual.";
    }
    if (data.service_not_found === true) return "Não encontrei esse serviço ativo.";
    if (data.no_active_services === true) {
      return "Não há serviços ativos para verificar a disponibilidade.";
    }
    const period = periodLabel(args.period);
    const requestedMonth = typeof args.__request_text === "string"
      ? inferNamedCalendarMonth(args.__request_text)
      : null;
    const monthLabel = requestedMonth
      ? new Intl.DateTimeFormat("pt-BR", {
        month: "long",
        timeZone: "America/Sao_Paulo",
      }).format(new Date(`${requestedMonth.from}T12:00:00Z`))
      : fullCalendarMonthRangeLabel(args);
    const from = typeof data.from === "string" ? formatDate(data.from) : "";
    const to = typeof data.to === "string" ? formatDate(data.to) : "";
    const range = monthLabel
      ? ` em ${monthLabel}`
      : period
      ? ` ${period}`
      : from && to
      ? from === to ? ` em ${from}` : ` de ${from} a ${to}`
      : "";
    if (focus === "availability") {
      return data.any_available === true
        ? `Sim, há horários disponíveis${range}.`
        : `Não há horários disponíveis${range}.`;
    }
    if (focus === "count" && Number.isFinite(Number(data.total_count))) {
      return `Você tem ${Number(data.total_count)} horários disponíveis${range}.`;
    }
    if (focus === "days" && Array.isArray(data.days)) {
      if (!data.days.length) return `Não há dias com horários disponíveis${range}.`;
      return data.days.map((raw) => {
        const day = raw as Record<string, unknown>;
        return `${formatDate(String(day.date ?? ""))} — ${Number(day.count ?? 0)} ${Number(day.count) === 1 ? "horário" : "horários"}`;
      }).join("\n");
    }
    if (focus === "times" && Array.isArray(data.days)) {
      if (!data.any_available) return `Não há horários disponíveis${range}.`;
      return data.days.map((raw) => {
        const day = raw as Record<string, unknown>;
        const serviceList = Array.isArray(day.services) ? day.services as Array<Record<string, unknown>> : [];
        const lines = serviceList.flatMap((service) => {
          const times = Array.isArray(service.available_times) ? service.available_times.map((time) => String(time).slice(0, 5)) : [];
          return times.length ? [`${String(service.service)}: ${times.join(", ")}`] : [];
        });
        // Quando todos os serviços têm os mesmos horários, uma linha por dia basta.
        const distinct = new Set(serviceList.map((service) => JSON.stringify(service.available_times ?? [])));
        if (lines.length > 1 && distinct.size === 1) {
          const shared = (serviceList[0].available_times as unknown[]).map((time) => String(time).slice(0, 5));
          return `${formatDate(String(day.date ?? ""))}: ${shared.join(", ")}`;
        }
        return lines.length ? `${formatDate(String(day.date ?? ""))}\n${lines.join("\n")}` : null;
      }).filter((line): line is string => Boolean(line)).join("\n") || `Não há horários disponíveis${range}.`;
    }
  }

  if (name === "get_schedule" && data) {
    if (typeof data.clarification_required === "string") return data.clarification_required;
    if (focus === "hours" && Array.isArray(data.base_hours)) {
      const rows = data.base_hours as Array<Record<string, unknown>>;
      const lines = rows.map((row) => {
        if (typeof row.date !== "string" || !Array.isArray(row.starts)) return null;
        const day = new Intl.DateTimeFormat("pt-BR", {weekday:"long", timeZone:"America/Sao_Paulo"})
          .format(new Date(`${row.date}T12:00:00Z`));
        const times = row.starts.filter((value): value is string => typeof value === "string" && /^\d{2}:\d{2}$/.test(value));
        return `${day}: ${times.length ? times.join(", ") : "fechado"}`;
      }).filter((line): line is string => Boolean(line));
      const exceptions = data.exceptions as Record<string, unknown> | undefined;
      if (!lines.length) return null;
      const note = exceptions && Object.values(exceptions).some((value) => Number(value) > 0)
        ? "Há exceções na agenda; estes são apenas os horários-base."
        : "Estes são os horários-base; a disponibilidade depende da agenda e de exceções.";
      return `Horários-base da próxima semana:\n${lines.join("\n")}\n${note}`;
    }
    if (focus === "block_count" && Number.isFinite(Number(data.count))) {
      const count = Number(data.count);
      return `${count} ${count === 1 ? "bloqueio" : "bloqueios"}.`;
    }
    if (focus === "has_blocks" && typeof data.any_blocked === "boolean") {
      return data.any_blocked ? "Sim, há horários bloqueados nesse período." : "Não há horários bloqueados nesse período.";
    }
    if (focus === "reason" && Array.isArray(data.reasons)) {
      const reasons = data.reasons as Array<Record<string, unknown>>;
      if (!reasons.length) return "Não há bloqueio registrado para esse horário.";
      return [...new Set(reasons.map((item) => String(item.reason ?? "Bloqueio sem motivo registrado")))].join("\n");
    }
    if (focus === "blocks") {
      const lines: string[] = [];
      for (const raw of Array.isArray(data.blocks) ? data.blocks : []) {
        const item = raw as Record<string, unknown>;
        lines.push(`${formatDate(String(item.block_date ?? ""))} ${String(item.start_time ?? "").slice(0, 5)}–${String(item.end_time ?? "").slice(0, 5)}${item.reason ? ` — ${String(item.reason)}` : ""}`);
      }
      for (const raw of Array.isArray(data.closures) ? data.closures : []) {
        const item = raw as Record<string, unknown>;
        lines.push(`${formatDate(String(item.start_date ?? ""))}–${formatDate(String(item.end_date ?? ""))}${item.reason ? ` — ${String(item.reason)}` : ""}`);
      }
      for (const raw of Array.isArray(data.overrides) ? data.overrides : []) {
        const item = raw as Record<string, unknown>;
        lines.push(`${formatDate(String(item.override_date ?? ""))} ${String(item.start_time ?? "").slice(0, 5)} — horário indisponível`);
      }
      for (const raw of Array.isArray(data.holidays) ? data.holidays : []) {
        const item = raw as Record<string, unknown>;
        lines.push(`${formatDate(String(item.holiday_date ?? ""))} — ${String(item.holiday_name ?? "Feriado")}`);
      }
      return lines.length ? lines.join("\n") : "Não há bloqueios nesse período.";
    }
  }

  if (name === "get_services" && Array.isArray(value)) {
    if (focus === "list") {
      const services = value.map((raw) => raw as Record<string, unknown>)
        .filter((item) => typeof item.name === "string");
      if (!services.length) return "Não há serviços cadastrados.";
      if (args.include_inactive === true) {
        return `Serviços cadastrados: ${services.map((item) =>
          `${String(item.name)} — ${item.is_active === true ? "ativo" : "inativo"}`
        ).join(", ")}.`;
      }
      return `Serviços cadastrados: ${services.map((item) => String(item.name)).join(", ")}.`;
    }
    if (!value.length) return "Não encontrei esse serviço.";
    if (
      value.length > 1 &&
      ["price", "duration", "details"].includes(String(focus))
    ) {
      const matches = value.map((item) =>
        (item as Record<string, unknown>).name
      )
        .filter((name): name is string => typeof name === "string");
      return `Encontrei mais de um serviço: ${matches.join(", ")}. Qual deles?`;
    }
    const service = value[0] as Record<string, unknown>;
    if (focus === "price") {
      return service.price_cents == null
        ? "Preço não cadastrado."
        : `${money(service.price_cents)}.`;
    }
    if (focus === "duration") {
      return `${String(service.duration_minutes)} minutos.`;
    }
    if (focus === "details") {
      return `${service.name}${
        service.duration_minutes ? ` — ${service.duration_minutes} min` : ""
      }${
        Number.isFinite(Number(service.price_cents))
          ? ` — ${money(service.price_cents)}`
          : ""
      }.`;
    }
  }

  if (name === "get_waitlist") {
    if (data?.focus === "integrity") {
      const active=Number(data.active_count), expired=Number(data.expired_count), duplicates=Number(data.duplicate_groups);
      if (![active,expired,duplicates].every(Number.isInteger) || active<0 || expired<0 || duplicates<0) return null;
      return `Lista de espera: ${active} solicitações ativas, ${expired} expiradas e ${duplicates} duplicidades. A ordem ativa segue semana, data solicitada e criação.`;
    }
    if (data && Number.isFinite(Number(data.count))) {
      const count = Number(data.count);
      return `${count} ${
        count === 1 ? "cliente" : "clientes"
      } na lista de espera.`;
    }
    if (Array.isArray(value)) {
      if (!value.length) return "A lista de espera está vazia.";
      return value.map((raw) => {
        const row = raw as Record<string, unknown>;
        const date = row.selected_date ?? row.requested_date ??
          row.preferred_date;
        const service = row.service_name ?? row.service_name_snapshot ??
          row.service;
        return `${row.client_name ?? row.full_name ?? "Cliente"}${
          service ? ` — ${service}` : ""
        }${date ? ` — ${formatDate(String(date))}` : ""}`;
      }).join("\n");
    }
  }

  if (name === "get_pending_messages") {
    if (data && Number.isFinite(Number(data.count))) {
      const count = Number(data.count);
      return `${count} ${
        count === 1 ? "mensagem pendente" : "mensagens pendentes"
      }.`;
    }
    if (Array.isArray(value)) {
      if (!value.length) return "Não há mensagens pendentes.";
      return value.map((raw) => {
        const row = raw as Record<string, unknown>;
        const appointment = row.appointment as
          | Record<string, unknown>
          | undefined;
        return `${appointment?.client_name ?? "Cliente"} — ${
          formatDate(String(appointment?.appointment_date ?? ""))
        } ${String(appointment?.start_time ?? "").slice(0, 5)}`;
      }).join("\n");
    }
  }

  if (name === "get_admin_push_status" && data) {
    if (data.truncated === true) {
      return "O período tem muitos registros; reduza o intervalo para confirmar o resultado.";
    }
    if (focus === "subscriptions" && Number.isFinite(Number(data.count))) {
      const count = Number(data.count);
      return count === 0
        ? "Nenhum dispositivo da administradora está inscrito no Web Push."
        : `${count} ${count === 1 ? "dispositivo inscrito" : "dispositivos inscritos"}.`;
    }
    if (focus === "opportunities" && Number.isFinite(Number(data.count))) {
      const count = Number(data.count);
      return `${count} ${count === 1 ? "oportunidade de agendamento na fila" : "oportunidades de agendamento na fila"}.`;
    }
    if (focus === "pending" && Number.isFinite(Number(data.count))) {
      const count = Number(data.count);
      return `${count} ${count === 1 ? "notificação Web Push pendente" : "notificações Web Push pendentes"}.`;
    }
    if (focus === "events" && Array.isArray(data.events)) {
      if (!data.events.length) return "Nenhum evento de Web Push nesse período.";
      return data.events.map((raw) => {
        const event = raw as Record<string, unknown>;
        const name = typeof event.client_name === "string" ? event.client_name : "Evento";
        const service = typeof event.service_name === "string" ? ` - ${event.service_name}` : "";
        const date = typeof event.new_date === "string" ? event.new_date : event.old_date;
        const time = typeof event.new_time === "string" ? event.new_time : event.old_time;
        const when = typeof date === "string" ? ` ${formatDate(date)}${typeof time === "string" ? ` ${time.slice(0, 5)}` : ""}` : "";
        const statuses = event.dispatch_statuses && typeof event.dispatch_statuses === "object"
          ? event.dispatch_statuses as Record<string, unknown>
          : {};
        const push = Number(statuses.sent ?? 0) > 0
          ? "push aceito pelo serviço"
          : Number(statuses.failed ?? 0) > 0
          ? "falha no push"
          : Number(statuses.invalid ?? 0) > 0
          ? "inscrição inválida"
          : "sem confirmação de envio";
        const status = ({
          pending: "pendente",
          processing: "em processamento",
          processed: "processado",
          processed_with_errors: "processado com erros",
          failed: "falhou",
        } as Record<string, string>)[String(event.status)] ?? "status desconhecido";
        return `${name}${service}${when} — ${status} — ${push}`;
      }).join("\n");
    }
    if (focus === "failures") {
      const eventFailures = Array.isArray(data.event_failures) ? data.event_failures.length : 0;
      const dispatchFailures = Array.isArray(data.dispatch_failures) ? data.dispatch_failures.length : 0;
      const total = eventFailures + dispatchFailures;
      const duplicates = Number(data.duplicate_dispatch_groups ?? 0);
      if (duplicates === 0 && total === 0) return "Nenhuma duplicação de dispatch ou falha de Web Push nesse período.";
      return `${duplicates} duplicações de dispatch e ${total} falhas de Web Push nesse período.`;
    }
    if (focus === "reminders") {
      if (Array.isArray(data.reminders)) {
        const reminders = data.reminders as Array<Record<string, unknown>>;
        if (!reminders.length) return "Não encontrei lembretes com esses filtros.";
        const statusLabels: Record<string, string> = {
          pending: "pendente",
          processing: "em processamento",
          processed: "processado",
          failed: "falhou",
        };
        return reminders.map((row) => {
          const client = String(row.client_name ?? "Cliente não identificada");
          const service = typeof row.service_name === "string" ? ` - ${row.service_name}` : "";
          const date = typeof row.appointment_date === "string" ? ` ${formatDate(row.appointment_date)}` : "";
          const time = typeof row.start_time === "string" ? ` ${row.start_time.slice(0, 5)}` : "";
          const status = statusLabels[String(row.status)] ?? "status desconhecido";
          return `${client}${service}${date}${time} - lembrete ${status}`;
        }).join("\n");
      }
      const statuses = data.status_counts && typeof data.status_counts === "object"
        ? data.status_counts as Record<string, unknown>
        : {};
      const labels: Record<string, string> = {
        pending: "pendentes",
        processing: "em processamento",
        processed: "processados",
        failed: "com falha",
      };
      const statusOrder = ["pending", "processing", "processed", "failed"];
      const counts = [...new Set([...statusOrder, ...Object.keys(statuses)])]
        .filter((status) => Number.isFinite(Number(statuses[status])) && Number(statuses[status]) > 0)
        .map((status) => `${Number(statuses[status])} ${labels[status] ?? status}`);
      return counts.length ? `Lembretes: ${counts.join(", ")}.` : "Não há lembretes nesse período.";
    }
    if (focus === "summary") {
      const eventCount = Number(data.event_count ?? 0);
      const dispatchCounts = data.dispatch_status_counts && typeof data.dispatch_status_counts === "object"
        ? data.dispatch_status_counts as Record<string, unknown>
        : {};
      const sent = Number(dispatchCounts.sent ?? 0);
      const failed = Number(dispatchCounts.failed ?? 0) + Number(dispatchCounts.invalid ?? 0);
      return `${eventCount} eventos; ${sent} envios aceitos pelo serviço; ${failed} falhas.`;
    }
  }

  if (
    name === "get_client_nail_history" && Array.isArray(value) &&
    focus === "latest"
  ) {
    return value.length
      ? "Última foto do histórico."
      : "Não há fotos no histórico.";
  }
  return null;
}
