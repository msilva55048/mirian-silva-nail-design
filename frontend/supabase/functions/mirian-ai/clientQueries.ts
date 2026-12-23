import { type SupabaseClient } from "@supabase/supabase-js";
import { clientProfileSearchFilter } from "../_shared/clientSearch.ts";
import {
  buildClientAggregates,
  type ClientAppointmentRow,
  type ClientProfileRow,
} from "../_shared/clientSegments.ts";
import { clientDateRange, textArg } from "./toolArguments.ts";
import { type ToolArgs } from "./types.ts";

export async function queryClients(
  client: SupabaseClient,
  args: ToolArgs,
) {
  const focus = args.response_focus === "frequency" ? "frequency" : args.response_focus;
  const segment = typeof args.segment === "string" ? args.segment : "all";
  const registeredRange = clientDateRange(
    args.registered_period,
    args.registered_from,
    args.registered_to,
  );
  if (segment === "new" && !registeredRange) {
    return { clarification_required: "Qual período devo usar para considerar as clientes novas?" };
  }
  const inactiveDays = Number.isInteger(args.inactive_days)
    ? Number(args.inactive_days)
    : null;
  if (segment === "inactive_period" && (!inactiveDays || inactiveDays < 1 || inactiveDays > 3_650)) {
    return { clarification_required: "Há quanto tempo sem atendimento devo considerar uma cliente inativa?" };
  }
  const attendanceRange = clientDateRange(
    args.attendance_period,
    args.attendance_from,
    args.attendance_to,
  );
  const term = textArg(args, "query", 120, false);
  const requestedFields = Array.isArray(args.fields)
    ? args.fields.filter((field): field is string => typeof field === "string")
    : [];
  const profileFields = [
    "id", "full_name", "phone_digits", "created_at", "profile_photo_path", "admin_hidden_at",
    ...(requestedFields.includes("phone") ? ["phone"] : []),
    ...(requestedFields.includes("email") ? ["email"] : []),
  ].join(",");
  let profileQuery = client.from("client_profiles")
    .select(profileFields, { count: "exact" });
  if (term.length >= 2) {
    profileQuery = profileQuery.or(clientProfileSearchFilter(term));
  }
  if (registeredRange) {
    profileQuery = profileQuery
      .gte("created_at", `${registeredRange.from}T00:00:00-03:00`)
      .lte("created_at", `${registeredRange.to}T23:59:59.999-03:00`);
  }
  const { data: profileData, error: profileError, count: profileCount } =
    await profileQuery.order("full_name").range(0, 999);
  if (profileError) throw profileError;
  const profiles = (profileData ?? []) as unknown as ClientProfileRow[];
  if ((profileCount ?? profiles.length) > profiles.length) {
    return { truncated: true, count: null };
  }
  if (!profiles.length) return { focus, count: 0, total: 0, clients: [] };

  const ids = profiles.map((profile) => profile.id);
  const [linkedAppointments, legacyAppointments] = await Promise.all([
    client.from("appointments").select(
      "client_id,client_phone,client_hidden,status,appointment_date,start_time,duration_minutes,created_at",
    ).in("client_id", ids).order("appointment_date").order("start_time")
      .range(0, 4_999),
    client.from("appointments").select(
      "client_id,client_phone,client_hidden,status,appointment_date,start_time,duration_minutes,created_at",
    ).is("client_id", null).order("appointment_date").order("start_time")
      .range(0, 4_999),
  ]);
  if (linkedAppointments.error) throw linkedAppointments.error;
  if (legacyAppointments.error) throw legacyAppointments.error;
  if (linkedAppointments.data?.length === 5_000 || legacyAppointments.data?.length === 5_000) {
    return { truncated: true, count: null };
  }
  const appointments = [
    ...(linkedAppointments.data ?? []),
    ...(legacyAppointments.data ?? []),
  ] as unknown as ClientAppointmentRow[];
  const now = new Date();
  const aggregates = buildClientAggregates(profiles, appointments, now)
    .filter((item) => item.visible);

  const needsAnamnesis = segment === "without_anamnesis" ||
    typeof args.has_anamnesis === "boolean" ||
    requestedFields.includes("has_anamnesis");
  const anamnesisIds = new Set<string>();
  if (needsAnamnesis) {
    const { data, error } = await client.from("client_anamnesis")
      .select("client_id").in("client_id", aggregates.map((item) => item.profile.id))
      .range(0, 999);
    if (error) throw error;
    for (const row of data ?? []) anamnesisIds.add(String(row.client_id));
  }

  const inactiveCutoff = inactiveDays === null
    ? null
    : new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" })
      .format(new Date(now.getTime() - inactiveDays * 86_400_000));
  const minAttendances = Number.isInteger(args.min_attendances)
    ? Number(args.min_attendances)
    : segment === "recurring" ? 2 : segment === "never_attended" ? 0 : null;
  const maxAttendances = Number.isInteger(args.max_attendances)
    ? Number(args.max_attendances)
    : segment === "never_attended" ? 0 : null;

  const candidates = aggregates.filter((item) => {
    const profile = item.profile;
    const attended = item.attendedAppointments.filter((row) =>
      !attendanceRange ||
      (row.appointment_date >= attendanceRange.from &&
        row.appointment_date <= attendanceRange.to)
    );
    const cancellationCount = item.visibleAppointments.filter((row) =>
      row.status === "cancelled" && (!attendanceRange ||
        (row.appointment_date >= attendanceRange.from && row.appointment_date <= attendanceRange.to))
    ).length;
    if (segment === "without_future_appointments" && item.futureAppointments.length) return false;
    if (segment === "without_photo" && Boolean(profile.profile_photo_path)) return false;
    if (segment === "without_anamnesis" && anamnesisIds.has(profile.id)) return false;
    if (segment === "inactive_period" && item.attendedAppointments.some((row) =>
      row.appointment_date >= String(inactiveCutoff)
    )) return false;
    if (segment === "cancelled" && cancellationCount === 0) return false;
    if (typeof args.has_future_appointments === "boolean" &&
      (item.futureAppointments.length > 0) !== args.has_future_appointments) return false;
    if (typeof args.has_photo === "boolean" &&
      Boolean(profile.profile_photo_path) !== args.has_photo) return false;
    if (typeof args.has_anamnesis === "boolean" &&
      anamnesisIds.has(profile.id) !== args.has_anamnesis) return false;
    if (minAttendances !== null && attended.length < minAttendances) return false;
    if (maxAttendances !== null && attended.length > maxAttendances) return false;
    return true;
  });

  const sortBy = args.sort_by;
  candidates.sort((a, b) => {
    if (sortBy === "registered_recent") {
      return b.profile.created_at.localeCompare(a.profile.created_at);
    }
    if (sortBy === "visit_count" || focus === "frequency") {
      return b.attendedAppointments.length - a.attendedAppointments.length ||
        a.profile.full_name.localeCompare(b.profile.full_name, "pt-BR");
    }
    if (sortBy === "last_attendance") {
      return String(b.lastAttendance?.appointment_date ?? "")
        .localeCompare(String(a.lastAttendance?.appointment_date ?? ""));
    }
    return a.profile.full_name.localeCompare(b.profile.full_name, "pt-BR");
  });
  const limit = Math.min(
    250,
    Math.max(1, Number(args.limit) || (focus === "list" ? 250 : 50)),
  );
  const offset = Math.max(0, Number(args.offset) || 0);
  const page = candidates.slice(offset, offset + limit);
  if (focus === "count") return { focus, count: candidates.length };
  const clients = page.map((item) => {
    const profile = item.profile;
    const attendanceRows = item.attendedAppointments.filter((row) =>
      !attendanceRange ||
      (row.appointment_date >= attendanceRange.from && row.appointment_date <= attendanceRange.to)
    );
    const lastAttendance = [...attendanceRows].sort((a, b) =>
      b.appointment_date.localeCompare(a.appointment_date) ||
      b.start_time.localeCompare(a.start_time)
    )[0];
    const row: Record<string, unknown> = { id: profile.id, full_name: profile.full_name };
    if (requestedFields.includes("phone")) row.phone = profile.phone ?? null;
    if (requestedFields.includes("email")) row.email = profile.email ?? null;
    if (requestedFields.includes("created_at")) row.created_at = profile.created_at;
    if (requestedFields.includes("has_photo")) row.has_photo = Boolean(profile.profile_photo_path);
    if (requestedFields.includes("has_anamnesis")) row.has_anamnesis = anamnesisIds.has(profile.id);
    if (requestedFields.includes("visit_count") || focus === "frequency") row.visit_count = attendanceRows.length;
    if (requestedFields.includes("last_attendance_date") || focus === "frequency") {
      row.last_attendance_date = lastAttendance?.appointment_date ?? null;
    }
    if (requestedFields.includes("future_appointments")) {
      row.future_appointments = item.futureAppointments.length;
    }
    if (requestedFields.includes("cancellation_count")) {
      row.cancellation_count = item.visibleAppointments.filter((item) =>
        item.status === "cancelled" && (!attendanceRange ||
          (item.appointment_date >= attendanceRange.from && item.appointment_date <= attendanceRange.to))
      ).length;
    }
    return row;
  });
  return {
    focus,
    count: candidates.length,
    total: candidates.length,
    offset,
    limit,
    has_more: offset + page.length < candidates.length,
    clients,
  };
}

export function countBy(rows: Array<Record<string, unknown>>, field: string) {
  return rows.reduce<Record<string, number>>((counts, row) => {
    const value = typeof row[field] === "string" ? String(row[field]) : "unknown";
    counts[value] = (counts[value] ?? 0) + 1;
    return counts;
  }, {});
}

export function summarizeClientDataQuality(
  profiles: Array<{full_name: string; phone: string; phone_digits: string}>,
) {
  const phoneCounts = new Map<string, number>();
  for (const profile of profiles) {
    const key = String(profile.phone_digits ?? "");
    if (key) phoneCounts.set(key, (phoneCounts.get(key) ?? 0) + 1);
  }
  return {
    duplicate_groups: [...phoneCounts.values()].filter((count) => count > 1).length,
    incomplete_profiles: profiles.filter((profile) =>
      !String(profile.full_name ?? "").trim() ||
      !String(profile.phone ?? "").trim() ||
      !String(profile.phone_digits ?? "").trim()
    ).length,
    scanned_profiles: profiles.length,
    truncated: false,
  };
}
