import { MirianAiExecutionGuard } from "../_shared/executionGuard.ts";

Deno.test("default Deno timers close without replacing the response", () => {
  const guard = new MirianAiExecutionGuard({ commandId: crypto.randomUUID() });
  guard.assertActive();
  guard.close();
});

Deno.test("timer cleanup failure does not escape close", () => {
  const guard = new MirianAiExecutionGuard({
    commandId: crypto.randomUUID(),
    setTimer: (() => 1) as unknown as typeof setTimeout,
    clearTimer: () => {
      throw new TypeError("cleanup failure");
    },
  });
  guard.assertActive();
  guard.close();
});
