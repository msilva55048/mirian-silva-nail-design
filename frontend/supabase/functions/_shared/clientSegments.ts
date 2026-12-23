export type ClientProfileRow = {
  id: string;
  full_name: string;
  phone_digits: string;
  created_at: string;
  profile_photo_path: string | null;
  admin_hidden_at: string | null;
  phone?: string;
  email?: string | null;
};

export type ClientAppointmentRow = {
  client_id: string | null;
  client_phone: string | null;
  client_hidden: boolean;
  status: string;
  appointment_date: string;
  start_time: string;
  duration_minutes: number;
  created_at: string;
};

export type ClientAggregate = {
  profile: ClientProfileRow;
  visible: boolean;
  visibleAppointments: ClientAppointmentRow[];
  attendedAppointments: ClientAppointmentRow[];
  futureAppointments: ClientAppointmentRow[];
  cancelledCount: number;
  lastAttendance: ClientAppointmentRow | null;
};

export function normalizeClientPhone(value: string | null | undefined) {
  return String(value ?? "").replace(/\D/g, "");
}

function businessDateTime(date: string, time: string) {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute, second] = time.slice(0, 8).split(":").map(Number);
  const wallClockUtc = Date.UTC(
    year,
    month - 1,
    day,
    hour,
    minute,
    second || 0,
  );
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(wallClockUtc));
  const part = (type: string) =>
    Number(parts.find((item) => item.type === type)?.value ?? 0);
  const representedUtc = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
    part("second"),
  );
  const firstOffset = representedUtc - wallClockUtc;
  const firstGuess = wallClockUtc - firstOffset;
  const correctedParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(firstGuess));
  const corrected = (type: string) =>
    Number(correctedParts.find((item) => item.type === type)?.value ?? 0);
  const correctedUtc = Date.UTC(
    corrected("year"),
    corrected("month") - 1,
    corrected("day"),
    corrected("hour"),
    corrected("minute"),
    corrected("second"),
  );
  return new Date(wallClockUtc - (correctedUtc - firstGuess));
}

export function buildClientAggregates(
  profiles: ClientProfileRow[],
  appointments: ClientAppointmentRow[],
  now = new Date(),
): ClientAggregate[] {
  const byId = new Map(profiles.map((profile) => [profile.id, profile]));
  const byPhone = new Map<string, string>();
  for (const profile of profiles) {
    const phone = normalizeClientPhone(profile.phone_digits || profile.phone);
    if (phone) byPhone.set(phone, profile.id);
  }
  const grouped = new Map<string, ClientAppointmentRow[]>();
  for (const appointment of appointments) {
    const id = appointment.client_id && byId.has(appointment.client_id)
      ? appointment.client_id
      : byPhone.get(normalizeClientPhone(appointment.client_phone));
    if (!id) continue;
    const rows = grouped.get(id) ?? [];
    rows.push(appointment);
    grouped.set(id, rows);
  }

  return profiles.map((profile) => {
    const rows = grouped.get(profile.id) ?? [];
    const removedAt = profile.admin_hidden_at
      ? new Date(profile.admin_hidden_at).getTime()
      : Number.NEGATIVE_INFINITY;
    const visibleAppointments = rows.filter((row) =>
      row.client_hidden !== true &&
      new Date(row.created_at).getTime() > removedAt
    );
    const attendedAppointments = visibleAppointments.filter((row) => {
      if (["cancelled", "no-show"].includes(row.status)) return false;
      if (row.status === "completed") return true;
      const end = businessDateTime(row.appointment_date, row.start_time);
      end.setMinutes(end.getMinutes() + Number(row.duration_minutes ?? 0));
      return end.getTime() <= now.getTime();
    });
    const futureAppointments = visibleAppointments.filter((row) => {
      const end = businessDateTime(row.appointment_date, row.start_time);
      end.setMinutes(end.getMinutes() + Number(row.duration_minutes ?? 0));
      return ["pending", "confirmed"].includes(row.status) &&
        end.getTime() > now.getTime();
    });
    const lastAttendance = [...attendedAppointments].sort((a, b) =>
      businessDateTime(b.appointment_date, b.start_time).getTime() -
      businessDateTime(a.appointment_date, a.start_time).getTime()
    )[0] ?? null;
    return {
      profile,
      visible: profile.admin_hidden_at
        ? visibleAppointments.length > 0
        : rows.length === 0 || visibleAppointments.length > 0,
      visibleAppointments,
      attendedAppointments,
      futureAppointments,
      cancelledCount: visibleAppointments.filter((row) =>
        row.status === "cancelled"
      ).length,
      lastAttendance,
    };
  });
}
