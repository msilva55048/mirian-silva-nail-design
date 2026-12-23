import { answerReferral } from "../_shared/referralAnswer.ts";

const runtime = (globalThis as unknown as { Deno: { test: (name: string, fn: () => Promise<void>) => void } }).Deno;
const people = [
  { id: "1", full_name: "Sandra Exemplo", admin_hidden_at: null },
  { id: "2", full_name: "Carla Mendes", admin_hidden_at: null },
  { id: "3", full_name: "Joana Prado", admin_hidden_at: null },
];
const referrals = [{ referrer_id: "2", referrer_name: "Carla Mendes", referral_id: "r1", referred_name: "Joana Prado" }];
const client = {
  from: () => ({ select: () => ({ limit: () => Promise.resolve({ data: people, error: null }) }) }),
  rpc: () => Promise.resolve({ data: referrals, error: null }),
} as never;
const ask = (...turns: string[]) => answerReferral(turns.map((content, index) => ({ role: index % 2 ? "assistant" : "user", content })), client);
const check = async (expected: RegExp, ...turns: string[]) => {
  const reply = await ask(...turns);
  if (!expected.test(String(reply))) throw new Error(`${turns.at(-1)} => ${reply}`);
};

runtime.test("indicação: quem indicou e quem foi indicada", async () => {
  for (const said of ["Quem indicou Sandra Exemplo?", "encontre quem indicou a Sandra", "Encontre quem indicou Sandra Exemplo para se cadastrar.", "a Sandra se cadastrou usando a indicação de alguém ou sozinha?"]) {
    await check(/Sandra Exemplo não recebeu indicação/, said);
  }
  await check(/indicada por Carla Mendes/, "quem indicou a Joana?");
  await check(/indicada por Carla Mendes/, "Joana foi indicada por quem?");
  await check(/indicada por Carla Mendes/, "quais os horários da Joana?", "Joana não tem horários.", "quem indicou ela?");
  await check(/indicou 1:\nJoana Prado/, "quem a Carla indicou?");
  await check(/ainda não indicou/, "quem a Sandra indicou?");
  await check(/De qual cliente/, "quem indicou a Fulana?");
  if (await ask("quem vem amanhã?") !== null) throw new Error("não devia responder");
});
