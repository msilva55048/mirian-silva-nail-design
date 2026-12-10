const READ_ONLY_TABLE_PATHS = new Set([
  "/auth/v1/user",
  "/rest/v1/appointments",
  "/rest/v1/client_profiles",
  "/rest/v1/services",
]);

export function isReadOnlyNetworkRequestAllowed(method: string, pathname: string) {
  const verb = method.toUpperCase();
  if ((verb === "GET" || verb === "HEAD") && READ_ONLY_TABLE_PATHS.has(pathname)) {
    return true;
  }
  return verb === "POST" && pathname === "/rest/v1/rpc/is_admin";
}
