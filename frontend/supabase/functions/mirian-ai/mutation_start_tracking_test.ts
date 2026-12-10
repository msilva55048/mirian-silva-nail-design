import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { trackMutationStart } from "../_shared/mutationStartTracking.ts";
import { readTimeArgument } from "../_shared/timeArgument.ts";

function fakeClient() {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const client = {
    from(table: string) {
      calls.push({ method: "from", args: [table] });
      return {
        select() { calls.push({ method: "select", args: [] }); return this; },
        update(value: unknown) { calls.push({ method: "update", args: [value] }); return this; },
        insert(value: unknown) { calls.push({ method: "insert", args: [value] }); return this; },
        eq() { return this; },
        then(resolve: (value: unknown) => unknown) { return Promise.resolve({ data: null, error: null }).then(resolve); },
      };
    },
    rpc(name: string, args: unknown) {
      calls.push({ method: `rpc:${name}`, args: [args] });
      return Promise.resolve({ data: true, error: null });
    },
  };
  return { client, calls };
}

Deno.test("invalid update time leaves mutation unstarted and makes no write call", async () => {
  const { client, calls } = fakeClient();
  let started = false;
  const tracked = trackMutationStart(client, () => { started = true; });

  await assertRejects(async () => {
    const invalidTime = readTimeArgument("10:00:00", { required: false });
    await tracked.from("appointments").update({ start_time: invalidTime });
  }, Error, "O campo time é muito longo.");

  assertEquals(started, false);
  assertEquals(calls.some((call) => call.method === "update"), false);
});

Deno.test("valid update time marks action started at the database write boundary", async () => {
  const { client, calls } = fakeClient();
  let started = false;
  const tracked = trackMutationStart(client, () => { started = true; });
  const validTime = readTimeArgument(" 10:00 ", { required: false });

  await tracked.from("appointments").update({ start_time: validTime });

  assertEquals(started, true);
  assertEquals(calls.filter((call) => call.method === "update").length, 1);
});

Deno.test("read-only preconditions and argument rejection do not mark action started", async () => {
  const { client, calls } = fakeClient();
  let starts = 0;
  const tracked = trackMutationStart(client, () => { starts += 1; });

  await tracked.from("appointments").select().then((value) => value);
  await tracked.rpc("list_admin_available_starts", {});

  assertEquals(starts, 0);
  assertEquals(calls.some((call) => call.method.startsWith("rpc:list_")), true);
});

Deno.test("mutating RPC marks action started only after caller has built arguments", async () => {
  const { client } = fakeClient();
  let starts = 0;
  const tracked = trackMutationStart(client, () => { starts += 1; });
  const appointmentId = "00000000-0000-4000-8000-000000000001";
  await tracked.rpc("reschedule_my_appointment", { p_appointment_id: appointmentId });
  assertEquals(starts, 1);
});
