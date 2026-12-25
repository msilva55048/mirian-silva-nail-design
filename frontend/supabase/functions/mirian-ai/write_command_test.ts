import { planWrite } from "../_shared/writeCommand.ts";

const runtime = (globalThis as unknown as { Deno: { test: (name: string, fn: () => Promise<void>) => void } }).Deno;
const NOW = new Date("2026-12-22T14:00:00-03:00");
const people = [
  { id: "c1", full_name: "Ana Paula Souza", phone: "48999990001", admin_hidden_at: null },
  { id: "c2", full_name: "Ana Clara Lima", phone: "48999990002", admin_hidden_at: null },
  { id: "c3", full_name: "Carla Mendes", phone: "48999990003", admin_hidden_at: null },
  { id: "c4", full_name: "Maio Ferreira", phone: null, admin_hidden_at: null },
];
const services = ["Banho de Gel", "Esmaltação em Gel", "Manutenção de Fibra", "Aplicação de Fibra"].map((name) => ({ name, is_active: true }));
const booking = (id: string, client_id: string, date: string, time: string) =>
  ({ id, client_id, client_name: people.find((person) => person.id === client_id)!.full_name, service_name: "Banho de Gel", appointment_date: date, start_time: `${time}:00`, status: "confirmed" });
const appointments = [booking("a1", "c3", "2026-12-28", "09:00"), booking("a2", "c3", "2027-01-05", "13:00"), booking("a3", "c2", "2026-12-23", "16:00")];
services.forEach((service, index) => Object.assign(service, { id: index + 1 }));
const tables: Record<string, unknown[]> = {
  client_booking_base_start_minutes: [420, 540, 660, 780, 1020, 1140],
  client_profiles: people, services, appointments,
  schedule_blocks: [{ id: "b1", block_date: "2026-12-25", start_time: "14:00:00", end_time: "16:00:00" }],
  admin_list_waitlist_requests: [{ id: "w1", client_id: "c3", service_name_snapshot: "Banho de Gel", selected_date: "2026-12-30", status: "active" }],
};
appointments.push({ ...booking("a4", "c3", "2026-12-21", "10:00"), status: "completed" });
// Banco falso: qualquer método de gravação quebra o teste.
const client = {
  from: (table: string) => {
    const query = new Proxy({}, {
      get: (_target, property: string) => {
        if (property === "then") return (resolve: (value: unknown) => void) => resolve({ data: tables[table] ?? [], error: null });
        if (["insert", "update", "upsert", "delete"].includes(property)) throw new Error("o planejador tentou gravar");
        return () => query;
      },
    });
    return query;
  },
  rpc: (name: string) => Promise.resolve({ data: tables[name] ?? [], error: null }),
} as never;

const plan = (...turns: string[]) =>
  planWrite(turns.map((content, index) => ({ role: index % 2 ? "assistant" : "user", content })), { client, now: NOW });

const same = (actual: unknown, expected: Record<string, unknown>, label: string) => {
  const value = actual as { name?: string; args?: Record<string, unknown>; clarification?: string } | null;
  for (const [key, wanted] of Object.entries(expected)) {
    const got = key === "name" ? value?.name : key === "ask" ? value?.clarification : value?.args?.[key];
    const ok = wanted instanceof RegExp ? wanted.test(String(got)) : got === wanted;
    if (!ok) throw new Error(`${label}: ${key} esperado ${wanted}, veio ${JSON.stringify(value)}`);
  }
};

runtime.test("marcar: monta a proposta com cliente, serviço, dia e hora", async () => {
  for (const command of [
    "marca a Carla banho de gel dia 30 às 9", "Marcar um horário para Carla Mendes, banho de gel, amanhã às 14h30.",
    "agenda banho de gel para a Carla na quinta às 2 da tarde", "por favor, encaixa a Carla amanhã 16 horas banho de gel",
  ]) same(await plan(command), { name: "create_appointment", client_id: "c3", service_name: "Banho de Gel" }, command);
  same(await plan("marca a Carla banho de gel dia 4 de janeiro às 9 da manhã"), { date: "2027-01-04", time: "09:00" }, "data por extenso");
  same(await plan("marca a Ana Clara manutenção amanhã às 2 da tarde"), { client_id: "c2", service_name: "Manutenção de Fibra", time: "14:00" }, "tarde");
});

runtime.test("marcar: pergunta o que falta e aceita a resposta curta", async () => {
  same(await plan("marca a Ana amanhã às 9"), { ask: /mais de uma cliente/ }, "duas Anas");
  same(await plan("marca a Joana amanhã às 9 banho de gel"), { ask: /qual cliente/i }, "desconhecida");
  same(await plan("marca a Carla amanhã às 9"), { ask: /Qual serviço/ }, "sem serviço");
  same(await plan("marca a Carla banho de gel às 9"), { ask: /qual dia/ }, "sem dia");
  same(await plan("marca a Carla banho de gel amanhã"), { ask: /que horas/ }, "sem hora");
  same(await plan("marca a Carla amanhã às 9", "Qual serviço para Carla Mendes?", "banho de gel"), { name: "create_appointment", time: "09:00" }, "resposta");
});

runtime.test("remarcar e cancelar: acham o agendamento certo ou perguntam", async () => {
  same(await plan("cancela o horário da Ana Clara"), { name: "cancel_appointment", appointment_id: "a3" }, "um só");
  same(await plan("desmarca a Carla do dia 28"), { name: "cancel_appointment", appointment_id: "a1" }, "pelo dia");
  same(await plan("cancela a Carla"), { ask: /Qual deles/ }, "dois horários");
  same(await plan("cancela a Carla", "Carla Mendes tem estes horários: ... Qual deles? Diga o dia.", "dia 5 de janeiro"), { appointment_id: "a2" }, "resposta");
  same(await plan("Alterar agendamento da Ana Clara para o dia 4 às 9 horas da manhã."), { name: "update_appointment", appointment_id: "a3", date: "2027-01-04", time: "09:00" }, "frase do teste real");
  same(await plan("remarca a Carla do dia 28 para o dia 30 às 10"), { appointment_id: "a1", date: "2026-12-30", time: "10:00" }, "de um dia para outro");
  same(await plan("passa a Ana Clara para as 17h"), { appointment_id: "a3", date: "2026-12-23", time: "17:00" }, "só hora");
  same(await plan("remarca a Ana Clara"), { ask: /qual dia e horário/ }, "sem destino");
});

runtime.test("bloquear: intervalo, dia todo, motivo e o que falta", async () => {
  same(await plan("bloqueia amanhã das 14 às 16"), { name: "create_schedule_block", date: "2026-12-23", start_time: "14:00", end_time: "16:00" }, "intervalo");
  same(await plan("bloquear o dia 30 o dia todo"), { date: "2026-12-30", start_time: "00:00", end_time: "23:59" }, "dia todo");
  same(await plan("fecha a sexta das 9h às 12h porque vou ao médico"), { start_time: "09:00", end_time: "12:00", reason: /médico/i }, "motivo");
  same(await plan("bloqueia das 14 às 16"), { ask: /Qual dia/ }, "sem dia");
  same(await plan("bloqueia amanhã"), { ask: /que horas/ }, "sem hora");
});

runtime.test("auditoria: hora sem período, outros pedidos, pergunta no meio e desistência", async () => {
  same(await plan("marca a Carla banho de gel amanhã às 2"), { time: "14:00" }, "às 2");
  same(await plan("bloqueia amanhã das 2 às 4"), { start_time: "14:00", end_time: "16:00" }, "das 2 às 4");
  for (const later of ["quem vem amanhã?", "quantas tenho hoje", "esquece", "deixa pra lá"]) {
    if (await plan("marca a Carla amanhã às 9", "Qual serviço para Carla Mendes?", later) !== null) throw new Error(later);
  }
});

runtime.test("a hora ditada de qualquer jeito não repete a pergunta", async () => {
  for (const hour of ["11:00", "11", "onze", "às onze", "onze horas", "11 hs", "às 11 horas", "11h"]) {
    same(await plan("marca a Carla banho de gel amanhã", "A que horas, qua 23/12?", hour), { time: "11:00" }, hour);
  }
  same(await plan("marca a Carla amanhã às 11:00", "Qual serviço para Carla Mendes?", "banho de gel"), { time: "11:00" }, "11:00 no primeiro pedido");
  same(await plan("marca a Carla banho de gel amanhã às 11:30"), { time: "11:30" }, "11:30");
  same(await plan("agendar a Carla amanhã onze horas", "Qual serviço para Carla Mendes?", "banho de gel"), { time: "11:00" }, "por extenso");
});

runtime.test("bloqueio: o motivo dito antes das horas não apaga o horário", async () => {
  const asked = "De que horas até que horas? Ou diga o dia todo.";
  const wanted = { name: "create_schedule_block", date: "2026-12-23", start_time: "11:00", end_time: "12:00", reason: "retorno Zanol" };
  same(await plan("Bloquear horário amanhã, 11 horas.", asked, "Motivo, motivo retorno Zanol.", asked, "Das 11 às 12."), { ...wanted, reason: /retorno Zanol/ }, "conversa real");
  same(await plan("bloquear amanhã", asked, "motivo retorno Zanol", asked, "das 11 às 12", asked, "das 11 às 12"), wanted, "repetido");
  same(await plan("bloquear amanhã das 11 às 12 motivo retorno Zanol"), wanted, "motivo no fim");
  same(await plan("bloqueia motivo retorno Zanol amanhã das 11 às 12"), wanted, "motivo no começo");
});

runtime.test("bloqueio: um horário só vale as 2 horas do atendimento", async () => {
  for (const said of ["bloquear horário amanhã 11 horas", "bloqueia o horário das 11 amanhã", "bloqueia amanhã às 11"]) {
    same(await plan(said), { start_time: "11:00", end_time: "13:00" }, said);
  }
  same(await plan("bloquear horário amanhã 11 horas", "Confira os detalhes da proposta e confirme para executar.", "Motivo retorno Zanol."), { start_time: "11:00", end_time: "13:00", reason: /retorno Zanol/ }, "motivo depois");
});

runtime.test("criar um horário novo abre a grade", async () => {
  for (const said of ["Criar um horário no sábado, dia 26 às 5 da manhã.", "Criar horário novo no sábado, 5 horas da manhã.", "cria um horário extra dia 26 às 5 da manhã", "abrir horário sábado às 5 da manhã"]) {
    same(await plan(said), { name: "set_schedule_time_override", date: "2026-12-26", time: "05:00", is_available: true }, said);
  }
});

runtime.test("perguntas de consulta não viram comando", async () => {
  for (const question of ["quem vem amanhã?", "minha agenda de sexta", "horários livres essa semana", "quantos cancelaram esse mês?", "tem bloqueio amanhã?"]) {
    if (await plan(question) !== null) throw new Error(question);
  }
});

runtime.test("demais ações do painel", async () => {
  same(await plan("cadastrar cliente João da Silva telefone 48 99999-1234"), { name: "create_client", full_name: "João Da Silva", phone_digits: "48999991234" }, "cadastro");
  same(await plan("cadastrar cliente João"), { ask: /telefone de João/ }, "sem telefone");
  same(await plan("cadastrar cliente João", "Qual o telefone de João, com DDD?", "48 99999 1234"), { name: "create_client", full_name: "João" }, "telefone depois");
  for (const phone of ["48 9 99 99 12 34", "DDD 48 número 99999-1234", "é 48999991234", "(48) 99999.1234"]) {
    same(await plan("cadastrar cliente Pedro", "Qual o telefone de Pedro, com DDD?", phone), { name: "create_client", full_name: "Pedro", phone_digits: "48999991234" }, phone);
  }
  same(await plan("cadastrar cliente Pedro", "Qual o telefone de Pedro, com DDD?", "99999 1234", "Qual o telefone de Pedro, com DDD?", "48 99999 1234"), { full_name: "Pedro", phone_digits: "48999991234" }, "corrigido");
  same(await plan("cadastrar cliente Pedro", "Qual o telefone de Pedro, com DDD?", "99999 1234"), { full_name: "Pedro", phone_digits: "48999991234" }, "sem área");
  same(await plan("Cadastrar cliente nova. Maria. Telefone 489 9999 8888."), { full_name: "Maria", phone_digits: "48999998888" }, "nova não é nome");
  same(await plan("cadastrar cliente nova Maria telefone quatro oito nove nove nove nove nove oito oito oito oito"), { full_name: "Maria", phone_digits: "48999998888" }, "por extenso");
  same(await plan("cadastrar cliente nova Maria telefone 489, 9999, 8888"), { full_name: "Maria", phone_digits: "48999998888" }, "vírgulas");
  same(await plan("coloca a Carla na lista de espera de banho de gel para sexta às 17"), { name: "create_waitlist_request", client_id: "c3", service_id: 1, selected_date: "2026-12-25" }, "espera");
  same(await plan("tira a Carla da lista de espera"), { name: "cancel_waitlist_request", request_id: "w1" }, "sair da espera");
  same(await plan("desbloqueia sexta"), { name: "remove_schedule_block", block_id: "b1" }, "desbloquear");
  same(await plan("cancela o bloqueio de sexta"), { name: "remove_schedule_block", block_id: "b1" }, "cancelar bloqueio");
  same(await plan("libera o horário das 18 de amanhã"), { name: "set_schedule_time_override", time: "18:00", is_available: true }, "abrir");
  same(await plan("fecha o horário das 14 de amanhã"), { name: "set_schedule_time_override", is_available: false }, "fechar");
  same(await plan("marca a Carla como pago"), { name: "set_appointment_paid", appointment_id: "a4", is_paid: true }, "pago");
  same(await plan("troca o horário da Carla do dia 28 com o da Ana Clara"), { name: "swap_appointments", first_appointment_id: "a1", second_appointment_id: "a3" }, "trocar");
  same(await plan("apaga o agendamento da Carla do dia 28"), { name: "delete_appointment", appointment_id: "a1", expected_status: "confirmed" }, "apagar");
  same(await plan("cria o serviço Spa das Mãos com 1 hora por 80 reais"), { name: "create_service", duration_minutes: 60, price_cents: 8000 }, "serviço novo");
  same(await plan("muda o preço do banho de gel para 95"), { name: "update_service", service_id: 1, price_cents: 9500 }, "preço");
  same(await plan("muda a duração do banho de gel para 90 minutos"), { name: "update_service", duration_minutes: 90 }, "duração");
  same(await plan("desativa o serviço banho de gel"), { name: "update_service", is_active: false }, "desativar");
  same(await plan("altera o telefone da Carla para 48 99999-8888"), { name: "update_client_profile", client_id: "c3", phone: "48 99999-8888" }, "telefone");
  same(await plan("oculta a cliente Carla"), { name: "hide_client_from_admin_list", client_id: "c3" }, "ocultar");
});

runtime.test("cancelar todos: uma proposta só, sem perder de quem se falava", async () => {
  const both = (value: unknown, label: string) => {
    const got = value as { name?: string; args?: { appointment_ids?: string[] }; clarification?: string } | null;
    if (got?.name !== "cancel_appointment" || got.args?.appointment_ids?.join() !== "a1,a2,a4") throw new Error(`${label}: ${JSON.stringify(value)}`);
  };
  both(await plan("cancele todos os agendamentos da Carla"), "com nome");
  both(await plan("cancela a Carla", "Carla Mendes tem estes horários: ... Qual deles? Diga o dia.", "todos"), "respondeu todos");
  both(await plan("quais os próximos agendamentos da Carla?", "Carla Mendes: 28/12 e 05/01.", "cancele todos os agendamentos"), "sem repetir o nome");
  both(await plan("quais os próximos agendamentos da Carla?", "Carla Mendes: 28/12 e 05/01.", "cancela todos dela"), "dela");
  same(await plan("quais os próximos agendamentos da Carla?", "Carla Mendes: 28/12 e 05/01.", "cancele todos os agendamentos da Joana"), { ask: /qual cliente/i }, "outro nome não vira a cliente anterior");
});

runtime.test("pergunta nova depois de um comando não vira cancelamento", async () => {
  for (const later of ["encontre quem indicou a Carla para se cadastrar", "procure quem indicou a Carla", "eu quero que você procure aí quem indicou a Carla", "se a Carla se cadastrou usando indicação", "mostra os horários da Carla"]) {
    const value = await plan("cancela a Carla", "Carla Mendes tem estes horários: ... Qual deles? Diga o dia.", later);
    if (value !== null) throw new Error(`${later}: ${JSON.stringify(value)}`);
  }
});

runtime.test("pedido de lista depois de uma pergunta não vira o comando anterior", async () => {
  for (const later of ["me lista a lista de espera", "ver a lista de espera", "tá, agora lista de espera", "não, eu pedi só a lista de espera", "quero ver a lista de espera"]) {
    for (const command of ["troca a Carla com a Carla", "cancela a Carla"]) {
      const value = await plan(command, "Qual horário de Carla Mendes?", later);
      if (value !== null) throw new Error(command + " / " + later + " => " + JSON.stringify(value));
    }
  }
});

runtime.test("um pedido só na lista de espera sai sem perguntar dia nem serviço", async () => {
  const waits = [{ id: "w1", client_id: "1", service_name_snapshot: "Gel", selected_date: "2027-01-05", status: "active" }];
  const fake = { rpc: () => Promise.resolve({ data: waits, error: null }), from: () => {
    const query: unknown = new Proxy({}, { get: (_t, property: string) => property === "then"
      ? (resolve: (value: unknown) => void) => resolve({ data: [{ id: "1", full_name: "Moisés", phone: "4899", admin_hidden_at: null }], error: null }) : () => query });
    return query;
  } } as never;
  for (const said of ["eu quero retirar o Moisés da lista de espera", "Eu quero tirar o Moisés da lista de espera.", "eu quero que tu retire o Moisés da lista de espera", "Moisés da lista de espera, tira", "exclua o Moisés da lista", "tira o Moisés da lista de espera do dia 8"]) {
    const value = await planWrite([{ role: "user", content: said }], { client: fake, now: new Date("2026-12-22T14:00:00-03:00") });
    if (JSON.stringify(value) !== JSON.stringify({ name: "cancel_waitlist_request", args: { request_id: "w1" } })) throw new Error(said + " => " + JSON.stringify(value));
  }
});

runtime.test("bloquear os horários disponíveis usa os livres do dia, sem perguntar", async () => {
  const fake = { from: () => { const query: unknown = new Proxy({}, { get: (_t, property: string) => property === "then"
    ? (resolve: (value: unknown) => void) => resolve({ data: [{ start_time: "14:00:00", status: "confirmed" }], error: null }) : () => query }); return query; } } as never;
  const ask = (said: string, starts: string[]) => planWrite([{ role: "user", content: said }], { client: fake, now: new Date("2026-12-22T14:00:00-03:00"), freeStarts: async () => starts });
  for (const said of ["bloqueia os horários disponíveis do dia 28 de dezembro", "bloquear os dois horários disponíveis no dia 28 do 12", "eu quero bloquear os horários livres dia 28/12"]) {
    const value = JSON.stringify(await ask(said, ["08:30", "10:30"]));
    if (!value.includes('"date":"2026-12-28","start_time":"08:30","end_time":"12:30"') || value.includes("ranges")) throw new Error(said + " => " + value);
  }
  const apart = JSON.stringify(await ask("bloqueia os horários livres dia 28 de dezembro", ["08:30", "13:00", "16:00"]));
  if (!apart.includes('"ranges":[{"start_time":"08:30","end_time":"10:30"},{"start_time":"13:00","end_time":"14:00"},{"start_time":"16:00","end_time":"18:00"}]')) throw new Error(apart);
  const none = JSON.stringify(await ask("bloqueia os horários livres dia 28 de dezembro", []));
  if (!none.includes("Não há horário livre")) throw new Error(none);
});

runtime.test("todos os horários do dia bloqueia os livres", async () => {
  const fake = { from: () => { const query: unknown = new Proxy({}, { get: (_t, property: string) => property === "then"
    ? (resolve: (value: unknown) => void) => resolve({ data: [], error: null }) : () => query }); return query; } } as never;
  const ask = (...turns: string[]) => planWrite(turns.map((content, index) => ({ role: index % 2 ? "assistant" : "user", content })), { client: fake, now: new Date("2026-12-22T14:00:00-03:00"), freeStarts: async () => ["08:30", "10:30"] });
  const want = '"date":"2026-12-28","start_time":"08:30","end_time":"12:30"';
  const question = 'De que horas até que horas? Ou diga "o dia todo".';
  for (const said of ["bloquear todos os horários do dia 28 do 12", "bloqueie os horários do dia 28 de dezembro", "bloqueia todos os horários dia 28/12"]) {
    const value = JSON.stringify(await ask(said));
    if (!value.includes(want)) throw new Error(said + " => " + value);
  }
  for (const answer of ["os horários que tem ali", "é para bloquear os horários que tem ali", "os dois", "todos os horários disponíveis"]) {
    const value = JSON.stringify(await ask("bloquear dia 28 de dezembro", question, answer));
    if (!value.includes(want)) throw new Error(answer + " => " + value);
  }
});

runtime.test("bloquear um horário só: âncora 2 horas, dinâmico 30 minutos, sem passar da próxima cliente", async () => {
  const day = (rows: Array<[string, string]>) => ({
    from: (table: string) => { const query: unknown = new Proxy({}, { get: (_t, property: string) => property === "then"
      ? (resolve: (value: unknown) => void) => resolve({ data: table === "schedule_time_overrides" ? [{ override_date: "2026-12-29", start_time: "15:00:00" }, { override_date: "2026-12-29", start_time: "06:00:00" }] : rows.map(([time, status]) => ({ appointment_date: "2026-12-29", start_time: `${time}:00`, status })), error: null }) : () => query }); return query; },
    rpc: () => Promise.resolve({ data: [420, 540, 660, 780, 1020, 1140], error: null }),
  }) as never;
  const ask = (said: string, rows: Array<[string, string]>) => planWrite([{ role: "user", content: said }], { client: day(rows), now: NOW });
  const busy: Array<[string, string]> = [["07:00", "confirmed"], ["09:00", "confirmed"], ["10:30", "confirmed"]];
  for (const said of ["bloqueia o horário das 8h30 no dia 29/12", "bloquear o horário das 8:30 do dia 29 do 12", "bloqueia dia 29 de dezembro às 8 e meia"]) {
    same(await ask(said, busy), { name: "create_schedule_block", date: "2026-12-29", start_time: "08:30", end_time: "09:00" }, said);
  }
  same(await ask("bloqueia o horário das 8h30 no dia 29/12", []), { start_time: "08:30", end_time: "09:00" }, "9h livre continua livre");
  same(await ask("bloqueia o horário das 9h no dia 29/12", [["10:30", "confirmed"]]), { end_time: "10:30" }, "próxima cliente");
  same(await ask("bloqueia o horário das 9h no dia 29/12", [["10:30", "cancelled"]]), { end_time: "11:00" }, "cancelado não conta");
  same(await ask("bloqueia o horário das 12h no dia 29/12", busy), { start_time: "12:00", end_time: "12:30" }, "dinâmico com folga");
  for (const [hour, end] of [["6 da manhã", "07:00"], ["7", "09:00"], ["15", "17:00"], ["11", "13:00"], ["13", "15:00"], ["19", "21:00"]]) same(await ask(`bloqueia o horário das ${hour.includes(" ") ? hour : `${hour}h`} no dia 29/12`, []), { end_time: end }, `âncora ${hour}h`);
  same(await ask("bloqueia das 8h30 às 10h30 no dia 29/12", busy), { start_time: "08:30", end_time: "10:30" }, "intervalo dito vale");
});

runtime.test("bloquear: dia, manhã, tarde, noite e intervalos ditos de várias formas", async () => {
  const cases: Array<[string | string[], string, string, string]> = [
    ["bloqueia o dia 30 de dezembro inteiro", "2026-12-30", "00:00", "23:59"], ["bloqueia todo o dia 30/12", "2026-12-30", "00:00", "23:59"],
    ["bloqueia o dia inteiro amanhã", "2026-12-23", "00:00", "23:59"], ["bloqueia a sexta inteira", "2026-12-25", "00:00", "23:59"],
    ["bloqueia a manhã inteira do dia 30/12", "2026-12-30", "06:00", "12:00"], ["bloqueia amanhã de manhã", "2026-12-23", "06:00", "12:00"],
    ["bloqueia amanhã inteira do dia 30/12", "2026-12-30", "06:00", "12:00"], ["bloqueia para mim a tarde inteira dia 30/12", "2026-12-30", "12:00", "19:00"],
    ["bloqueia a noite do dia 30", "2026-12-30", "18:00", "23:59"], ["bloqueia a manhã e a tarde do dia 30", "2026-12-30", "06:00", "19:00"],
    ["bloqueia para mim do meio-dia às 17 dia 30/12", "2026-12-30", "12:00", "17:00"], ["bloqueia para mim das 13 às 16 dia 30/12", "2026-12-30", "13:00", "16:00"],
    ["bloqueia das 8 ao meio-dia dia 30", "2026-12-30", "08:00", "12:00"], ["bloqueia amanhã de 13 a 16", "2026-12-23", "13:00", "16:00"],
    ["bloqueia dia 30/12 das 11 às 2 da tarde", "2026-12-30", "11:00", "14:00"], ["bloqueia dia 30 do 12 às 17", "2026-12-30", "17:00", "19:00"],
    ["bloqueia a partir das 15 horas dia 30/12", "2026-12-30", "15:00", "23:59"], ["bloqueia dia 30/12 até o meio-dia", "2026-12-30", "06:00", "12:00"],
    [["bloqueia dia 30", "De que horas até que horas?", "a tarde inteira"], "2026-12-30", "12:00", "19:00"],
    [["bloqueia dia 30", "De que horas até que horas?", "do meio-dia às 17"], "2026-12-30", "12:00", "17:00"],
    [["bloqueia a manhã inteira", "Qual dia devo bloquear?", "dia 30"], "2026-12-30", "06:00", "12:00"],
  ];
  for (const [turns, date, start_time, end_time] of cases) {
    same(await plan(...[turns].flat()), { name: "create_schedule_block", date, start_time, end_time, reason: "Bloqueio pela Mirian IA" }, String(turns));
  }
  same(await plan("bloqueia das 5 às 3 dia 30"), { ask: /De que horas/ }, "intervalo invertido");
});
