export type AvailabilityDay = {
  date: string;
  services: Array<{ service: string; available_times: string[] }>;
};

export function addCalendarDays(date: string, amount: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + amount, 12));
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
}

export function expandInclusiveDateRange(from: string, to: string, maxDays = 62): string[] {
  const isCalendarDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T12:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  if (!isCalendarDate(from) || !isCalendarDate(to) || from > to) {
    throw new Error("Informe um intervalo de datas válido.");
  }
  const days = (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000 + 1;
  if (days > maxDays) throw new Error(`O intervalo de disponibilidade não pode exceder ${maxDays} dias.`);
  return Array.from({ length: days }, (_, index) => addCalendarDays(from, index));
}

export function availabilityCountsByDay(days: AvailabilityDay[]) {
  return days.map((day) => ({
    date: day.date,
    times: [...new Set(day.services.flatMap((item) => item.available_times))].sort(),
  })).map((day) => ({ ...day, count: day.times.length }));
}

const GENERIC_SERVICE_WORDS = new Set([
  "a", "as", "ao", "aos", "com", "da", "das", "de", "do", "dos",
  "e", "em", "na", "nas", "no", "nos", "o", "os", "para", "por",
  "servico", "servicos", "horario", "horarios", "disponivel", "disponiveis",
  "vaga", "vagas", "livre", "livres", "dia", "dias", "mes", "esse",
  "esta", "tenho", "tem", "quero", "preciso", "amanha", "hoje",
]);

function normalizedTokens(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR").match(/[a-z0-9]+/g) ?? [];
}

/** Use words in the user's request to narrow services; ignore model-invented filters. */
export function filterServicesFromRequest<T extends { name: string }>(
  services: T[],
  request: string,
): T[] {
  const requestTokens = new Set(normalizedTokens(request));
  const matches = services.filter((service) => {
    const serviceTokens = new Set(
      normalizedTokens(service.name).filter((token) =>
        !GENERIC_SERVICE_WORDS.has(token)
      ),
    );
    for (const token of serviceTokens) if (requestTokens.has(token)) return true;
    return false;
  });
  return matches.length ? matches : services;
}

