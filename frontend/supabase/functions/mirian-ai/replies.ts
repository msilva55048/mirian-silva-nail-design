import { formatConciseVerifiedReadReply } from "../_shared/responseFormatter.ts";
import { type ToolArgs } from "./types.ts";

export function actionCompletionMessage(name: string, rawResult: unknown) {
  const result = rawResult && typeof rawResult === "object"
    ? rawResult as Record<string, unknown>
    : {};
  const messages: Record<string, string> = {
    create_appointment: "Agendamento criado com sucesso.",
    update_appointment: "Agendamento atualizado com sucesso.",
    cancel_appointment: "Agendamento cancelado com sucesso.",
    delete_appointment: "Agendamento excluído com sucesso.",
    set_appointment_paid: result.is_paid
      ? "Pagamento marcado como recebido."
      : "Pagamento marcado como pendente.",
    restore_appointment_as_completed: "Agendamento restaurado como concluído.",
    swap_appointments: "Horários trocados com sucesso.",
    create_waitlist_request: "Solicitação adicionada à lista de espera.",
    cancel_waitlist_request: "Solicitação removida da lista de espera.",
    create_schedule_block: "Horário bloqueado com sucesso.",
    remove_schedule_block: "Bloqueio removido com sucesso.",
    set_schedule_time_override: "Exceção de horário salva.",
    create_service: "Serviço cadastrado com sucesso.",
    update_service: "Serviço atualizado com sucesso.",
    delete_service: "Serviço removido com sucesso.",
    update_client_profile: "Cadastro atualizado com sucesso.",
    update_client_anamnesis: "Anamnese da cliente atualizada.",
    update_my_profile: "Seu perfil foi atualizado.",
    hide_client_from_admin_list: "Cliente ocultada.",
    mark_confirmation_sent: "Confirmação marcada como enviada.",
    mark_my_notifications_read: "Notificação marcada como lida.",
    remove_client_profile_photo: "Foto de perfil removida.",
    remove_my_profile_photo: "Sua foto de perfil foi removida.",
    delete_nail_record: "Registro do histórico excluído.",
    create_nail_record: "Histórico atualizado.",
    set_client_profile_photo: "Foto de perfil atualizada.",
    set_my_profile_photo: "Sua foto de perfil foi atualizada.",
    reset_client_password: "Senha redefinida com sucesso.",
  };
  const base = messages[name] ?? "A operação foi concluída com sucesso.";
  return result.warning ? `${base} ${String(result.warning)}` : base;
}

export function formatISODate(value: string) {
  if (value.length !== 10 || value[4] !== "-" || value[7] !== "-") {
    return value;
  }
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

export function formatVerifiedReadReply(name: string, args: ToolArgs, value: unknown): string | null {
  const concise = formatConciseVerifiedReadReply(name, args, value);
  if (concise !== null) return concise;
  const data = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
  if (name === "list_appointments" && data) {
    const focus = String(args.response_focus ?? "summary");
    const period = data.period && typeof data.period === "object"
      ? data.period as Record<string, unknown>
      : null;
    const appointment = data.appointment && typeof data.appointment === "object"
      ? data.appointment as Record<string, unknown>
      : null;
    if (focus === "upcoming" || focus === "first" || focus === "last") {
      if (!appointment) return "Não há atendimentos futuros.";
      return `${String(appointment.client_name ?? "Cliente não identificada")}\nServiço: ${String(appointment.service_name ?? "Não informado")}\nHorário: ${String(appointment.start_time ?? "").slice(0, 5)}`;
    }
    if (focus === "appointment_count" || focus === "client_count") {
      if (data.truncated === true) return "A consulta excedeu o limite de registros; não consegui confirmar a quantidade.";
      if (!Number.isFinite(Number(data.count))) return null;
      const count = Number(data.count);
      const periodLabel = period && period.from === period.to
        ? ` ${formatISODate(String(period.from))}`
        : "";
      return focus === "client_count"
        ? `${count} ${count === 1 ? "cliente" : "clientes"}${periodLabel}.`
        : `${count} ${count === 1 ? "atendimento" : "atendimentos"}${periodLabel}.`;
    }
    if (focus === "list" && Array.isArray(data.appointments)) {
      return data.appointments.map((row) => {
        if (!row || typeof row !== "object") return "";
        const item = row as Record<string, unknown>;
        return `${item.client_name ?? "Cliente"} — ${item.service_name ?? "Serviço não informado"}, ${formatISODate(String(item.appointment_date ?? ""))} às ${String(item.start_time ?? "").slice(0, 5)}`;
      }).filter(Boolean).join("\n") || "Não há atendimentos nesse período.";
    }
    return null;
  }
  if (name === "get_finance_summary" && data) {
    if (args.response_focus === "pending_all_time") {
      if (data.truncated === true || !Number.isFinite(Number(data.pending_total_cents))) {
        return "O total pendente excedeu o limite seguro e não consegui confirmá-lo.";
      }
      return `${new Intl.NumberFormat("pt-BR", {style:"currency",currency:"BRL"}).format(Number(data.pending_total_cents)/100)} pendentes.`;
    }
    const completed = data.completed && typeof data.completed === "object"
      ? data.completed as Record<string, unknown>
      : null;
    const scheduled = data.scheduled && typeof data.scheduled === "object"
      ? data.scheduled as Record<string, unknown>
      : null;
    const period = data.period && typeof data.period === "object"
      ? data.period as Record<string, unknown>
      : null;
    if (!completed || !scheduled || !period) return null;
    if (data.truncated === true) return "A consulta financeira excedeu o limite; não consegui confirmar o valor.";
    const money = (cents: unknown) =>
      new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
        .format(Number(cents ?? 0) / 100);
    switch (args.response_focus) {
      case "paid_completed": return `${money(completed.paid_cents)} recebidos.`;
      case "pending_completed": return `${money(completed.unpaid_cents)} pendentes.`;
      case "scheduled_forecast": return `${money(scheduled.total_cents)} previstos.`;
      case "report": return `${completed.count} atendimentos concluídos: ${money(completed.total_cents)}; recebidos ${money(completed.paid_cents)}; pendentes ${money(completed.unpaid_cents)}. Previsão agendada: ${money(scheduled.total_cents)}.`;
      default: return `${money(completed.total_cents)} em atendimentos realizados.`;
    }
  }
  if (name === "get_available_times" && data) {
    const date = String(data.date ?? "");
    if (args.response_focus === "availability") {
      return data.any_available === true
        ? `Sim, há horários disponíveis${date ? ` em ${formatISODate(date)}` : ""}.`
        : `Não há horários disponíveis${date ? ` em ${formatISODate(date)}` : ""}.`;
    }
    const services = Array.isArray(data.services) ? data.services : [];
    if (!date) return null;
    const available = services.flatMap((raw) => {
      if (!raw || typeof raw !== "object") return [];
      const service = raw as Record<string, unknown>;
      const times = Array.isArray(service.available_times)
        ? service.available_times.map((time) => String(time).slice(0, 5))
        : [];
      return [`${String(service.service ?? "Serviço")}: ${times.length ? times.join(", ") : "sem horários livres"}`];
    });
    return data.any_available === true
      ? `Horários disponíveis em ${formatISODate(date)}: ${available.join("; ")}.`
      : `Consultei os horários de ${formatISODate(date)}: não há horário livre nos serviços ativos retornados.`;
  }
  if (name === "get_waitlist" && data && Number.isFinite(Number(data.count))) {
    const count = Number(data.count);
    return `${count} ${count === 1 ? "cliente" : "clientes"} na lista de espera.`;
  }
  if (name === "get_waitlist" && Array.isArray(value)) {
    if (!value.length) return "A lista de espera está vazia.";
    const items = value.map((raw) => {
      if (!raw || typeof raw !== "object") return null;
      const item = raw as Record<string, unknown>;
      const client = String(item.client_name ?? item.full_name ?? "Cliente sem nome no registro");
      const service = String(item.service_name ?? item.service_name_snapshot ?? item.service ?? "serviço não informado");
      const date = String(item.selected_date ?? item.requested_date ?? item.preferred_date ?? "");
      return `${client} — ${service}${date ? ` — ${formatISODate(date)}` : ""}`;
    }).filter((item): item is string => Boolean(item));
    return items.join("\n");
  }
  if (name === "get_services" && Array.isArray(value)) {
    if (!value.length) return "Não encontrei esse serviço.";
    const service = value[0] as Record<string, unknown>;
    if (args.response_focus === "price" && Number.isFinite(Number(service.price_cents))) {
      return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(service.price_cents) / 100) + ".";
    }
    if (args.response_focus === "duration" && Number.isFinite(Number(service.duration_minutes))) {
      return `${service.duration_minutes} minutos.`;
    }
    if (args.response_focus === "details") {
      return `${service.name}${service.duration_minutes ? ` — ${service.duration_minutes} min` : ""}${Number.isFinite(Number(service.price_cents)) ? ` — ${new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(service.price_cents) / 100)}` : ""}.`;
    }
  }
  if (name === "get_pending_messages" && data && Number.isFinite(Number(data.count))) {
    const count = Number(data.count);
    return `${count} ${count === 1 ? "mensagem pendente" : "mensagens pendentes"}.`;
  }
  if (name === "get_admin_push_status" && args.response_focus === "pending" && data && Number.isFinite(Number(data.count))) {
    const count = Number(data.count);
    return `${count} ${count === 1 ? "notificação Web Push pendente" : "notificações Web Push pendentes"}.`;
  }
  if (name === "get_pending_messages" && Array.isArray(value)) {
    if (!value.length) return "Não há mensagens pendentes.";
    return value.map((raw) => {
      const item = raw as Record<string, unknown>;
      const appt = item.appointment as Record<string, unknown> | undefined;
      return `${appt?.client_name ?? "Cliente"} — ${String(appt?.appointment_date ?? "")} ${String(appt?.start_time ?? "").slice(0, 5)}`;
    }).join("\n");
  }
  return null;
}
