const BUSINESS_TIME_ZONE = "America/Sao_Paulo";

export const BUSINESS_PERIODS = [
  "today",
  "tomorrow",
  "yesterday",
  "this_week",
  "last_week",
  "next_week",
  "this_month",
  "last_month",
  "next_month",
  "upcoming",
] as const;

export type BusinessPeriod = typeof BUSINESS_PERIODS[number];
export type DateRange = { from: string; to: string };

const CALENDAR_MONTHS = [
  "janeiro",
  "fevereiro",
  "marco",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
] as const;

function normalizeText(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

export function inferBusinessPeriod(message: string): BusinessPeriod | null {
  const value = normalizeText(message);
  // Não existe período pronto para "depois de amanhã"; nunca tratar como amanhã.
  if (/\bdepois de amanh\w*/.test(value)) return null;
  if (/\b(amanh\w*|dia seguinte)\b/.test(value)) return "tomorrow";
  if (/\b(ontem|dia anterior)\b/.test(value)) return "yesterday";
  if (/\b(hoje|hj|neste dia)\b/.test(value)) return "today";
  if (/\b(semana passada|semana anterior|semana retrasada)\b/.test(value)) return "last_week";
  if (/\b(semana que vem|proxim\w* semana|semana seguinte)\b/.test(value)) return "next_week";
  if (/\b(esta semana|essa semana|nesta semana|desta semana|dessa semana)\b/.test(value)) return "this_week";
  if (/\b(mes que vem|proxim\w* mes|mes seguinte)\b/.test(value)) return "next_month";
  if (/\b(mes passado|mes anterior|ultimo mes)\b/.test(value)) return "last_month";
  if (/\b(este mes|esse mes|neste mes|deste mes|desse mes|mes atual)\b/.test(value)) return "this_month";
  if (/\b(proxim\w*|seguinte)\b/.test(value)) return "upcoming";
  return null;
}

/** Resolve an explicitly named Portuguese calendar month in the business timezone. */
export function inferNamedCalendarMonth(
  message: string,
  now = new Date(),
): DateRange | null {
  const value = normalizeText(message);
  const monthIndex = CALENDAR_MONTHS.findIndex((month) =>
    new RegExp(`\\b${month}\\b`).test(value)
  );
  if (monthIndex < 0) return null;
  if (
    new RegExp(`\\b(?:dia\\s*)?\\d{1,2}\\s+(?:de\\s+)?${CALENDAR_MONTHS[monthIndex]}\\b`)
      .test(value)
  ) return null;
  const explicitYear = value.match(/\b(20\d{2})\b/);
  const currentYear = Number(businessToday(now).slice(0, 4));
  const year = explicitYear ? Number(explicitYear[1]) : currentYear;
  const from = `${year}-${String(monthIndex + 1).padStart(2, "0")}-01`;
  return { from, to: shiftDate(shiftMonth(from, 1), -1) };
}

export function hasNamedCalendarMonth(message: string) {
  return inferNamedCalendarMonth(message) !== null;
}

function businessToday(now: Date) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: BUSINESS_TIME_ZONE,
  }).format(now);
}

function shiftDate(value: string, days: number) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days, 12));
  return date.toISOString().slice(0, 10);
}

function startOfMonth(value: string) {
  return `${value.slice(0, 7)}-01`;
}

function shiftMonth(value: string, months: number) {
  const [year, month] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + months, 1, 12));
  return date.toISOString().slice(0, 10);
}

function normalizePeriod(value: unknown): BusinessPeriod | null {
  if (typeof value !== "string") return null;
  const normalized = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .trim().toLocaleLowerCase("pt-BR").replace(/[\s-]+/g, "_");
  const aliases: Record<string, BusinessPeriod> = {
    today: "today",
    hoje: "today",
    hj: "today",
    tomorrow: "tomorrow",
    amanha: "tomorrow",
    yesterday: "yesterday",
    ontem: "yesterday",
    this_week: "this_week",
    semana_atual: "this_week",
    esta_semana: "this_week",
    last_week: "last_week",
    semana_passada: "last_week",
    semana_anterior: "last_week",
    semana_retrasada: "last_week",
    next_week: "next_week",
    proxima_semana: "next_week",
    semana_que_vem: "next_week",
    this_month: "this_month",
    mes_atual: "this_month",
    este_mes: "this_month",
    last_month: "last_month",
    mes_passado: "last_month",
    mes_anterior: "last_month",
    ultimo_mes: "last_month",
    next_month: "next_month",
    proximo_mes: "next_month",
    mes_que_vem: "next_month",
    upcoming: "upcoming",
    proximos: "upcoming",
    proxima: "upcoming",
    proximo: "upcoming",
    seguinte: "upcoming",
  };
  return aliases[normalized] ?? null;
}

export function resolveBusinessPeriod(
  value: unknown,
  now = new Date(),
): DateRange | null {
  const period = normalizePeriod(value);
  if (!period) return null;
  const today = businessToday(now);
  if (period === "upcoming") {
    return { from: today, to: shiftDate(today, 365) };
  }
  if (period === "today") return { from: today, to: today };
  if (period === "tomorrow") {
    const date = shiftDate(today, 1);
    return { from: date, to: date };
  }
  if (period === "yesterday") {
    const date = shiftDate(today, -1);
    return { from: date, to: date };
  }
  if (period === "this_week" || period === "next_week" || period === "last_week") {
    const offset = period === "next_week" ? 7 : period === "last_week" ? -7 : 0;
    const dayOfWeek = new Date(`${today}T12:00:00Z`).getUTCDay();
    const mondayOffset = (dayOfWeek + 6) % 7;
    const from = shiftDate(today, offset - mondayOffset);
    return { from, to: shiftDate(from, 6) };
  }
  if (period === "this_month") {
    const from = startOfMonth(today);
    return { from, to: shiftDate(shiftMonth(from, 1), -1) };
  }
  if (period === "last_month") {
    const from = startOfMonth(shiftMonth(today, -1));
    return { from, to: shiftDate(startOfMonth(today), -1) };
  }
  const from = startOfMonth(shiftMonth(today, 1));
  return { from, to: shiftDate(shiftMonth(from, 1), -1) };
}

export function formatBusinessDate(now = new Date()) {
  return businessToday(now);
}
