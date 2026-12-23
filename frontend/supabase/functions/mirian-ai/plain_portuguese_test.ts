import { plainPortuguese } from "../_shared/plainPortuguese.ts";

const runtime = (globalThis as unknown as { Deno: { test: (name: string, fn: () => void) => void } }).Deno;
runtime.test("quadro de confirmação fala português", () => {
  const got = plainPortuguese("Cancelar agendamento: Ana — Banho de Gel, 2027-01-07 às 09:00 (confirmed)");
  if (got !== "Cancelar agendamento: Ana — Banho de Gel, 07/01/2027 às 09:00 (confirmado)") throw new Error(got);
});
runtime.test("lista de espera sem status em inglês", () => {
  const got = plainPortuguese("Encerrar solicitação de Ana: Banho de Gel, data 2027-04-13 (status active)");
  if (got !== "Encerrar solicitação de Ana: Banho de Gel, data 13/04/2027") throw new Error(got);
});
