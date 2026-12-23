import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { safeFailureDiagnostic } from "../_shared/safeDiagnostics.ts";

Deno.test("safe confirmation diagnostics classify known validation errors without logging their raw text", () => {
  assertEquals(safeFailureDiagnostic(new Error("Esse horário não está disponível no painel. Consulte os horários novamente.")), {
    errorName: "Error",
    failureCategory: "admin-slot-unavailable",
  });
  const raw = "database rejected client@example.invalid phone 11999990000";
  assertEquals(safeFailureDiagnostic(Object.assign(new Error(raw), { code: "23505", status: 409 })), {
    errorName: "Error",
    databaseCode: "23505",
    dependencyStatus: 409,
  });
});

Deno.test("undefined-column diagnostics expose only the schema identifier, never the raw database message", () => {
  assertEquals(safeFailureDiagnostic(Object.assign(
    new Error('record "new" has no field "missing_trigger_column"; client@example.invalid'),
    { code: "42703" },
  )), {
    errorName: "Error",
    databaseCode: "42703",
    databaseColumn: "missing_trigger_column",
  });
});
