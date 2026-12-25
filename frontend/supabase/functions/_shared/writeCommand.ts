/**
 * Quatro comandos de escrita entendidos por regras, sem modelo: marcar, remarcar,
 * cancelar e bloquear. Só monta a proposta (somente leitura); quem grava é a
 * confirmação na tela. Null significa "não é um destes comandos".
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeQuestion, takePeriod, todayInBrazil, weekdayDate } from "./consultPeriod.ts";
import { detectExtra, planExtra } from "./writeActions.ts";
import { asTimesAnswer } from "./waitlistTimes.ts";
import { asCommand } from "./writePhrasing.ts";

export type WritePlan = { name: string; args: Record<string, unknown> } | { clarification: string };

type Action = "create" | "move" | "cancel" | "block";
type Person = { id: string; full_name: string; phone: string | null };
type Booking = { id: string; client_id: string | null; client_name: string | null; service_name: string | null; appointment_date: string; start_time: string };

const LEAD = "(?:(?:por favor|bom dia|boa tarde|boa noite|oi|mirian ia|mirian|pode|consegue|voce pode|quero|queria|preciso|da pra|ja|entao|agora) )*";
const VERBS: Array<[Action, RegExp]> = [
  ["block", new RegExp(`^${LEAD}(?:bloqueia|bloquear|bloqueie|bloqueio|bloquei|bloqueei|fecha|fechar|feche|trava|travar)\\b`)],
  ["cancel", new RegExp(`^${LEAD}(?:cancela|cancelar|cancele|desmarca|desmarcar|desmarque)\\b`)],
  ["move", new RegExp(`^${LEAD}(?:remarca|remarcar|remarque|reagenda|reagendar|altera|alterar|altere|muda|mudar|mude|transfere|transferir|passa|passar)\\b`)],
  ["create", new RegExp(`^${LEAD}(?:marca|marcar|marque|agenda|agendar|agende|encaixa|encaixar|encaixe|lanca|lancar|cria um agendamento|criar um agendamento|realizar um agendamento|fazer um agendamento)\\b`)],
];

const HOURS = ["uma", "duas", "tres", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "catorze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove", "vinte"];
const hourValue = (word: string) => HOURS.indexOf(word) + (HOURS.indexOf(word) <= 13 ? 1 : 0);
const HOUR_WORD = HOURS.join("|");
/** "11:00", "11 hs" e "onze horas" viram o mesmo que "11h". */
const spokenHours = (value: string) =>
  value
    .replace(new RegExp(`\\b(as|das|pras|ate as|ate) (${HOUR_WORD})\\b`, "g"), (_match, lead, word) => `${lead} ${hourValue(word)}`)
    .replace(new RegExp(`\\b(${HOUR_WORD})(?= (?:horas?|hs|hrs|e meia|da manha|da tarde|da noite)\\b)`, "g"), (word) => String(hourValue(word)))
    .replace(/(\d) ?(?:hs|hrs)\b/g, "$1h");

const prepare = (value: string) =>
  spokenHours(normalizeQuestion(value.replace(/\b(\d{1,2}):(\d{2})\b/g, "$1h$2"))).replace(/\bmeio[ -]dia\b/g, "12h").replace(/[,.!?;]+(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();

// Pedidos que usam os mesmos verbos, mas não são um dos quatro comandos.
const OTHER = /\b(?:lista de espera|espera|como pag[oa]|como realizad[oa]|como concluid[oa]|preco|valor|telefone|cadastro|email|senha|foto|anamnese|o servico|do servico)\b/;
const actionOf = (text: string) => {
  const action = VERBS.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
  if (!action || OTHER.test(text) || (action !== "block" && /\bbloqueio\b/.test(text))) return null;
  return action;
};
const REFERENCE = /^(?:cancel\w*|desmar\w*|tod[oa]s|tudo|os|as|o|a|agendamentos?|horarios?|atendimentos?|del[ea]s?|ess[ea]s?|est[ea]s?|marcad[oa]s?|proximos?|agenda|pode|por|favor|sim|quero|entao|agora|isso|d[eao]s?)$/;
// Um pedido novo nunca é resposta ao comando anterior: sem isto, "encontre quem indicou a
// Sandra" logo depois de um cancelamento virava proposta de cancelar o horário dela.
const NEW_REQUEST = /^(?:(?:e|mas|agora|entao|por favor|eu)\b ?)*(?:quero (?:que (?:voce )?)?)?(?:encontr\w+|procur\w+|mostr\w+|busc\w+|veja|verifi\w+|consult\w+|list\w+|diga|descubr\w+|me (?:diz|diga|fala|mostra|passa)|quem|se )|\bindic\w+|\b(?:list[ae]\w*|mostr\w+|ver|pedi|pergunt\w+)\b/;
const QUESTION = /^(?:e )?(?:quem|quant[oa]s?|qual|quais|quando|que horas|tem|como|onde|minha agenda|o que)\b/;
const GIVE_UP = /^(?:nao|esquece|esqueca|deixa|deixa pra la|deixa para la|para|pode parar|nada)(?: (?:isso|quieto))?$/;

const clock = (hour: string, minute: string | undefined, part: string | undefined) => {
  let value = Number(hour);
  if (value < 12 && /tarde|noite/.test(part ?? "")) value += 12;
  // Sem dizer o período, "às 2" no salão é de tarde, nunca de madrugada.
  else if (!part && value >= 1 && value <= 6) value += 12;
  return value <= 23 && Number(minute ?? 0) <= 59 ? `${String(value).padStart(2, "0")}:${String(Number(minute ?? 0)).padStart(2, "0")}` : null;
};
const TIME = "(\\d{1,2})(?:(?::|h| h| horas? e )(\\d{2})|h| horas?| e (meia))?(?: da (manha|tarde|noite))?";
const minutesText = (minute: string | undefined, half: string | undefined) => half ? "30" : minute;

/** Retira os horários do texto. "das 14 às 16" vira intervalo; "às 9" vira um só. */
export function takeTimes(text: string) {
  const range = text.match(new RegExp(`\\b(?:das|entre|(?<!\\d )de) (?:as )?${TIME} (?:as|ate as|ate|e as) ${TIME}(?![\\w/])`));
  if (range) {
    let start = clock(range[1], minutesText(range[2], range[3]), range[4] ?? range[8]);
    const end = clock(range[5], minutesText(range[6], range[7]), range[8]);
    // "das 11 às 2 da tarde": o período vale só para o fim.
    if (start && end && start >= end && !range[4]) start = clock(range[1], minutesText(range[2], range[3]), undefined);
    if (start && end) return { start, end, rest: text.replace(range[0], " ") };
  }
  const single = text.match(new RegExp(`\\b(?:as|das|para as|pras) ${TIME}(?![\\w/])`)) ??
    text.match(/\b(\d{1,2})(?:(?::|h)(\d{2})|h| horas?| e (meia))(?: da (manha|tarde|noite))?(?![\w/])/);
  if (!single) return { start: null, end: null, rest: text };
  const start = clock(single[1], minutesText(single[2], single[3]), single[4]);
  return { start, end: null, rest: text.replace(single[0], " ") };
}

export function takeDate(spoken: string, now: Date) {
  // "a Maio" é a cliente, não o mês.
  const text = spoken.replace(/\b(a|da) maio\b/g, "$1 maioz");
  const back = (value: string) => value.replace(/maioz/g, "maio");
  const found = takePeriod(text, now, false);
  if (!found || found.period.from !== found.period.to) return { date: null, rest: spoken };
  let date = found.period.from;
  // Comando é sempre para a frente: "dia 4" que já passou neste mês é o do mês que vem.
  const soDia = /\bdia \d{1,2}(?! (?:de |do |\/)?(?:\d|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|passado))/.test(text);
  if (soDia && date < todayInBrazil(now)) {
    const next = new Date(`${date}T12:00:00Z`);
    next.setUTCMonth(next.getUTCMonth() + 1);
    date = next.toISOString().slice(0, 10);
  }
  return { date, rest: back(found.rest) };
}

export const tokens = (value: string) => normalizeQuestion(value).split(/[^a-z0-9]+/).filter(Boolean);
import { soundKey } from "./nameSound.ts";
const FILLER = new Set(["de", "da", "do", "em", "com", "no", "na", "e", "a", "o", "para", "pra"]);

/** Melhores candidatos pelo número de palavras do nome presentes no comando. */
export function bestMatches<T>(items: T[], name: (item: T) => string, spoken: Set<string>) {
  const sounds = new Set([...spoken].map(soundKey));
  const scored = items.map((item) => {
    const own = tokens(name(item)).filter((word) => !FILLER.has(word));
    const hits = own.filter((word) => sounds.has(soundKey(word))).length;
    return { item, hits, ratio: hits / Math.max(own.length, 1), exact: own.filter((word) => spoken.has(word)).length };
  }).filter((entry) => entry.hits > 0);
  const hits = Math.max(0, ...scored.map((entry) => entry.hits));
  const top = scored.filter((entry) => entry.hits === hits);
  const ratio = Math.max(0, ...top.map((entry) => entry.ratio));
  // Entre parecidos, quem foi escrito exatamente como o pedido vem na frente.
  const best = top.filter((entry) => entry.ratio === ratio);
  const exact = Math.max(0, ...best.map((entry) => entry.exact));
  return best.filter((entry) => entry.exact === exact).map((entry) => entry.item);
}

const describe = (row: Booking) =>
  `${weekdayDate(row.appointment_date)} às ${row.start_time.slice(0, 5)} — ${row.service_name ?? "serviço não informado"}`;

const FREE_SLOTS = /\b(?:todos )?os horarios (?:do|no|de|desse|deste) |\btodos os horarios\b|\bhorarios que (?:tem|aparec\w+|estao|mostr\w+)\b|\b(?:os|as) (?:dois|duas)$|\b(?:horarios?|vagas?)\b.*\b(?:disponive\w+|disponivel|livres?|vag[oa]s?|sobr\w+|restantes?|abertos?)\b|\b(?:os|as) (?:dois|duas|tres|quatro|cinco|\d) (?:horarios|vagas)\b|\b(?:horarios|vagas) que (?:sobr|rest|falt)\w*|\bo que (?:sobrou|esta livre|ta livre)\b/;
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clockOf = (value: number) => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;

/** Cada horário livre vale um atendimento de 2 horas, sem passar por cima do próximo marcado. */
async function blockFree(client: SupabaseClient, date: string, starts: string[], reason: string): Promise<WritePlan> {
  const day = date.split("-").reverse().join("/");
  if (!starts.length) return { clarification: `Não há horário livre em ${day}. Nada a bloquear.` };
  const { data, error } = await client.from("appointments").select("start_time,status").eq("appointment_date", date).limit(500);
  if (error) throw error;
  const booked = ((data ?? []) as Array<{ start_time: string; status: string }>)
    .filter((row) => !["cancelled", "no-show"].includes(row.status)).map((row) => minutes(row.start_time));
  const ranges: Array<[number, number]> = [];
  for (const start of [...new Set(starts.map(minutes))].sort((a, b) => a - b)) {
    const end = Math.min(start + 120, 1439, ...booked.filter((value) => value > start));
    const last = ranges.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else ranges.push([start, end]);
  }
  const list = ranges.map(([start, end]) => ({ start_time: clockOf(start), end_time: clockOf(end) }));
  return { name: "create_schedule_block", args: { date, ...list[0], reason, ...(list.length > 1 ? { ranges: list } : {}) } };
}

/** Um horário só: âncora (fixo ou aberto pela Mirian) bloqueia 2 horas e dinâmico, 30 minutos, sem passar por cima da próxima cliente nem da próxima âncora. */
async function singleBlockEnd(client: SupabaseClient, date: string, startTime: string): Promise<string> {
  const start = minutes(startTime);
  const [booked, grid, opened] = await Promise.all([
    client.from("appointments").select("appointment_date,start_time,status").eq("appointment_date", date).limit(500),
    client.rpc("client_booking_base_start_minutes", { p_date: date }),
    client.from("schedule_time_overrides").select("override_date,start_time").eq("override_date", date).eq("is_available", true).limit(100),
  ]);
  for (const { error } of [booked, grid, opened]) if (error) throw error;
  const anchors = [
    ...((grid.data ?? []) as unknown[]).map(Number),
    ...((opened.data ?? []) as Array<{ override_date: string; start_time: string }>)
      .filter((row) => row.override_date === date).map((row) => minutes(row.start_time)),
  ];
  const next = ((booked.data ?? []) as Array<{ appointment_date: string; start_time: string; status: string }>)
    .filter((row) => row.appointment_date === date && !["cancelled", "canceled", "cancelado", "no-show", "no_show"].includes(row.status))
    .map((row) => minutes(row.start_time));
  const limits = [...next, ...anchors].filter((value) => value > start);
  return clockOf(Math.min(start + (anchors.includes(start) ? 120 : 30), 1439, ...limits));
}

const SPOKEN_TIME = "\\d{1,2}(?:h\\d{0,2}| horas? e (?:meia|\\d{2})| horas?| e meia)?(?: da (?:manha|tarde|noite))?";
const MONTH = "(?:de )?(?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)";
const BLOCK_RANGE = new RegExp(`(?:\\bdas|\\bentre(?: as| o)?|\\b(?:do|de)(?= \\d{1,2}h)|(?<!\\d )\\b(?:do|de|desde as|desde o)) (${SPOKEN_TIME}) (?:ate as|ate o|ate|as|ao|a|e as|e o|e) (?:as )?(${SPOKEN_TIME})(?![\\w/]| ${MONTH})`);
const BLOCK_FROM = new RegExp(`\\b(?:a partir|depois) d(?:as|o|e) (${SPOKEN_TIME})(?![\\w/])`);
const BLOCK_UNTIL = new RegExp(`\\bate (?:as |o )?(${SPOKEN_TIME})(?![\\w/]| ${MONTH})`);

/** Manhã até 12h; tarde até 19h, para cobrir o atendimento inteiro das 17h; noite a partir das 18h. */
function partOfDay(text: string): { start: string; end: string } | null {
  const said = new Set([...text.matchAll(/(?<!\b(?:mais|boa) )\b(manha|tarde|noite)\b/g)].map((match) => match[1]));
  if (!said.size) return null;
  return {
    start: said.has("manha") ? "06:00" : said.has("tarde") ? "12:00" : "18:00",
    end: said.has("noite") ? "23:59" : said.has("tarde") ? "19:00" : "12:00",
  };
}

export async function planWrite(
  messages: Array<{ role: string; content: string }>,
  { client, now = new Date(), freeStarts }: { client: SupabaseClient; now?: Date; freeStarts?: (date: string) => Promise<string[]> },
): Promise<WritePlan | null> {
  // Uma resposta curta ("banho de gel", "às 10") completa o último comando,
  // desde que a assistente tenha perguntado algo depois dele.
  const said = (content: string) => content.trim().endsWith("?") ? prepare(content) : asCommand(prepare(content));
  // Depois de "em quais horários?", "17 e 19" são os horários da lista de espera.
  let question = "";
  const users = messages.flatMap((message) => {
    if (message.role !== "user") { question = message.content; return []; }
    const spoken = said(message.content);
    const answer = /em quais hor[aá]rios/i.test(question)
      ? asTimesAnswer(spokenHours(spoken.replace(new RegExp(`\\b(${HOUR_WORD})\\b(?! e meia\\b)`, "g"), (word) => String(hourValue(word))))) : spoken;
    return [answer];
  });
  if (!users.length) return null;
  let start = users.length - 1;
  // Depois de "a que horas?", um número sozinho ("11", "onze") é o horário.
  const asked = [...messages].reverse().find((message) => message.role === "assistant")?.content ?? "";
  if (/que horas|qual hor[aá]rio/i.test(asked)) {
    const bare = users.at(-1)!.match(new RegExp(`^(?:(?:e|sao|pode ser|as) )*(\\d{1,2}|${HOUR_WORD})( e meia)?( da (?:manha|tarde|noite))?$`));
    if (bare) users[users.length - 1] = `as ${/\d/.test(bare[1]) ? bare[1] : hourValue(bare[1])}${bare[2] ?? ""}${bare[3] ?? ""}`;
  }
  const commandOf = (text: string) => detectExtra(text) ?? actionOf(text);
  if (!commandOf(users[start])) {
    const latest = users[start];
    if (NEW_REQUEST.test(latest) || GIVE_UP.test(latest) || QUESTION.test(latest) || messages.filter((message) => message.role === "user").at(-1)!.content.trim().endsWith("?")) return null;
    const lastAssistant = [...messages].reverse().find((message) => message.role === "assistant");
    // "motivo ..." completa um bloqueio mesmo depois de a proposta já ter aparecido.
    if (!/^motivo\b/.test(latest) && !lastAssistant?.content.includes("?")) return null;
    while (start >= 0 && !commandOf(users[start])) start--;
    if (start < 0 || users.length - start > 6) return null;
  }
  let text = users.slice(start).join(" ");
  const extra = detectExtra(users[start]);
  if (extra) {
    const turns = messages.filter((message) => message.role === "user").slice(start).map((message) => message.content.trim());
    return await planExtra(extra, { text, original: turns.join(" "), turns, client, now });
  }
  const action = actionOf(users[start])!;

  // O motivo vale só dentro da fala em que foi dito: as respostas seguintes trazem o horário.
  let reason = "";
  if (action === "block") {
    text = messages.filter((message) => message.role === "user").slice(start).map((message) => {
      const said = message.content.match(/\b(?:motivo|porque|pois|para(?!\s+(?:(?:mim|bloque\p{L}+|às?|as|o dia|dia|(?:[ao] )?(?:hoje|amanhã|amanha|manhã|manha|tarde|noite|segunda|terça|terca|quarta|quinta|sexta|sábado|sabado|domingo|próxim[ao]|proxim[ao]))(?!\p{L})|\d)))[\s:,]+(.+?)[.!?]*$/iu)?.[1];
      if (!said) return asCommand(prepare(message.content));
      const words = said.replace(/(?:\b(?:das|de|da|às|as|até)\s+)?\b\d{1,2}(?:[:h]\d{0,2})?(?:\s*horas?)?(?![\p{L}\d])/giu, " ")
        .replace(/\b(?:(?:das|de|até|às)\s*)+(?=\s|$)|(?:^|\s)(?:hoje|amanhã|às)(?=\s|$)/giu, " ").replace(/[,.]?\s+/g, " ").trim();
      if (words) reason = words;
      return asCommand(prepare(words ? message.content.replace(words, " ") : message.content));
    }).join(" , ")
      // Na fala, "a manhã inteira" costuma chegar escrito como "amanhã inteira".
      .replace(/\bamanha (inteira|toda)\b/g, "a manha $1")
      .replace(BLOCK_RANGE, "das $1 as $2");
    if (!/\bdas \d.* as \d/.test(text)) {
      text = text.replace(BLOCK_FROM, "das $1 as 23h59").replace(BLOCK_UNTIL, "das 6h da manha as $1");
    }
  }

  // Na remarcação, o que vem depois do último "para" é o novo dia e horário.
  let target = text;
  let source = "";
  if (action === "move") {
    const split = Math.max(text.lastIndexOf(" para "), text.lastIndexOf(" pra "), text.lastIndexOf(" pras "));
    if (split < 0) return { clarification: "Para qual dia e horário devo remarcar?" };
    source = text.slice(0, split);
    target = text.slice(split).trim().replace(/^(?:para|pra|pras) (?=\d{1,2}(?:h| horas|:))/, "as ");
  }
  const times = takeTimes(target);
  const dated = takeDate(times.rest, now);
  // "Transfere o horário da Carla para a Ana" troca a cliente, o que ainda não sei fazer.
  if (action === "move" && /\b(?:transfere|transferir)\b/.test(text) && !dated.date && !times.start) return null;

  if (action === "block") {
    const part = times.start ? null : partOfDay(text);
    const wholeDay = /\bdia (?:todo|inteiro)\b|\btodo o dia\b/.test(text) ||
      (!times.start && !part && /\bdia\b.*\binteiro\b|\b(?:hoje|amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:[ -]feira)? (?:todo|toda|inteir[oa])\b/.test(text));
    if (!dated.date) return { clarification: "Qual dia devo bloquear?" };
    // "Bloqueia os horários disponíveis": quais são sai da agenda, não precisa perguntar.
    if (!wholeDay && !times.start && freeStarts && FREE_SLOTS.test(text)) {
      const starts = (await freeStarts(dated.date)).filter((value) => !part || (value >= part.start && value < part.end));
      return await blockFree(client, dated.date, starts, (reason || "Bloqueio pela Mirian IA").slice(0, 240));
    }
    if (!wholeDay && part) Object.assign(times, part);
    if (!wholeDay && times.start && !times.end) times.end = await singleBlockEnd(client, dated.date, times.start);
    if (!wholeDay && !(times.start && times.end && times.start < times.end)) {
      return { clarification: "De que horas até que horas? Ou diga \"o dia todo\", \"a manhã\" ou \"a tarde\"." };
    }
    return {
      name: "create_schedule_block",
      args: {
        date: dated.date,
        start_time: wholeDay ? "00:00" : times.start,
        end_time: wholeDay ? "23:59" : times.end,
        reason: (reason || "Bloqueio pela Mirian IA").slice(0, 240),
      },
    };
  }

  const { data: peopleData, error: peopleError } = await client.from("client_profiles")
    .select("id,full_name,phone,admin_hidden_at").limit(1000);
  if (peopleError) throw peopleError;
  const people = ((peopleData ?? []) as Array<Person & { admin_hidden_at: string | null }>).filter((person) => !person.admin_hidden_at && person.full_name);
  const nameText = action === "move" ? source : dated.rest;
  const spoken = new Set(tokens(nameText).filter((word) => !FILLER.has(word)));
  let matches = bestMatches(people, (person) => person.full_name, spoken);
  // "Cancela todos os agendamentos" depois de falar de alguém: é a mesma cliente. Só vale
  // quando a frase não traz nenhum outro nome, para nunca trocar de pessoa por engano.
  if (!matches.length && action === "cancel" && [...spoken].every((word) => REFERENCE.test(word))) {
    const earlier = messages.filter((message) => message.role === "user").slice(0, -1).reverse().slice(0, 6);
    for (const message of earlier) {
      const named = new Set(tokens(prepare(message.content)).filter((word) => !FILLER.has(word)));
      matches = bestMatches(people, (person) => person.full_name, named);
      if (matches.length) break;
    }
  }
  if (!matches.length) return { clarification: action === "create" ? "De qual cliente? Se for nova, peça antes: \"cadastra a cliente\", com nome e telefone." : "De qual cliente? Diga o nome como está no cadastro." };
  if (matches.length > 1) {
    return { clarification: `Encontrei mais de uma cliente:\n${matches.slice(0, 8).map((person) => person.full_name).join("\n")}\nQual delas? Diga o nome completo.` };
  }
  const person = matches[0];

  if (action === "create") {
    const { data: services, error } = await client.from("services").select("name,is_active").eq("is_active", true);
    if (error) throw error;
    const nameWords = new Set(tokens(person.full_name));
    const serviceWords = new Set([...spoken].filter((word) => !nameWords.has(word)));
    const list = (services ?? []) as Array<{ name: string }>;
    const found = bestMatches(list, (item) => item.name, serviceWords);
    if (found.length !== 1) {
      return { clarification: `Qual serviço para ${person.full_name}?\n${(found.length ? found : list).map((item) => item.name).join("\n")}` };
    }
    if (!dated.date) return { clarification: `Para qual dia devo marcar ${person.full_name}?` };
    if (!times.start) return { clarification: `A que horas, ${weekdayDate(dated.date)}?` };
    return {
      name: "create_appointment",
      args: { client_id: person.id, client_name: person.full_name, client_phone: person.phone ?? "", service_name: found[0].name, date: dated.date, time: times.start },
    };
  }

  const current = action === "move" ? takeTimes(source) : times;
  const currentDate = action === "move" ? takeDate(current.rest, now).date : dated.date;
  const { data: rows, error } = await client.from("appointments")
    .select("id,client_id,client_name,service_name,appointment_date,start_time,status")
    .gte("appointment_date", todayInBrazil(now)).in("status", ["pending", "confirmed"])
    .order("appointment_date").order("start_time").limit(1000);
  if (error) throw error;
  const key = tokens(person.full_name).join(" ");
  const own = ((rows ?? []) as Booking[]).filter((row) => row.client_id === person.id || tokens(row.client_name ?? "").join(" ") === key);
  if (!own.length) return { clarification: `${person.full_name} não tem horário marcado daqui para frente.` };
  const chosen = own.filter((row) =>
    (!currentDate || row.appointment_date === currentDate) && (!current.start || row.start_time.slice(0, 5) === current.start));
  if (action === "cancel" && chosen.length > 1 && /\b(?:todos|todas|tudo)\b/.test(text)) {
    if (chosen.length > 20) return { clarification: `${person.full_name} tem mais de 20 horários. Diga o dia.` };
    return { name: "cancel_appointment", args: { appointment_ids: chosen.map((row) => row.id) } };
  }
  if (chosen.length !== 1) {
    return { clarification: `${person.full_name} tem estes horários:\n${own.slice(0, 8).map(describe).join("\n")}\nQual deles? Diga o dia.` };
  }
  if (action === "cancel") return { name: "cancel_appointment", args: { appointment_id: chosen[0].id } };

  if (!dated.date && !times.start) return { clarification: "Para qual dia e horário devo remarcar?" };
  return {
    name: "update_appointment",
    args: { appointment_id: chosen[0].id, date: dated.date ?? chosen[0].appointment_date, time: times.start ?? chosen[0].start_time.slice(0, 5) },
  };
}
