import { createClient } from "@supabase/supabase-js";
import { addCalendarDays } from "../_shared/availabilityRange.ts";
import { countBy } from "./clientQueries.ts";
import { dateRange, textArg } from "./toolArguments.ts";
import { type ToolArgs } from "./types.ts";

export async function getAdminPushStatus(
  userId: string,
  args: ToolArgs,
  signal: AbortSignal,
) {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("O estado do Web Push administrativo está indisponível.");
  }
  // This privileged client is used only after the authenticated is_admin check above.
  // It reads a narrow projection and never returns push endpoints or key material.
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init = {}) => fetch(input, {
        ...init,
        signal: AbortSignal.any([signal, init.signal].filter((item): item is AbortSignal => Boolean(item))),
      }),
    },
  });
  const focus = typeof args.response_focus === "string" ? args.response_focus : "summary";
  const clientQuery = textArg(args, "client_query", 120, false);
  const appointmentTime = textArg(args, "appointment_time", 5, false);
  if (appointmentTime && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(appointmentTime)) {
    throw new Error("Informe o horário no formato HH:MM.");
  }
  const safeClientQuery = clientQuery.replace(/[%_,()]/g, " ").trim();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const defaultFromDate = addCalendarDays(today, -29);
  const range = focus === "subscriptions" || focus === "pending"
    ? null
    : args.period || args.date_from || args.date_to
    ? dateRange(args)
    : { from: defaultFromDate, to: today };
  const fromTimestamp = range ? `${range.from}T00:00:00-03:00` : null;
  const toTimestamp = range ? `${range.to}T23:59:59.999-03:00` : null;
  const eventFocus = focus === "events" || focus === "failures";
  const opportunityFocus = focus === "opportunities";
  const eventFields = eventFocus
    ? "id,event_type,client_name,service_name,old_date,old_time,new_date,new_time,status,attempts,created_at,processed_at"
    : "id,event_type,status,created_at,processed_at";
  let eventQuery = adminClient.from("appointment_push_events").select(eventFields)
    .order("created_at", { ascending: false }).limit(2_000);
  if (range) eventQuery = eventQuery.gte("created_at", fromTimestamp!).lte("created_at", toTimestamp!);
  if (typeof args.event_type === "string" && args.event_type.trim()) {
    eventQuery = eventQuery.eq("event_type", args.event_type.trim());
  }
  if (safeClientQuery) eventQuery = eventQuery.ilike("client_name", `%${safeClientQuery}%`);
  if (typeof args.status === "string" && args.status.trim() && focus !== "failures") {
    eventQuery = eventQuery.eq("status", args.status.trim());
  }
  if (focus === "pending") eventQuery = eventQuery.in("status", ["pending", "processing"]);
  const [eventsResponse, dispatchResponse, remindersResponse, subscriptionsResponse, opportunitiesResponse] = await Promise.all([
    focus === "subscriptions" || focus === "reminders" || opportunityFocus
      ? Promise.resolve({ data: [], error: null })
      : eventQuery,
    focus === "subscriptions" || focus === "reminders" || opportunityFocus
      ? Promise.resolve({ data: [], error: null })
      : (() => {
        let query = adminClient.from("appointment_push_dispatches")
          .select("event_id,subscription_id,status,attempts,created_at,sent_at")
          .order("created_at", { ascending: false }).limit(3_000);
        if (range) query = query.gte("created_at", fromTimestamp!).lte("created_at", toTimestamp!);
        if (focus === "pending") query = query.in("status", ["pending", "processing"]);
        return query;
      })(),
    focus === "subscriptions" || focus === "events" || focus === "failures" || opportunityFocus
      ? Promise.resolve({ data: [], error: null })
      : (() => {
        let query = adminClient.from("client_push_reminders")
          .select("reminder_type,status,attempts,appointment_at,created_at,processed_at,appointments!client_push_reminders_appointment_id_fkey(client_name,service_name,appointment_date,start_time)")
          .order("appointment_at", { ascending: false }).limit(2_000);
        if (range) query = query.gte("appointment_at", fromTimestamp!).lte("appointment_at", toTimestamp!);
        if (safeClientQuery) query = query.ilike("appointments.client_name", `%${safeClientQuery}%`);
        if (appointmentTime) query = query.eq("appointments.start_time", `${appointmentTime}:00`);
        if (typeof args.status === "string" && args.status.trim()) query = query.eq("status", args.status.trim());
        return query;
      })(),
    focus === "reminders" || focus === "events" || focus === "failures" || opportunityFocus
      ? Promise.resolve({ data: [], error: null })
      : adminClient.from("admin_push_subscriptions")
        .select("id,last_success_at,updated_at")
        .eq("admin_user_id", userId).order("updated_at", { ascending: false }).limit(100),
    opportunityFocus
      ? adminClient.from("waitlist_opportunities").select("id", {count:"exact",head:true})
        .eq("status", "open").gte("appointment_date", today).gt("expires_at", new Date().toISOString())
      : Promise.resolve({data:[],error:null,count:null}),
  ]);
  for (const response of [eventsResponse, dispatchResponse, remindersResponse, subscriptionsResponse, opportunitiesResponse]) {
    if (response.error) throw response.error;
  }
  const events = (eventsResponse.data ?? []) as unknown as Array<Record<string, unknown>>;
  const dispatches = (dispatchResponse.data ?? []) as Array<Record<string, unknown>>;
  const reminders = (remindersResponse.data ?? []) as Array<Record<string, unknown>>;
  const subscriptions = (subscriptionsResponse.data ?? []) as Array<Record<string, unknown>>;
  const truncated = events.length === 2_000 || dispatches.length === 3_000 || reminders.length === 2_000 || subscriptions.length === 100;
  if (truncated) return { truncated: true, focus };
  const period = range ? { from: range.from, to: range.to } : null;
  if (focus === "subscriptions") {
    return {
      focus,
      count: subscriptions.length,
      last_success_at: subscriptions.map((row) => row.last_success_at)
        .filter((value): value is string => typeof value === "string").sort().at(-1) ?? null,
    };
  }
  if (focus === "pending") {
    return { focus, count: dispatches.length };
  }
  if (opportunityFocus) {
    return {focus, count: opportunitiesResponse.count ?? 0};
  }
  if (focus === "reminders") {
    if (safeClientQuery || appointmentTime) {
      return {
        focus,
        period,
        reminders: reminders.map((row) => {
          const appointment = row.appointments && typeof row.appointments === "object"
            ? row.appointments as Record<string, unknown>
            : {};
          return {
            client_name: appointment.client_name,
            service_name: appointment.service_name,
            appointment_date: appointment.appointment_date,
            start_time: appointment.start_time,
            reminder_type: row.reminder_type,
            status: row.status,
            attempts: row.attempts,
            appointment_at: row.appointment_at,
            processed_at: row.processed_at,
          };
        }),
      };
    }
    return { focus, period, status_counts: countBy(reminders, "status"), type_counts: countBy(reminders, "reminder_type") };
  }
  const dispatchStatusCounts = countBy(dispatches, "status");
  if (focus === "failures") {
    const dispatchGroups = new Map<string, number>();
    for (const row of dispatches) {
      const key = `${String(row.event_id)}:${String(row.subscription_id)}`;
      dispatchGroups.set(key, (dispatchGroups.get(key) ?? 0) + 1);
    }
    return {
      focus,
      period,
      duplicate_dispatch_groups: [...dispatchGroups.values()].filter((count) => count > 1).length,
      event_failures: events.filter((row) => ["failed", "processed_with_errors"].includes(String(row.status)))
        .map(({ event_type, status, created_at }) => ({ event_type, status, created_at })),
      dispatch_failures: dispatches.filter((row) => ["failed", "invalid"].includes(String(row.status)))
        .map(({ event_id, status, attempts, created_at }) => ({ event_id, status, attempts, created_at })),
    };
  }
  if (focus === "events") {
    const dispatchesByEvent = new Map<string, Array<Record<string, unknown>>>();
    for (const dispatch of dispatches) {
      const eventId = String(dispatch.event_id ?? "");
      const rows = dispatchesByEvent.get(eventId) ?? [];
      rows.push(dispatch);
      dispatchesByEvent.set(eventId, rows);
    }
    return {
      focus,
      period,
      events: events.map((event) => ({
        event_type: event.event_type,
        client_name: event.client_name,
        service_name: event.service_name,
        old_date: event.old_date,
        old_time: event.old_time,
        new_date: event.new_date,
        new_time: event.new_time,
        status: event.status,
        attempts: event.attempts,
        created_at: event.created_at,
        processed_at: event.processed_at,
        dispatch_statuses: countBy(dispatchesByEvent.get(String(event.id)) ?? [], "status"),
      })),
    };
  }
  return {
    focus: "summary",
    period,
    event_count: events.length,
    event_status_counts: countBy(events, "status"),
    dispatch_status_counts: dispatchStatusCounts,
    reminder_status_counts: countBy(reminders, "status"),
    subscription_count: subscriptions.length,
    last_success_at: subscriptions.map((row) => row.last_success_at)
      .filter((value): value is string => typeof value === "string").sort().at(-1) ?? null,
  };
}
