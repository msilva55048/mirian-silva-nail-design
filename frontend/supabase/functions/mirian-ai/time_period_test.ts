import {
  formatBusinessDate,
  inferBusinessPeriod,
  inferNamedCalendarMonth,
  resolveBusinessPeriod,
} from "../_shared/timePeriod.ts";

const denoTest = (globalThis as typeof globalThis & {
  Deno: { test(name: string, test: () => void): void };
}).Deno;

denoTest.test("relative business dates follow America/Sao_Paulo across UTC midnight", () => {
  const now = new Date("2026-12-06T02:00:00.000Z"); // Dec 5 in Sao Paulo
  if (formatBusinessDate(now) !== "2026-12-05") {
    throw new Error("Wrong business today.");
  }
  const tomorrow = resolveBusinessPeriod("amanhã", now);
  if (tomorrow?.from !== "2026-12-06" || tomorrow.to !== tomorrow.from) {
    throw new Error(`Wrong tomorrow range: ${JSON.stringify(tomorrow)}`);
  }
  const yesterday = resolveBusinessPeriod("ontem", now);
  if (yesterday?.from !== "2026-12-04") throw new Error("Wrong yesterday.");
  if (
    inferBusinessPeriod("qual minha primeira cliente de amanhã?") !== "tomorrow"
  ) throw new Error("Natural tomorrow inference failed.");
  if (inferBusinessPeriod("quem é minha próxima cliente?") !== "upcoming") {
    throw new Error("Next appointment inference failed.");
  }
  const upcoming = resolveBusinessPeriod("upcoming", now);
  if (upcoming?.from !== "2026-12-05" || upcoming.to !== "2027-12-05") {
    throw new Error(
      "Next appointment range did not span forward from Brazilian business today.",
    );
  }
});

denoTest.test("weeks and months use calendar boundaries in Brazilian Portuguese", () => {
  const now = new Date("2026-12-05T15:00:00.000Z");
  const thisWeek = resolveBusinessPeriod("esta semana", now);
  const nextWeek = resolveBusinessPeriod("semana que vem", now);
  const thisMonth = resolveBusinessPeriod("este mês", now);
  const nextMonth = resolveBusinessPeriod("mês que vem", now);
  const lastMonth = resolveBusinessPeriod("mês passado", now);
  const lastWeek = resolveBusinessPeriod("semana passada", now);
  if (
    JSON.stringify(thisWeek) !==
      JSON.stringify({ from: "2026-11-30", to: "2026-12-06" })
  ) throw new Error("Wrong current week.");
  if (
    JSON.stringify(nextWeek) !==
      JSON.stringify({ from: "2026-12-07", to: "2026-12-13" })
  ) throw new Error("Wrong next week.");
  if (
    JSON.stringify(thisMonth) !==
      JSON.stringify({ from: "2026-12-01", to: "2026-12-31" })
  ) throw new Error("Wrong current month.");
  if (
    JSON.stringify(nextMonth) !==
      JSON.stringify({ from: "2027-01-01", to: "2027-01-31" })
  ) throw new Error("Wrong next month.");
  if (
    JSON.stringify(lastMonth) !==
      JSON.stringify({ from: "2026-11-01", to: "2026-11-30" })
  ) throw new Error("Wrong last month.");
  if (
    JSON.stringify(lastWeek) !==
      JSON.stringify({ from: "2026-11-23", to: "2026-11-29" })
  ) throw new Error("Wrong last week.");
});

denoTest.test("explicit Portuguese month resolves the requested calendar month", () => {
  const now = new Date("2026-12-06T15:00:00.000Z");
  const december = inferNamedCalendarMonth(
    "quantos horários disponíveis tenho em dezembro?",
    now,
  );
  const explicitYear = inferNamedCalendarMonth(
    "agenda de fevereiro de 2027",
    now,
  );
  const exactDay = inferNamedCalendarMonth("horário dia 12 de dezembro", now);
  if (
    JSON.stringify(december) !==
      JSON.stringify({ from: "2026-12-01", to: "2026-12-31" })
  ) {
    throw new Error(`Wrong named-month range: ${JSON.stringify(december)}`);
  }
  if (
    JSON.stringify(explicitYear) !==
      JSON.stringify({ from: "2027-02-01", to: "2027-02-28" })
  ) {
    throw new Error(
      `Wrong explicit-year range: ${JSON.stringify(explicitYear)}`,
    );
  }
  if (exactDay !== null) {
    throw new Error("A specific day was misread as a whole month.");
  }
});
