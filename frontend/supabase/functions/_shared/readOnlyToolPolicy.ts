type ReadOnlyArgs = Record<string, unknown>;

const APPOINTMENT_FOCI = new Set([
  "upcoming", "first", "last", "appointment_count", "client_count", "list",
]);

export function isReadOnlyToolAllowed(name: string, args: ReadOnlyArgs = {}) {
  if (name === "get_services") {
    return args.response_focus === undefined || ["list", "details", "price", "duration"].includes(String(args.response_focus));
  }
  if (name === "count_clients") {
    return args.response_focus === undefined || args.response_focus === "count";
  }
  if (name === "get_available_times") {
    const focus = String(args.response_focus ?? "");
    const hasRelativePeriod = typeof args.period === "string" && args.period.length > 0 && args.period !== "custom";
    const hasFullRange = typeof args.date_from === "string" && typeof args.date_to === "string";
    return ["availability", "count", "days", "times"].includes(focus) && (hasRelativePeriod || hasFullRange);
  }
  if (name === "list_appointments") {
    const focus = String(args.response_focus ?? "");
    if (!APPOINTMENT_FOCI.has(focus)) return false;
    if (focus === "upcoming") return args.period === "upcoming" || args.period === undefined;
    const hasPeriod = typeof args.period === "string" && args.period.length > 0;
    const hasFullRange = typeof args.date_from === "string" && typeof args.date_to === "string";
    const allTimeConfirmedCount = focus === "appointment_count" && args.status === "confirmed";
    return hasPeriod || hasFullRange || allTimeConfirmedCount;
  }
  return false;
}
