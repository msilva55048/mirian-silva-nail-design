/** Horários ditos para a lista de espera: "às 17 e às 19", "de manhã", "depois das 17", "qualquer horário". */
const TIME = "(\\d{1,2})(?:h(\\d{2})|h| horas? e (\\d{2})| horas?)?( e meia)?(?: da (manha|tarde|noite))?";
const END = "(?![\\w/])(?! (?:de )?(?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro))";
const LIST = new RegExp(`(?:\\b(?:as|das|pras|para as) ${TIME}|\\b(\\d{1,2})(?:h(\\d{2})?| horas?)( e meia)?(?: da (?:manha|tarde|noite))?)${END}(?:(?: e| ou)?(?: (?:as|das))? ${TIME}${END})*`, "g");

const clock = (hour: number, minute: number, part?: string) => {
  let value = hour;
  if (value < 12 && /tarde|noite/.test(part ?? "")) value += 12;
  // Sem dizer o período, "às 5" no salão é de tarde.
  else if (!part && value >= 1 && value <= 6) value += 12;
  return value <= 23 && minute <= 59 ? value * 60 + minute : null;
};
const every = (text: string) => [...text.matchAll(new RegExp(`(?<![\\w/])${TIME}(?![\\w/])`, "g"))]
  .map((match) => clock(Number(match[1]), match[4] ? 30 : Number(match[2] ?? match[3] ?? 0), match[5]))
  .filter((value): value is number => value !== null);

export type SpokenTimes = { rest: string; said: boolean; accepts: (minutes: number) => boolean };

/** Resposta à pergunta dos horários: números soltos ("17 e 19") são horas. */
export const asTimesAnswer = (text: string) =>
  /^(?:(?:so|sao|pode ser|pode|ela pode|e|ou|as|das|horas?|\d{1,2}(?:h\d{0,2})?|meia|da|manha|tarde|noite) ?)+$/.test(text) && /\d/.test(text)
    && !/^(?:as|das) /.test(text) ? text.replace(/^[^\d]*(?=\d)/, "as ") : text;

export function takeSpokenTimes(text: string): SpokenTimes {
  let rest = text;
  const rules: Array<(minutes: number) => boolean> = [];
  const cut = (pattern: RegExp, build: (match: RegExpMatchArray) => ((minutes: number) => boolean) | null) => {
    const match = rest.match(pattern);
    const rule = match && build(match);
    if (!match || !rule) return;
    rules.push(rule);
    rest = rest.replace(match[0], " ");
  };
  cut(/\b(?:(?:em |a |no )?(?:qualquer|todos os|todo) (?:horarios?|hora)|tanto faz(?: o horario)?)\b/, () => () => true);
  cut(new RegExp(`\\b(?:das ${TIME} (?:as|ate as|ate)|entre(?: as)? ${TIME} (?:e as|e|as)) ${TIME}${END}`), (match) => {
    // "das 17 e das 19" não é intervalo; "das 14 às 18" é.
    const [from, to] = every(match[0]);
    return from !== undefined && to !== undefined && from < to ? (minutes) => minutes >= from && minutes <= to : null;
  });
  cut(new RegExp(`\\b(?:a partir|depois) d[ae]s? ${TIME}${END}`), (match) => { const [from] = every(match[0]); return from === undefined ? null : (minutes) => minutes >= from; });
  cut(new RegExp(`\\b(?:ate|antes d)(?: ?as)? ${TIME}${END}`), (match) => { const [to] = every(match[0]); return to === undefined ? null : (minutes) => minutes <= to; });
  rest = rest.replace(LIST, (found) => {
    const wanted = every(found);
    if (!wanted.length) return found;
    rules.push((minutes) => wanted.includes(minutes));
    return " ";
  });
  // "17 da tarde" já foi lido acima; aqui é só o período.
  rest = rest.replace(/(?<!\bboa )\b(?:(?:de|da|a|na|no|pela|so|so de) )?(manha|tarde|noite)\b/g, (_found, part: string) => {
    rules.push(part === "manha" ? (minutes) => minutes < 720 : part === "tarde" ? (minutes) => minutes >= 720 && minutes < 1080 : (minutes) => minutes >= 1080);
    return " ";
  });
  return { rest: rest.replace(/\s+/g, " ").trim(), said: rules.length > 0, accepts: (minutes) => rules.some((rule) => rule(minutes)) };
}

const addDays = (date: string, days: number) => {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};
/** Semana de domingo a sábado, igual à do painel. */
export const waitlistWeek = (date: string) => {
  const sunday = addDays(date, -new Date(`${date}T12:00:00Z`).getUTCDay());
  return Array.from({ length: 7 }, (_, index) => addDays(sunday, index));
};
export const waitlistWeekText = (date: string) => {
  const week = waitlistWeek(date);
  const short = (day: string) => day.slice(5).split("-").reverse().join("/");
  return `semana de ${short(week[0])} a ${short(week[6])}`;
};
export const minutesToClock = (value: number) => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
