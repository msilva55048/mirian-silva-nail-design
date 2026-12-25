/** As demais ações do painel entendidas por regras. Só lê e monta a proposta. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeQuestion, takePeriod, todayInBrazil, weekdayDate } from "./consultPeriod.ts";
import { minutesToClock, takeSpokenTimes, waitlistWeek, waitlistWeekText } from "./waitlistTimes.ts";
import { bestMatches, takeDate, takeTimes, tokens } from "./writeCommand.ts";

export type Extra =
  | "register" | "wait_add" | "wait_remove" | "paid" | "unblock" | "open_time" | "close_time" | "vague_time"
  | "swap" | "delete_appointment" | "service_create" | "service_update" | "service_delete" | "client_update" | "client_hide";

export type ExtraPlan = { name: string; args: Record<string, unknown> } | { clarification: string };

const LEAD = "^(?:(?:por favor|bom dia|boa tarde|boa noite|oi|mirian ia|mirian|pode|consegue|voce pode|quero|queria|preciso|da pra|ja|entao|agora) )*";
const starts = (verbs: string, rest = "") => new RegExp(`${LEAD}(?:${verbs})\\b${rest}`);
const ADD = "coloca|colocar|coloque|adiciona|adicionar|adicione|inclui|incluir|inclua|poe|por|bota|botar|insere|inserir|cadastra|cadastrar|cadastre|registra|registrar|registre|cria|criar|crie";
const DROP = "tira|tirar|tire|remove|remover|remova|retira|retirar|retire|exclui|excluir|exclua|apaga|apagar|apague|cancela|cancelar|cancele|deleta|deletar";
const CHANGE = "muda|mudar|mude|altera|alterar|altere|atualiza|atualizar|atualize|troca|trocar|troque|corrige|corrigir|edita|editar";

const RULES: Array<[Extra, (text: string) => boolean]> = [
  ["wait_add", (t) => /\blista de espera\b/.test(t) && starts(ADD).test(t)],
  ["wait_remove", (t) => /\b(?:lista de )?espera\b/.test(t) && starts(DROP).test(t)],
  ["register", (t) => starts(`${ADD}|novo cadastro`, "(?: (?:um|uma|a|o|de))?(?: nov[ao])? cliente").test(t)],
  ["service_create", (t) => starts(ADD, "(?: (?:um|o))?(?: novo)? servico").test(t) || starts("novo", " servico").test(t)],
  ["service_delete", (t) => starts(DROP, "(?: o)? servico").test(t)],
  ["service_update", (t) => starts("desativa|desativar|desative|ativa|ativar|ative", "(?: o)? servico").test(t) ||
    (starts(CHANGE).test(t) && /\b(?:preco|valor|duracao|servico)\b/.test(t) && !/\b(?:cliente|agendamento|horario)\b/.test(t))],
  ["client_update", (t) => starts(CHANGE).test(t) && /\b(?:telefone|celular|numero|e-?mail|nome)\b/.test(t)],
  ["client_hide", (t) => starts(`${DROP}|oculta|ocultar|oculte|esconde|esconder`, "(?: (?:a|o))? (?:cliente|cadastro)").test(t)],
  ["unblock", (t) => starts("desbloqueia|desbloquear|desbloqueie|desbloqueio|desbloquei|desbloqueei|destrava|destravar|destrave").test(t) || (/\bbloqueio\b/.test(t) && starts(`${DROP}|libera|liberar|libere`).test(t))],
  ["paid", (t) => /\b(?:pag[oa]|pagamento)\b/.test(t) && starts("marca|marcar|marque|registra|registrar|registre|anota|anotar|coloca|colocar").test(t)],
  ["swap", (t) => starts("troca|trocar|troque|inverte|inverter", ".*\\bcom\\b").test(t)],
  ["delete_appointment", (t) => starts("apaga|apagar|apague|exclui|excluir|exclua|deleta|deletar").test(t) && !/\bo horario (?:das|de|as) \d/.test(t)],
  ["vague_time", (t) => starts("configura|configurar|configure|ajusta|ajustar", ".*\\bhorarios?\\b").test(t)],
  // "Criar um horário no sábado às 5" abre um horário na grade; com nome de cliente, é agendamento.
  ["open_time", (t) => starts(ADD, "(?: (?:um|o))?(?: novo)? horario(?: novo| extra)?(?: de (?:agendamento|atendimento))?(?= (?:no|na|em|dia|as|para o dia|para dia|para sabado|para domingo|para amanha|amanha|hoje|sabado|domingo|segunda|terca|quarta|quinta|sexta|proximo)\\b)").test(t)],
  ["open_time", (t) => starts("libera|liberar|libere|abre|abrir|abra", ".*(?:\\bhorarios?\\b|\\bas \\d|\\d ?h)").test(t)],
  ["close_time", (t) => starts(`fecha|fechar|feche|${DROP}`, "(?: o)? horario (?:das|de|as) \\d").test(t) && !/\b(?:ate|das \d+\S* as)\b/.test(t)],
];

export const detectExtra = (text: string): Extra | null => RULES.find(([, matches]) => matches(text))?.[0] ?? null;

type Person = { id: string; full_name: string; phone: string | null; phone_digits?: string | null; admin_hidden_at: string | null };
type Booking = { id: string; client_id: string | null; client_name: string | null; service_name: string | null; appointment_date: string; start_time: string; status: string; is_paid: boolean | null };
type Service = { id: number; name: string; is_active: boolean };

const ask = (clarification: string): ExtraPlan => ({ clarification });
const propose = (name: string, args: Record<string, unknown>): ExtraPlan => ({ name, args });
const localDigits = (value: string) => {
  const digits = value.replace(/\D/g, "");
  return digits.length > 11 && digits.startsWith("55") ? digits.slice(2) : digits;
};
/** Telefone com DDD, ditado com os espaços que forem ("48 9 99 99 99 99", "DDD 48 número 9999-9999"). */
const DIGIT_WORDS: Record<string, string> = { zero: "0", um: "1", uma: "1", dois: "2", duas: "2", "três": "3", tres: "3", quatro: "4", cinco: "5", seis: "6", meia: "6", sete: "7", oito: "8", nove: "9" };
const phoneIn = (spoken: string) => {
  // O microfone pode escrever o número por extenso ou separado por vírgulas.
  const value = spoken.replace(/(?<![\p{L}])(zero|um|uma|dois|duas|tr[eê]s|quatro|cinco|seis|meia|sete|oito|nove)(?![\p{L}])/giu, (word) => DIGIT_WORDS[word.toLowerCase()])
    .replace(/(\d)\s*[,;]\s*(?=\d)/g, "$1 ");
  const run = (value.match(/\+?\(?\d[\d\s().\/-]{7,}\d/g) ?? []).find((found) => [10, 11].includes(localDigits(found).length));
  let digits = localDigits(run ?? value);
  // Celular ditado sem o código de área: o salão é da região 48, e a confirmação mostra o número.
  if (digits.length === 9 && digits.startsWith("9")) digits = `48${digits}`;
  return [10, 11].includes(digits.length) ? { digits, text: run ?? "" } : null;
};
const nameIn = (value: string) =>
  value.replace(/[^\p{L}' ]+/gu, " ").replace(/\s+/g, " ").trim()
    .replace(/(?:^|(?<= ))(?:nov[ao]|um|uma|zero|dois|duas|tr[eê]s|quatro|cinco|seis|meia|sete|oito|nove|ddd|telefone|celular|n[uú]mero|whatsapp|fone|chamad[ao]|nome|é|o|a|dela|dele|seu|sua|com|de nome)(?= |$)/giu, "")
    .replace(/\s+/g, " ").trim().replace(/\s+(?:de|da|do|e)$/i, "");
const amount = (text: string) => text.match(/\b(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?\b/);
const cents = (match: RegExpMatchArray) => Number(match[1].replace(/\./g, "")) * 100 + Number((match[2] ?? "0").padEnd(2, "0"));
const minutesIn = (text: string) => {
  const hours = text.match(/\b(\d{1,2}) ?(?:h|horas?)(?: e (meia|\d{1,2}))?\b/);
  if (hours) return Number(hours[1]) * 60 + (hours[2] === "meia" ? 30 : Number(hours[2] ?? 0));
  const minutes = text.match(/\b(\d{1,3}) ?(?:min|minutos?)\b/);
  return minutes ? Number(minutes[1]) : null;
};
const describe = (row: Booking) => `${weekdayDate(row.appointment_date)} às ${row.start_time.slice(0, 5)} — ${row.service_name ?? "serviço não informado"}`;

async function read<T>(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as T[];
}

async function findPerson(client: SupabaseClient, text: string): Promise<{ person: Person } | { clarification: string }> {
  const people = (await read<Person>(client.from("client_profiles").select("id,full_name,phone,admin_hidden_at").limit(1000)))
    .filter((person) => !person.admin_hidden_at && person.full_name);
  const matches = bestMatches(people, (person) => person.full_name, new Set(tokens(text)));
  if (!matches.length) return { clarification: "De qual cliente? Diga o nome como está no cadastro." };
  if (matches.length > 1) return { clarification: `Encontrei mais de uma cliente:\n${matches.slice(0, 8).map((person) => person.full_name).join("\n")}\nQual delas? Diga o nome completo.` };
  return { person: matches[0] };
}

const bookingsOf = async (client: SupabaseClient, person: Person) => {
  const key = tokens(person.full_name).join(" ");
  return (await read<Booking>(client.from("appointments")
    .select("id,client_id,client_name,service_name,appointment_date,start_time,status,is_paid")
    .order("appointment_date", { ascending: false }).limit(1000)))
    .filter((row) => row.client_id === person.id || tokens(row.client_name ?? "").join(" ") === key);
};

const serviceList = (client: SupabaseClient) => read<Service>(client.from("services").select("id,name,is_active").order("name").limit(200));

export async function planExtra(
  action: Extra,
  { text, original, turns, client, now }: { text: string; original: string; turns: string[]; client: SupabaseClient; now: Date },
): Promise<ExtraPlan> {
  const today = todayInBrazil(now);
  const times = takeTimes(text);
  // Na lista de espera a cliente pode ter vários horários, não um só.
  const spoken = action === "wait_add" ? takeSpokenTimes(text) : null;
  const dated: { date: string | null; rest: string } = takeDate(spoken?.rest ?? times.rest, now);
  if (spoken && !dated.date) {
    // "Semana que vem" também serve: o que importa é a semana, não o dia.
    const week = takePeriod(dated.rest, now, false);
    if (week && week.period.to >= today && Date.parse(week.period.to) - Date.parse(week.period.from) <= 6 * 86_400_000) {
      Object.assign(dated, { date: week.period.from > today ? week.period.from : today, rest: week.rest });
    }
  }

  if (action === "vague_time") return ask("O que devo fazer com o horário: abrir, fechar ou bloquear? Diga o dia e a hora.");

  if (action === "register") {
    // O telefone mais recente vale: a resposta corrige a tentativa anterior.
    const phone = [...turns].reverse().map(phoneIn).find(Boolean) ?? null;
    const name = turns.map((turn, index) => nameIn(index ? turn : turn.match(/\bclientes?\b[\s,:]*(.*)$/is)?.[1] ?? "")).find(Boolean) ?? "";
    if (!name) return ask("Qual o nome da cliente?");
    if (!phone) return ask(`Qual o telefone de ${name}, com DDD?`);
    const same = (await read<Person>(client.from("client_profiles").select("full_name,phone_digits").eq("phone_digits", phone.digits).limit(5)))
      .find((person) => person.phone_digits === phone.digits);
    if (same) return ask(`Esse telefone já está no cadastro de ${same.full_name}. Qual é o telefone certo?`);
    const d = phone.digits;
    const formatted = `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}`;
    return propose("create_client", { full_name: name.replace(/(^|\s)\p{L}/gu, (letter) => letter.toLocaleUpperCase("pt-BR")), phone: formatted, phone_digits: d });
  }

  if (action === "service_create") {
    const name = original.match(/servi[cç]o\s+(?:chamad[oa]\s+|de nome\s+)?(.+?)(?=\s*(?:,|\bcom\b|\bpor\b|\bde \d|\bdura|\bpre[cç]o\b|\bvalor\b|\d|$))/i)?.[1]?.trim();
    const duration = minutesIn(text);
    const spoken = original.toLowerCase();
    const price = spoken.match(/(?:\bpor|\bpre[cç]o(?: de)?|\bvalor(?: de)?|r\$) ?(?:r\$ ?)?(\d+)(?:,(\d{1,2}))?(?!\d| ?(?:min|h\b|horas?))/) ?? spoken.match(/(\d+)(?:,(\d{1,2}))? reais/);
    if (!name || !duration || !price) return ask("Diga o nome, a duração e o preço. Exemplo: \"cria o serviço Spa das Mãos, 60 minutos, por 80 reais\".");
    return propose("create_service", { name, duration_minutes: duration, price_cents: cents(price), description: "" });
  }

  if (action === "service_update" || action === "service_delete") {
    const services = await serviceList(client);
    const found = bestMatches(services, (item) => item.name, new Set(tokens(text)));
    if (found.length !== 1) return ask(`Qual serviço?\n${(found.length ? found : services).map((item) => item.name).join("\n")}`);
    const service_id = found[0].id;
    if (action === "service_delete") return propose("delete_service", { service_id });
    if (/\b(?:desativa|desativar|desative)\b/.test(text)) return propose("update_service", { service_id, is_active: false });
    if (/\b(?:ativa|ativar|ative)\b/.test(text)) return propose("update_service", { service_id, is_active: true });
    const target = text.slice(Math.max(text.lastIndexOf(" para "), 0));
    const duration = /\bduracao\b|\bmin(?:utos?)?\b|\bhoras?\b/.test(text) ? minutesIn(target) : null;
    if (duration) return propose("update_service", { service_id, duration_minutes: duration });
    const after = original.match(/.*\s(?:para|pra)\s+(.*)$/is)?.[1];
    const price = /\b(?:preco|valor|reais)\b|r\$/.test(text) && after ? amount(after) : null;
    if (price) return propose("update_service", { service_id, price_cents: cents(price) });
    return ask(`O que mudar em ${found[0].name}: o preço (em reais) ou a duração? Diga "para" e o novo valor.`);
  }

  if (action === "unblock") {
    const blocks = await read<{ id: string; block_date: string; start_time: string; end_time: string }>(
      client.from("schedule_blocks").select("id,block_date,start_time,end_time").gte("block_date", today).order("block_date").order("start_time").limit(200));
    if (!blocks.length) return ask("Não há bloqueio marcado daqui para frente.");
    const chosen = blocks.filter((row) => (!dated.date || row.block_date === dated.date) && (!times.start || row.start_time.slice(0, 5) === times.start));
    if (chosen.length !== 1) {
      return ask(`Qual bloqueio? Diga o dia e a hora.\n${blocks.slice(0, 8).map((row) => `${weekdayDate(row.block_date)} ${row.start_time.slice(0, 5)}–${row.end_time.slice(0, 5)}`).join("\n")}`);
    }
    return propose("remove_schedule_block", { block_id: chosen[0].id });
  }

  if (action === "open_time" || action === "close_time") {
    const time = times.start;
    if (!dated.date) return ask("De qual dia?");
    if (!time) return ask("Qual horário?");
    return propose("set_schedule_time_override", { date: dated.date, time, is_available: action === "open_time" });
  }

  if (action === "swap") {
    const [first, ...others] = text.split(" com ");
    const picked: Booking[] = [];
    for (const part of [first, others.join(" com ")]) {
      const partTimes = takeTimes(part);
      const partDate = takeDate(partTimes.rest, now);
      const who = await findPerson(client, partDate.rest);
      if (!("person" in who)) return who;
      const own = (await bookingsOf(client, who.person)).filter((row) => row.appointment_date >= today && ["pending", "confirmed"].includes(row.status));
      const chosen = own.filter((row) => (!partDate.date || row.appointment_date === partDate.date) && (!partTimes.start || row.start_time.slice(0, 5) === partTimes.start));
      if (chosen.length !== 1) return ask(own.length ? `Qual horário de ${who.person.full_name}?\n${own.slice(0, 8).map(describe).join("\n")}` : `${who.person.full_name} não tem horário marcado daqui para frente.`);
      picked.push(chosen[0]);
    }
    return propose("swap_appointments", { first_appointment_id: picked[0].id, second_appointment_id: picked[1].id });
  }

  if (action === "client_update") {
    const field = /\be-?mail\b/.test(text) ? "email" : /\bnome\b/.test(text) ? "full_name" : "phone";
    const split = original.search(/\s(?:para|pra)\s/i);
    const who = await findPerson(client, split < 0 ? text : normalizeQuestion(original.slice(0, split)));
    if (!("person" in who)) return who;
    const tail = split < 0 ? original : original.slice(split).replace(/^\s*(?:para|pra)\s+/i, "");
    const value = field === "email" ? tail.match(/[^\s@]+@[^\s@]+\.[\p{L}]{2,}/u)?.[0]
      : field === "phone" ? phoneIn(tail)?.text
      : split < 0 ? undefined : tail.replace(/[.!?]+$/, "").trim();
    if (!value) return ask(`Qual o novo ${field === "email" ? "e-mail" : field === "phone" ? "telefone, com DDD," : "nome"} de ${who.person.full_name}?`);
    return propose("update_client_profile", { client_id: who.person.id, [field]: value });
  }

  const who = await findPerson(client, action === "wait_add" || action === "wait_remove" ? dated.rest.replace(/\blista de espera\b/, " ") : dated.rest);
  if (!("person" in who)) return who;
  const { person } = who;

  if (action === "client_hide") return propose("hide_client_from_admin_list", { client_id: person.id });

  if (action === "wait_add") {
    const nameWords = new Set(tokens(person.full_name));
    const services = (await serviceList(client)).filter((item) => item.is_active);
    const found = bestMatches(services, (item) => item.name, new Set(tokens(dated.rest).filter((word) => !nameWords.has(word) && !["lista", "de", "espera", "para", "na", "semana", "horario", "horarios"].includes(word))));
    if (found.length !== 1) return ask(`Qual serviço para ${person.full_name}?\n${(found.length ? found : services).map((item) => item.name).join("\n")}`);
    if (!dated.date) return ask(`Para qual semana ${person.full_name} quer a vaga? Diga um dia dela.`);
    const days = waitlistWeek(dated.date).filter((day) => day >= today);
    const grid = await Promise.all(days.map(async (day) => ({ day, starts: (await read<unknown>(client.rpc("client_booking_base_start_minutes", { p_date: day }))).map(Number) })));
    const listOf = (rows: typeof grid) => [...new Set(rows.flatMap((row) => row.starts))].sort((a, b) => a - b);
    const offered = listOf(grid);
    if (!offered.length) return ask(`Não há atendimento na ${waitlistWeekText(dated.date)}. Qual outra semana?`);
    const chosen = spoken?.said ? offered.filter(spoken.accepts) : [];
    if (!chosen.length) {
      const isTuesday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay() === 2;
      const others = listOf(grid.filter((row) => !isTuesday(row.day)));
      const tuesday = listOf(grid.filter((row) => isTuesday(row.day))).filter((value) => !others.includes(value));
      const options = [others.map(minutesToClock).join(", "), tuesday.length ? `Terça: ${tuesday.map(minutesToClock).join(", ")}` : ""].filter(Boolean).join("\n");
      return ask(`${spoken?.said ? "Não há esse horário nessa semana. " : ""}Em quais horários ${person.full_name} pode, na ${waitlistWeekText(dated.date)}? Pode dizer mais de um.\n${options}`);
    }
    return propose("create_waitlist_request", { client_id: person.id, service_id: found[0].id, selected_date: dated.date, preferred_times: chosen.map(minutesToClock) });
  }

  if (action === "wait_remove") {
    const all = await read<{ id: string; client_id: string; service_name_snapshot: string; selected_date: string; status: string }>(client.rpc("admin_list_waitlist_requests", { p_include_history: false }));
    const own = all.filter((row) => row.client_id === person.id && row.status === "active");
    if (!own.length) return ask(`${person.full_name} não está na lista de espera.`);
    // Um pedido só: é esse, sem perguntar dia nem serviço. A confirmação mostra qual é.
    const chosen = own.length === 1 ? own : own.filter((row) => !dated.date || row.selected_date === dated.date);
    if (chosen.length !== 1) return ask(`Qual pedido de ${person.full_name}? Diga o dia.\n${own.map((row) => `${weekdayDate(row.selected_date)} — ${row.service_name_snapshot}`).join("\n")}`);
    return propose("cancel_waitlist_request", { request_id: chosen[0].id });
  }

  const own = await bookingsOf(client, person);
  const sameMoment = (row: Booking) => (!dated.date || row.appointment_date === dated.date) && (!times.start || row.start_time.slice(0, 5) === times.start);

  if (action === "paid") {
    const paid = !/\bnao (?:foi |esta )?pag[oa]\b|\bpendente\b/.test(text);
    const done = own.filter((row) => row.appointment_date <= today && !["cancelled", "no-show"].includes(row.status) && sameMoment(row));
    if (!done.length) return ask(`Não encontrei atendimento de ${person.full_name} até hoje${dated.date ? " nesse dia" : ""}.`);
    const chosen = done.filter((row) => Boolean(row.is_paid) !== paid);
    if (!chosen.length) return ask(`Esse atendimento de ${person.full_name} já está como ${paid ? "pago" : "pendente"}.`);
    if (chosen.length > 1) return ask(`Qual atendimento de ${person.full_name}? Diga o dia.\n${chosen.slice(0, 8).map(describe).join("\n")}`);
    return propose("set_appointment_paid", { appointment_id: chosen[0].id, is_paid: paid });
  }

  // Apagar de vez: só com o dia certo, ou quando existe um único agendamento.
  const chosen = own.filter(sameMoment);
  if (chosen.length !== 1) return ask(own.length ? `Qual agendamento de ${person.full_name} devo apagar? Diga o dia.\n${own.slice(0, 8).map(describe).join("\n")}` : `${person.full_name} não tem agendamento.`);
  return propose("delete_appointment", { appointment_id: chosen[0].id, expected_status: chosen[0].status });
}
