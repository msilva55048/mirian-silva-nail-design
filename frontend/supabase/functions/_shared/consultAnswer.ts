import { soundKey } from "./nameSound.ts";
// Responde as consultas da administradora somente com leituras (select) do banco.

import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, fullDate, normalizeQuestion, type Period, todayInBrazil, weekdayDate } from "./consultPeriod.ts";
import { parseConversation, type Query } from "./consultQuery.ts";
import { waitlistWeekText } from "./waitlistTimes.ts";

type Appointment = {
  id: string;
  client_id: string | null;
  client_name: string | null;
  client_phone: string | null;
  service_name: string | null;
  appointment_date: string;
  start_time: string;
  price_cents: number | null;
  status: string;
  is_paid: boolean | null;
};
type Profile = { id: string; full_name: string; phone: string | null; phone_digits: string | null; created_at: string; admin_hidden_at: string | null };
type Service = { name: string; price_cents: number | null; duration_minutes: number | null; is_active: boolean };

export type AvailabilityDays = Array<{ date: string; services: Array<{ service: string; available_times: string[] }> }>;
export type ConsultDeps = {
  client: SupabaseClient;
  now?: Date;
  /** Disponibilidade oficial do site; serviceName vazio consulta todos os ativos. */
  availability: (from: string, to: string, serviceName: string | null) => Promise<AvailabilityDays>;
};

const PAGE = 1000;
const MAX_LINES = 60;

async function readAll<T>(build: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; offset < 50_000; offset += PAGE) {
    const { data, error } = await build(offset, offset + PAGE - 1);
    if (error) throw error;
    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
  throw new Error("A consulta excedeu o limite de registros.");
}

const money = (cents: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100).replace(/[\u00a0\u202f]/g, " ");
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const hhmm = (value: string) => value.slice(0, 5);
const words = (value: string) => normalizeQuestion(value).split(/[\s-]+/).filter(Boolean);
const isActive = (row: Appointment) => !["cancelled", "no-show"].includes(row.status);
const sum = (rows: Appointment[]) => rows.reduce((total, row) => total + (row.price_cents ?? 0), 0);
const nameKey = (row: Appointment) => row.client_id ?? normalizeQuestion(row.client_name ?? "");
const statusNote = (row: Appointment) =>
  row.status === "cancelled" ? " (cancelado)" : row.status === "no-show" ? " (faltou)" : "";

function lines(items: string[]) {
  if (items.length <= MAX_LINES) return items.join("\n");
  return `${items.slice(0, MAX_LINES).join("\n")}\n…e mais ${items.length - MAX_LINES}. Peça um período menor para ver o restante.`;
}

export async function answerConsult(
  messages: Array<{ role: string; content: string }>,
  deps: ConsultDeps,
): Promise<string | null> {
  const now = deps.now ?? new Date();
  const query = parseConversation(messages, now);
  if (!query) return null;
  const { client } = deps;
  const today = todayInBrazil(now);
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  const started = (row: Appointment) => row.appointment_date < today || (row.appointment_date === today && hhmm(row.start_time) <= clock);
  const upcoming = (row: Appointment) => !started(row) && ["pending", "confirmed"].includes(row.status);
  const attended = (row: Appointment) => isActive(row) && started(row);

  const appointments = (from?: string, to?: string) =>
    readAll<Appointment>((start, end) => {
      let request = client.from("appointments")
        .select("id,client_id,client_name,client_phone,service_name,appointment_date,start_time,price_cents,status,is_paid");
      if (from) request = request.gte("appointment_date", from);
      if (to) request = request.lte("appointment_date", to);
      return request.order("appointment_date").order("start_time").order("id").range(start, end);
    });
  const profiles = () =>
    readAll<Profile>((start, end) =>
      client.from("client_profiles").select("id,full_name,phone,phone_digits,created_at,admin_hidden_at")
        .order("full_name").order("id").range(start, end));
  const services = () =>
    readAll<Service>((start, end) =>
      client.from("services").select("name,price_cents,duration_minutes,is_active").order("display_order").order("name").range(start, end));

  // ---- Quem ou o quê foi citado na pergunta ----
  let clientName: string | null = null;
  let clientMatch: ((row: Appointment) => boolean) | null = null;
  let clientProfile: Profile | null = null;
  let serviceNames: string[] | null = null;
  // Pedaço de data não entendido nunca é nome de cliente ou de serviço.
  if (query.entity.some((word) => /^(?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|semana|quinzena)$/.test(word))) {
    return "Não entendi o período. Diga as datas, por exemplo: de 1 a 7 de janeiro.";
  }
  if (query.entity[0] === "__proxima__") {
    const next = (await appointments(today)).find(upcoming);
    if (!next?.client_name) return "Não há próxima cliente marcada.";
    query.entity = words(next.client_name);
  }
  if (query.entity.length) {
    const serviceIntent = ["service_price", "service_duration", "free", "free_next"].includes(query.intent);
    // As três leituras saem juntas; em fila, cada uma somava uma ida ao banco.
    const everyone = serviceIntent ? null : Promise.all([profiles(), appointments()]);
    everyone?.catch(() => undefined);
    const catalog = await services();
    const matchingServices = catalog.filter((item) => {
      const own = words(item.name);
      return query.entity.every((word) => own.some((part) => part === word || (word.length >= 4 && part.startsWith(word))));
    });
    if (serviceIntent) {
      if (!matchingServices.length) return `Não encontrei um serviço chamado "${query.entity.join(" ")}".`;
      serviceNames = matchingServices.map((item) => item.name);
    } else {
      const [people, rows] = await everyone!;
      const candidates = new Map<string, string>();
      const consider = (name: string | null | undefined) => {
        if (!name) return;
        const own = words(name);
        if (query.entity.every((word) => own.includes(word))) candidates.set(own.join(" "), name.trim());
      };
      people.filter((person) => !person.admin_hidden_at).forEach((person) => consider(person.full_name));
      rows.forEach((row) => consider(row.client_name));
      // Nada com a grafia exata: procura o mesmo nome escrito de outro jeito.
      if (!candidates.size) {
        const wanted = query.entity.map(soundKey);
        const similar = (name: string | null | undefined) => {
          if (!name) return;
          const own = words(name).map(soundKey);
          if (wanted.every((word) => own.includes(word))) candidates.set(words(name).join(" "), name.trim());
        };
        people.filter((person) => !person.admin_hidden_at).forEach((person) => similar(person.full_name));
        rows.forEach((row) => similar(row.client_name));
      }
      const exact = candidates.get(query.entity.join(" "));
      if (candidates.size === 1 || exact) {
        clientName = exact ?? [...candidates.values()][0];
        const key = words(clientName).join(" ");
        clientProfile = people.find((person) => !person.admin_hidden_at && words(person.full_name).join(" ") === key) ?? null;
        clientMatch = (row) =>
          words(row.client_name ?? "").join(" ") === key || Boolean(clientProfile && row.client_id === clientProfile.id);
      } else if (candidates.size > 1) {
        return `Encontrei mais de uma cliente com "${query.entity.join(" ")}":\n${lines([...candidates.values()].sort())}\nQual delas? Diga o nome completo.`;
      } else if (matchingServices.length) {
        serviceNames = matchingServices.map((item) => item.name);
      } else {
        // Uma palavra desconhecida sozinha pode ser só um jeito diferente de perguntar.
        return query.intent.startsWith("client_") || query.entity.length <= 2 && /\b(?:da|do|de|a|o) /.test(normalizeQuestion(messages.at(-1)!.content))
          ? `Não encontrei cliente ou serviço chamado "${query.entity.join(" ")}".`
          : null;
      }
    }
  }
  if (query.intent.startsWith("client_") && !clientMatch) return "De qual cliente? Diga o nome.";

  const inPartOfDay = (time: string) => {
    if (query.time) return hhmm(time) === query.time;
    const hour = Number(time.slice(0, 2));
    return !query.partOfDay || (query.partOfDay === "morning" ? hour < 12 : query.partOfDay === "afternoon" ? hour >= 12 && hour < 18 : hour >= 18);
  };
  const filtered = (rows: Appointment[]) =>
    rows.filter((row) =>
      inPartOfDay(row.start_time) &&
      (!clientMatch || clientMatch(row)) &&
      (!serviceNames || serviceNames.includes(row.service_name ?? "")));

  const partLabel = query.time ? ` às ${query.time}`
    : query.partOfDay === "morning" ? " de manhã" : query.partOfDay === "afternoon" ? " à tarde" : query.partOfDay === "evening" ? " à noite" : "";
  const subject = `${clientName ? ` de ${clientName}` : ""}${serviceNames ? ` (${serviceNames.join(", ")})` : ""}`;
  const periodText = (period: Period) => `${period.label}${partLabel}`;
  const describe = (row: Appointment, withDate = true) =>
    `${withDate ? `${weekdayDate(row.appointment_date)}${row.appointment_date.slice(0, 4) === today.slice(0, 4) ? "" : `/${row.appointment_date.slice(0, 4)}`} ` : ""}${hhmm(row.start_time)} — ${row.client_name ?? "Cliente sem nome"} — ${row.service_name ?? "Serviço não informado"}${statusNote(row)}`;
  const listing = (rows: Appointment[], period: Period) => lines(rows.map((row) => describe(row, period.from !== period.to)));
  const inPeriod = async (period: Period) => filtered(await appointments(period.from, period.to));
  const day = (offset: number, label: string): Period => ({ from: addDays(today, offset), to: addDays(today, offset), label });
  const thisMonth = (): Period => {
    const from = `${today.slice(0, 7)}-01`;
    const next = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0, 12)).toISOString().slice(0, 10);
    return { from, to: next, label: "neste mês" };
  };
  const nextOne = async () => filtered(await appointments(today)).filter(upcoming);
  const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

  switch (query.intent) {
    case "agenda": {
      const period = query.period ?? day(0, "hoje");
      const rows = (await inPeriod(period)).filter(isActive);
      if (!rows.length) {
        const next = (await nextOne())[0];
        return `Não há atendimentos${subject} ${periodText(period)}.${next && period.from >= today ? `\nO próximo é ${describe(next)}.` : ""}`;
      }
      return `${capital(periodText(period))}: ${plural(rows.length, "atendimento", "atendimentos")}${subject}.\n${listing(rows, period)}`;
    }
    case "count_appointments": {
      const rows = query.period ? (await inPeriod(query.period)).filter(isActive) : await nextOne();
      return `Você tem ${plural(rows.length, "atendimento", "atendimentos")}${subject} ${query.period ? periodText(query.period) : `marcados daqui para frente${partLabel}`}.`;
    }
    case "count_clients": {
      // "Para atender" e "faltam" falam da agenda, não do cadastro.
      if (/\b(?:agenda|atender|faltam)\b/.test(normalizeQuestion(messages.at(-1)!.content)) && !query.period) {
        const total = new Set((await nextOne()).map(nameKey)).size;
        return `Você tem ${plural(total, "cliente", "clientes")}${subject} com horário marcado daqui para frente${partLabel}.`;
      }
      if (!query.period && !query.partOfDay && !serviceNames) {
        const total = (await profiles()).filter((person) => !person.admin_hidden_at).length;
        return `Você tem ${plural(total, "cliente cadastrada", "clientes cadastradas")}.`;
      }
      const period = query.period ?? day(0, "hoje");
      // "Atendi" e "passaram" contam só quem já veio.
      const past = /\b(?:atendi|passaram|passou|vieram)\b/.test(normalizeQuestion(messages.at(-1)!.content));
      const total = new Set((await inPeriod(period)).filter(past ? attended : isActive).map(nameKey)).size;
      return `${plural(total, "cliente", "clientes")}${subject} ${periodText(period)}.`;
    }
    case "next": {
      let rows = await nextOne();
      if (query.period) rows = rows.filter((row) => row.appointment_date >= query.period!.from && row.appointment_date <= query.period!.to);
      return rows.length
        ? `Próxima cliente${subject}: ${describe(rows[0])}.`
        : `Não há próximas clientes${subject}${query.period ? ` ${periodText(query.period)}` : ""}.`;
    }
    case "first":
    case "last": {
      // "A última cliente que atendi", sem data, olha o que já aconteceu.
      const happened = query.intent === "last" && !query.period;
      const period = query.period ?? day(0, "hoje");
      const rows = happened ? filtered(await appointments(undefined, today)).filter(attended) : (await inPeriod(period)).filter(isActive);
      const row = query.intent === "first" ? rows[0] : rows.at(-1);
      if (!row) return `Não há atendimentos${subject} ${periodText(period)}.`;
      const label = happened ? "Última cliente atendida" : `${query.intent === "first" ? "Primeira" : "Última"} cliente ${periodText(period)}`;
      return `${label}: ${describe(row)}.`;
    }
    case "free":
    case "free_next": {
      const wantsNext = query.intent === "free_next" && !query.period;
      let period = query.period ?? { from: today, to: addDays(today, wantsNext ? 45 : 6), label: "nos próximos 7 dias" };
      if (period.to < today) return "Não dá para consultar horários livres de datas que já passaram.";
      if (period.from < today) period = { ...period, from: today };
      const limit = addDays(period.from, 61);
      const clipped = period.to > limit;
      const data = await deps.availability(period.from, clipped ? limit : period.to, serviceNames?.length === 1 ? serviceNames[0] : null);
      const free = data.map((item) => {
        const relevant = item.services.filter((entry) => !serviceNames || serviceNames.includes(entry.service));
        const times = [...new Set(relevant.flatMap((entry) => entry.available_times.map(hhmm)))].sort().filter(inPartOfDay);
        // Horários em que cabem os mesmos serviços saem na mesma linha.
        const groups = new Map<string, string[]>();
        for (const time of times) {
          const fits = relevant.filter((entry) => entry.available_times.some((value) => hhmm(value) === time)).map((entry) => entry.service).join(", ");
          groups.set(fits, [...groups.get(fits) ?? [], time]);
        }
        return { date: item.date, times, fits: [...groups].map(([names, list]) => `  ${list.join(", ")} — ${names}`), first: [...groups.keys()][0] };
      }).filter((item) => item.times.length);
      const serviceText = serviceNames ? ` para ${serviceNames.join(", ")}` : "";
      if (!free.length) return `Não há horários livres${serviceText} ${periodText(period)}.`;
      if (query.intent === "free_next") return `O próximo horário livre${serviceText} é ${weekdayDate(free[0].date)} às ${free[0].times[0]}${serviceNames ? "" : ` — serve para ${free[0].first}`}.`;
      const total = free.reduce((value, item) => value + item.times.length, 0);
      const header = query.count
        ? `${plural(total, "horário livre", "horários livres")}${serviceText} ${periodText(period)}:`
        : `Horários livres${serviceText} ${periodText(period)}:`;
      const body = query.days && query.count
        ? `${plural(free.length, "dia com vaga", "dias com vaga")}${serviceText} ${periodText(period)}:\n${lines(free.map((item) => `${weekdayDate(item.date)} — ${plural(item.times.length, "horário", "horários")}`))}`
        : `${header}\n${lines(free.map((item) => serviceNames?.length === 1 ? `${weekdayDate(item.date)}: ${item.times.join(", ")}` : `${weekdayDate(item.date)}\n${item.fits.join("\n")}`))}`;
      return `${body}${clipped ? `\nMostrei só até ${fullDate(limit)}.` : ""}`;
    }
    case "blocked": {
      const period = query.period ?? { from: today, to: addDays(today, 30), label: "nos próximos 30 dias" };
      const [blocks, overrides, closures, holidays] = await Promise.all([
        readAll<{ block_date: string; start_time: string; end_time: string; reason: string | null }>((a, b) =>
          client.from("schedule_blocks").select("block_date,start_time,end_time,reason").gte("block_date", period.from).lte("block_date", period.to).order("block_date").order("start_time").range(a, b)),
        readAll<{ override_date: string; start_time: string; is_available: boolean }>((a, b) =>
          client.from("schedule_time_overrides").select("override_date,start_time,is_available").gte("override_date", period.from).lte("override_date", period.to).order("override_date").range(a, b)),
        readAll<{ start_date: string; end_date: string; reason: string | null }>((a, b) =>
          client.from("business_closures").select("start_date,end_date,reason").lte("start_date", period.to).gte("end_date", period.from).order("start_date").range(a, b)),
        readAll<{ holiday_date: string; holiday_name: string; scope: string }>((a, b) =>
          client.from("booking_holidays").select("holiday_date,holiday_name,scope").gte("holiday_date", period.from).lte("holiday_date", period.to).order("holiday_date").range(a, b)),
      ]);
      const entries = [
        ...blocks.filter((item) => inPartOfDay(item.start_time)).map((item) => ({ key: `${item.block_date} ${item.start_time}`, text: `${weekdayDate(item.block_date)} ${hhmm(item.start_time)} às ${hhmm(item.end_time)} — ${item.reason || "sem motivo informado"}` })),
        ...overrides.filter((item) => !item.is_available && inPartOfDay(item.start_time)).map((item) => ({ key: `${item.override_date} ${item.start_time}`, text: `${weekdayDate(item.override_date)} ${hhmm(item.start_time)} — horário desativado` })),
        ...closures.map((item) => ({ key: item.start_date, text: `${weekdayDate(item.start_date)}${item.end_date === item.start_date ? "" : ` a ${weekdayDate(item.end_date)}`} — fechado: ${item.reason || "sem motivo informado"}` })),
        ...holidays.filter((item) => item.scope !== "client").map((item) => ({ key: item.holiday_date, text: `${weekdayDate(item.holiday_date)} — feriado: ${item.holiday_name}` })),
      ].sort((a, b) => a.key.localeCompare(b.key));
      return entries.length
        ? `Bloqueios ${periodText(period)}:\n${lines(entries.map((item) => item.text))}`
        : `Não há bloqueios ${periodText(period)}.`;
    }
    case "summary": {
      const period = query.period ?? (/\bmes\b/.test(normalizeQuestion(messages.at(-1)!.content)) ? thisMonth() : day(0, "hoje"));
      const rows = (await inPeriod(period)).filter(isActive);
      if (!rows.length) return `Não há atendimentos ${periodText(period)}.`;
      const next = rows.find(upcoming);
      const single = period.from === period.to;
      return [
        `${capital(periodText(period))}: ${plural(rows.length, "atendimento", "atendimentos")}, ${plural(new Set(rows.map(nameKey)).size, "cliente", "clientes")}.`,
        single ? `Das ${hhmm(rows[0].start_time)} (${rows[0].client_name}) até o das ${hhmm(rows.at(-1)!.start_time)} (${rows.at(-1)!.client_name}).` : null,
        `Valor dos atendimentos: ${money(sum(rows))}.`,
        next ? `Próximo: ${describe(next)}.` : null,
      ].filter(Boolean).join("\n");
    }
    case "remaining": {
      const period = query.period ?? day(0, "hoje");
      const rows = (await inPeriod(period)).filter(upcoming);
      return rows.length
        ? `${plural(rows.length, "atendimento", "atendimentos")} ainda por fazer ${periodText(period)}:\n${listing(rows, period)}`
        : `Não falta atender ninguém ${periodText(period)}.`;
    }
    case "after_client":
    case "before_client": {
      const after = query.intent === "after_client";
      const all = (await appointments(query.period?.from ?? today, query.period?.to)).filter(isActive);
      const index = all.findIndex((row) => clientMatch!(row) && (query.period || upcoming(row)));
      if (index < 0) return `${clientName} não tem horário marcado${query.period ? ` ${periodText(query.period)}` : ""}.`;
      const other = all[index + (after ? 1 : -1)];
      return other
        ? `${after ? "Depois" : "Antes"} de ${clientName} (${weekdayDate(all[index].appointment_date)} ${hhmm(all[index].start_time)}): ${describe(other)}.`
        : `Não há ninguém ${after ? "depois" : "antes"} de ${clientName} nesse período.`;
    }
    case "client_today": {
      const rows = filtered(await appointments(today, today)).filter(isActive);
      if (!rows.length) return `${clientName} não tem horário hoje.`;
      return started(rows[0])
        ? `O horário de ${clientName} hoje, às ${hhmm(rows[0].start_time)}, já passou${rows[0].status === "completed" ? " e foi concluído" : ", mas ainda não está marcado como concluído"}.`
        : `Ainda não: ${clientName} está marcada hoje às ${hhmm(rows[0].start_time)}.`;
    }
    case "client_price": {
      const next = (await nextOne())[0];
      return next ? `${clientName} vai pagar ${money(next.price_cents ?? 0)} no atendimento de ${describe(next)}.` : `${clientName} não tem horário marcado.`;
    }
    case "client_habit": {
      const rows = filtered(await appointments(undefined, today)).filter(attended);
      if (!rows.length) return `${clientName} ainda não tem atendimentos realizados.`;
      const names = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
      const top = (values: string[]) => [...values.reduce((map, value) => map.set(value, (map.get(value) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])[0];
      const weekday = top(rows.map((row) => names[new Date(`${row.appointment_date}T12:00:00Z`).getUTCDay()]));
      const time = top(rows.map((row) => hhmm(row.start_time)));
      return `Em ${plural(rows.length, "visita", "visitas")}, ${clientName} veio mais na ${weekday[0]} (${weekday[1]}) e às ${time[0]} (${time[1]}).`;
    }
    case "paid_list": {
      const period = query.period ?? day(0, "hoje");
      const rows = (await inPeriod(period)).filter((row) => row.status === "completed" && row.is_paid);
      return rows.length
        ? `Pagaram ${periodText(period)}: ${money(sum(rows))}.\n${lines(rows.map((row) => `${describe(row, period.from !== period.to)} — ${money(row.price_cents ?? 0)}`))}`
        : `Nenhum pagamento registrado em atendimentos ${periodText(period)}.`;
    }
    case "quietest_day":
    case "weekday_rank":
    case "daily_average": {
      const byWeekday = query.intent === "weekday_rank";
      const period = byWeekday ? { from: addDays(today, -365), to: today, label: "nos últimos 12 meses" } : query.period ?? thisMonth();
      const rows = (await inPeriod(period)).filter(byWeekday ? attended : isActive);
      if (!rows.length) return `Não há atendimentos ${periodText(period)}.`;
      const counts = new Map<string, number>();
      rows.forEach((row) => {
        const key = byWeekday ? ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][new Date(`${row.appointment_date}T12:00:00Z`).getUTCDay()] : row.appointment_date;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      });
      if (byWeekday) return `Dias da semana com mais atendimentos nos últimos 12 meses:\n${[...counts].sort((a, b) => b[1] - a[1]).map(([name, total]) => `${capital(name)}: ${total}`).join("\n")}`;
      if (query.intent === "daily_average") return `${capital(periodText(period))}: média de ${(rows.length / counts.size).toFixed(1).replace(".", ",")} atendimentos por dia com cliente (${rows.length} em ${plural(counts.size, "dia", "dias")}).`;
      const least = Math.min(...counts.values());
      return `Dia com menos atendimentos ${periodText(period)}, entre os que têm cliente: ${[...counts].filter(([, total]) => total === least).map(([date]) => weekdayDate(date)).join(", ")} (${least}).`;
    }
    case "clients_once": {
      const rows = (await appointments(undefined, today)).filter(attended);
      const visits = new Map<string, { name: string; total: number }>();
      rows.forEach((row) => visits.set(nameKey(row), { name: row.client_name ?? "Cliente sem nome", total: (visits.get(nameKey(row))?.total ?? 0) + 1 }));
      const once = [...visits.values()].filter((item) => item.total === 1).map((item) => item.name).sort();
      return once.length ? `${plural(once.length, "cliente veio", "clientes vieram")} só uma vez:\n${lines(once)}` : "Nenhuma cliente veio só uma vez.";
    }
    case "service_extreme": {
      const text = normalizeQuestion(messages.at(-1)!.content);
      const items = (await services()).filter((item) => item.is_active);
      if (!items.length) return "Não há serviços ativos.";
      const byTime = /longo|demora|dura|rapido/.test(text);
      const lowest = /barato|rapido/.test(text);
      const value = (item: Service) => (byTime ? item.duration_minutes : item.price_cents) ?? 0;
      const target = (lowest ? Math.min : Math.max)(...items.map(value));
      return `${byTime ? (lowest ? "Mais rápido" : "Mais demorado") : (lowest ? "Mais barato" : "Mais caro")}: ${items.filter((item) => value(item) === target).map((item) => `${item.name} — ${money(item.price_cents ?? 0)} — ${item.duration_minutes ?? 0} min`).join("; ")}.`;
    }
    case "holidays":
    case "closures": {
      const period = query.period ?? { from: today, to: addDays(today, 365), label: "nos próximos 12 meses" };
      if (query.intent === "holidays") {
        const rows = await readAll<{ holiday_date: string; holiday_name: string }>((a, b) =>
          client.from("booking_holidays").select("holiday_date,holiday_name").gte("holiday_date", period.from).lte("holiday_date", period.to).order("holiday_date").range(a, b));
        return rows.length
          ? `Feriados ${periodText(period)}:\n${lines(rows.map((item) => `${weekdayDate(item.holiday_date)}/${item.holiday_date.slice(0, 4)} — ${item.holiday_name}`))}`
          : `Não há feriados ${periodText(period)}.`;
      }
      const rows = await readAll<{ start_date: string; end_date: string; reason: string | null }>((a, b) =>
        client.from("business_closures").select("start_date,end_date,reason").lte("start_date", period.to).gte("end_date", period.from).order("start_date").range(a, b));
      return rows.length
        ? `Períodos fechados ${periodText(period)}:\n${lines(rows.map((item) => `${fullDate(item.start_date)} a ${fullDate(item.end_date)} — ${item.reason || "sem motivo informado"}`))}`
        : `Não há férias ou fechamentos ${periodText(period)}.`;
    }
    case "money_compare":
    case "best_month": {
      const monthName = (key: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${key}-15T12:00:00Z`));
      const done = filtered(await appointments(undefined, today)).filter((row) => row.status === "completed");
      const totals = new Map<string, number>();
      done.forEach((row) => totals.set(row.appointment_date.slice(0, 7), (totals.get(row.appointment_date.slice(0, 7)) ?? 0) + (row.price_cents ?? 0)));
      if (query.intent === "money_compare") {
        const current = today.slice(0, 7);
        const previous = addDays(`${current}-01`, -1).slice(0, 7);
        const [now_, before] = [totals.get(current) ?? 0, totals.get(previous) ?? 0];
        const difference = now_ === before ? "Os dois iguais." : `Este mês está ${money(Math.abs(now_ - before))} ${now_ > before ? "acima" : "abaixo"}.`;
        return `${capital(monthName(current))} (até hoje): ${money(now_)}.\n${capital(monthName(previous))}: ${money(before)}.\n${difference}`;
      }
      const year = query.period?.from.slice(0, 4) ?? (/\bano\b/.test(normalizeQuestion(messages.at(-1)!.content)) ? today.slice(0, 4) : null);
      const ranked = [...totals].filter(([key]) => !year || key.startsWith(year)).sort((a, b) => b[1] - a[1]).slice(0, 3);
      return ranked.length
        ? `Meses com mais faturamento${year ? ` em ${year}` : ""}:\n${ranked.map(([key, value]) => `${capital(monthName(key))}: ${money(value)}`).join("\n")}`
        : "Ainda não há atendimentos concluídos.";
    }
    case "service_revenue":
    case "by_service":
    case "workdays":
    case "work_hours": {
      const period = query.period ?? thisMonth();
      const rows = (await inPeriod(period)).filter(isActive);
      if (!rows.length) return `Não há atendimentos${subject} ${periodText(period)}.`;
      if (query.intent === "workdays") {
        const dates = [...new Set(rows.map((row) => row.appointment_date))].sort();
        return `${plural(dates.length, "dia", "dias")} com cliente ${periodText(period)}:\n${lines(dates.map((date) => `${weekdayDate(date)} — ${plural(rows.filter((row) => row.appointment_date === date).length, "atendimento", "atendimentos")}`))}`;
      }
      if (query.intent === "work_hours") {
        const durations = new Map((await services()).map((item) => [item.name, item.duration_minutes ?? 0]));
        const minutes = rows.reduce((total, row) => total + (durations.get(row.service_name ?? "") ?? 0), 0);
        return `${capital(periodText(period))}: ${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""} de atendimento, em ${plural(rows.length, "atendimento", "atendimentos")}. Calculado pela duração atual de cada serviço.`;
      }
      const revenue = query.intent === "service_revenue";
      const totals = new Map<string, number>();
      (revenue ? rows.filter((row) => row.status === "completed") : rows).forEach((row) => {
        const name = row.service_name ?? "Não informado";
        totals.set(name, (totals.get(name) ?? 0) + (revenue ? row.price_cents ?? 0 : 1));
      });
      if (!totals.size) return `Não há atendimentos concluídos ${periodText(period)}.`;
      const ranked = [...totals].sort((a, b) => b[1] - a[1]);
      return `${revenue ? "Faturamento" : "Atendimentos"} por serviço ${periodText(period)}:\n${lines(ranked.map(([name, value]) => `${name}: ${revenue ? money(value) : value}`))}`;
    }
    case "top_spenders": {
      const done = filtered(query.period ? await appointments(query.period.from, query.period.to) : await appointments(undefined, today))
        .filter((row) => row.status === "completed" && row.is_paid);
      const totals = new Map<string, { name: string; value: number }>();
      done.forEach((row) => {
        const item = totals.get(nameKey(row)) ?? { name: row.client_name ?? "Cliente sem nome", value: 0 };
        item.value += row.price_cents ?? 0;
        totals.set(nameKey(row), item);
      });
      if (!totals.size) return "Ainda não há pagamentos registrados.";
      return `Clientes que mais pagaram${query.period ? ` ${periodText(query.period)}` : ""}:\n${[...totals.values()].sort((a, b) => b.value - a.value).slice(0, 10).map((item) => `${item.name} — ${money(item.value)}`).join("\n")}`;
    }
    case "client_spent": {
      const rows = filtered(query.period ? await appointments(query.period.from, query.period.to) : await appointments(undefined, today))
        .filter((row) => row.status === "completed" && row.is_paid);
      return `${clientName} já pagou ${money(sum(rows))}${query.period ? ` ${periodText(query.period)}` : ""}, em ${plural(rows.length, "atendimento", "atendimentos")}.`;
    }
    case "client_since": {
      return clientProfile
        ? `${clientName} está cadastrada desde ${fullDate(todayInBrazil(new Date(clientProfile.created_at)))}.`
        : `${clientName} não tem cadastro, só agendamentos.`;
    }
    case "money_received":
    case "money_total":
    case "money_average":
    case "money_forecast": {
      const period = query.period ?? thisMonth();
      const rows = await inPeriod(period);
      const done = rows.filter((row) => row.status === "completed");
      const scheduled = rows.filter((row) => ["pending", "confirmed"].includes(row.status));
      if (query.intent === "money_received") return `${money(sum(done.filter((row) => row.is_paid)))} recebidos${subject} ${periodText(period)}.`;
      if (query.intent === "money_forecast") return `${money(sum(scheduled))} previstos${subject} ${periodText(period)}, em ${plural(scheduled.length, "atendimento marcado", "atendimentos marcados")}.`;
      if (query.intent === "money_average") {
        return done.length
          ? `Ticket médio${subject} ${periodText(period)}: ${money(Math.round(sum(done) / done.length))}, em ${plural(done.length, "atendimento concluído", "atendimentos concluídos")}.`
          : `Não há atendimentos concluídos${subject} ${periodText(period)}.`;
      }
      return `${capital(periodText(period))}: ${money(sum(done))} em ${plural(done.length, "atendimento concluído", "atendimentos concluídos")}${subject}.\nRecebido: ${money(sum(done.filter((row) => row.is_paid)))}. Pendente: ${money(sum(done.filter((row) => !row.is_paid)))}.${scheduled.length ? `\nAinda marcado: ${money(sum(scheduled))}.` : ""}`;
    }
    case "money_pending":
    case "debtors": {
      const rows = filtered(query.period ? await appointments(query.period.from, query.period.to) : await appointments())
        .filter((row) => row.status === "completed" && !row.is_paid);
      const when = query.period ? ` ${periodText(query.period)}` : "";
      if (!rows.length) return `Não há pagamentos pendentes${subject}${when}.`;
      if (query.intent === "money_pending") return `${money(sum(rows))} pendentes${subject}${when}, em ${plural(rows.length, "atendimento", "atendimentos")}.`;
      return `Pagamentos pendentes${subject}${when}: ${money(sum(rows))}.\n${lines(rows.map((row) => `${describe(row)} — ${money(row.price_cents ?? 0)}`))}`;
    }
    case "cancelled":
    case "no_show": {
      const status = query.intent === "cancelled" ? "cancelled" : "no-show";
      const period = query.period ?? (clientMatch ? null : thisMonth());
      const rows = filtered(period ? await appointments(period.from, period.to) : await appointments()).filter((row) => row.status === status);
      const noun = query.intent === "cancelled" ? ["cancelamento", "cancelamentos"] : ["falta", "faltas"];
      const when = period ? ` ${periodText(period)}` : "";
      if (!rows.length) return `Não há ${noun[1]}${subject}${when}.`;
      return `${plural(rows.length, noun[0], noun[1])}${subject}${when}:\n${lines(rows.map((row) => `${weekdayDate(row.appointment_date)} ${hhmm(row.start_time)} — ${row.client_name ?? "Cliente sem nome"} — ${row.service_name ?? ""}`))}`;
    }
    case "unconfirmed":
    case "confirmed": {
      const status = query.intent === "confirmed" ? "confirmed" : "pending";
      const rows = (query.period ? await inPeriod(query.period) : await nextOne()).filter((row) => row.status === status);
      const label = status === "confirmed" ? ["confirmado", "confirmados"] : ["sem confirmação", "sem confirmação"];
      const when = query.period ? ` ${periodText(query.period)}` : " daqui para frente";
      if (!rows.length) return `Não há atendimentos ${label[1]}${subject}${when}.`;
      const header = `${plural(rows.length, "atendimento", "atendimentos")} ${label[rows.length === 1 ? 0 : 1]}${subject}${when}`;
      return query.count ? `${header}.` : `${header}:\n${lines(rows.map((row) => describe(row)))}`;
    }
    case "waitlist": {
      const { data, error } = await client.rpc("admin_list_waitlist_requests", { p_include_history: false });
      if (error) throw error;
      let requests = (data ?? []) as Array<Record<string, unknown>>;
      if (!requests.length) return "A lista de espera está vazia.";
      const names = new Map((await profiles()).map((person) => [person.id, person.full_name]));
      if (clientProfile) requests = requests.filter((item) => item.client_id === clientProfile!.id);
      if (query.period) requests = requests.filter((item) => {
        const date = String(item.selected_date ?? item.week_start ?? "");
        return date >= query.period!.from && date <= query.period!.to;
      });
      const total = new Set(requests.map((item) => item.client_id)).size;
      if (!total) return `Ninguém na lista de espera${subject}${query.period ? ` ${periodText(query.period)}` : ""}.`;
      const items = requests.map((item) => {
        const date = String(item.selected_date ?? item.week_start ?? "");
        return `${names.get(String(item.client_id)) ?? "Cliente sem nome"} — ${String(item.service_name_snapshot ?? "serviço não informado")}${date ? ` — ${waitlistWeekText(date)}` : ""} — ${Array.isArray(item.preferred_times) && item.preferred_times.length ? `pode às ${item.preferred_times.map((time) => String(time).slice(0, 5)).join(", ")}` : "horário não informado"}`;
      });
      return `${plural(total, "cliente", "clientes")} na lista de espera:\n${lines(items)}`;
    }
    case "client_next": {
      const rows = await nextOne();
      if (!rows.length) return `${clientName} não tem horário marcado.`;
      // Só lista todos quando a pergunta pede no plural; "o próximo" é um só.
      const all = /\b(?:quais|todos|todas|proxim[ao]s|horarios|agendamentos|atendimentos|datas|dias)\b/.test(normalizeQuestion(messages.at(-1)!.content));
      return all && rows.length > 1
        ? `${clientName} tem ${rows.length} horários marcados:\n${lines(rows.map((row) => describe(row)))}`
        : `Próximo atendimento de ${clientName}: ${describe(rows[0])}.`;
    }
    case "client_last":
    case "client_visits":
    case "client_service":
    case "client_paid": {
      const rows = filtered(await appointments(undefined, today)).filter(attended);
      const scoped = query.period ? rows.filter((row) => row.appointment_date >= query.period!.from && row.appointment_date <= query.period!.to) : rows;
      const row = scoped.at(-1);
      const when = query.period ? ` ${periodText(query.period)}` : "";
      if (!row) return `${clientName} não tem atendimentos realizados${when}.`;
      if (query.intent === "client_visits") return `${clientName} veio ${plural(scoped.length, "vez", "vezes")}${when}. A última foi ${weekdayDate(row.appointment_date)}/${row.appointment_date.slice(0, 4)}.`;
      if (query.intent === "client_service") return `Na última vez, ${fullDate(row.appointment_date)}, ${clientName} fez ${row.service_name ?? "um serviço não informado"}.`;
      if (query.intent === "client_paid") {
        const pending = scoped.filter((item) => item.status === "completed" && !item.is_paid);
        return pending.length
          ? `${clientName} tem ${money(sum(pending))} pendentes:\n${lines(pending.map((item) => `${fullDate(item.appointment_date)} — ${item.service_name ?? ""} — ${money(item.price_cents ?? 0)}`))}`
          : `${clientName} não tem pagamento pendente${when}. Último atendimento: ${fullDate(row.appointment_date)}.`;
      }
      const days = Math.round((Date.parse(today) - Date.parse(row.appointment_date)) / 86_400_000);
      return `Último atendimento de ${clientName}: ${fullDate(row.appointment_date)} às ${hhmm(row.start_time)} — ${row.service_name ?? "serviço não informado"} (${days === 0 ? "hoje" : `há ${plural(days, "dia", "dias")}`}).`;
    }
    case "client_history": {
      const rows = filtered(await appointments()).reverse();
      if (!rows.length) return `${clientName} não tem agendamentos.`;
      return `Histórico de ${clientName} (mais recentes primeiro):\n${lines(rows.map((row) => `${fullDate(row.appointment_date)} ${hhmm(row.start_time)} — ${row.service_name ?? ""}${statusNote(row)}${upcoming(row) ? " (marcado)" : ""}`))}`;
    }
    case "client_phone":
      return clientProfile?.phone || clientProfile?.phone_digits
        ? `${clientName}: ${clientProfile.phone || clientProfile.phone_digits}`
        : `Não há telefone no cadastro de ${clientName}.`;
    case "service_list":
    case "service_price":
    case "service_duration": {
      const items = (await services()).filter((item) => item.is_active && (!serviceNames || serviceNames.includes(item.name)));
      if (!items.length) return "Não há serviços ativos.";
      return lines(items.map((item) => {
        const price = money(item.price_cents ?? 0);
        const duration = `${item.duration_minutes ?? 0} min`;
        return query.intent === "service_price" ? `${item.name}: ${price}`
          : query.intent === "service_duration" ? `${item.name}: ${duration}`
          : `${item.name} — ${price} — ${duration}`;
      }));
    }
    case "service_top": {
      const period = query.period;
      const rows = filtered(period ? await appointments(period.from, period.to) : await appointments(undefined, today)).filter(period ? isActive : attended);
      const totals = new Map<string, number>();
      rows.forEach((row) => totals.set(row.service_name ?? "Não informado", (totals.get(row.service_name ?? "Não informado") ?? 0) + 1));
      if (!totals.size) return `Não há atendimentos${period ? ` ${periodText(period)}` : ""}.`;
      return `Serviços mais feitos${period ? ` ${periodText(period)}` : ""}:\n${[...totals].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, total]) => `${name}: ${total}`).join("\n")}`;
    }
    case "busiest_day": {
      const period = query.period ?? thisMonth();
      const totals = new Map<string, number>();
      (await inPeriod(period)).filter(isActive).forEach((row) => totals.set(row.appointment_date, (totals.get(row.appointment_date) ?? 0) + 1));
      if (!totals.size) return `Não há atendimentos ${periodText(period)}.`;
      const best = Math.max(...totals.values());
      return `Dias mais cheios ${periodText(period)}, com ${plural(best, "atendimento", "atendimentos")}:\n${lines([...totals].filter(([, total]) => total === best).map(([date]) => weekdayDate(date)))}`;
    }
    case "clients_new": {
      const period = query.period ?? thisMonth();
      const people = (await profiles()).filter((person) => {
        const date = todayInBrazil(new Date(person.created_at));
        return !person.admin_hidden_at && date >= period.from && date <= period.to;
      });
      if (!people.length) return `Nenhuma cliente nova ${periodText(period)}.`;
      const header = `${plural(people.length, "cliente nova", "clientes novas")} ${periodText(period)}`;
      return query.count ? `${header}.` : `${header}:\n${lines(people.map((person) => person.full_name))}`;
    }
    case "fixed_times": {
      const weekdays = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
      const from = query.period && query.period.from > today ? query.period.from : today;
      const single = Boolean(query.period && query.period.from === query.period.to);
      const dates = Array.from({ length: single ? 1 : 28 }, (_, index) => addDays(from, index));
      const times = await Promise.all(dates.map(async (date) => {
        const { data, error } = await client.rpc("client_booking_base_start_minutes", { p_date: date });
        if (error) throw error;
        return ((data ?? []) as number[]).map((minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`).join(", ");
      }));
      const footer = "\nSão os horários da grade; bloqueios, feriados e agendamentos ainda podem tirar vagas.";
      if (single) return `${capital(query.period!.label)}: ${times[0] || "sem atendimento"}.${footer}`;
      // Uma linha por conjunto de horários; mudanças já programadas aparecem com a data.
      const groups = new Map<string, number[]>();
      const changes: string[] = [];
      for (let weekday = 1; weekday <= 7; weekday++) {
        const own = dates.map((date, index) => ({ date, times: times[index] })).filter((item) => new Date(`${item.date}T12:00:00Z`).getUTCDay() === weekday % 7);
        groups.set(own[0].times, [...groups.get(own[0].times) ?? [], weekday % 7]);
        const changed = own.find((item) => item.times !== own[0].times && item.date === own.at(-1)!.date || item.times !== own[0].times && item.times === own.at(-1)!.times);
        if (changed) changes.push(`A partir de ${weekdays[weekday % 7]} ${fullDate(changed.date)}: ${changed.times || "sem atendimento"}`);
      }
      const body = [...groups].map(([list, days]) => `${capital(days.map((day) => weekdays[day]).join(", "))}: ${list || "sem atendimento"}`).join("\n");
      return `Seus horários de atendimento:\n${body}${changes.length ? `\n${changes.join("\n")}` : ""}${footer}`;
    }
    case "clients_with_future":
    case "clients_without_future":
    case "clients_inactive":
    case "clients_frequent": {
      const people = (await profiles()).filter((person) => !person.admin_hidden_at);
      const rows = await appointments();
      const byPerson = new Map(people.map((person) => [person.id, [] as Appointment[]]));
      const byName = new Map(people.map((person) => [words(person.full_name).join(" "), person.id]));
      rows.forEach((row) => {
        const id = row.client_id && byPerson.has(row.client_id) ? row.client_id : byName.get(words(row.client_name ?? "").join(" "));
        if (id) byPerson.get(id)!.push(row);
      });
      const summary = people.map((person) => {
        const own = byPerson.get(person.id)!;
        const visits = own.filter((row) => attended(row) && (!query.period || (row.appointment_date >= query.period.from && row.appointment_date <= query.period.to)));
        return { name: person.full_name, visits: visits.length, last: visits.at(-1)?.appointment_date ?? null, future: own.some(upcoming) };
      });
      if (query.intent === "clients_frequent") {
        const top = summary.filter((item) => item.visits).sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name, "pt-BR")).slice(0, 10);
        return top.length
          ? `Clientes que mais vieram${query.period ? ` ${periodText(query.period)}` : ""}:\n${top.map((item) => `${item.name} — ${plural(item.visits, "atendimento", "atendimentos")}`).join("\n")}`
          : "Ainda não há atendimentos realizados.";
      }
      if (query.intent === "clients_without_future" || query.intent === "clients_with_future") {
        const period = query.period;
        const booked = new Set(rows.filter((row) => period ? isActive(row) && row.appointment_date >= period.from && row.appointment_date <= period.to : upcoming(row)));
        const has = people.map((person) => ({ name: person.full_name, booked: byPerson.get(person.id)!.some((row) => booked.has(row)) }));
        const wanted = query.intent === "clients_with_future";
        const found = has.filter((item) => item.booked === wanted);
        const when = period ? periodText(period) : "daqui para frente";
        const header = `Das ${plural(people.length, "cliente cadastrada", "clientes cadastradas")}, ${found.length} ${wanted ? "têm" : "não têm"} horário marcado ${when} e ${people.length - found.length} ${wanted ? "não têm" : "têm"}`;
        return query.count || !found.length ? `${header}.` : `${header}.\n${lines(found.map((item) => item.name))}`;
      }
      const days = query.inactiveDays ?? 30;
      const cutoff = addDays(today, -days);
      const found = summary.filter((item) => item.last && item.last < cutoff && !item.future).sort((a, b) => a.last!.localeCompare(b.last!));
      const header = `${plural(found.length, "cliente", "clientes")} sem vir há mais de ${days} dias e sem horário marcado`;
      return query.count || !found.length ? `${header}.` : `${header}:\n${lines(found.map((item) => `${item.name} — última vez ${fullDate(item.last!)}`))}`;
    }
  }
}
