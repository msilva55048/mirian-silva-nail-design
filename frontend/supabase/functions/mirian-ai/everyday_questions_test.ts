import { asksNextAppointment } from "../_shared/nextAppointment.ts";
import { deterministicAdminReadPlan } from "../_shared/toolSelection.ts";
import { inferBusinessPeriod } from "../_shared/timePeriod.ts";

// Terça-feira, 22/12/2026, 13h em São Paulo.
const now = new Date("2026-12-22T16:00:00Z");
const plan = (content: string) => deterministicAdminReadPlan([{ role: "user", content }], now);
function equal(actual: unknown, expected: unknown, label = "") {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label}: esperado ${JSON.stringify(expected)}, recebido ${JSON.stringify(actual)}`);
  }
}
const custom = (date: string) => ({ period: "custom", date_from: date, date_to: date });

Deno.test("perguntas do dia a dia têm resposta direta do banco", () => {
  const cases: Array<[string, string, Record<string, unknown>]> = [
    ["agenda de hoje", "list_appointments", { response_focus: "list", period: "today" }],
    ["Como tá minha agenda hoje?", "list_appointments", { response_focus: "list", period: "today" }],
    ["me mostra minha agenda de amanhã", "list_appointments", { response_focus: "list", period: "tomorrow" }],
    ["Quem eu atendo amanhã?", "list_appointments", { response_focus: "list", period: "tomorrow" }],
    ["quem vem na sexta", "list_appointments", { response_focus: "list", ...custom("2026-12-25") }],
    ["quais são minhas clientes de sábado", "list_appointments", { response_focus: "list", ...custom("2026-12-26") }],
    ["agenda de depois de amanhã", "list_appointments", { response_focus: "list", ...custom("2026-12-24") }],
    ["quem vem dia 30?", "list_appointments", { response_focus: "list", ...custom("2026-12-30") }],
    ["agenda do dia 05/01", "list_appointments", { response_focus: "list", ...custom("2027-01-05") }],
    ["Quantas clientes eu tenho amanhã?", "list_appointments", { response_focus: "client_count", period: "tomorrow" }],
    ["que horas eu começo amanhã", "list_appointments", { response_focus: "first", period: "tomorrow" }],
    ["quanto vou receber hoje", "get_finance_summary", { response_focus: "scheduled_forecast", period: "today" }],
    ["quanto eu faturei esse mês", "get_finance_summary", { response_focus: "completed_revenue", period: "this_month" }],
    ["tem horário livre amanhã?", "get_available_times", { response_focus: "times", period: "tomorrow" }],
    ["quais horários livres na quinta", "get_available_times", { response_focus: "times", ...custom("2026-12-24") }],
    ["quais horários estão bloqueados amanhã", "get_schedule", { response_focus: "blocks", period: "tomorrow" }],
    ["tem horário bloqueado amanhã?", "get_schedule", { response_focus: "has_blocks", period: "tomorrow" }],
    ["quem tá na lista de espera?", "get_waitlist", { response_focus: "list", include_history: false }],
    ["quantas clientes eu tenho", "count_clients", { response_focus: "count" }],
  ];
  for (const [text, name, args] of cases) equal(plan(text), { name, args }, text);
});

Deno.test("dúvida, alteração ou detalhe extra não vira resposta direta", () => {
  for (const text of [
    "agenda de terça", // hoje é terça: pode ser hoje ou a próxima
    "quem vem dia 5", // já passou neste mês
    "agenda de 31/02",
    "cancela a agenda de amanhã",
    "bloqueia os horários livres de amanhã",
    "quem vem amanhã de tarde",
    "quem vem amanhã e quanto vou receber",
    "agenda da Juliana amanhã",
    "liste a agenda de depois de amanhã à tarde",
  ]) equal(plan(text), null, text);
});

Deno.test("depois de amanhã nunca é tratado como amanhã", () => {
  equal(inferBusinessPeriod("depois de amanhã"), null);
  equal(inferBusinessPeriod("amanhã"), "tomorrow");
});

Deno.test("próxima cliente aceita o jeito falado", () => {
  for (const text of [
    "quando é minha próxima cliente?", "Quando que é minha próxima cliente", "que horas é minha próxima cliente",
    "qual o horário da minha próxima cliente", "quem é a próxima?", "qual a próxima", "que horas a próxima cliente chega",
  ]) equal(asksNextAppointment(text), true, text);
  for (const text of [
    "quem é a próxima cliente amanhã", "cancela a próxima", "quando é a próxima cliente da lista de espera", "quando é a próxima manutenção",
  ]) equal(asksNextAppointment(text), false, text);
});

Deno.test("pergunta curta de continuação troca só o dia", () => {
  const follow = (first: string, reply: string, next: string) => deterministicAdminReadPlan([
    { role: "user", content: first }, { role: "assistant", content: reply }, { role: "user", content: next },
  ], now);
  equal(follow("quem vem hoje", "Cliente A — Gel, 22/12/2026 às 15:00", "E amanhã?"),
    { name: "list_appointments", args: { response_focus: "list", period: "tomorrow" } });
  equal(follow("quantas clientes tenho hoje?", "Você tem 3 clientes hoje.", "e na sexta?"),
    { name: "list_appointments", args: { response_focus: "client_count", ...custom("2026-12-25") } });
  equal(follow("qual o telefone da Juliana", "Qual Juliana?", "e amanhã?"), null);
  equal(follow("cancela a agenda de hoje", "Qual cliente?", "amanhã"), null);
  equal(plan("amanhã"), null);
});
