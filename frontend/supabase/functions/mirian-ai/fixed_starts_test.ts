import { keepFixedStarts } from "../_shared/availabilityRange.ts";
import { answerConsult } from "../_shared/consultAnswer.ts";

const same = (actual: unknown, expected: unknown, label: string) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${label}: ${JSON.stringify(actual)}`);
};
const WEEKDAY = [420, 540, 660, 780, 1020, 1140];
const SATURDAY = [420, 540, 660, 780];
const TUESDAY_2027 = [510, 630, 810, 930, 1050, 1170];

Deno.test("esmaltação não recebe encaixe das 17:30", () => {
  same(keepFixedStarts(["17:30"], 90, WEEKDAY), [], "24/12");
  same(keepFixedStarts(["07:00", "07:30", "08:30", "17:00", "17:30", "19:00"], 90, WEEKDAY), ["07:00", "17:00", "19:00"], "dia útil");
  same(keepFixedStarts(["12:30", "13:00", "13:30"], 90, SATURDAY), ["13:00"], "sábado");
});
Deno.test("terça de 2027 usa a grade própria", () =>
  same(keepFixedStarts(["08:30", "09:00", "10:30", "19:30"], 90, TUESDAY_2027), ["08:30", "10:30", "19:30"], "terça"));
Deno.test("reparo continua podendo usar encaixe", () =>
  same(keepFixedStarts(["08:30", "17:30"], 20, WEEKDAY), ["08:30", "17:30"], "reparo"));
Deno.test("horário aberto pela Mirian vale como fixo e domingo fechado não aparece", () => {
  same(keepFixedStarts(["05:30", "06:00"], 90, WEEKDAY, ["05:30:00"]), ["05:30"], "aberto");
  same(keepFixedStarts(["07:00", "09:00"], 90, []), [], "domingo");
});
Deno.test("a pergunta do Mo pula o encaixe e responde o próximo horário fixo", async () => {
  const services = [{ name: "Esmaltação em Gel com Blindagem", price_cents: 7000, duration_minutes: 90, is_active: true }];
  const query: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "gte", "lte", "in", "is", "not", "neq", "ilike", "limit"]) query[m] = () => query;
  query.range = () => Promise.resolve({ data: services, error: null });
  query.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: services, error: null }).then(ok);
  const raw = { "2026-12-24": ["17:30"], "2026-12-28": ["08:30", "17:00", "17:30"] } as Record<string, string[]>;
  const reply = await answerConsult([{ role: "user", content: "Qual o próximo horário disponível para esmaltação em gel com blindagem?" }] as never, {
    client: { from: () => query } as never, now: new Date("2026-12-23T11:00:00Z"),
    availability: (_from, _to, service) => Promise.resolve(Object.entries(raw).map(([date, times]) => ({
      date, services: [{ service: service ?? services[0].name, available_times: keepFixedStarts(times, 90, WEEKDAY) }],
    }))),
  });
  console.log(reply);
  const text = JSON.stringify(reply);
  if (!text.includes("28/12") || !text.includes("17:00") || text.includes("17:30")) throw new Error(text);
});
