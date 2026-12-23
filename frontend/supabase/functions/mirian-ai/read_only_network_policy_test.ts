import { isReadOnlyNetworkRequestAllowed } from "../_shared/readOnlyNetworkPolicy.ts";

function assertEquals(actual: unknown, expected: unknown) {
  if (actual !== expected) {
    throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
  }
}

Deno.test("read-only allows GET and HEAD only on approved data routes", () => {
  for (const path of ["/auth/v1/user", "/rest/v1/appointments", "/rest/v1/client_profiles", "/rest/v1/services"]) {
    assertEquals(isReadOnlyNetworkRequestAllowed("GET", path), true);
    assertEquals(isReadOnlyNetworkRequestAllowed("HEAD", path), true);
    assertEquals(isReadOnlyNetworkRequestAllowed("POST", path), false);
    assertEquals(isReadOnlyNetworkRequestAllowed("PATCH", path), false);
    assertEquals(isReadOnlyNetworkRequestAllowed("DELETE", path), false);
  }
  assertEquals(isReadOnlyNetworkRequestAllowed("GET", "/rest/v1/client_anamnesis"), false);
});

Deno.test("read-only allows POST only for the explicit admin permission check", () => {
  assertEquals(isReadOnlyNetworkRequestAllowed("POST", "/rest/v1/rpc/is_admin"), true);
  assertEquals(isReadOnlyNetworkRequestAllowed("POST", "/rest/v1/rpc/list_client_available_starts"), true);
  assertEquals(isReadOnlyNetworkRequestAllowed("GET", "/rest/v1/rpc/is_admin"), false);
  assertEquals(isReadOnlyNetworkRequestAllowed("POST", "/rest/v1/rpc/start_mirian_ai_command"), false);
  assertEquals(isReadOnlyNetworkRequestAllowed("POST", "/rest/v1/rpc/cancel_appointment"), false);
});
