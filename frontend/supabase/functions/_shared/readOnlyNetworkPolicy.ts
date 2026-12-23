const READ_ONLY_TABLE_PATHS = new Set([
  "/auth/v1/user",
  "/rest/v1/appointments",
  "/rest/v1/client_profiles",
  "/rest/v1/services",
  "/rest/v1/schedule_blocks",
  "/rest/v1/schedule_time_overrides",
  "/rest/v1/business_closures",
  "/rest/v1/booking_holidays",
]);
const READ_ONLY_RPC_POST_PATHS = new Set([
  "/rest/v1/rpc/is_admin",
  "/rest/v1/rpc/list_client_available_starts",
  "/rest/v1/rpc/list_admin_available_starts",
  // Funções STABLE, sem escrita, conferidas no catálogo de produção em 22/12/2026.
  "/rest/v1/rpc/admin_list_waitlist_requests",
  "/rest/v1/rpc/client_booking_base_start_minutes",
]);

export function isReadOnlyNetworkRequestAllowed(method: string, pathname: string) {
  const verb = method.toUpperCase();
  if ((verb === "GET" || verb === "HEAD") && READ_ONLY_TABLE_PATHS.has(pathname)) {
    return true;
  }
  return verb === "POST" && READ_ONLY_RPC_POST_PATHS.has(pathname);
}
