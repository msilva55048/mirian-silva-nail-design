/** "Concluir antes da hora": registra como concluído, numa data que já passou, um horário ainda futuro. */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { takePeriod, todayInBrazil, weekdayDate } from "./consultPeriod.ts";
import { normalizeQuestion } from "./consultPeriod.ts";
import { bestMatches, tokens, type WritePlan } from "./writeCommand.ts";

const LEAD = "(?:(?:por favor|bom dia|boa tarde|boa noite|oi|mirian ia|mirian|pode|consegue|voce pode|quero|queria|preciso|da pra|ja|entao|agora) )*";
const COMMAND = new RegExp(`^${LEAD}(?:conclui|concluir|conclua|finaliza|finalizar|finalize|antecipa|antecipar|antecipe|adianta|adiantar|adiante|da baixa|dar baixa|registra como concluido|registrar como concluido)\\b`);
// "A Ana veio ontem", quando ela tinha horário mais para a frente.
const STATEMENT = /\b(?:antecipad[oa]|antecipou|adiantou)\b/;
const ARRIVAL = /\b(?:(?:ela )?veio|foi feit[oa]|foi realizad[oa]|foi atendid[oa]|realizad[oa]|feit[oa])\b/;
const WHEN = /Em que dia (?:ela|o cliente|a cliente) veio\?/;
const WHICH = /Qual deles devo concluir\?/;
const QUESTION = /^(?:e )?(?:quem|quant[oa]s?|qual|quais|quando|que horas|tem|como|onde)\b/;
const NAMELESS = new Set("de da do em com no na e a o para pra dia atendimento agendamento horario antes hora veio ontem anteontem hoje ela cliente antecipado antecipada".split(" "));

type Person = { id: string; full_name: string; admin_hidden_at: string | null };
type Booking = { id: string; client_id: string | null; client_name: string | null; service_name: string | null; appointment_date: string; start_time: string };

const prepare = (value: string) => normalizeQuestion(value).replace(/[,.!?;]+(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();

function dateIn(text: string, now: Date, past: boolean) {
  if (/\banteontem\b/.test(text)) return { date: shift(todayInBrazil(now), -2), rest: text.replace(/\banteontem\b/, " ") };
  if (/\bontem\b/.test(text)) return { date: shift(todayInBrazil(now), -1), rest: text.replace(/\bontem\b/, " ") };
  const found = takePeriod(text, now, past);
  return found && found.period.from === found.period.to ? { date: found.period.from, rest: found.rest } : { date: null, rest: text };
}
function shift(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export async function planEarlyCompletion(
  messages: Array<{ role: string; content: string }>,
  { client, now = new Date() }: { client: SupabaseClient; now?: Date },
): Promise<WritePlan | null> {
  const users = messages.filter((message) => message.role === "user").map((message) => prepare(message.content));
  const latest = users.at(-1);
  if (!latest) return null;
  const isCommand = (text: string) => !QUESTION.test(text) && (COMMAND.test(text) || STATEMENT.test(text));
  let start = users.length - 1;
  if (!isCommand(latest)) {
    const asked = [...messages].reverse().find((message) => message.role === "assistant")?.content ?? "";
    if (!(WHEN.test(asked) || WHICH.test(asked)) || QUESTION.test(latest)) return null;
    while (start >= 0 && !isCommand(users[start])) start--;
    if (start < 0 || users.length - start > 4) return null;
  }
  const today = todayInBrazil(now);

  // A fala do comando diz qual horário e, depois de "veio", quando. As respostas completam.
  const command = users[start];
  const split = command.search(ARRIVAL);
  let reference = dateIn(split < 0 ? command : command.slice(0, split), now, false);
  let done = split < 0 ? null : dateIn(command.slice(split), now, true).date;
  if (split < 0 && reference.date && reference.date < today) {
    done = reference.date;
    reference = { date: null, rest: reference.rest };
  }
  const assistantTurns = messages.filter((message) => message.role === "assistant").map((message) => message.content);
  const answers = users.slice(start + 1);
  answers.forEach((answer, index) => {
    const question = assistantTurns.at(index - answers.length) ?? "";
    if (WHICH.test(question)) reference = dateIn(`dia ${answer.replace(/^(?:o |no )?(?:do )?(?:dia )?/, "")}`, now, false);
    else done = dateIn(/^\d/.test(answer) ? `dia ${answer}` : answer, now, true).date ?? done;
  });

  const { data: peopleData, error: peopleError } = await client.from("client_profiles")
    .select("id,full_name,admin_hidden_at").limit(1000);
  if (peopleError) throw peopleError;
  const people = ((peopleData ?? []) as Person[]).filter((person) => !person.admin_hidden_at && person.full_name);
  const spoken = new Set(tokens(split < 0 ? reference.rest : command.slice(0, split) + " " + command.slice(split).replace(ARRIVAL, " ")).filter((word) => !NAMELESS.has(word)));
  const matches = bestMatches(people, (person) => person.full_name, spoken);
  if (!matches.length) return { clarification: "Não achei a cliente. Diga o pedido com o nome, como: concluir o atendimento da Maria Souza, ela veio ontem." };
  if (matches.length > 1) {
    return { clarification: `Encontrei mais de uma cliente:\n${matches.slice(0, 8).map((person) => person.full_name).join("\n")}\nRepita o pedido com o nome completo.` };
  }
  const person = matches[0];

  const { data: rows, error } = await client.from("appointments")
    .select("id,client_id,client_name,service_name,appointment_date,start_time,status")
    .gte("appointment_date", today).in("status", ["pending", "confirmed"])
    .order("appointment_date").order("start_time").limit(1000);
  if (error) throw error;
  const clockNow = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  const own = ((rows ?? []) as Booking[]).filter((row) => row.client_id === person.id &&
    (row.appointment_date > today || row.start_time.slice(0, 5) > clockNow));
  if (!own.length) return { clarification: `${person.full_name} não tem horário futuro para concluir antes.` };
  const chosen = own.filter((row) => !reference.date || row.appointment_date === reference.date);
  if (chosen.length !== 1) {
    const list = own.slice(0, 8).map((row) => `${weekdayDate(row.appointment_date)} às ${row.start_time.slice(0, 5)} — ${row.service_name ?? ""}`).join("\n");
    return { clarification: `${person.full_name} tem estes horários:\n${list}\nQual deles devo concluir? Diga o dia.` };
  }
  if (!done) return { clarification: `Em que dia ela veio? Precisa ser uma data que já passou.` };
  if (done >= today) {
    return { clarification: `Só dá para concluir antes com uma data que já passou, como no painel. Se ela veio hoje, peça amanhã. Em que dia ela veio?` };
  }
  return { name: "update_appointment", args: { appointment_id: chosen[0].id, completed_date: done } };
}
