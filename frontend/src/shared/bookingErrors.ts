export const unavailableBookingMessage = "Este horário não está mais disponível. Escolha outro horário.";

export function isUnavailableBookingError(error: unknown) {
    if (typeof error !== "object" || !error) return false;
    const {code, message} = error as {code?: unknown; message?: unknown};
    if (code === "23P01") return true;
    if (typeof message !== "string") return false;
    const normalized = message.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return /horario.*(indisponivel|invalido|ocupado|bloqueado|reservado|limite|ultrapassar|nao permitido|fora da agenda)/.test(normalized)
        || /servico nao permitido as 13:00/.test(normalized);
}
