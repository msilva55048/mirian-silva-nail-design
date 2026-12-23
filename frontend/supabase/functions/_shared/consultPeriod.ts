// Entende datas e períodos falados em português, no fuso de São Paulo.

export type Period = { from: string; to: string; label: string };
export type PeriodMatch = { period: Period; rest: string };

export const normalizeQuestion = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR")
    .replace(/(\d)\s*[hH]\b/g, "$1h")
    // O microfone costuma escrever "1ª semana".
    .replace(/\b1[ªa°º]\s+(?=semana|quinzena)/g, "primeira ").replace(/\b2[ªa°º]\s+(?=semana|quinzena)/g, "segunda ")
    .replace(/\b3[ªa°º]\s+(?=semana|quinzena)/g, "terceira ").replace(/\b4[ªa°º]\s+(?=semana|quinzena)/g, "quarta ")
    .replace(/[?!.,;:"'()]+/g, " ").replace(/\s+/g, " ").trim();

export const todayInBrazil = (now: Date) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(now);

const atNoon = (date: string) => new Date(`${date}T12:00:00Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);

export function addDays(date: string, days: number) {
  const value = atNoon(date);
  value.setUTCDate(value.getUTCDate() + days);
  return iso(value);
}

const utc = (year: number, month: number, day: number) => iso(new Date(Date.UTC(year, month - 1, day, 12)));
const monthRange = (year: number, month: number) => ({ from: utc(year, month, 1), to: utc(year, month + 1, 0) });
const mondayOf = (date: string) => addDays(date, -((atNoon(date).getUTCDay() + 6) % 7));

export const shortDate = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
export const fullDate = (date: string) => `${shortDate(date)}/${date.slice(0, 4)}`;
const WEEKDAY_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
export const weekdayDate = (date: string) => `${WEEKDAY_SHORT[atNoon(date).getUTCDay()]} ${shortDate(date)}`;

const MONTHS = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const MONTH_NAMES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const WEEKDAYS = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
const NUMBER_WORDS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  quinze: 15, vinte: 20, trinta: 30, quarenta: 40, sessenta: 60, noventa: 90,
};
const AMOUNT = `(\\d{1,3}|${Object.keys(NUMBER_WORDS).join("|")})`;
const amountOf = (value: string) => NUMBER_WORDS[value] ?? Number(value);
const MONTH = `(${MONTHS.join("|")})`;
const YEAR = "(?: (?:de |do ano de )?(20\\d{2}))?";
// Preposição que antecede a data ("na sexta", "para o dia 5"), consumida junto com ela.
const LEAD = "(?:(?:\\b(?:de|da|do|pra|para|pro|na|no|em|a|ao|ate|nesta|nessa|neste|nesse|nestes|nesses|durante|desde)\\b )(?:(?:o|a) )?)?";

type Rule = [string, (match: RegExpMatchArray, today: string) => Period | null];

function single(date: string, label: string): Period {
  return { from: date, to: date, label };
}

function dayOfMonth(today: string, day: number, month: number | null, year: number | null, past: boolean): Period | null {
  const currentYear = Number(today.slice(0, 4));
  const currentMonth = Number(today.slice(5, 7));
  const wantedMonth = month ?? currentMonth;
  let wantedYear = year ?? currentYear;
  const valid = (y: number, m: number) => new Date(Date.UTC(y, m - 1, day, 12)).getUTCDate() === day;
  if (day < 1 || day > 31 || wantedMonth < 1 || wantedMonth > 12) return null;
  if (year === null && month !== null) {
    // Sem ano, escolhe a ocorrência mais próxima no sentido da pergunta.
    const candidate = utc(currentYear, wantedMonth, day);
    if (past && candidate > today) wantedYear = currentYear - 1;
    if (!past && candidate < addDays(today, -60)) wantedYear = currentYear + 1;
  }
  if (!valid(wantedYear, wantedMonth)) return null;
  const date = utc(wantedYear, wantedMonth, day);
  return single(date, `em ${fullDate(date)}`);
}

function rules(past: boolean): Rule[] {
  const span = (from: string, to: string, label: string): Period => ({ from, to, label });
  const week = (today: string, offset: number, label: string) => {
    const from = addDays(mondayOf(today), offset * 7);
    return span(from, addDays(from, 6), label);
  };
  const month = (today: string, offset: number, label: string) => {
    const range = monthRange(Number(today.slice(0, 4)), Number(today.slice(5, 7)) + offset);
    return span(range.from, range.to, label);
  };
  const year = (value: number, label: string) => span(`${value}-01-01`, `${value}-12-31`, label);
  // "Primeira semana de janeiro do ano que vem", "segunda quinzena de novembro", "fim do mês".
  const partOfMonth: Rule = [
    `(?:(primeira|segunda|terceira|quarta|ultima) (semana|quinzena)|(comeco|inicio|meio|meados|fim|final)) (?:de|do|da|em|no|na)(?: mes de)? (?:${MONTH}|(mes que vem|proximo mes)|(mes passado)|((?:esse |este )?mes))(?: (?:(?:de |do ano de )?(20\\d{2})|(?:do|de) (ano que vem|proximo ano|ano passado|(?:desse|deste) ano)))?`,
    (m, t) => {
      const [, order, unit, edge, name, nextMonth, lastMonth, , yearNumber, yearWords] = m;
      const current = { year: Number(t.slice(0, 4)), month: Number(t.slice(5, 7)) };
      let year = yearNumber ? Number(yearNumber)
        : yearWords ? current.year + (/que vem|proximo/.test(yearWords) ? 1 : /passado/.test(yearWords) ? -1 : 0) : null;
      let number = current.month + (nextMonth ? 1 : lastMonth ? -1 : 0);
      if (name) {
        number = MONTHS.indexOf(name) + 1;
        if (year === null && past && number > current.month) year = current.year - 1;
        if (year === null && !past && current.month - number > 6) year = current.year + 1;
      }
      const range = monthRange(year ?? current.year, number);
      const last = Number(range.to.slice(8, 10));
      const position = { primeira: 0, segunda: 1, terceira: 2, quarta: 3 }[order as "primeira"] ?? -1;
      let days: [number, number];
      if (unit === "quinzena") days = position === 0 ? [1, 15] : [16, last];
      else if (unit === "semana") days = position < 0 ? [last - 6, last] : [position * 7 + 1, position * 7 + 7];
      else days = /comeco|inicio/.test(edge) ? [1, 10] : /meio|meados/.test(edge) ? [11, 20] : [21, last];
      const from = addDays(range.from, days[0] - 1);
      const to = addDays(range.from, days[1] - 1);
      return span(from, to, `de ${fullDate(from)} a ${fullDate(to)}`);
    },
  ];
  return [
    partOfMonth,
    [`(?:entre |de )?${MONTH} (?:a|ate|e) ${MONTH}${YEAR}`, (m, t) => {
      const [first, second] = [MONTHS.indexOf(m[1]) + 1, MONTHS.indexOf(m[2]) + 1];
      const currentMonth = Number(t.slice(5, 7));
      const start = m[3] ? Number(m[3]) : Number(t.slice(0, 4)) + (!past && currentMonth - first > 6 ? 1 : past && first > currentMonth ? -1 : 0);
      const from = monthRange(start, first).from;
      const to = monthRange(second < first ? start + 1 : start, second).to;
      return span(from, to, `de ${fullDate(from)} a ${fullDate(to)}`);
    }],
    [`depois de amanha`, (_m, t) => single(addDays(t, 2), "depois de amanhã")],
    [`anteontem|antes de ontem`, (_m, t) => single(addDays(t, -2), "anteontem")],
    [`amanha`, (_m, t) => single(addDays(t, 1), "amanhã")],
    [`ontem`, (_m, t) => single(addDays(t, -1), "ontem")],
    [`hoje|hj|no dia de hoje|agora`, (_m, t) => single(t, "hoje")],
    [`daqui (?:a )?${AMOUNT} dias?`, (m, t) => {
      const date = addDays(t, amountOf(m[1]));
      return single(date, `em ${fullDate(date)}`);
    }],
    [`(?:proxim[ao]s?|nos proximos|nas proximas) ${AMOUNT} (dias?|semanas?|mes(?:es)?)`, (m, t) => {
      const amount = amountOf(m[1]);
      const days = m[2].startsWith("dia") ? amount : m[2].startsWith("semana") ? amount * 7 : amount * 30;
      return span(t, addDays(t, days), `nos próximos ${amount} ${m[2].replace("mes", "mês").replace("mêses", "meses")}`);
    }],
    [`(?:ultim[ao]s?|nos ultimos|nas ultimas) ${AMOUNT} (dias?|semanas?|mes(?:es)?)`, (m, t) => {
      const amount = amountOf(m[1]);
      const days = m[2].startsWith("dia") ? amount : m[2].startsWith("semana") ? amount * 7 : amount * 30;
      return span(addDays(t, -days), t, `nos últimos ${amount} ${m[2].replace("mes", "mês").replace("mêses", "meses")}`);
    }],
    [`(?:(?:entre|do dia|dia|de) )?(\\d{1,2}) (?:a|ao|ate|e)(?: o)?(?: dia)? (\\d{1,2})(?: de ${MONTH}| (?:desse|deste) mes)?${YEAR}`, (m, t) => {
      const monthNumber = m[3] ? MONTHS.indexOf(m[3]) + 1 : Number(t.slice(5, 7));
      const first = dayOfMonth(t, Number(m[1]), monthNumber, m[4] ? Number(m[4]) : null, past);
      const last = first && dayOfMonth(t, Number(m[2]), monthNumber, Number(first.from.slice(0, 4)), past);
      return first && last && first.from <= last.from
        ? span(first.from, last.from, `de ${fullDate(first.from)} a ${fullDate(last.from)}`)
        : null;
    }],
    [`dia (\\d{1,2}) (?:do|de) (?:mes )?(\\d{1,2})(?: (?:de )?(20\\d{2}))?`, (m, t) =>
      dayOfMonth(t, Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : null, past)],
    [`(?:dia )?(\\d{1,2})\\/(\\d{1,2})(?:\\/(20\\d{2}))?`, (m, t) =>
      dayOfMonth(t, Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : null, past)],
    [`(?:dia )?(\\d{1,2}|primeiro) de ${MONTH}${YEAR}`, (m, t) =>
      dayOfMonth(t, m[1] === "primeiro" ? 1 : Number(m[1]), MONTHS.indexOf(m[2]) + 1, m[3] ? Number(m[3]) : null, past)],
    [`dia (\\d{1,2}) do mes que vem`, (m, t) => {
      const range = month(t, 1, "");
      return dayOfMonth(t, Number(m[1]), Number(range.from.slice(5, 7)), Number(range.from.slice(0, 4)), false);
    }],
    [`dia (\\d{1,2}) do mes passado`, (m, t) => {
      const range = month(t, -1, "");
      return dayOfMonth(t, Number(m[1]), Number(range.from.slice(5, 7)), Number(range.from.slice(0, 4)), true);
    }],
    [`dia (\\d{1,2})(?: (?:desse|deste) mes)?`, (m, t) => dayOfMonth(t, Number(m[1]), null, null, past)],
    [`(?:fim|final) de semana que vem|proximo (?:fim|final) de semana`, (_m, t) =>
      span(addDays(mondayOf(t), 12), addDays(mondayOf(t), 13), "no próximo fim de semana")],
    [`(?:(?:esse|este|nesse|neste) )?(?:fim|final) de semana`, (_m, t) =>
      span(addDays(mondayOf(t), 5), addDays(mondayOf(t), 6), "no fim de semana")],
    [`semana que vem|proxima semana|semana seguinte`, (_m, t) => week(t, 1, "na semana que vem")],
    [`semana passada|ultima semana|semana anterior`, (_m, t) => week(t, -1, "na semana passada")],
    [`(?:(?:essa|esta|nessa|nesta|dessa|desta) )?semana(?: atual)?`, (_m, t) => week(t, 0, "nesta semana")],
    [`mes que vem|proximo mes|mes seguinte`, (_m, t) => month(t, 1, "no mês que vem")],
    [`mes passado|ultimo mes|mes anterior`, (_m, t) => month(t, -1, "no mês passado")],
    [`(?:(?:esse|este|nesse|neste|desse|deste) )?mes(?: atual)?`, (_m, t) => month(t, 0, "neste mês")],
    [`(?:mes de )?${MONTH}(?:${YEAR}(?: (?:do|de) (ano que vem|proximo ano|ano passado))?)`, (m, t) => {
      const index = MONTHS.indexOf(m[1]);
      const words = m[3];
      let wanted = m[2] ? Number(m[2]) : Number(t.slice(0, 4)) + (words ? (words === "ano passado" ? -1 : 1) : 0);
      const currentMonth = Number(t.slice(5, 7)) - 1;
      if (!m[2] && !words && past && index > currentMonth) wanted -= 1;
      // "janeiro", dito em dezembro, é o janeiro que vem.
      if (!m[2] && !words && !past && currentMonth - index > 6) wanted += 1;
      const range = monthRange(wanted, index + 1);
      return span(range.from, range.to, `em ${MONTH_NAMES[index]} de ${wanted}`);
    }],
    [`ano que vem|proximo ano`, (_m, t) => year(Number(t.slice(0, 4)) + 1, "no ano que vem")],
    [`ano passado|ultimo ano`, (_m, t) => year(Number(t.slice(0, 4)) - 1, "no ano passado")],
    [`(?:(?:esse|este|nesse|neste|desse|deste) )?ano(?: atual)?`, (_m, t) => year(Number(t.slice(0, 4)), "neste ano")],
    [`(?:ano de )?(20\\d{2})`, (m) => year(Number(m[1]), `em ${m[1]}`)],
    [`(?:(proxim[ao]|essa|esta|nessa|nesta) )?(${WEEKDAYS.join("|")})(?:[- ]feira)?(?: (que vem|passad[ao]|retrasad[ao]))?`, (m, t) => {
      const target = WEEKDAYS.indexOf(m[2]);
      const current = atNoon(t).getUTCDay();
      const ahead = (target - current + 7) % 7;
      const behind = (current - target + 7) % 7;
      let date: string;
      if (m[3]?.startsWith("passad") || (!m[1] && !m[3] && past)) date = addDays(t, -(behind || 7));
      else if (m[3]?.startsWith("retrasad")) date = addDays(t, -(behind || 7) - 7);
      else if (m[3] === "que vem" || m[1]?.startsWith("proxim")) date = addDays(t, ahead || 7);
      else date = addDays(t, ahead);
      return single(date, `${atNoon(date).getUTCDay() % 6 === 0 ? "no" : "na"} ${m[2].replace("terca", "terça").replace("sabado", "sábado")}, ${shortDate(date)}`);
    }],
  ];
}

const PART = "((?:primeira|segunda|terceira|quarta|ultima) (?:semana|quinzena)|(?:comeco|inicio|meio|meados|fim|final))";

/** Põe a data falada em outra ordem na forma que as regras conhecem. */
function reorderPeriod(text: string) {
  return text
    // "em janeiro, na primeira semana" → "primeira semana de janeiro"
    .replace(new RegExp(`\\b(?:em|no mes de|de) ${MONTH}((?: de 20\\d{2}| do ano que vem| do proximo ano)?) (?:na |no |a |o )?${PART}\\b`), "na $3 de $1$2")
    // "primeira semana do ano que vem em janeiro" → "primeira semana de janeiro do ano que vem"
    .replace(new RegExp(`\\b${PART} (?:do|de) (ano que vem|proximo ano) (?:em|de|no mes de) ${MONTH}\\b`), "$1 de $3 do $2")
    // "primeira semana do ano (que vem)" é a primeira de janeiro.
    .replace(/\b(primeira semana|primeira quinzena|comeco|inicio) (?:do|de) (?:proximo ano|ano que vem|ano)\b/, "$1 de janeiro");
}

/** Retira da frase normalizada a primeira expressão de data reconhecida. */
export function takePeriod(spoken: string, now: Date, past = false): PeriodMatch | null {
  const today = todayInBrazil(now);
  const text = reorderPeriod(spoken);
  for (const [pattern, build] of rules(past)) {
    const regex = new RegExp(`(?<![\\w/])${LEAD}(?:${pattern})(?![\\w/])`);
    const match = text.match(regex);
    if (!match) continue;
    // Os grupos da regra começam no índice 1 porque LEAD não captura.
    const period = build(match, today);
    if (!period) return null;
    const rest = `${text.slice(0, match.index)} ${text.slice((match.index ?? 0) + match[0].length)}`;
    return { period, rest: rest.replace(/\s+/g, " ").trim() };
  }
  return null;
}
