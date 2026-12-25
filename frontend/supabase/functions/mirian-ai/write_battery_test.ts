/** Bateria de comandos de escrita: só o entendimento, com banco falso que não grava. */
import { planWrite } from "../_shared/writeCommand.ts";

const runtime = (globalThis as unknown as { Deno: { test: (name: string, fn: () => Promise<void>) => void } }).Deno;
const NOW = new Date("2026-12-22T14:00:00-03:00"); // terça-feira

const people = [
  ["c1", "Ana Paula Souza"], ["c2", "Ana Clara Lima"], ["c3", "Carla Mendes"], ["c4", "Maria Santos"],
  ["c5", "Jéssica Oliveira"], ["c6", "Márcia Rocha"], ["c7", "Beatriz Nunes"], ["c8", "Maio Ferreira"],
].map(([id, full_name], index) => ({ id, full_name, phone: `4899999000${index}`, phone_digits: `4899999000${index}`, admin_hidden_at: null }));
const services = ["Banho de Gel", "Esmaltação em Gel", "Manutenção de Fibra", "Aplicação de Fibra"].map((name, index) => ({ id: index + 1, name, is_active: true }));
const booking = (id: string, client_id: string, date: string, time: string, status = "confirmed") =>
  ({ id, client_id, client_name: people.find((person) => person.id === client_id)!.full_name, service_name: "Banho de Gel", appointment_date: date, start_time: `${time}:00`, status, is_paid: false });
const appointments = [
  booking("a1", "c3", "2026-12-28", "09:00"), booking("a2", "c3", "2027-01-05", "13:00"),
  booking("a3", "c2", "2026-12-23", "16:00"), booking("a4", "c4", "2026-12-30", "14:00"),
  booking("a5", "c5", "2026-12-24", "11:00"), booking("p1", "c6", "2026-12-21", "10:00", "completed"),
];
const tables: Record<string, unknown[]> = {
  client_booking_base_start_minutes: [420, 540, 660, 780, 1020, 1140],
  client_profiles: people, services, appointments,
  schedule_blocks: [{ id: "b1", block_date: "2026-12-25", start_time: "14:00:00", end_time: "16:00:00" }],
  admin_list_waitlist_requests: [{ id: "w1", client_id: "c7", service_name_snapshot: "Banho de Gel", selected_date: "2026-12-31", status: "active" }],
};
const client = {
  from: (table: string) => {
    let filter: ((row: Record<string, unknown>) => boolean) | null = null;
    const query: unknown = new Proxy({}, {
      get: (_target, property: string) => {
        if (property === "then") return (resolve: (value: unknown) => void) => resolve({ data: (tables[table] ?? []).filter((row) => !filter || filter(row as Record<string, unknown>)), error: null });
        if (["insert", "update", "upsert", "delete"].includes(property)) throw new Error("o planejador tentou gravar");
        return (column?: string, value?: unknown) => {
          if (property === "eq" && column === "phone_digits") filter = (row) => row.phone_digits === value;
          return query;
        };
      },
    });
    return query;
  },
  rpc: (name: string) => Promise.resolve({ data: tables[name] ?? [], error: null }),
} as never;

type Expect = { name?: string | null; ask?: RegExp; args?: Record<string, unknown> };
type Case = { area: string; turns: string[]; expect: Expect };
const cases: Case[] = [];
// Turnos alternam: fala, resposta da assistente, fala.
const add = (area: string, turns: string | string[], expect: Expect) => cases.push({ area, turns: [turns].flat(), expect });

const DATES: Array<[string, string]> = [
  ["amanhã", "2026-12-23"], ["depois de amanhã", "2026-12-24"], ["quinta", "2026-12-24"], ["sexta-feira", "2026-12-25"],
  ["no sábado", "2026-12-26"], ["segunda", "2026-12-28"], ["dia 30", "2026-12-30"], ["no dia 30/12", "2026-12-30"],
  ["30 de dezembro", "2026-12-30"], ["dia 4", "2027-01-04"], ["4 de janeiro", "2027-01-04"], ["no próximo sábado", "2026-12-26"],
  ["sábado, dia 26", "2026-12-26"], ["hoje", "2026-12-22"],
];
const TIMES: Array<[string, string]> = [
  ["às 9", "09:00"], ["às 9h", "09:00"], ["às 9 horas", "09:00"], ["às 09:00", "09:00"], ["às nove horas", "09:00"],
  ["às 9 da manhã", "09:00"], ["às 14h30", "14:30"], ["às 14:30", "14:30"], ["às 2 da tarde", "14:00"], ["às 2", "14:00"],
  ["9 horas", "09:00"], ["às 11:00", "11:00"], ["às onze", "11:00"], ["às nove e meia", "09:30"], ["ao meio-dia", "12:00"], ["às 5 da manhã", "05:00"],
];
const WHO: Array<[string, string]> = [["a Carla", "c3"], ["a Carla Mendes", "c3"], ["a Jéssica", "c5"], ["a jessica", "c5"], ["a Márcia", "c6"], ["a Maria", "c4"], ["a Ana Clara", "c2"], ["a Ana Paula", "c1"], ["a Beatriz", "c7"], ["a Maio", "c8"]];
const SERVICES: Array<[string, string]> = [["banho de gel", "Banho de Gel"], ["esmaltação em gel", "Esmaltação em Gel"], ["manutenção de fibra", "Manutenção de Fibra"], ["aplicação de fibra", "Aplicação de Fibra"], ["manutenção", "Manutenção de Fibra"], ["esmaltação", "Esmaltação em Gel"]];
const BOOK = ["marca", "marcar", "marque", "agenda", "agendar", "agende", "encaixa", "por favor, agendar", "quero marcar", "pode agendar"];
const pick = <T>(list: T[], index: number) => list[index % list.length];

// Marcar: varre datas, horas, verbos, clientes e serviços.
for (let index = 0; index < 160; index++) {
  const [date, isoDate] = pick(DATES, index);
  const [time, hhmm] = pick(TIMES, index * 7 + Math.floor(index / 16));
  const [who, clientId] = pick(WHO, index * 3);
  const [service, serviceName] = pick(SERVICES, index * 5);
  const verb = pick(BOOK, index);
  const text = [
    `${verb} ${who} ${service} ${date} ${time}`,
    `${verb} ${service} para ${who} ${date} ${time}`,
    `${verb} ${who} ${date} ${time}, ${service}.`,
    `${verb} um horário para ${who} ${date} ${time} ${service}`,
  ][index % 4];
  add("marcar", text, { name: "create_appointment", args: { client_id: clientId, service_name: serviceName, date: isoDate, time: hhmm } });
}
// Marcar aos poucos.
for (let index = 0; index < 60; index++) {
  const [date, isoDate] = pick(DATES, index);
  const [time, hhmm] = pick(TIMES, index);
  const [service, serviceName] = pick(SERVICES, index);
  const expect = { name: "create_appointment", args: { client_id: "c3", service_name: serviceName, date: isoDate, time: hhmm } };
  if (index % 3 === 0) add("aos poucos", [`agendar a Carla ${date} ${time}`, "Qual serviço para Carla Mendes?", service], expect);
  if (index % 3 === 1) add("aos poucos", [`agendar a Carla ${date} ${service}`, "A que horas?", time.replace(/^(às|ao) /, "")], expect);
  if (index % 3 === 2) add("aos poucos", [`agendar a Carla ${service}`, "Para qual dia devo marcar Carla Mendes?", date, "A que horas?", time], expect);
}
// Remarcar e cancelar.
for (const verb of ["remarca", "remarcar", "reagendar", "muda", "mudar", "altera", "alterar", "passa", "transfere"]) {
  for (const [index, [date, isoDate]] of DATES.slice(0, 8).entries()) {
    const [time, hhmm] = pick(TIMES, index);
    add("remarcar", `${verb} a Jéssica para ${date} ${time}`, { name: "update_appointment", args: { appointment_id: "a5", date: isoDate, time: hhmm } });
  }
}
for (const verb of ["cancela", "cancelar", "cancele", "desmarca", "desmarcar", "pode cancelar", "quero desmarcar"]) {
  add("cancelar", `${verb} a Jéssica`, { name: "cancel_appointment", args: { appointment_id: "a5" } });
  add("cancelar", `${verb} o horário da Jéssica de quinta`, { name: "cancel_appointment", args: { appointment_id: "a5" } });
  add("cancelar", `${verb} a Carla do dia 28`, { name: "cancel_appointment", args: { appointment_id: "a1" } });
  add("cancelar", `${verb} o agendamento da Ana Clara de amanhã`, { name: "cancel_appointment", args: { appointment_id: "a3" } });
  add("cancelar", `${verb} a Carla`, { ask: /Qual deles/ });
}
// Bloquear.
for (const verb of ["bloqueia", "bloquear", "bloqueie", "fecha", "fechar", "bloquear horário", "bloqueia o horário"]) {
  for (const [index, [date, isoDate]] of DATES.slice(0, 7).entries()) {
    const variants: Array<[string, string, string]> = [["das 14 às 16", "14:00", "16:00"], ["das 9h às 12h", "09:00", "12:00"], ["às 11", "11:00", "13:00"], ["11 horas", "11:00", "13:00"], ["o dia todo", "00:00", "23:59"], ["das 2 às 4", "14:00", "16:00"], ["das onze às treze", "11:00", "13:00"]];
    const [when, start, end] = pick(variants, index + verb.length);
    add("bloquear", `${verb} ${date} ${when}`, { name: "create_schedule_block", args: { date: isoDate, start_time: start, end_time: end } });
  }
}
for (const said of ["motivo médico", "porque vou ao médico", "motivo retorno Zanol", "motivo curso"]) {
  add("motivo", `bloquear amanhã das 14 às 16 ${said}`, { name: "create_schedule_block", args: { date: "2026-12-23", start_time: "14:00", end_time: "16:00" } });
  add("motivo", ["bloquear amanhã", "De que horas até que horas?", said, "De que horas até que horas?", "das 14 às 16"], { name: "create_schedule_block", args: { start_time: "14:00", end_time: "16:00" } });
}
// Criar horário na grade.
for (const verb of ["criar um horário", "cria horário novo", "abrir horário", "abre o horário", "libera o horário", "adicionar um horário", "quero criar um horário novo"]) {
  for (const [date, isoDate] of [["sábado", "2026-12-26"], ["amanhã", "2026-12-23"], ["dia 30", "2026-12-30"]]) {
    add("abrir", `${verb} ${date} às 5 da manhã`, { name: "set_schedule_time_override", args: { date: isoDate, time: "05:00", is_available: true } });
  }
}
for (const verb of ["fecha o horário", "fechar o horário", "tira o horário", "remove o horário", "excluir o horário"]) {
  add("fechar", `${verb} das 18 de amanhã`, { name: "set_schedule_time_override", args: { date: "2026-12-23", time: "18:00", is_available: false } });
}
add("abrir", "criar um horário novo de agendamento no sábado às 5 horas da manhã", { name: "set_schedule_time_override", args: { date: "2026-12-26", time: "05:00" } });
// Cadastrar.
const PHONES = ["48 99999 1234", "48999991234", "(48) 99999-1234", "489 9999 1234", "48 9 99 99 12 34", "DDD 48 número 99999 1234", "99999 1234", "99999-1234", "48, 99999, 1234", "quatro oito nove nove nove nove nove um dois três quatro", "+55 48 99999-1234"];
for (const [index, name] of ["Maria Helena", "João", "Pedro Alves", "Luana", "Sofia Reis", "Rafaela"].entries()) {
  for (const [other, phone] of PHONES.entries()) {
    const lead = pick(["cadastrar cliente", "cadastrar cliente nova", "Cadastrar novo cliente.", "cadastra a cliente", "adicionar cliente"], index + other);
    const expect = { name: "create_client", args: { full_name: name, phone_digits: "48999991234" } };
    add("cadastrar", `${lead} ${name} ${pick(["telefone", "número", "celular", ""], other)} ${phone}`, expect);
    if (other % 3 === 0) add("cadastrar", [`${lead} ${name}`, `Qual o telefone de ${name}, com DDD?`, phone], expect);
  }
}
// Lista de espera.
for (const verb of ["coloca", "colocar", "adiciona", "incluir", "bota", "põe"]) {
  for (const [index, [date, isoDate]] of DATES.slice(0, 6).entries()) {
    const [service, serviceName] = pick(SERVICES, index + verb.length);
    add("espera", `${verb} a Carla na lista de espera ${date} ${service} às 17`, { name: "create_waitlist_request", args: { client_id: "c3", selected_date: isoDate, service_id: services.find((item) => item.name === serviceName)!.id } });
  }
}
add("espera", ["colocar a Ana Clara na lista de espera", "Qual serviço para Ana Clara Lima?", "manutenção de fibra", "Para qual dia?", "31 de dezembro", "Em quais horários Ana Clara Lima pode?", "17 e 19"], { name: "create_waitlist_request", args: { client_id: "c2", service_id: 3, selected_date: "2026-12-31" } });
for (const verb of ["tira", "tirar", "remove", "retirar", "exclui", "cancela"]) add("sair da espera", `${verb} a Beatriz da lista de espera`, { name: "cancel_waitlist_request", args: { request_id: "w1" } });
// Demais ações.
for (const said of ["desbloqueia sexta", "desbloquear o dia 25", "libera o bloqueio de sexta", "cancela o bloqueio", "tira o bloqueio de sexta", "remove o bloqueio do dia 25", "desbloquear horário", "desbloqueie o horário do dia 25", "desbloqueio o horário do dia 25", "desbloquei o horário de sexta", "desbloqueei o dia 25", "destrave sexta"]) add("desbloquear", said, { name: "remove_schedule_block", args: { block_id: "b1" } });
for (const said of ["marca a Márcia como pago", "marcar a Márcia como paga", "registra o pagamento da Márcia", "marca o atendimento da Márcia como pago", "anota que a Márcia está paga"]) add("pagamento", said, { name: "set_appointment_paid", args: { appointment_id: "p1", is_paid: true } });
for (const said of ["apaga o agendamento da Jéssica", "excluir o agendamento da Jéssica de quinta", "apagar o horário da Jéssica"]) add("apagar", said, { name: "delete_appointment", args: { appointment_id: "a5" } });
for (const said of ["troca o horário da Jéssica com o da Ana Clara", "trocar a Jéssica com a Ana Clara", "inverte o horário da Jéssica com o da Ana Clara"]) add("trocar", said, { name: "swap_appointments", args: { first_appointment_id: "a5", second_appointment_id: "a3" } });
for (const [said, args] of [
  ["muda o preço do banho de gel para 95", { price_cents: 9500 }], ["alterar o valor do banho de gel para 95 reais", { price_cents: 9500 }], ["mudar o preço do banho de gel para R$ 95,50", { price_cents: 9550 }],
  ["muda a duração do banho de gel para 2 horas", { duration_minutes: 120 }], ["altera a duração do banho de gel para uma hora e meia", { duration_minutes: 90 }],
  ["desativa o serviço banho de gel", { is_active: false }], ["ativar o serviço banho de gel", { is_active: true }],
] as Array<[string, Record<string, unknown>]>) add("serviço", said, { name: "update_service", args: { service_id: 1, ...args } });
for (const said of ["cria o serviço Spa das Mãos, 60 minutos, por 80 reais", "criar serviço Spa das Mãos com 1 hora por 80", "cadastrar o serviço Spa das Mãos de 60 minutos preço 80 reais", "novo serviço Spa das Mãos 1 hora 80 reais"]) add("serviço", said, { name: "create_service", args: { duration_minutes: 60, price_cents: 8000 } });
add("serviço", "cria o serviço Spa das Mãos 60 minutos por 79,90", { name: "create_service", args: { price_cents: 7990 } });
add("serviço", "cria o serviço Spa das Mãos 60 minutos por R$ 120,00", { name: "create_service", args: { price_cents: 12000 } });
add("marcar", "marca a Maio banho de gel dia 30 de maio às 9", { name: "create_appointment", args: { client_id: "c8", date: "2027-05-30" } });
for (const said of ["muda o telefone da Carla para 48 98888-7777", "altera o número da Carla para 48988887777", "atualizar o telefone da Carla para 48 9 8888 7777"]) add("cadastro", said, { name: "update_client_profile", args: { client_id: "c3" } });
for (const said of ["oculta a cliente Carla", "ocultar o cadastro da Carla", "remove a cliente Carla", "excluir cliente Carla"]) add("ocultar", said, { name: "hide_client_from_admin_list", args: { client_id: "c3" } });
// O que NÃO pode virar comando.
for (const said of [
  "quem vem amanhã?", "minha agenda de sexta", "horários livres essa semana", "quais horários tenho disponível amanhã?", "quantos cancelaram esse mês?", "tem bloqueio amanhã?",
  "quanto faturei hoje?", "a Carla está marcada quando?", "quantas clientes tenho na lista de espera?", "quem pagou hoje?", "qual o telefone da Carla?", "o que tenho sábado de manhã?",
  "bom dia", "obrigada", "quanto custa o banho de gel?", "quando a Jéssica vem?", "a Márcia já pagou?", "quantas vezes a Carla desmarcou?",
]) add("consulta", said, { name: null });
for (const said of ["a Carla pagou?", "a Jéssica desmarcou?", "quem desmarcou hoje", "quem já pagou", "a Jéssica vai vir amanhã?", "o que a Carla vai fazer amanhã", "tem cliente nova essa semana", "quantas clientes novas esse mês"]) add("consulta", said, { name: null });
add("ainda não faz", "transfere o horário da Carla para a Ana Clara", { name: null });
for (const later of ["esquece", "deixa pra lá", "não", "nada", "quem vem amanhã?", "quantas tenho hoje"]) add("desistência", ["marca a Carla amanhã às 9", "Qual serviço para Carla Mendes?", later], { name: null });
// Ambíguos: tem que perguntar, nunca adivinhar.
for (const verb of BOOK) {
  add("ambíguo", `${verb} a Ana amanhã às 9 banho de gel`, { ask: /mais de uma cliente/ });
  add("ambíguo", `${verb} a Joana amanhã às 9 banho de gel`, { ask: /qual cliente/i });
  add("ambíguo", `${verb} a Carla amanhã às 9 fibra`, { ask: /Qual serviço/ });
}

add("fala solta", "Mirian, marca pra mim a Carla amanhã às 9 pra fazer banho de gel", { name: "create_appointment", args: { client_id: "c3", service_name: "Banho de Gel", date: "2026-12-23", time: "09:00" } });
add("fala solta", "coloca a Carla amanhã às 9 banho de gel", { name: "create_appointment", args: { client_id: "c3", service_name: "Banho de Gel", date: "2026-12-23", time: "09:00" } });
add("fala solta", "bota a Carla na agenda amanhã às 9 banho de gel", { name: "create_appointment", args: { client_id: "c3", service_name: "Banho de Gel", date: "2026-12-23", time: "09:00" } });
add("fala solta", "a Carla vai fazer banho de gel amanhã às 9, marca aí", { name: "create_appointment", args: { client_id: "c3", service_name: "Banho de Gel", date: "2026-12-23", time: "09:00" } });
add("fala solta", "preciso que você marque a Carla amanhã às 9 banho de gel", { name: "create_appointment", args: { client_id: "c3", service_name: "Banho de Gel", date: "2026-12-23", time: "09:00" } });
add("fala solta", "oi, tudo bem? marca a Carla amanhã às 9 banho de gel", { name: "create_appointment", args: { client_id: "c3", service_name: "Banho de Gel", date: "2026-12-23", time: "09:00" } });
add("fala solta", "marca aí a Carla banho de gel amanhã de manhã às 9", { name: "create_appointment", args: { client_id: "c3", service_name: "Banho de Gel", date: "2026-12-23", time: "09:00" } });
add("fala solta", "marca a Carla amanhã 9 da manhã banho de gel por favor", { name: "create_appointment", args: { client_id: "c3", service_name: "Banho de Gel", date: "2026-12-23", time: "09:00" } });
add("fala solta", "faz um agendamento para a Carla amanhã às 9 banho de gel", { name: "create_appointment", args: { client_id: "c3", service_name: "Banho de Gel", date: "2026-12-23", time: "09:00" } });
add("fala solta", "agendamento novo: Carla, banho de gel, amanhã, 9 horas", { name: "create_appointment", args: { client_id: "c3", service_name: "Banho de Gel", date: "2026-12-23", time: "09:00" } });
add("fala solta", "marca a Carla pro dia 30 às 9 banho de gel", { name: "create_appointment", args: { client_id: "c3", service_name: "Banho de Gel", date: "2026-12-30", time: "09:00" } });
add("fala solta", "marca a Carla na sexta que vem às 9 banho de gel", { name: "create_appointment", args: { client_id: "c3", service_name: "Banho de Gel", date: "2026-12-25", time: "09:00" } });
add("fala solta", "a Jéssica desmarcou", { name: "cancel_appointment", args: { appointment_id: "a5" } });
add("fala solta", "a Jéssica não vai poder vir, cancela", { name: "cancel_appointment", args: { appointment_id: "a5" } });
add("fala solta", "tira a Jéssica da agenda", { name: "cancel_appointment", args: { appointment_id: "a5" } });
add("fala solta", "desmarca pra mim a Jéssica", { name: "cancel_appointment", args: { appointment_id: "a5" } });
add("fala solta", "joga a Jéssica para sexta às 9", { name: "update_appointment", args: { appointment_id: "a5", date: "2026-12-25", time: "09:00" } });
add("fala solta", "a Jéssica quer mudar para sexta às 9", { name: "update_appointment", args: { appointment_id: "a5", date: "2026-12-25", time: "09:00" } });
add("fala solta", "troca o dia da Jéssica para sexta às 9", { name: "update_appointment", args: { appointment_id: "a5", date: "2026-12-25", time: "09:00" } });
add("fala solta", "não vou atender amanhã das 14 às 16", { name: "create_schedule_block", args: { date: "2026-12-23", start_time: "14:00", end_time: "16:00" } });
add("fala solta", "reserva amanhã das 14 às 16 pra mim", { name: "create_schedule_block", args: { date: "2026-12-23", start_time: "14:00", end_time: "16:00" } });
add("fala solta", "amanhã das 14 às 16 bloqueia", { name: "create_schedule_block", args: { date: "2026-12-23", start_time: "14:00", end_time: "16:00" } });
add("fala solta", "a Márcia pagou", { name: "set_appointment_paid", args: { appointment_id: "p1" } });
add("fala solta", "a Márcia já me pagou, marca aí", { name: "set_appointment_paid", args: { appointment_id: "p1" } });
add("fala solta", "dá baixa no pagamento da Márcia", { name: "set_appointment_paid", args: { appointment_id: "p1" } });
add("fala solta", "cliente nova: Luana, 48 99999 1234", { name: "create_client", args: { full_name: "Luana", phone_digits: "48999991234" } });
add("fala solta", "salva o contato da cliente Luana 48 99999 1234", { name: "create_client", args: { full_name: "Luana", phone_digits: "48999991234" } });
add("fala solta", "tenho uma cliente nova, Luana, telefone 48 99999 1234", { name: "create_client", args: { full_name: "Luana", phone_digits: "48999991234" } });
add("fala solta", "deixa a Carla na espera pra sexta às 17, banho de gel", { name: "create_waitlist_request", args: { client_id: "c3", selected_date: "2026-12-25" } });
add("fala solta", "a Carla quer entrar na lista de espera de banho de gel na sexta de manhã", { name: "create_waitlist_request", args: { client_id: "c3", selected_date: "2026-12-25" } });

runtime.test("bateria de escrita", async () => {
  const failures: string[] = [];
  const byArea = new Map<string, number>();
  for (const item of cases) {
    let got: { name?: string; args?: Record<string, unknown>; clarification?: string } | null;
    try {
      got = await planWrite(item.turns.map((content, index) => ({ role: index % 2 ? "assistant" : "user", content })), { client, now: NOW }) as typeof got;
    } catch (error) {
      got = { clarification: `ERRO ${(error as Error).message}` };
    }
    const { name, ask, args } = item.expect;
    const ok = name === null ? got === null
      : ask ? ask.test(got?.clarification ?? "")
      : got?.name === name && Object.entries(args ?? {}).every(([key, value]) => got?.args?.[key] === value);
    if (!ok) {
      byArea.set(item.area, (byArea.get(item.area) ?? 0) + 1);
      failures.push(`[${item.area}] ${item.turns.filter((_, index) => !(index % 2)).join(" / ")} => ${got === null ? "null" : got.clarification?.split("\n")[0] ?? `${got.name} ${JSON.stringify(got.args)}`}`);
    }
  }
  console.log(`BATERIA ESCRITA total=${cases.length} certos=${cases.length - failures.length} falhas=${failures.length}`);
  if (failures.length) {
    console.log(JSON.stringify([...byArea]));
    // Alguns exemplos de cada área, para corrigir.
    const shown = new Map<string, number>();
    for (const line of failures) {
      const area = line.slice(0, line.indexOf("]"));
      shown.set(area, (shown.get(area) ?? 0) + 1);
      if (shown.get(area)! <= 40) console.log(line);
    }
    throw new Error(`${failures.length} comandos falharam`);
  }
});
