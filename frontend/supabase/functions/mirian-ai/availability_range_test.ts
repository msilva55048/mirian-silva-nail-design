import {
  availabilityCountsByDay,
  expandInclusiveDateRange,
  filterServicesFromRequest,
} from "../_shared/availabilityRange.ts";

const denoTest = (globalThis as typeof globalThis & {
  Deno: { test(name: string, test: () => void): void };
}).Deno;

denoTest.test("availability ranges include every date across month and leap-year boundaries", () => {
  const dates = expandInclusiveDateRange("2027-12-30", "2028-01-02");
  if (dates.join(",") !== "2027-12-30,2027-12-31,2028-01-01,2028-01-02") {
    throw new Error(`Unexpected cross-year dates: ${dates.join(",")}`);
  }
  const leapDates = expandInclusiveDateRange("2028-02-28", "2028-03-01");
  if (leapDates.join(",") !== "2028-02-28,2028-02-29,2028-03-01") {
    throw new Error(`Leap day was not included: ${leapDates.join(",")}`);
  }
});

denoTest.test("availability counts deduplicate the same time across compatible services", () => {
  const [day] = availabilityCountsByDay([{
    date: "2026-12-07",
    services: [
      { service: "A", available_times: ["09:00", "11:00"] },
      { service: "B", available_times: ["09:00", "13:00"] },
    ],
  }]);
  if (day.count !== 3 || day.times.join(",") !== "09:00,11:00,13:00") {
    throw new Error(
      "Duplicate service start times must count as one available slot per date.",
    );
  }
});

denoTest.test("availability date expansion rejects invalid or oversized ranges", () => {
  for (
    const [from, to] of [
      ["2027-02-29", "2027-03-01"],
      ["2027-03-02", "2027-03-01"],
      ["2027-01-01", "2027-04-01"],
    ]
  ) {
    let rejected = false;
    try {
      expandInclusiveDateRange(from, to);
    } catch {
      rejected = true;
    }
    if (!rejected) {
      throw new Error(`Invalid range was accepted: ${from} to ${to}`);
    }
  }
});

denoTest.test("service filters come from the user's words, not guessed tool arguments", () => {
  const services = [
    { name: "Esmaltação em Gel com Blindagem" },
    { name: "Esmaltação em Gel no Pé" },
    { name: "Manutenção de Alongamento" },
  ];
  const general = filterServicesFromRequest(
    services,
    "Quantos horários disponíveis tenho em dezembro?",
  );
  const gel = filterServicesFromRequest(services, "Quais horários para gel?");
  if (general.length !== 3) {
    throw new Error("General availability must retain all active services.");
  }
  if (
    gel.length !== 2 || gel.some((service) => !service.name.includes("Gel"))
  ) {
    throw new Error(
      "An explicit service category must filter relevant services.",
    );
  }
});
