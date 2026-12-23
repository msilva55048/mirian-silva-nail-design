import { planEarlyCompletion } from "../_shared/completeEarly.ts";

const runtime = (globalThis as unknown as { Deno: { test: (name: string, fn: () => Promise<void>) => void } }).Deno;
const tables: Record<string, unknown[]> = {
  client_profiles: [{ id: "1", full_name: "Ana Prado", admin_hidden_at: null }, { id: "2", full_name: "Bia Lima", admin_hidden_at: null }],
  appointments: [
    { id: "a1", client_id: "1", service_name: "Gel", appointment_date: "2027-01-07", start_time: "09:00:00" },
    { id: "a2", client_id: "1", service_name: "Gel", appointment_date: "2027-01-28", start_time: "09:00:00" },
    { id: "b1", client_id: "2", service_name: "Gel", appointment_date: "2027-01-10", start_time: "09:00:00" },
  ],
};
const client = { from: (table: string) => {
  const query: unknown = new Proxy({}, { get: (_t, property: string) => property === "then"
    ? (resolve: (value: unknown) => void) => resolve({ data: tables[table], error: null }) : () => query });
  return query;
} } as never;
const now = new Date("2026-12-22T14:00:00-03:00");
const ask = (...turns: string[]) => planEarlyCompletion(turns.map((content, index) => ({ role: index % 2 ? "assistant" : "user", content })), { client, now });
const done = (id: string, date: string) => JSON.stringify({ name: "update_appointment", args: { appointment_id: id, completed_date: date } });
const check = async (expected: string | RegExp, ...turns: string[]) => {
  const got = JSON.stringify(await ask(...turns));
  if (typeof expected === "string" ? got !== expected : !expected.test(got)) throw new Error(turns.join(" / ") + " => " + got);
};

runtime.test("concluir antes da hora", async () => {
  await check(done("b1", "2026-12-21"), "concluir o atendimento da Bia, ela veio ontem");
  await check(done("b1", "2026-12-20"), "conclua o atendimento da Bia que veio dia 20");
  await check(done("b1", "2026-12-21"), "a Bia adiantou e veio ontem");
  await check(done("a1", "2026-12-15"), "conclui o atendimento da Ana Prado do dia 7 de janeiro, ela veio dia 15");
  await check(/Em que dia ela veio/, "concluir o atendimento da Bia antes da hora");
  const when = String((await ask("concluir o atendimento da Bia antes da hora") as { clarification: string }).clarification);
  await check(done("b1", "2026-12-21"), "concluir o atendimento da Bia antes da hora", when, "ontem");
  await check(done("b1", "2026-12-18"), "concluir o atendimento da Bia antes da hora", when, "dia 18");
  await check(/Qual deles devo concluir/, "concluir o atendimento da Ana, ela veio ontem");
  const which = String((await ask("concluir o atendimento da Ana, ela veio ontem") as { clarification: string }).clarification);
  await check(done("a2", "2026-12-21"), "concluir o atendimento da Ana, ela veio ontem", which, "28 de janeiro");
  await check(/já passou/, "concluir o atendimento da Bia, ela veio hoje");
  await check(/Não achei a cliente/, "concluir o atendimento, ela veio ontem");
  for (const other of ["quem veio ontem?", "quais atendimentos foram concluídos ontem?", "cancela a Bia", "a Ana veio quantas vezes?"]) await check("null", other);
});
