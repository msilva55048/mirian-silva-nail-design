import { buildWhatsAppMessage as buildSiteWhatsAppMessage } from "../_shared/whatsapp.ts";

export type MessageAppointment = {
  status: string;
  appointment_date: string;
  start_time: string;
  confirmation_sent_at: string | null;
  client_name?: string | null;
  service_name?: string | null;
};

export function dueMessageTypes(appointment: MessageAppointment, now = new Date()) {
  if (!["pending", "confirmed"].includes(appointment.status)) {
    return [] as string[];
  }
  const at = new Date(
    `${appointment.appointment_date}T${
      String(appointment.start_time).slice(0, 8)
    }-03:00`,
  );
  if (Number.isNaN(at.getTime())) return [] as string[];
  // Mesma regra do painel: a partir das 6h do dia anterior até a hora do atendimento.
  const availableFrom = new Date(`${appointment.appointment_date}T06:00:00-03:00`).getTime() -
    24 * 60 * 60 * 1000;
  if (
    !appointment.confirmation_sent_at && now.getTime() >= availableFrom &&
    now.getTime() < at.getTime()
  ) return ["attendance-confirmation"];
  return [];
}

export function buildWhatsAppMessage(
  appointment: MessageAppointment,
  messageType: string,
) {
  if (
    messageType !== "attendance-confirmation" &&
    messageType !== "two-hour-reminder"
  ) throw new Error("Tipo de mensagem inválido.");
  return buildSiteWhatsAppMessage({
    client_name: String(appointment.client_name ?? ""),
    service_name: String(appointment.service_name ?? ""),
    appointment_date: String(appointment.appointment_date ?? ""),
    start_time: String(appointment.start_time ?? ""),
  }, messageType);
}
