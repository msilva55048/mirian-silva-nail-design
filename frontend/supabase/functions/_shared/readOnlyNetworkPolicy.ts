const READ_ONLY_TABLE_PATHS = new Set([
  "/auth/v1/user",
  "/rest/v1/appointments",
  "/rest/v1/client_profiles",
  "/rest/v1/services",
]);
const READ_ONLY_RPC_POST_PATHS = new Set([
  "/rest/v1/rpc/is_admin",
  "/rest/v1/rpc/list_client_available_starts",
]);

export function isReadOnlyNetworkRequestAllowed(method: string, pathname: string) {
  const verb = method.toUpperCase();
  if ((verb === "GET" || verb === "HEAD") && READ_ONLY_TABLE_PATHS.has(pathname)) {
    return true;
  }
  return verb === "POST" && READ_ONLY_RPC_POST_PATHS.has(pathname);
}
