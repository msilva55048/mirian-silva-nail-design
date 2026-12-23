export type AppointmentClarificationInput = {
  isAdmin: boolean;
  clientId?: unknown;
  clientName?: string;
  clientPhone?: string;
  serviceName?: string;
  date?: string;
  time?: string;
};

/** Returns the next required detail to ask for without creating a proposal. */
export function nextAppointmentClarification(
  input: AppointmentClarificationInput,
): string | null {
  const clientName = input.clientName?.trim() ?? "";
  const clientPhoneDigits = (input.clientPhone ?? "").replace(/\D/g, "");
  const serviceName = input.serviceName?.trim() ?? "";
  const date = input.date?.trim() ?? "";
  const time = input.time?.trim() ?? "";
  const hasClientId =
    typeof input.clientId === "string" && input.clientId.trim().length > 0;

  if (input.isAdmin && !hasClientId && !clientName) {
    return "Para qual cliente deseja agendar?";
  }
  if (
    input.isAdmin && !hasClientId && clientName &&
    clientPhoneDigits.length < 10
  ) {
    return `Qual o telefone completo de ${clientName}?`;
  }
  if (!serviceName) {
    return `Qual serviço deseja agendar para ${clientName || "a cliente"}?`;
  }
  if (!date) return "Para qual data deseja agendar?";
  if (!time) return "Qual horário deseja?";
  return null;
}
