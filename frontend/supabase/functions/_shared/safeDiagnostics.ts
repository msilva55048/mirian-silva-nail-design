const SAFE_FAILURE_MESSAGES = new Map([
  ["Esse horário não está disponível no painel. Consulte os horários novamente.", "admin-slot-unavailable"],
  ["Data ou horário inválido.", "invalid-date-time"],
  ["Agendamento não encontrado.", "appointment-not-found"],
  ["Somente agendamentos ativos podem ser remarcados.", "appointment-not-active"],
  ["Informe nome completo e telefone válido para editar o agendamento.", "invalid-client-fields"],
  ["O agendamento mudou durante a operação; consulte novamente.", "appointment-changed-concurrently"],
]);

export function safeFailureDiagnostic(error: unknown) {
  const value = error && typeof error === "object"
    ? error as { name?: unknown; message?: unknown; code?: unknown; status?: unknown }
    : {};
  const diagnostic: Record<string, string | number> = {};
  if (typeof value.name === "string" && ["Error", "TypeError", "RangeError", "SyntaxError", "MirianAiExecutionLimitError"].includes(value.name)) {
    diagnostic.errorName = value.name;
  } else {
    diagnostic.errorName = "UnknownError";
  }
  if (typeof value.message === "string") {
    const category = SAFE_FAILURE_MESSAGES.get(value.message);
    if (category) diagnostic.failureCategory = category;
  }
  if (typeof value.code === "string" && /^[A-Z0-9]{5}$/.test(value.code)) {
    diagnostic.databaseCode = value.code;
  }
  if (typeof value.status === "number" && Number.isInteger(value.status) && value.status >= 400 && value.status <= 599) {
    diagnostic.dependencyStatus = value.status;
  }
  return diagnostic;
}
