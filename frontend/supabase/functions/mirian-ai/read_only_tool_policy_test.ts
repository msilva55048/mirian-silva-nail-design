import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isReadOnlyToolAllowed } from "../_shared/readOnlyToolPolicy.ts";

Deno.test("read-only real-data mode permits only agenda and service reads", () => {
  assertEquals(isReadOnlyToolAllowed("list_appointments"), true);
  assertEquals(isReadOnlyToolAllowed("get_services"), true);
  for (const name of [
    "query_clients", "create_appointment", "update_appointment", "cancel_appointment",
    "confirm_action", "send_whatsapp", "upload_photo", "update_settings", "unknown",
  ]) assertEquals(isReadOnlyToolAllowed(name), false);
});
