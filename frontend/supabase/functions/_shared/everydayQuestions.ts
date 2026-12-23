import { formatBusinessDate, inferBusinessPeriod } from "./timePeriod.ts";

// Perguntas curtas do dia a dia da administradora, resolvidas sem o modelo.
// Cada regra casa a frase INTEIRA: com qualquer detalhe a mais (nome, serviço,
// parte do dia, pedido de alteração) a frase segue para o fluxo normal.

const WEEKDAYS = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];

const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR")
    .replace(/[?!.,;]+/g, " ").replace(/\s+/g, " ").trim()
    .replace(/^(?:(?:oi|ola|bom dia|boa tarde|boa noite|por favor|mirian ai|e|entao|me (?:diz|diga|fala|fale|informe|mostra|mostre|passa)|mostra|mostre|ver|veja|quero (?:ver|saber)|voce pode me dizer|pode me dizer|sabe me dizer)(?: pra mim| para mim)? )+/, "")
    .replace(/ (?:por favor|ai|entao)$/, "");

type PeriodArgs = { period: string; date_from?: string; date_to?: string };

const day = (date: string): PeriodArgs => ({ period: "custom", date_from: date, date_to: date });

function shift(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function validDate(year: number, month: number, dayOfMonth: number) {
  const value = new Date(Date.UTC(year, month - 1, dayOfMonth, 12));
  return value.getUTCMonth() === month - 1 && value.getUTCDate() === dayOfMonth
    ? value.toISOString().slice(0, 10)
    : null;
}

/** Resolve somente expressões sem dúvida; o que for ambíguo devolve null. */
export function resolveSpokenPeriod(expression: string, now = new Date()): PeriodArgs | null {
  const text = normalize(expression);
  const today = formatBusinessDate(now);
  if (text === "depois de amanha") return day(shift(today, 2));
  const weekday = text.match(/^(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:[- ]feira)?$/);
  if (weekday) {
    const current = new Date(`${today}T12:00:00Z`).getUTCDay();
    const distance = (WEEKDAYS.indexOf(weekday[1]) - current + 7) % 7;
    // No próprio dia, "sexta" pode ser hoje ou a próxima: não adivinhar.
    return distance === 0 ? null : day(shift(today, distance));
  }
  const [year, month] = today.split("-").map(Number);
  const onlyDay = text.match(/^dia (\d{1,2})$/);
  if (onlyDay) {
    const date = validDate(year, month, Number(onlyDay[1]));
    return date && date >= today ? day(date) : null;
  }
  const dayMonth = text.match(/^(?:dia )?(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}))?$/);
  if (dayMonth) {
    if (dayMonth[3]) {
      const date = validDate(Number(dayMonth[3]), Number(dayMonth[2]), Number(dayMonth[1]));
      return date ? day(date) : null;
    }
    const thisYear = validDate(year, Number(dayMonth[2]), Number(dayMonth[1]));
    if (thisYear && thisYear >= today) return day(thisYear);
    const nextYear = validDate(year + 1, Number(dayMonth[2]), Number(dayMonth[1]));
    return nextYear && nextYear <= shift(today, 120) ? day(nextYear) : null;
  }
  if (/^(?:hoje|hj|amanha|ontem|(?:ess[ae]|est[ae]) (?:semana|mes)|(?:semana|mes) que vem|proxim[ao] (?:semana|mes)|(?:semana|mes) passad[ao])$/.test(text)) {
    const period = inferBusinessPeriod(text);
    return period ? { period } : null;
  }
  return null;
}

const DAY = "((?:depois de )?amanha|hoje|hj|ontem|(?:domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:[- ]feira)?|(?:dia )?\\d{1,2}\\/\\d{1,2}(?:\\/20\\d{2})?|dia \\d{1,2}|(?:ess[ae]|est[ae]) (?:semana|mes)|(?:semana|mes) que vem|proxim[ao] (?:semana|mes)|(?:semana|mes) passad[ao])";
const TO = "(?: (?:de|da|do|pra|para|na|no|em|a|nesta|nessa))?";
const whole = (pattern: string) => new RegExp(`^(?:${pattern})$`);

const LIST = [
  whole(`(?:como (?:ta|esta|ficou|e)|qual(?: e)?)?(?: ?(?:a )?(?:minha )?agenda)${TO} ${DAY}`),
  whole(`(?:quem|quais(?: sao)?(?: as)?(?: minhas)? clientes)(?: que)?(?: eu)? (?:vem|vai vir|vao vir|tenho|atendo|vou atender|ta marcada|esta marcada|estao marcadas|ta agendada|esta agendada|estao agendadas)${TO} ${DAY}`),
  whole(`(?:quais(?: sao)? )?(?:as |os )?(?:minhas |meus )?(?:clientes|atendimentos|agendamentos)${TO} ${DAY}`),
];
const COUNT = whole(`quant[ao]s? (?:clientes?|pessoas)(?: que)?(?: eu)? (?:tenho|temos|tem|atendo|vou atender|vem|vao vir|estao marcadas|estao agendadas)${TO} ${DAY}`);
const FIRST = whole(`(?:que horas (?:eu )?(?:comeco|inicio)|(?:quem e|qual(?: e)?) a (?:minha )?primeira(?: cliente)?)${TO} ${DAY}`);
const FORECAST = whole(`quanto (?:eu )?(?:vou|devo|irei) (?:receber|ganhar|faturar)${TO} ${DAY}`);
const EARNED = whole(`quanto (?:eu )?(?:faturei|ganhei|fiz)${TO} ${DAY}`);
const FREE = whole(`(?:(?:eu )?(?:tem|tenho|ha)|quais(?: sao)?(?: os)?)(?: algum)?(?: os)? horarios?(?: que)?(?: estao| esta| ta| tao)? (?:livres?|vagos?|disponive(?:l|is))(?: (?:eu )?tenho)?${TO} ${DAY}`);
const BLOCKED = whole(`quais(?: sao)?(?: os)? horarios(?: que)?(?: estao| tao)? bloqueados${TO} ${DAY}`);
const HAS_BLOCKED = whole(`(?:eu )?(?:tem|tenho|ha)(?: algum)? horarios? bloqueados?${TO} ${DAY}`);
const WAITLIST = whole("(?:(?:quem|quais clientes)(?: que)? (?:ta|esta|estao|tao)|(?:tem|ha) (?:alguem|alguma cliente))(?: aguardando)? (?:na|em) (?:lista de )?espera");
const TOTAL_CLIENTS = whole("quant[ao]s? clientes? (?:eu )?(?:tenho|temos)(?: no total| ao todo)?");

export function everydayAdminReadPlan(message: string, now = new Date()) {
  const text = normalize(message);
  const periodOf = (pattern: RegExp) => {
    const match = text.match(pattern);
    return match ? resolveSpokenPeriod(match[1], now) : null;
  };
  for (const pattern of LIST) {
    const period = periodOf(pattern);
    if (period) return { name: "list_appointments", args: { response_focus: "list", ...period } };
  }
  const count = periodOf(COUNT);
  if (count) return { name: "list_appointments", args: { response_focus: "client_count", ...count } };
  const first = periodOf(FIRST);
  if (first) return { name: "list_appointments", args: { response_focus: "first", ...first } };
  const forecast = periodOf(FORECAST);
  if (forecast) return { name: "get_finance_summary", args: { response_focus: "scheduled_forecast", ...forecast } };
  const earned = periodOf(EARNED);
  if (earned) return { name: "get_finance_summary", args: { response_focus: "completed_revenue", ...earned } };
  const free = periodOf(FREE);
  // "Quais horários" pede a lista; só "tem horário?" de semana ou mês recebe a resposta curta.
  if (free && (text.startsWith("quais") || ["today", "tomorrow", "custom"].includes(free.period))) return { name: "get_available_times", args: { response_focus: "times", ...free } };
  const blocked = periodOf(BLOCKED);
  if (blocked) return { name: "get_schedule", args: { response_focus: "blocks", ...blocked } };
  const hasBlocked = periodOf(HAS_BLOCKED);
  if (hasBlocked) return { name: "get_schedule", args: { response_focus: "has_blocks", ...hasBlocked } };
  if (WAITLIST.test(text)) return { name: "get_waitlist", args: { response_focus: "list", include_history: false } };
  if (TOTAL_CLIENTS.test(text)) return { name: "count_clients", args: { response_focus: "count" } };
  return null;
}

/** "E amanhã?" / "e na sexta?": repete a pergunta anterior trocando só o dia. */
export function everydayFollowupPlan(
  messages: Array<{ role: string; content: string }>,
  now = new Date(),
) {
  const users = messages.filter((message) => message.role === "user");
  const last = messages.at(-1);
  if (users.length < 2 || last?.role !== "user") return null;
  const match = normalize(last.content).match(new RegExp(`^(?:(?:de|da|do|pra|para|na|no|em) )?${DAY}$`));
  const period = match ? resolveSpokenPeriod(match[1], now) : null;
  const previous = period ? everydayAdminReadPlan(users[users.length - 2].content, now) : null;
  if (!period || !previous || !("period" in previous.args)) return null;
  const { period: _period, date_from: _from, date_to: _to, ...rest } = previous.args as { response_focus: string } & Partial<PeriodArgs>;
  return { name: previous.name, args: { ...rest, ...period } };
}
