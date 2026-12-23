import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isReadOnlyToolAllowed } from "../_shared/readOnlyToolPolicy.ts";

Deno.test("read-only real-data mode permits only agenda and service reads", () => {
  assertEquals(isReadOnlyToolAllowed("list_appointments", {response_focus:"upcoming", period:"upcoming"}), true);
  assertEquals(isReadOnlyToolAllowed("list_appointments", {response_focus:"list", period:"custom", date_from:"2026-12-10", date_to:"2026-12-10"}), true);
  assertEquals(isReadOnlyToolAllowed("get_services", {response_focus:"list"}), true);
  assertEquals(isReadOnlyToolAllowed("count_clients", {response_focus:"count"}), true);
  assertEquals(isReadOnlyToolAllowed("get_available_times", {response_focus:"availability", period:"next_week"}), true);
  assertEquals(isReadOnlyToolAllowed("get_available_times", {response_focus:"availability", period:"custom", date_from:"2026-12-10", date_to:"2026-12-31"}), true);
  assertEquals(isReadOnlyToolAllowed("list_appointments", {response_focus:"list"}), false);
  assertEquals(isReadOnlyToolAllowed("get_available_times", {response_focus:"availability"}), false);
  assertEquals(isReadOnlyToolAllowed("get_schedule", {response_focus:"blocks", period:"tomorrow"}), true);
  assertEquals(isReadOnlyToolAllowed("get_waitlist", {response_focus:"list"}), true);
  assertEquals(isReadOnlyToolAllowed("get_finance_summary", {response_focus:"scheduled_forecast", period:"today"}), true);
  assertEquals(isReadOnlyToolAllowed("get_finance_summary", {response_focus:"scheduled_forecast"}), false);
  for (const name of [
    "query_clients", "create_appointment", "update_appointment", "cancel_appointment",
    "confirm_action", "send_whatsapp", "upload_photo", "update_settings", "unknown", "get_finance_summary",
  ]) assertEquals(isReadOnlyToolAllowed(name, {}), false);
});
