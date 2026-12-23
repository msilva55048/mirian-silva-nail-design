import { type SupabaseClient } from "@supabase/supabase-js";
import { inferBusinessPeriod, inferNamedCalendarMonth } from "../_shared/timePeriod.ts";
import { deterministicAdminReadPlan, isExplicitMutationRequest } from "../_shared/toolSelection.ts";
import { answerConsult } from "../_shared/consultAnswer.ts";
import { asksNextAppointment } from "../_shared/nextAppointment.ts";
import { answerReferral } from "../_shared/referralAnswer.ts";
import { type AvailabilityDay } from "../_shared/availabilityRange.ts";
import { getAvailableTimes } from "./availability.ts";
import { type ChatMessage } from "./types.ts";

/** Consultas respondidas direto do banco, sem modelo. Null deixa o fluxo seguir. */
export async function answerAdminConsult(messages: ChatMessage[], client: SupabaseClient) {
  const referral = await answerReferral(messages, client);
  if (referral) return referral;
  return answerConsult(messages, {
    client,
    availability: async (from, to, serviceName) => {
      const result = await getAvailableTimes(client, {
        response_focus: "times", date_from: from, date_to: to, ...(serviceName ? { service_name: serviceName } : {}),
      }, "list_admin_available_starts") as { days?: AvailabilityDay[] };
      return result.days ?? [];
    },
  });
}

export function readOnlyAdminPlan(messages: ChatMessage[]) {
  const plan = deterministicAdminReadPlan(messages);
  if (plan) return plan;
  const last = [...messages].reverse().find((message) => message.role === "user");
  if (!last) return null;
  const normalized = last.content.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
  if (asksNextAppointment(last.content)) {
    return {name: "list_appointments", args: {response_focus: "upcoming", period: "upcoming"}};
  }
  if (/\bquantos?\s+(?:agendamentos?|atendimentos?)\b.{0,60}\bamanh\w*/.test(normalized)) {
    return {name: "list_appointments", args: {response_focus: "appointment_count", period: "tomorrow"}};
  }
  if (/\bservicos?\b/.test(normalized) && /\b(quais|meus|cadastrad\w*|registrad\w*|list\w*)\b/.test(normalized)) {
    return {name: "get_services", args: {response_focus: "list"}};
  }
  return null;
}

export function readOnlyQuestionClarification(messages: ChatMessage[]) {
  const last = [...messages].reverse().find((message) => message.role === "user");
  if (!last || isExplicitMutationRequest(last.content)) return null;
  const normalized = last.content.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
  const hasAvailabilityIntent = /\bhorari\w*\b/.test(normalized) && /\b(disponiv\w*|livr\w*)\b/.test(normalized);
  if (hasAvailabilityIntent) {
    const month = inferNamedCalendarMonth(last.content);
    const period = inferBusinessPeriod(last.content);
    if (month && period) return "Você mencionou um mês e uma semana/período. Qual dos dois devo consultar?";
    if (!month && !period) return "Qual período devo consultar: mês, semana ou intervalo de datas?";
  }
  if (/\b(?:proxim\w*|seguinte)\s+(?:agendament\w*|atendiment\w*)\b/.test(normalized)) {
    return "Qual é o nome da cliente? Para evitar confusão, informe o nome completo.";
  }
  const appointmentRead = /\b(agenda|agendament\w*|atendiment\w*)\b/.test(normalized) &&
    /\b(quant\w*|total|liste|listar|mostr\w*|consult\w*|ver)\b/.test(normalized);
  if (appointmentRead && !inferNamedCalendarMonth(last.content) && !inferBusinessPeriod(last.content) && !/\b\d{1,2}[/-]\d{1,2}(?:[/-]20\d{2})?\b/.test(last.content)) {
    return "Qual data ou período devo consultar?";
  }
  return null;
}
