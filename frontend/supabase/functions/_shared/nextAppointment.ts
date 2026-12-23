import type { SupabaseClient } from "@supabase/supabase-js";
import { type DateRange, formatBusinessDate } from "./timePeriod.ts";

const businessClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Sao_Paulo",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  fractionalSecondDigits: 3,
  hourCycle: "h23",
});

export function asksNextAppointment(message: string) {
  const text = message.normalize("NFD").replace(/\p{M}/gu, "")
    .toLocaleLowerCase("pt-BR").trim()
    .replace(/^(?:voce pode me dizer|me informe|quero saber|poderia me dizer|poderia me informar)\s+/, "")
    .replace(/\s+/g, " ");
  const everyday = text.replace(/^(?:e|oi|me (?:diz|diga|fala|fale))\s+/, "");
  if (/^(?:(?:quando|que horas?|qual(?: e)?(?: o)? horario)(?: que)?(?: e| vem| sera| vai ser)? (?:d?[ao] )?(?:minha |meu )?proxim[ao] (?:cliente|atendimento|agendamento)(?: vem| chega)?|quem(?: que)?(?: e| vem| vai vir| sera)?(?: a)? proxima|qual(?: e)? a proxima)[?!.]*$/.test(everyday)) {
    return true;
  }
  return /^(?:(?:qual|quem)(?: que)?(?: é| e| será| sera)?\s+)?(?:[ao] )?(?:minha |meu )?pr[oó]xim[ao] (?:cliente|atendimento|agendamento)(?:,? por favor)?[?!.]*$/
    .test(text);
}

export async function queryNextAppointment(
  client: SupabaseClient,
  filters: {
    period?: DateRange;
    clientQuery?: string;
    service?: string;
    status?: string;
  },
  now = new Date(),
) {
  const today = formatBusinessDate(now);
  const time = businessClock.format(now);
  const { period, clientQuery, service, status } = filters;
  if (period && period.to < today) return null;
  let query = client.from("appointments")
    .select("client_name,service_name,appointment_date,start_time")
    .in("status", ["pending", "confirmed"]);

  if (period) {
    query = query.gte("appointment_date", period.from)
      .lte("appointment_date", period.to);
  }
  if (clientQuery) {
    const safe = clientQuery.replace(/[,()%]/g, " ");
    query = query.or(
      `client_name.ilike.%${safe}%,client_phone.ilike.%${safe}%`,
    );
  }
  if (service) {
    query = query.ilike("service_name", `%${service.replace(/[%_]/g, " ")}%`);
  }
  if (status) query = query.eq("status", status);

  const { data, error } = await query.or(
    `appointment_date.gt.${today},and(appointment_date.eq.${today},start_time.gte.${time})`,
  ).order("appointment_date").order("start_time").order("id").limit(1);
  if (error) throw error;
  return data?.[0] ?? null;
}
