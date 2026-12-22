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
  const scoped = (typeof args.period === "string" && args.period.length > 0 && args.period !== "custom") ||
    (typeof args.date_from === "string" && typeof args.date_to === "string");
  if (name === "get_schedule") {
    return scoped && ["blocks", "has_blocks", "block_count", "hours"].includes(String(args.response_focus));
  }
  if (name === "get_finance_summary") {
    return args.response_focus === "pending_all_time" || (scoped &&
      ["paid_completed", "pending_completed", "scheduled_forecast", "completed_revenue"].includes(String(args.response_focus)));
  }
  if (name === "get_waitlist") return ["list", "count"].includes(String(args.response_focus));
  if (name === "query_clients") {
    return args.response_focus === "count" && ["all", "new", "without_future_appointments"].includes(String(args.segment));
  }
  return false;
}
