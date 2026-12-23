import { nextAppointmentClarification } from "../_shared/appointmentClarification.ts";

const denoTest = (globalThis as typeof globalThis & {
  Deno: { test(name: string, test: () => void): void };
}).Deno;

denoTest.test("appointment flow asks only for the next missing required detail", () => {
  const base = {
    isAdmin: true,
    clientId: "11TELEFONE_TESTE-4111-8111-TELEFONE_TESTE11",
    clientName: "Cliente Teste",
    clientPhone: "TELEFONE_TESTE",
    date: "2027-02-18",
    time: "11:00",
  };
  if (
    nextAppointmentClarification(base) !==
      "Qual serviço deseja agendar para Cliente Teste?"
  ) throw new Error("Missing service must produce a specific question.");

  if (
    nextAppointmentClarification({ ...base, serviceName: "Esmaltação em gel", date: "" }) !==
      "Para qual data deseja agendar?"
  ) throw new Error("Missing date must produce a specific question.");

  if (
    nextAppointmentClarification({ ...base, serviceName: "Esmaltação em gel", time: "" }) !==
      "Qual horário deseja?"
  ) throw new Error("Missing time must produce a specific question.");

  if (
    nextAppointmentClarification({ ...base, clientId: null, clientName: "", clientPhone: "" }) !==
      "Para qual cliente deseja agendar?"
  ) throw new Error("Missing client must be clarified first.");

  if (
    nextAppointmentClarification({ ...base, clientId: null, clientPhone: "" }) !==
      "Qual o telefone completo de Cliente Teste?"
  ) throw new Error("Unresolved client requires only the missing phone.");
});
