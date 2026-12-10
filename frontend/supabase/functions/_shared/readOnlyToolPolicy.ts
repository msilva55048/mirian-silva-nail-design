const READ_ONLY_TOOLS = new Set(["list_appointments", "get_services"]);

export function isReadOnlyToolAllowed(name: string) {
  return READ_ONLY_TOOLS.has(name);
}
