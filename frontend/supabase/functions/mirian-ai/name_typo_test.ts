import { answerConsult } from "../_shared/consultAnswer.ts";
import { bestMatches, tokens } from "../_shared/writeCommand.ts";

const runtime = (globalThis as unknown as { Deno: { test: (name: string, fn: () => Promise<void>) => void } }).Deno;
const people = ["Mirian Andorinha da Silva", "Ana Silva", "Carla Silva", "Thaís Souza"].map((full_name, index) =>
  ({ id: String(index), full_name, phone: "48999990000", phone_digits: "48999990000", created_at: "2026-01-01", admin_hidden_at: null }));
const appointments = [{ id: "a1", client_id: "0", client_name: "Mirian Andorinha da Silva", client_phone: "", service_name: "Banho de Gel",
  appointment_date: "2027-01-07", start_time: "09:00:00", price_cents: 9000, status: "confirmed", is_paid: false }];
const tables: Record<string, unknown[]> = { client_profiles: people, appointments, services: [] };
const client = { from: (table: string) => {
  const query: unknown = new Proxy({}, { get: (_t, property: string) => property === "then"
    ? (resolve: (value: unknown) => void) => resolve({ data: tables[table] ?? [], error: null }) : () => query });
  return query;
} } as never;
const deps = { client, now: new Date("2026-12-22T14:00:00-03:00"), availability: async () => [] };
const ask = (...turns: string[]) => answerConsult(turns.map((content, index) => ({ role: index % 2 ? "assistant" : "user", content })), deps);

runtime.test("nome com grafia diferente acha a cliente certa", async () => {
  for (const said of ["quais os agendamentos de Miriam Silva?", "quais os agendamentos de Miriam Andorinha da Silva?", "quais os agendamentos de Mirian?"]) {
    const reply = String(await ask(said));
    if (!/07\/01/.test(reply) || /Qual delas/.test(reply)) throw new Error(said + " => " + reply);
  }
  const first = String(await ask("quais os agendamentos de Silva?"));
  if (!/Qual delas/.test(first)) throw new Error("sobrenome sozinho devia perguntar: " + first);
  const second = String(await ask("quais os agendamentos de Silva?", first, "Miriam Andorinha da Silva"));
  if (!/07\/01/.test(second)) throw new Error("resposta com o nome completo => " + second);
  const found = bestMatches(people, (person) => person.full_name, new Set(tokens("tais souza")));
  if (found.length !== 1 || found[0].full_name !== "Thaís Souza") throw new Error(JSON.stringify(found));
});

runtime.test("todos os agendamentos traz só os marcados; histórico traz tudo", async () => {
  appointments.push({ ...appointments[0], id: "old", appointment_date: "2026-11-03", status: "completed" },
    { ...appointments[0], id: "gone", appointment_date: "2027-02-10", status: "cancelled" });
  for (const said of ["me passa todos os agendamentos de Mirian", "traga todos os agendamentos da Mirian", "quais os agendamentos de Mirian?"]) {
    const reply = String(await ask(said));
    if (!/07\/01/.test(reply) || /03\/11|10\/02/.test(reply)) throw new Error(said + " => " + reply);
  }
  const all = String(await ask("histórico da Mirian"));
  if (!/03\/11/.test(all) || !/10\/02/.test(all)) throw new Error(all);
  appointments.splice(1);
});

runtime.test("confira, encontre e procure não viram parte do nome", async () => {
  for (const verb of ["confira", "encontre", "procure", "busque", "verifique"]) {
    const reply = String(await ask(verb + " todos os agendamentos de Mirian"));
    if (!/07\/01/.test(reply)) throw new Error(verb + " => " + reply);
  }
});
