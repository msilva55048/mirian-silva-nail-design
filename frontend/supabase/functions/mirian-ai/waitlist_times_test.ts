/** Lista de espera pela Mirian IA: pergunta os horários e entende a resposta. */
import { answerConsult } from "../_shared/consultAnswer.ts";
import { planWrite } from "../_shared/writeCommand.ts";
import { runMutationTool } from "./mutationTools.ts";

const NOW = new Date("2026-12-28T14:00:00-03:00"); // segunda-feira
const people = [{ id: "c3", full_name: "Carla Mendes", phone: "48999990003", admin_hidden_at: null }];
const services = [{ id: 1, name: "Esmaltação em Gel com Blindagem", is_active: true }, { id: 3, name: "Reparo de Unha", is_active: true }];
const requests = [
  { client_id: "c3", service_name_snapshot: "Reparo", selected_date: "2027-01-06", status: "active", preferred_times: ["17:00:00", "19:00:00"] },
  { client_id: "c3", service_name_snapshot: "Gel", selected_date: "2027-01-13", status: "active", preferred_times: null },
];
const grid = (date: string) => {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  if (day === 0) return [];
  if (day === 2 && date >= "2027") return [510, 630, 810, 930, 1050, 1170];
  return day === 6 ? [420, 540, 660, 780] : [420, 540, 660, 780, 1020, 1140];
};
const query = (rows: unknown[]) => {
  const proxy: unknown = new Proxy({}, { get: (_t, key: string) => key === "then" ? (ok: (v: unknown) => void) => ok({ data: rows, error: null }) : () => proxy });
  return proxy;
};
const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
const client = {
  from: (table: string) => query(table === "client_profiles" ? people : table === "services" ? services : []),
  rpc: (name: string, args: Record<string, unknown>) => {
    calls.push({ name, args });
    return Promise.resolve({ data: name === "client_booking_base_start_minutes" ? grid(String(args.p_date)) : name === "admin_list_waitlist_requests" ? requests : {}, error: null });
  },
} as never;
const plan = async (...turns: string[]) =>
  await planWrite(turns.map((content, index) => ({ role: index % 2 ? "assistant" : "user", content })), { client, now: NOW }) as { name?: string; args?: Record<string, unknown>; clarification?: string } | null;
const expectTimes = async (turns: string[], times: string, date = "2027-01-06") => {
  const got = await plan(...turns);
  if (got?.name !== "create_waitlist_request" || String(got.args?.preferred_times) !== times || got.args?.selected_date !== date) throw new Error(`${turns.at(-1)}: ${JSON.stringify(got)}`);
};
const START = "coloca a Carla na lista de espera de esmaltação em gel dia 6 de janeiro";

Deno.test("sem horário, pergunta e mostra os da semana, com a terça separada", async () => {
  const got = await plan(START);
  if (got?.clarification !== "Em quais horários Carla Mendes pode, na semana de 03/01 a 09/01? Pode dizer mais de um.\n07:00, 09:00, 11:00, 13:00, 17:00, 19:00\nTerça: 08:30, 10:30, 13:30, 15:30, 17:30, 19:30") throw new Error(JSON.stringify(got));
});
Deno.test("entende a resposta de várias formas", async () => {
  const question = (await plan(START))!.clarification!;
  for (const [answer, times] of [
    ["17", "17:00"], ["às 17", "17:00"], ["17 e 19", "17:00,19:00"], ["às 17h e às 19h", "17:00,19:00"], ["9, 11 e 17", "09:00,11:00,17:00"],
    ["nove e onze", "09:00,11:00"], ["às cinco da tarde", "17:00"], ["5 da tarde ou 7 da noite", "17:00,19:00"], ["17:00 e 17:30", "17:00,17:30"],
    ["cinco e meia da tarde", "17:30"], ["de manhã", "07:00,08:30,09:00,10:30,11:00"], ["só à noite", "19:00,19:30"], ["depois das 17", "17:00,17:30,19:00,19:30"],
    ["até as 9", "07:00,08:30,09:00"], ["das 13 às 16", "13:00,13:30,15:30"], ["entre 13 e 16", "13:00,13:30,15:30"],
    ["qualquer horário", "07:00,08:30,09:00,10:30,11:00,13:00,13:30,15:30,17:00,17:30,19:00,19:30"], ["pode ser 9 ou 17", "09:00,17:00"],
  ]) await expectTimes([START, question, answer], times);
});
Deno.test("horário dito no próprio pedido e semana que vem", async () => {
  await expectTimes([`${START} às 17 e 19`], "17:00,19:00");
  await expectTimes(["coloca a Carla na lista de espera às 17 e às 19 dia 6 de janeiro, esmaltação em gel"], "17:00,19:00");
  await expectTimes(["coloca a Carla na lista de espera de esmaltação em gel na semana que vem às 17"], "17:00", "2027-01-04");
});
Deno.test("horário que não existe na semana volta a perguntar e aceita a correção", async () => {
  const again = await plan(START, "Em quais horários Carla Mendes pode?", "às 15");
  if (!again?.clarification?.startsWith("Não há esse horário nessa semana. Em quais horários")) throw new Error(JSON.stringify(again));
  await expectTimes([START, "Em quais horários Carla Mendes pode?", "às 15", again.clarification, "17"], "17:00");
});
Deno.test("gravação leva os horários e recusa pedido sem eles", async () => {
  const run = (args: Record<string, unknown>) => runMutationTool("create_waitlist_request", { client_id: "c3", service_id: 1, selected_date: "2027-01-06", ...args } as never, client, true, "u");
  await run({ preferred_times: ["17:00", "19:00"] });
  const sent = calls.findLast((call) => call.name === "admin_create_waitlist_request");
  if (String(sent?.args.p_preferred_times) !== "17:00,19:00") throw new Error(JSON.stringify(sent));
  for (const bad of [{}, { preferred_times: [] }, { preferred_times: ["25:00"] }]) {
    let refused = false;
    try { await run(bad); } catch { refused = true; }
    if (!refused) throw new Error(`aceitou ${JSON.stringify(bad)}`);
  }
});
Deno.test("a consulta mostra a semana e os horários", async () => {
  const reply = JSON.stringify(await answerConsult([{ role: "user", content: "quem está na lista de espera?" }] as never, { client, now: NOW } as never));
  if (!reply.includes("semana de 03/01 a 09/01 — pode às 17:00, 19:00") || !reply.includes("horário não informado")) throw new Error(reply);
});
