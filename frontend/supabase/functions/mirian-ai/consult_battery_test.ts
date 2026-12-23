// Bateria de perguntas de consulta contra uma agenda fictícia, com gabarito independente.
import { createClient } from "@supabase/supabase-js";
import { answerConsult, type AvailabilityDays } from "../_shared/consultAnswer.ts";
import { asksForWrite } from "../_shared/consultOnly.ts";

const runtime = (globalThis as unknown as { Deno: { test: (name: string, fn: () => Promise<void>) => void; env: { get(name: string): string | undefined } } }).Deno;

const NOW = new Date("2026-12-22T14:00:00-03:00"); // terça-feira
const TODAY = "2026-12-22";
const CLOCK = "14:00";

type Row = Record<string, unknown>;
type Appointment = {
  id: string; client_id: string; client_name: string; client_phone: string; service_name: string;
  appointment_date: string; start_time: string; price_cents: number; status: string; is_paid: boolean;
};

const NAMES = ["Ana Paula Souza", "Ana Clara Lima", "Beatriz Rocha", "Carla Mendes", "Daniela Alves", "Eduarda Nunes", "Fernanda Costa", "Gabriela Martins", "Helena Dias", "Isabela Freitas", "Juliana Ramos", "Larissa Pinto", "Mariana Teixeira", "Patrícia Gomes", "Rosa Vieira", "Vitória Cardoso", "Sabrina Lopes"];
const SERVICES = [
  { name: "Manutenção de Fibra", price_cents: 9000, duration_minutes: 90, is_active: true },
  { name: "Aplicação de Fibra", price_cents: 15000, duration_minutes: 180, is_active: true },
  { name: "Esmaltação em Gel", price_cents: 6000, duration_minutes: 60, is_active: true },
  { name: "Banho de Gel", price_cents: 8000, duration_minutes: 90, is_active: true },
];
const profiles = NAMES.map((full_name, index) => ({
  id: `c${index}`, full_name, phone: `(48) 9990${index}-00${String(index).padStart(2, "0")}`, phone_digits: `489990${index}00${index}`,
  created_at: index >= 14 ? "2026-12-10T12:00:00Z" : "2026-03-01T12:00:00Z", admin_hidden_at: null,
}));

const shift = (date: string, days: number) => {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};

function buildAppointments() {
  let seed = 7;
  const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
  const rows: Appointment[] = [];
  for (let date = "2025-01-02"; date <= "2027-12-30"; date = shift(date, 1)) {
    if (new Date(`${date}T12:00:00Z`).getUTCDay() === 0) continue;
    for (const start_time of ["09:00:00", "13:00:00", "16:00:00", "19:00:00"]) {
      if (random(100) >= 55) continue;
      // Sabrina (última) nunca marca; Vitória parou de vir em setembro de 2026.
      let person = random(NAMES.length - 1);
      if (person === 15 && date > "2026-09-01") person = 2;
      const service = SERVICES[random(SERVICES.length)];
      const past = date < TODAY || (date === TODAY && start_time.slice(0, 5) <= CLOCK);
      const roll = random(100);
      const status = past ? (roll < 82 ? "completed" : roll < 90 ? "cancelled" : "no-show") : (roll < 60 ? "confirmed" : roll < 90 ? "pending" : "cancelled");
      rows.push({
        id: `a${rows.length}`, client_id: `c${person}`, client_name: NAMES[person], client_phone: profiles[person].phone_digits,
        service_name: service.name, appointment_date: date, start_time, price_cents: service.price_cents,
        status, is_paid: status === "completed" && random(100) < 85,
      });
    }
  }
  return rows;
}

const appointments = buildAppointments();
const tables: Record<string, Row[]> = {
  appointments, client_profiles: profiles, services: SERVICES,
  schedule_blocks: [{ block_date: "2026-12-24", start_time: "12:00:00", end_time: "18:00:00", reason: "Véspera de Natal" }],
  schedule_time_overrides: [], business_closures: [{ start_date: "2027-01-04", end_date: "2027-01-08", reason: "Férias" }],
  booking_holidays: [{ holiday_date: "2026-12-25", holiday_name: "Natal", scope: "all" }],
};
const waitlist = [
  { client_id: "c2", service_name_snapshot: "Banho de Gel", selected_date: "2026-12-23", status: "active" },
  { client_id: "c4", service_name_snapshot: "Esmaltação em Gel", selected_date: "2026-12-29", status: "active" },
];

/** Imitação mínima do PostgREST, com o mesmo teto de 1000 linhas por resposta. */
const fakeFetch: typeof fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const reply = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
  if (url.pathname.endsWith("/rpc/admin_list_waitlist_requests")) return reply(waitlist);
  if (url.pathname.endsWith("/rpc/client_booking_base_start_minutes")) {
    const { p_date } = JSON.parse(String(init!.body)) as { p_date: string };
    const day = new Date(`${p_date}T12:00:00Z`).getUTCDay();
    return reply(day === 0 ? [] : day === 6 ? [420, 540] : day === 2 && p_date >= "2027-01-05" ? [510, 630] : [420, 1020]);
  }
  if ((init?.method ?? "GET") !== "GET") throw new Error(`Gravação inesperada: ${url.pathname}`);
  const table = url.pathname.split("/").pop()!;
  if (!tables[table]) throw new Error(`Tabela não simulada: ${table}`);
  let rows = [...tables[table]];
  for (const [column, filter] of url.searchParams) {
    if (["select", "order", "offset", "limit"].includes(column)) continue;
    const [operator, value] = [filter.slice(0, filter.indexOf(".")), filter.slice(filter.indexOf(".") + 1)];
    if (operator === "gte") rows = rows.filter((row) => String(row[column]) >= value);
    else if (operator === "lte") rows = rows.filter((row) => String(row[column]) <= value);
    else throw new Error(`Filtro não simulado: ${operator}`);
  }
  const order = url.searchParams.get("order")?.split(",").map((item) => item.split(".")[0]) ?? [];
  rows.sort((a, b) => {
    for (const column of order) {
      const compared = String(a[column]).localeCompare(String(b[column]), "en", { numeric: true });
      if (compared) return compared;
    }
    return 0;
  });
  const offset = Number(url.searchParams.get("offset") ?? 0);
  return reply(rows.slice(offset, offset + Math.min(1000, Number(url.searchParams.get("limit") ?? 1000))));
};
const client = createClient("http://banco.invalid", "chave-ficticia", { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fakeFetch } });

const availability = (from: string, to: string, serviceName: string | null) => {
  const days: AvailabilityDays = [];
  for (let date = from; date <= to; date = shift(date, 1)) {
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const taken = new Set(appointments.filter((row) => row.appointment_date === date && row.status !== "cancelled").map((row) => row.start_time.slice(0, 5)));
    const times = weekday === 0 || date === "2026-12-25" ? [] : ["09:00", "13:00", "16:00"].filter((time) => !taken.has(time) && (date > TODAY || time > CLOCK));
    days.push({ date, services: SERVICES.filter((item) => !serviceName || item.name === serviceName).map((item) => ({ service: item.name, available_times: times })) });
  }
  return Promise.resolve(days);
};

const ask = (...questions: string[]) =>
  answerConsult(questions.flatMap((content, index) => index ? [{ role: "assistant", content: "…" }, { role: "user", content }] : [{ role: "user", content }]), { client, now: NOW, availability });

// ---------- Gabarito ----------
const PERIODS: Array<[string, string, string, "past" | "future" | "both"]> = [
  ["hoje", TODAY, TODAY, "both"], ["amanhã", "2026-12-23", "2026-12-23", "future"], ["depois de amanhã", "2026-12-24", "2026-12-24", "future"],
  ["ontem", "2026-12-21", "2026-12-21", "past"], ["anteontem", "2026-12-20", "2026-12-20", "past"],
  ["essa semana", "2026-12-21", "2026-12-27", "both"], ["nesta semana", "2026-12-21", "2026-12-27", "both"],
  ["semana que vem", "2026-12-28", "2027-01-03", "future"], ["na próxima semana", "2026-12-28", "2027-01-03", "future"],
  ["semana passada", "2026-12-14", "2026-12-20", "past"],
  ["esse mês", "2026-12-01", "2026-12-31", "both"], ["neste mês", "2026-12-01", "2026-12-31", "both"],
  ["mês que vem", "2027-01-01", "2027-01-31", "future"], ["no próximo mês", "2027-01-01", "2027-01-31", "future"],
  ["mês passado", "2026-11-01", "2026-11-30", "past"],
  ["esse ano", "2026-01-01", "2026-12-31", "both"], ["ano que vem", "2027-01-01", "2027-12-31", "future"], ["ano passado", "2025-01-01", "2025-12-31", "past"],
  ["na sexta", "2026-12-25", "2026-12-25", "future"], ["no sábado", "2026-12-26", "2026-12-26", "future"],
  ["quinta-feira", "2026-12-24", "2026-12-24", "future"], ["na segunda que vem", "2026-12-28", "2026-12-28", "future"],
  ["sexta passada", "2026-12-18", "2026-12-18", "past"], ["no dia 28", "2026-12-28", "2026-12-28", "future"],
  ["no dia 5 de janeiro", "2027-01-05", "2027-01-05", "future"], ["dia 15/01", "2027-01-15", "2027-01-15", "future"],
  ["no dia 31 do 12", "2026-12-31", "2026-12-31", "future"], ["dia 5 do 1", "2027-01-05", "2027-01-05", "future"], ["no dia 31 de dezembro", "2026-12-31", "2026-12-31", "future"],
  ["em janeiro", "2027-01-01", "2027-01-31", "future"], ["em março de 2027", "2027-03-01", "2027-03-31", "future"],
  ["nos próximos 7 dias", TODAY, "2026-12-29", "future"], ["nos últimos 30 dias", "2026-11-22", TODAY, "past"],
  ["na primeira semana de janeiro do ano que vem", "2027-01-01", "2027-01-07", "future"], ["na segunda semana de janeiro", "2027-01-08", "2027-01-14", "future"],
  ["na terceira semana de fevereiro", "2027-02-15", "2027-02-21", "future"], ["na última semana do mês", "2026-12-25", "2026-12-31", "both"],
  ["no começo de janeiro", "2027-01-01", "2027-01-10", "future"], ["no fim do mês", "2026-12-21", "2026-12-31", "both"],
  ["na primeira quinzena de novembro", "2026-11-01", "2026-11-15", "past"], ["na segunda quinzena de janeiro", "2027-01-16", "2027-01-31", "future"],
  ["em fevereiro do ano que vem", "2027-02-01", "2027-02-28", "future"], ["na última semana do mês passado", "2026-11-24", "2026-11-30", "past"],
  ["no fim de semana", "2026-12-26", "2026-12-27", "future"], ["do dia 1 ao dia 15 de novembro", "2026-11-01", "2026-11-15", "past"],
];
const PREFIXES = ["", "oi, ", "mirian, ", "me diz ", "por favor, ", "bom dia, "];

const inside = (from: string, to: string) => appointments.filter((row) => row.appointment_date >= from && row.appointment_date <= to);
const active = (row: Appointment) => row.status !== "cancelled" && row.status !== "no-show";
const happened = (row: Appointment) => row.appointment_date < TODAY || (row.appointment_date === TODAY && row.start_time.slice(0, 5) <= CLOCK);
const future = (row: Appointment) => !happened(row) && (row.status === "pending" || row.status === "confirmed");
const br = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100).replace(/[\u00a0\u202f]/g, " ");
const total = (rows: Appointment[]) => rows.reduce((value, row) => value + row.price_cents, 0);
const dm = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
const numberIn = (answer: string, value: number) => new RegExp(`(?<![\\d,./])${value}(?![\\d,./])`).test(answer);

type Case = { family: string; questions: string[]; check: (answer: string) => boolean; expected: string };
const cases: Case[] = [];
const add = (family: string, question: string | string[], expected: string, check: (answer: string) => boolean) =>
  cases.push({ family, questions: Array.isArray(question) ? question : [question], expected, check });

function listCheck(rows: Appointment[], single: boolean) {
  return (answer: string) => {
    if (!rows.length) return /^(Não há|Ninguém|Nenhum)/.test(answer);
    return rows.slice(0, 60).every((row) => answer.split("\n").some((line) =>
      line.includes(row.client_name) && line.includes(row.start_time.slice(0, 5)) && (single || line.includes(dm(row.appointment_date))))) &&
      answer.split("\n").filter((line) => / — /.test(line)).length === Math.min(rows.length, 60);
  };
}

PERIODS.forEach(([phrase, from, to, tense], periodIndex) => {
  const rows = inside(from, to);
  const live = rows.filter(active);
  const single = from === to;
  const prefix = (index: number) => PREFIXES[(periodIndex + index) % PREFIXES.length];
  const past = tense === "past";
  const future_ = tense === "future";

  [
    past ? `quem eu atendi ${phrase}?` : `quem vem ${phrase}?`,
    past ? `quais clientes eu atendi ${phrase}` : `quais clientes eu tenho ${phrase}?`,
    `como está minha agenda ${phrase}?`,
    `agenda ${phrase}`,
    `me mostra os agendamentos ${phrase}`,
    `quais são os atendimentos ${phrase}?`,
    past ? `quem veio ${phrase}?` : `quem está marcada ${phrase}?`,
    `lista de clientes ${phrase}`,
  ].forEach((question, index) => add("agenda", prefix(index) + question, `${live.length} linhas`, listCheck(live, single)));

  [
    `quantos atendimentos ${past ? "eu fiz" : "eu tenho"} ${phrase}?`,
    `quantos agendamentos ${phrase}`,
    `quantos horários marcados ${past ? "tive" : "tenho"} ${phrase}?`,
  ].forEach((question, index) => add("contar atendimentos", prefix(index) + question, String(live.length), (answer) => numberIn(answer.split(":")[0].replace(/\d{2}\/\d{2}(\/\d{4})?/g, ""), live.length)));

  const people = new Set(live.map((row) => row.client_id)).size;
  [
    `quantas clientes eu ${past ? "atendi" : "tenho"} ${phrase}?`,
    `quantas pessoas ${past ? "vieram" : "vêm"} ${phrase}`,
  ].forEach((question, index) => add("contar clientes", prefix(index) + question, String(people), (answer) => answer.replace(/\d{2}\/\d{2}(\/\d{4})?/g, "").startsWith(`${people} cliente`)));

  if (!past) {
    const free = (date: string) => ["09:00", "13:00", "16:00"].filter((time) => date !== "2026-12-25" && new Date(`${date}T12:00:00Z`).getUTCDay() !== 0 && !appointments.some((row) => row.appointment_date === date && row.status !== "cancelled" && row.start_time.startsWith(time)) && (date > TODAY || time > CLOCK));
    const start = from < TODAY ? TODAY : from;
    const end = to > shift(start, 61) ? shift(start, 61) : to;
    const days: Array<[string, string[]]> = [];
    for (let date = start; date <= end; date = shift(date, 1)) if (free(date).length) days.push([date, free(date)]);
    const check = (answer: string) => days.length
      ? days.slice(0, 60).every(([date, times]) => answer.includes(`${dm(date)}\n  ${times.join(", ")} — `))
      : answer.startsWith("Não há horários livres");
    [
      `quais horários livres ${phrase}?`, `tem horário disponível ${phrase}?`, `quais os horários vagos ${phrase}`,
      `tem vaga ${phrase}?`, `que horários eu tenho disponíveis ${phrase}`,
    ].forEach((question, index) => add("horários livres", prefix(index) + question, `${days.length} dias`, check));
  }

  const done = rows.filter((row) => row.status === "completed");
  const scheduled = rows.filter((row) => row.status === "pending" || row.status === "confirmed");
  if (!future_) {
    [`quanto eu recebi ${phrase}?`, `quanto entrou ${phrase}`].forEach((question, index) =>
      add("recebido", prefix(index) + question, br(total(done.filter((row) => row.is_paid))), (answer) => answer.startsWith(`${br(total(done.filter((row) => row.is_paid)))} recebidos`)));
    [`quanto eu faturei ${phrase}?`, `quanto ganhei ${phrase}`, `faturamento ${phrase}`].forEach((question, index) =>
      add("faturado", prefix(index) + question, br(total(done)), (answer) => answer.includes(`${br(total(done))} em ${done.length} `)));
  }
  if (!past) {
    [`quanto eu vou receber ${phrase}?`, `qual a previsão ${phrase}`].forEach((question, index) =>
      add("previsão", prefix(index) + question, br(total(scheduled)), (answer) => answer.startsWith(`${br(total(scheduled))} previstos`)));
  }
  const cancelled = rows.filter((row) => row.status === "cancelled");
  [`quem cancelou ${phrase}?`, `quantos cancelamentos ${phrase}`].forEach((question, index) =>
    add("cancelamentos", prefix(index) + question, String(cancelled.length), (answer) => cancelled.length ? answer.startsWith(`${cancelled.length} cancelament`) : answer.startsWith("Não há cancelamentos")));
  if (!future_) {
    const missed = rows.filter((row) => row.status === "no-show");
    [`quem faltou ${phrase}?`, `quantas faltas ${phrase}`].forEach((question, index) =>
      add("faltas", prefix(index) + question, String(missed.length), (answer) => missed.length ? answer.startsWith(`${missed.length} falta`) : answer.startsWith("Não há faltas")));
  }
  if (live.length && single) {
    add("primeira", `qual a primeira cliente ${phrase}?`, live[0].client_name, (answer) => answer.includes(live[0].client_name) && answer.includes(live[0].start_time.slice(0, 5)) && answer.includes(dm(from)));
    add("última do dia", `quem é a última cliente ${phrase}`, live.at(-1)!.client_name, (answer) => answer.includes(live.at(-1)!.client_name) && answer.includes(live.at(-1)!.start_time.slice(0, 5)));
  }
  for (const [part, filter] of [["de manhã", (hour: number) => hour < 12], ["à tarde", (hour: number) => hour >= 12 && hour < 18]] as const) {
    const some = live.filter((row) => filter(Number(row.start_time.slice(0, 2))));
    add("turno", `quem vem ${phrase} ${part}?`, `${some.length} linhas`, listCheck(some, single));
  }
});

// Próxima cliente
const nextRow = appointments.find(future)!;
["quando é minha próxima cliente?", "qual é a minha próxima cliente", "quem é a próxima?", "qual o próximo atendimento", "próximo agendamento", "quem vem agora depois", "que horas é a próxima cliente", "quem é minha próxima cliente hoje"]
  .forEach((question) => PREFIXES.forEach((prefix) => add("próxima", prefix + question, nextRow.client_name, (answer) => answer.includes(nextRow.client_name) && answer.includes(nextRow.start_time.slice(0, 5)) && answer.includes(dm(nextRow.appointment_date)))));
for (const [phrase, date] of [["de amanhã", "2026-12-23"], ["do dia 28", "2026-12-28"], ["de sábado", "2026-12-26"]]) {
  const row = inside(date, date).find(future);
  add("próxima do dia", `qual é a minha próxima cliente ${phrase}?`, row?.client_name ?? "nenhuma", (answer) => row ? answer.includes(row.client_name) && answer.includes(row.start_time.slice(0, 5)) : answer.startsWith("Não há"));
}
const lastDone = appointments.filter((row) => active(row) && happened(row)).at(-1)!;
["qual cliente que eu atendi por último?", "quem foi a última cliente", "última cliente atendida"].forEach((question) =>
  add("última atendida", question, lastDone.client_name, (answer) => answer.includes(lastDone.client_name)));

// Perguntas sobre uma cliente
NAMES.forEach((name, index) => {
  const own = appointments.filter((row) => row.client_name === name);
  const unique = name.startsWith("Ana ") ? name.split(" ").slice(0, 2).join(" ") : name.split(" ")[0];
  const art = index % 2 ? "a " : "";
  const next = own.filter(future)[0];
  const visits = own.filter((row) => active(row) && happened(row));
  const last = visits.at(-1);
  const pending = own.filter((row) => row.status === "completed" && !row.is_paid);
  const nextOk = (answer: string) => next ? answer.includes(name) && answer.includes(dm(next.appointment_date)) && answer.includes(next.start_time.slice(0, 5)) : answer.includes("não tem horário marcado");
  [`quando ${art}${unique} vem?`, `quando é o próximo horário da ${unique}?`, `${unique} tem horário marcado?`, `que dia a ${unique} está agendada`, `qual o próximo agendamento de ${unique}`]
    .forEach((question) => add("cliente: próximo", question, next?.appointment_date ?? "sem horário", nextOk));
  const lastOk = (answer: string) => last ? answer.includes(`${dm(last.appointment_date)}/${last.appointment_date.slice(0, 4)}`) : answer.includes("não tem atendimentos");
  [`quando foi a última vez que a ${unique} veio?`, `último atendimento da ${unique}`, `quando atendi a ${unique} pela última vez`]
    .forEach((question) => add("cliente: último", question, last?.appointment_date ?? "nunca", lastOk));
  [`quantas vezes a ${unique} veio?`, `quantas vezes atendi a ${unique}`].forEach((question) =>
    add("cliente: visitas", question, String(visits.length), (answer) => visits.length ? answer.includes(`veio ${visits.length} `) : answer.includes("não tem atendimentos")));
  [`telefone da ${unique}`, `qual o número da ${unique}?`, `me passa o whatsapp da ${unique}`].forEach((question) =>
    add("cliente: telefone", question, profiles[index].phone, (answer) => answer.includes(profiles[index].phone)));
  [`a ${unique} está devendo?`, `quanto a ${unique} deve`, `a ${unique} pagou?`].forEach((question) =>
    add("cliente: pagamento", question, br(total(pending)), (answer) => pending.length ? answer.includes(br(total(pending))) : /não (tem|há)/i.test(answer)));
  add("cliente: histórico", `histórico da ${unique}`, `${own.length} registros`, (answer) => own.length ? answer.startsWith(`Histórico de ${name}`) : answer.includes("não tem agendamentos"));
  add("cliente: serviço", `que serviço a ${unique} fez?`, last?.service_name ?? "nenhum", (answer) => last ? answer.includes(last.service_name) : answer.includes("não tem atendimentos"));
  for (const [phrase, from, to] of [["amanhã", "2026-12-23", "2026-12-23"], ["semana que vem", "2026-12-28", "2027-01-03"], ["mês que vem", "2027-01-01", "2027-01-31"]]) {
    const rows = own.filter((row) => row.appointment_date >= from && row.appointment_date <= to && active(row));
    add("cliente no período", `a ${unique} vem ${phrase}?`, `${rows.length}`, (answer) => rows.length ? rows.every((row) => answer.includes(row.start_time.slice(0, 5))) && answer.includes(name) : answer.startsWith("Não há"));
  }
});
add("cliente ambígua", "quando a Ana vem?", "perguntar qual Ana", (answer) => answer.includes("Ana Paula Souza") && answer.includes("Ana Clara Lima") && answer.includes("Qual delas"));
add("cliente inexistente", "quando a Zuleica vem?", "não encontrei", (answer) => answer.startsWith("Não encontrei"));

// Cadastros, serviços, pagamentos, bloqueios, espera
const debts = appointments.filter((row) => row.status === "completed" && !row.is_paid);
["quem está me devendo?", "quem não pagou", "quais clientes estão devendo", "pagamentos pendentes"].forEach((question) =>
  add("devedoras", question, br(total(debts)), (answer) => answer.includes(br(total(debts)))));
["quanto tenho a receber?", "quanto estão me devendo", "quanto falta pagar"].forEach((question) =>
  add("a receber", question, br(total(debts)), (answer) => answer.includes(br(total(debts)))));
["quantas clientes eu tenho?", "quantas clientes cadastradas", "total de clientes", "quantas clientes tenho no total"].forEach((question) =>
  add("total de clientes", question, String(NAMES.length), (answer) => numberIn(answer, NAMES.length)));
["quantas clientes novas esse mês?", "quais as clientes novas", "quem se cadastrou como cliente esse mês"].forEach((question) =>
  add("clientes novas", question, "3", (answer) => /3 clientes novas/.test(answer)));
const withoutFuture = profiles.filter((person) => !appointments.some((row) => row.client_id === person.id && future(row)));
["quais clientes não têm horário marcado?", "clientes sem agendamento", "quem não tem horário marcado"].forEach((question) =>
  add("sem horário", question, String(withoutFuture.length), (answer) => answer.includes(`, ${withoutFuture.length} não têm horário marcado`)));
["quais clientes sumiram?", "quem não vem há mais de 60 dias", "clientes que não voltaram há 2 meses"].forEach((question) =>
  add("sumidas", question, "lista", (answer) => /sem vir há mais de (30|60) dias/.test(answer)));
["quais clientes mais vêm?", "minhas clientes mais frequentes", "melhores clientes"].forEach((question) =>
  add("frequentes", question, "ranking", (answer) => answer.startsWith("Clientes que mais vieram")));
SERVICES.forEach((service) => {
  [`quanto custa ${service.name}?`, `qual o preço de ${service.name}`, `valor da ${service.name}`].forEach((question) =>
    add("preço", question, br(service.price_cents), (answer) => answer.includes(`${service.name}: ${br(service.price_cents)}`)));
  [`quanto tempo dura ${service.name}?`, `duração da ${service.name}`].forEach((question) =>
    add("duração", question, `${service.duration_minutes} min`, (answer) => answer.includes(`${service.name}: ${service.duration_minutes} min`)));
});
["quais serviços eu faço?", "lista de serviços", "quais são os meus serviços"].forEach((question) =>
  add("serviços", question, "todos", (answer) => SERVICES.every((service) => answer.includes(service.name))));
["qual serviço eu mais faço?", "qual o serviço mais pedido"].forEach((question) =>
  add("serviço campeão", question, "ranking", (answer) => answer.startsWith("Serviços mais feitos")));
["tenho algum bloqueio?", "quais horários bloqueados", "quando estou de folga"].forEach((question) =>
  add("bloqueios", question, "24/12, 25/12, férias", (answer) => answer.includes("24/12") && answer.includes("Natal") && answer.includes("Férias")));
["quem está na lista de espera?", "quantas na lista de espera", "lista de espera"].forEach((question) =>
  add("espera", question, "2", (answer) => answer.startsWith("2 clientes na lista de espera")));
["qual o próximo horário livre?", "quando tenho a próxima vaga"].forEach((question) =>
  add("próxima vaga", question, "um horário", (answer) => answer.startsWith("O próximo horário livre")));

// Conversas em sequência
const tomorrow = inside("2026-12-23", "2026-12-23").filter(active);
add("sequência", ["quantos atendimentos tenho amanhã?", "quais?"], "lista de amanhã", listCheck(tomorrow, true));
add("sequência", ["quem vem hoje?", "e amanhã?"], "lista de amanhã", listCheck(tomorrow, true));
add("sequência", ["quanto recebi esse mês?", "e no mês passado?"], "novembro", (answer) => answer.includes(br(total(inside("2026-11-01", "2026-11-30").filter((row) => row.status === "completed" && row.is_paid)))));
add("sequência", ["tem horário disponível essa semana?", "quais?"], "lista de horários", (answer) => answer.startsWith("Horários livres"));
add("sequência", ["tem horário disponível essa semana?", "e semana que vem?"], "semana que vem", (answer) => answer.includes("na semana que vem"));
add("sequência", ["quando a Carla vem?", "e a Beatriz?"], "Beatriz", (answer) => answer.includes("Beatriz Rocha"));

// Quem tem e quem não tem agendamento, em muitas combinações.
const booked = profiles.filter((person) => appointments.some((row) => row.client_id === person.id && future(row))).length;
const HEADS = ["quantas clientes", "das 17 clientes, quantas", "das 17 cadastradas, quantas", "das clientes cadastradas quantas", "quantas das minhas clientes", "quantas das cadastradas", "quantas"];
const WITH = ["têm agendamento?", "têm horário marcado", "estão agendadas?", "estão com horário marcado", "possuem agendamento", "já agendaram?", "já marcaram horário", "têm agendamentos futuros"];
const WITHOUT = ["não têm agendamento?", "não têm horário marcado", "não agendaram", "não marcaram horário?", "estão sem agendamento", "estão sem horário marcado", "ficaram sem agendar horário", "não possuem agendamento"];
HEADS.forEach((head, index) => {
  WITH.forEach((tail) => add("com agendamento", `${PREFIXES[index % PREFIXES.length]}${head} ${tail}`, String(booked), (answer) => answer.includes(`, ${booked} têm horário marcado`)));
  WITHOUT.forEach((tail) => add("sem agendamento", `${PREFIXES[index % PREFIXES.length]}${head} ${tail}`, String(NAMES.length - booked), (answer) => answer.includes(`, ${NAMES.length - booked} não têm horário marcado`)));
});
["quais clientes têm agendamento?", "quais clientes têm horário marcado", "me mostra as clientes com agendamento", "lista de clientes com horário marcado"].forEach((question) =>
  add("lista com agendamento", question, String(booked), (answer) => answer.includes(`, ${booked} têm`) && answer.split("\n").length === booked + 1));
["quais são os horários fixos que eu tenho de atendimento?", "quais meus horários fixos", "qual é o meu horário de atendimento?", "qual meu horário de funcionamento", "que horas eu atendo?", "quais horários eu atendo", "qual minha grade de horários", "quais são os horários padrão"].forEach((question, index) =>
  add("horários fixos", PREFIXES[index % PREFIXES.length] + question, "grade", (answer) => answer.startsWith("Seus horários de atendimento:") && answer.includes("Sábado: 07:00, 09:00") && answer.includes("Domingo: sem atendimento") && answer.includes("A partir de terça 05/01/2027: 08:30, 10:30")));
["quais os horários de atendimento no sábado", "que horas eu atendo no sábado?", "horários fixos de sábado"].forEach((question) =>
  add("horários fixos do dia", question, "07:00, 09:00", (answer) => answer.includes("26/12: 07:00, 09:00.")));

// ---------- Segunda leva: jeitos de falar, como saem do microfone ----------
const SPOKEN_PERIODS = [["hoje", TODAY, TODAY], ["amanhã", "2026-12-23", "2026-12-23"], ["na sexta", "2026-12-25", "2026-12-25"], ["semana que vem", "2026-12-28", "2027-01-03"], ["mês que vem", "2027-01-01", "2027-01-31"], ["no dia 30", "2026-12-30", "2026-12-30"]];
SPOKEN_PERIODS.forEach(([phrase, from, to]) => {
  const live = inside(from, to).filter(active);
  const single = from === to;
  const people = new Set(live.map((row) => row.client_id)).size;
  [`quem que eu vou atender ${phrase}`, `quem é que vem ${phrase}`, `me fala quem vem ${phrase}`, `quero ver minha agenda ${phrase}`, `o que eu tenho marcado ${phrase}`, `o que que eu tenho ${phrase}`, `tem alguém marcado ${phrase}?`, `tenho cliente ${phrase}?`, `quais são as minhas clientes ${phrase}`, `me passa a agenda ${phrase}`, `${phrase} quem vem`, `${phrase} eu tenho quem`]
    .forEach((question) => add("falado: agenda", question, `${live.length} linhas`, listCheck(live, single)));
  [`quantas clientes eu vou atender ${phrase}`, `quantas pessoas eu tenho ${phrase}`, `${phrase} eu tenho quantas clientes`, `quantas clientes estão marcadas ${phrase}`]
    .forEach((question) => add("falado: contar clientes", question, String(people), (answer) => answer.replace(/\d{2}\/\d{2}(\/\d{4})?/g, "").startsWith(`${people} cliente`)));
  [`quanto eu vou receber ${phrase}`, `qual a previsão de faturamento ${phrase}`, `quanto vou ganhar ${phrase}`].forEach((question) => {
    const value = br(total(inside(from, to).filter(future)));
    add("falado: previsão", question, value, (answer) => answer.includes(value));
  });
  [`quem cancelou ${phrase}`, `teve cancelamento ${phrase}?`, `quantos cancelamentos ${phrase}`].forEach((question) => {
    const count = inside(from, to).filter((row) => row.status === "cancelled").length;
    add("falado: cancelamentos", question, String(count), (answer) => count ? numberIn(answer.split(":")[0].replace(/\d{2}\/\d{2}(\/\d{4})?/g, ""), count) : /^(Não|Nenhum)/.test(answer));
  });
  [`quem ainda não confirmou ${phrase}`, `falta alguém confirmar ${phrase}?`, `quais estão pendentes de confirmação ${phrase}`].forEach((question) => {
    const count = inside(from, to).filter((row) => row.status === "pending" && !happened(row)).length;
    add("falado: confirmação", question, String(count), (answer) => count ? numberIn(answer.split(":")[0].replace(/\d{2}\/\d{2}(\/\d{4})?/g, ""), count) : /^(Não|Nenhum|Todas|Todos|Ninguém)/.test(answer));
  });
  [`tem horário ${phrase}?`, `ainda tem vaga ${phrase}`, `sobrou algum horário ${phrase}`, `que horas eu tô livre ${phrase}`, `dá pra encaixar alguém ${phrase}?`, `quantos horários eu tenho disponíveis ${phrase}`]
    .forEach((question) => add("falado: vagas", question, "resposta de vagas", (answer) => /horários? livres?|Não há horários/i.test(answer)));
});
["quem é minha próxima cliente", "qual a próxima", "quem vem agora", "quem é a próxima a chegar", "que horas é minha próxima cliente", "qual meu próximo atendimento"].forEach((question) =>
  add("falado: próxima", question, "próxima", (answer) => answer.startsWith("Próxima cliente")));
["quem foi minha última cliente", "quem eu atendi por último"].forEach((question) =>
  add("falado: última", question, "última", (answer) => answer.startsWith("Última cliente")));
["tem alguém na lista de espera?", "quem tá na lista de espera", "quantas pessoas estão esperando horário", "alguém esperando vaga?", "me mostra a lista de espera", "quantas clientes na fila de espera"].forEach((question) =>
  add("falado: espera", question, "2", (answer) => answer.startsWith("2 clientes na lista de espera")));
["quais serviços eu tenho", "o que eu ofereço de serviço", "me fala meus serviços", "quantos serviços eu tenho", "qual a tabela de preços", "quais são os preços"].forEach((question) =>
  add("falado: serviços", question, "todos", (answer) => SERVICES.every((service) => answer.includes(service.name))));
["quanto é o banho de gel", "quanto tá o banho de gel", "quanto eu cobro no banho de gel", "preço do banho de gel", "qual o valor do banho de gel"].forEach((question) =>
  add("falado: preço", question, br(8000), (answer) => answer.includes(`Banho de Gel: ${br(8000)}`)));
["quanto tempo leva o banho de gel", "o banho de gel demora quanto", "qual a duração do banho de gel"].forEach((question) =>
  add("falado: duração", question, "90 min", (answer) => answer.includes("Banho de Gel: 90 min")));
["quem tá devendo", "alguém me deve?", "tem cliente devendo?", "quem ficou de pagar", "quem ainda não me pagou"].forEach((question) =>
  add("falado: devedoras", question, br(total(debts)), (answer) => answer.includes(br(total(debts)))));
["quanto eu fiz de dinheiro esse mês", "quanto deu esse mês", "qual foi meu faturamento desse mês", "quanto eu tirei esse mês", "quanto entrou de dinheiro esse mês"].forEach((question) =>
  add("falado: faturamento", question, "valor", (answer) => answer.includes("R$")));
["qual dia eu tenho mais clientes essa semana", "qual o dia mais cheio da semana que vem", "que dia tá mais lotado esse mês"].forEach((question) =>
  add("falado: dia cheio", question, "dia", (answer) => /mais|cheio|atendimentos/.test(answer)));
["quantas clientes eu tenho no sistema", "quantas clientes já se cadastraram", "qual o total de cadastros", "quantos cadastros eu tenho"].forEach((question) =>
  add("falado: cadastro", question, String(NAMES.length), (answer) => numberIn(answer, NAMES.length)));
NAMES.slice(0, 6).forEach((name, index) => {
  const own = appointments.filter((row) => row.client_name === name);
  const unique = name.startsWith("Ana ") ? name.split(" ").slice(0, 2).join(" ") : name.split(" ")[0];
  const next = own.filter(future)[0];
  [`a ${unique} marcou alguma coisa?`, `quando que a ${unique} vem de novo`, `que horas é a ${unique}`, `a ${unique} volta quando`]
    .forEach((question) => add("falado: cliente próxima", question, next?.appointment_date ?? "sem horário", (answer) => next ? answer.includes(name) && answer.includes(dm(next.appointment_date)) : answer.includes("não tem horário marcado")));
  [`qual o telefone da ${unique}`, `me dá o contato da ${unique}`].forEach((question) => add("falado: cliente telefone", question, profiles[index].phone, (answer) => answer.includes(profiles[index].phone)));
  [`faz quanto tempo que a ${unique} não vem`, `quando a ${unique} veio aqui`].forEach((question) => add("falado: cliente última", question, "última visita", (answer) => answer.includes(name)));
});

// ---------- Terceira leva: filtros combinados, dinheiro, feriados, faltas e sequências ----------
const head = (answer: string) => answer.split("\n")[0].replace(/\d{2}\/\d{2}(\/\d{4})?/g, "").replace(/\d{2}:\d{2}/g, "");
const counted = (value: number) => (answer: string) => value ? numberIn(head(answer), value) : /^(Não|Nenhum|Ninguém|Você tem 0|0 )/.test(answer);
const THIRD = [["amanhã", "2026-12-23", "2026-12-23"], ["semana que vem", "2026-12-28", "2027-01-03"], ["esse mês", "2026-12-01", "2026-12-31"], ["mês que vem", "2027-01-01", "2027-01-31"], ["mês passado", "2026-11-01", "2026-11-30"]];
const hourOf = (row: Appointment) => Number(row.start_time.slice(0, 2));
THIRD.forEach(([phrase, from, to]) => {
  const live = inside(from, to).filter(active);
  const single = from === to;
  const past = to < TODAY;
  ([["de manhã", (h: number) => h < 12], ["à tarde", (h: number) => h >= 12 && h < 18], ["à noite", (h: number) => h >= 18]] as const).forEach(([part, fits]) => {
    const rows = live.filter((row) => fits(hourOf(row)));
    [`quem ${past ? "eu atendi" : "vem"} ${phrase} ${part}?`, `minha agenda ${phrase} ${part}`].forEach((question) => add("3: parte do dia", question, `${rows.length}`, listCheck(rows, single)));
  });
  const nine = live.filter((row) => row.start_time.startsWith("09:00"));
  [`quem ${past ? "atendi" : "vem"} ${phrase} às 9?`, `${phrase} às 9 horas quem é`].forEach((question) => add("3: hora certa", question, `${nine.length}`, listCheck(nine, single)));
  SERVICES.forEach((service) => {
    const rows = live.filter((row) => row.service_name === service.name);
    [`quem ${past ? "fez" : "vai fazer"} ${service.name.toLowerCase()} ${phrase}?`, `agenda de ${service.name.toLowerCase()} ${phrase}`].forEach((question) => add("3: por serviço", question, `${rows.length}`, listCheck(rows, single)));
    [`quantas ${service.name.toLowerCase()} eu tenho ${phrase}`, `quantos atendimentos de ${service.name.toLowerCase()} ${phrase}`].forEach((question) => add("3: contar serviço", question, `${rows.length}`, counted(rows.length)));
  });
  if (from <= TODAY) {
    const done = inside(from, to).filter((row) => row.status === "completed");
    const gel = done.filter((row) => row.service_name === "Banho de Gel");
    [`quanto faturei com banho de gel ${phrase}`, `quanto ganhei de banho de gel ${phrase}?`].forEach((question) => add("3: dinheiro por serviço", question, br(total(gel)), (answer) => answer.includes(br(total(gel)))));
    const average = done.length ? br(Math.round(total(done) / done.length)) : "0";
    [`qual meu ticket médio ${phrase}`, `qual a média por atendimento ${phrase}?`].forEach((question) => add("3: média", question, average, (answer) => answer.includes(average)));
    [`qual serviço deu mais dinheiro ${phrase}?`, `qual serviço mais faturou ${phrase}`].forEach((question) => add("3: serviço que mais rende", question, "ranking por valor", (answer) => /R\$/.test(answer) && SERVICES.some((service) => answer.includes(service.name))));
    const attended = new Set(inside(from, to).filter((row) => active(row) && happened(row)).map((row) => row.client_id)).size;
    [`quantas clientes eu atendi ${phrase}?`, `quantas pessoas passaram por aqui ${phrase}`].forEach((question) => add("3: clientes atendidas", question, String(attended), counted(attended)));
    const missed = inside(from, to).filter((row) => row.status === "no-show").length;
    [`quem faltou ${phrase}?`, `quantas faltas ${phrase}`, `alguém furou ${phrase}?`, `quem deu bolo ${phrase}`].forEach((question) => add("3: faltas", question, String(missed), counted(missed)));
  }
});
NAMES.slice(0, 6).forEach((name) => {
  const own = appointments.filter((row) => row.client_name === name);
  const unique = name.startsWith("Ana ") ? name.split(" ").slice(0, 2).join(" ") : name.split(" ")[0];
  const paid = total(own.filter((row) => row.status === "completed" && row.is_paid));
  [`quanto a ${unique} já pagou?`, `quanto a ${unique} já gastou comigo`].forEach((question) => add("3: gasto da cliente", question, br(paid), (answer) => answer.includes(br(paid))));
  const misses = own.filter((row) => row.status === "no-show").length;
  [`quantas vezes a ${unique} faltou?`, `a ${unique} já faltou alguma vez`].forEach((question) => add("3: faltas da cliente", question, String(misses), (answer) => misses ? answer.includes(name) && numberIn(head(answer), misses) : /não|nenhuma/i.test(answer)));
  const cancels = own.filter((row) => row.status === "cancelled").length;
  [`quantas vezes a ${unique} cancelou?`, `a ${unique} já cancelou`].forEach((question) => add("3: cancelamentos da cliente", question, String(cancels), (answer) => cancels ? numberIn(head(answer), cancels) : /não|nenhum/i.test(answer)));
  [`quando a ${unique} se cadastrou?`, `desde quando a ${unique} é minha cliente`].forEach((question) => add("3: cadastro da cliente", question, "data", (answer) => answer.includes("/2026")));
});
["quem gasta mais comigo?", "qual cliente mais gastou", "minhas clientes que mais pagam"].forEach((question) => add("3: quem mais gasta", question, "ranking", (answer) => /R\$/.test(answer) && answer.split("\n").length > 3));
["quem mais falta?", "qual cliente mais faltou"].forEach((question) => add("3: quem mais falta", question, "ranking", (answer) => /falt/i.test(answer) && answer.split("\n").length > 1));
["tem feriado esse mês?", "quando é o próximo feriado", "quais os feriados"].forEach((question) => add("3: feriados", question, "Natal", (answer) => answer.includes("Natal") && answer.includes("25/12")));
["quando são minhas férias?", "quando eu vou estar de férias", "que dias o salão vai estar fechado"].forEach((question) => add("3: férias", question, "04/01", (answer) => answer.includes("04/01")));
["tenho bloqueio amanhã?", "o que está bloqueado amanhã", "amanhã tem horário bloqueado?"].forEach((question) => add("3: bloqueio do dia", question, "não há", (answer) => /^(Não|Nenhum)/.test(answer)));
["tenho bloqueio na quinta?", "o que tá bloqueado dia 24"].forEach((question) => add("3: bloqueio do dia 24", question, "Véspera", (answer) => answer.includes("Véspera de Natal")));
["alguém esperando vaga amanhã?", "lista de espera de amanhã"].forEach((question) => add("3: espera do dia", question, "1", (answer) => answer.includes("Beatriz Rocha") && !answer.includes("Daniela")));
["quanto eu faturei este mês comparado com o mês passado?", "faturei mais esse mês ou no mês passado?"].forEach((question) => add("3: comparar meses", question, "dois valores", (answer) => (answer.match(/R\$/g) ?? []).length >= 2));
["qual foi o mês que mais faturei?", "qual meu melhor mês desse ano"].forEach((question) => add("3: melhor mês", question, "mês", (answer) => /(janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)/i.test(answer) && /R\$/.test(answer)));
["quantos atendimentos de cada serviço esse mês?", "separa por serviço os atendimentos do mês"].forEach((question) => add("3: por cada serviço", question, "todos", (answer) => SERVICES.every((service) => answer.includes(service.name))));
["quantos dias eu trabalho essa semana?", "quais dias tenho cliente semana que vem"].forEach((question) => add("3: dias com cliente", question, "dias", (answer) => /dia/i.test(answer)));
["quantas horas de atendimento eu tenho amanhã?"].forEach((question) => add("3: horas", question, "horas", (answer) => /\d+ ?h|hora/i.test(answer)));
["que horas termina meu último atendimento amanhã?"].forEach((question) => add("3: término", question, "hora", (answer) => /\d{2}:\d{2}/.test(answer)));
const tomorrowLive = inside("2026-12-23", "2026-12-23").filter(active);
add("3: sequência", ["quem vem amanhã?", "e à tarde?"], "tarde", listCheck(tomorrowLive.filter((row) => hourOf(row) >= 12 && hourOf(row) < 18), true));
add("3: sequência", ["quantas clientes amanhã?", "quem são?"], "lista", listCheck(tomorrowLive, true));
add("3: sequência", ["quando a Carla vem?", "qual o telefone dela?"], "telefone da Carla", (answer) => answer.includes(profiles[3].phone));
add("3: sequência", ["quando a Carla vem?", "ela está devendo?"], "pagamento da Carla", (answer) => answer.includes("Carla Mendes"));
add("3: sequência", ["qual minha próxima cliente?", "e o telefone dela?"], "telefone", (answer) => /\(48\)/.test(answer));
add("3: sequência", ["quanto custa banho de gel?", "e quanto tempo demora?"], "90 min", (answer) => answer.includes("Banho de Gel: 90 min"));

runtime.test("bateria de perguntas de consulta", async () => {
  const failures = new Map<string, Array<{ question: string; expected: string; answer: string | null }>>();
  const families = new Map<string, number>();
  for (const item of cases) {
    families.set(item.family, (families.get(item.family) ?? 0) + 1);
    if (asksForWrite(item.questions.at(-1)!)) {
      failures.set("barrada como gravação", [...(failures.get("barrada como gravação") ?? []), { question: item.questions.join(" → "), expected: "consulta", answer: "tratada como pedido de gravação" }]);
      families.set("barrada como gravação", (families.get("barrada como gravação") ?? 0) + 1);
      continue;
    }
    let answer: string | null;
    try {
      answer = await ask(...item.questions);
    } catch (error) {
      answer = `ERRO ${(error as Error).message}`;
    }
    if (answer === null || !item.check(answer)) {
      const list = failures.get(item.family) ?? [];
      list.push({ question: item.questions.join(" → "), expected: item.expected, answer });
      failures.set(item.family, list);
    }
  }
  const failed = [...failures.values()].reduce((value, list) => value + list.length, 0);
  console.log(`BATERIA total=${cases.length} certas=${cases.length - failed} falhas=${failed}`);
  for (const [family, list] of failures) {
    console.log(`\n## ${family}: ${list.length} de ${families.get(family)}`);
    for (const item of list.slice(0, Number(runtime.env.get("BATTERY_SAMPLES") ?? 4))) {
      console.log(`  P: ${item.question}\n  esperado: ${item.expected}\n  veio: ${item.answer?.slice(0, 200) ?? "(não entendeu)"}`);
    }
  }
  if (failed) throw new Error(`${failed} perguntas falharam`);
});

runtime.test("pedidos de gravação e assuntos de fora não são respondidos como consulta", async () => {
  for (const question of ["marca a Ana amanhã às 14h", "cancela o horário da Carla", "bloqueia amanhã à tarde", "remarca a Beatriz para sexta", "apaga o agendamento de hoje", "envia mensagem pra Ana", "qual a capital da França?", "me conta uma piada", "como faço uma unha de fibra?", "pode marcar a Ana amanhã às 14h?", "por favor, agenda a Carla na sexta", "preciso cancelar o horário da Beatriz"]) {
    const answer = await ask(question);
    if (/^(?:marca|cancela|bloqueia|remarca|apaga|envia|pode|por favor|preciso)/.test(question) && !asksForWrite(question)) throw new Error(`Não reconheceu o pedido de gravação: ${question}`);
    if (answer !== null) throw new Error(`${question} → ${answer}`);
  }
});

Deno.test("cada horário livre diz quais serviços cabem nele", async () => {
  const answer = await answerConsult([{ role: "user", content: "tem horário disponível amanhã?" }], {
    client: { from: () => { throw new Error("não deveria ler o banco"); } } as never,
    now: new Date("2026-12-22T14:00:00-03:00"),
    availability: () => Promise.resolve([{ date: "2026-12-23", services: [
      { service: "Esmaltação em Gel", available_times: ["07:00", "14:30", "17:00"] },
      { service: "Banho de Gel", available_times: ["07:00", "17:00"] },
    ] }]),
  });
  const expected = "qua 23/12\n  07:00, 17:00 — Esmaltação em Gel, Banho de Gel\n  14:30 — Esmaltação em Gel";
  if (!answer?.endsWith(expected)) throw new Error(String(answer));
});


Deno.test("o próximo atendimento de uma cliente é um só; no plural lista todos", async () => {
  const next = await ask("qual o próximo atendimento de Carla Mendes?");
  if (!next?.startsWith("Próximo atendimento de Carla Mendes:") || next.includes("\n")) throw new Error(String(next));
  const all = await ask("quais os horários da Carla Mendes?");
  if (!all || all.split("\n").length < 3) throw new Error(String(all));
});

Deno.test("semana dentro do mês não vira nome de cliente", async () => {
  for (const month of ["janeiro", "fevereiro", "março", "abril", "maio", "junho"]) {
    for (const phrase of [`na primeira semana de ${month}`, `na 1ª semana em ${month}`, `na última semana de ${month}`, `na primeira semana do mês de ${month}`, `em ${month}`]) {
      const answer = await ask(`quantos agendamentos eu tenho ${phrase}?`);
      if (!answer?.startsWith("Você tem ")) throw new Error(`${phrase} → ${answer}`);
    }
  }
});

Deno.test("data falada em qualquer ordem não vira nome", async () => {
  for (const question of ["tem vaga em janeiro na primeira semana", "quantas clientes eu tenho em janeiro na primeira semana", "primeira semana do ano que vem em janeiro tem vaga", "tem horário na primeira semana do ano", "tem horário livre entre janeiro e fevereiro", "quem vem em fevereiro, na segunda quinzena", "quantos agendamentos em maio no começo"]) {
    const answer = await ask(question);
    if (!answer || /Não encontrei|Não entendi/.test(answer)) throw new Error(`${question} → ${answer}`);
  }
});

Deno.test("pedir para agendar com outras palavras avisa que só consulta", () => {
  for (const question of ["Realizar um agendamento de esmaltação em gel com blindagem para Moisés no próximo dia e horário disponível.", "fazer um agendamento para Moisés amanhã", "faz um agendamento pra Ana", "lança um atendimento pra Ana", "inclui a Ana amanhã", "pode criar um bloqueio amanhã", "quero fazer um agendamento"]) {
    if (!asksForWrite(question)) throw new Error(question);
  }
  for (const question of ["faz quanto tempo que a Ana não vem?", "quantos agendamentos eu fiz ontem?", "agendamentos de hoje"]) {
    if (asksForWrite(question)) throw new Error(question);
  }
  return Promise.resolve();
});
