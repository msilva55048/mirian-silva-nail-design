import { buildClientAggregates } from "../_shared/clientSegments.ts";

const denoTest = (globalThis as typeof globalThis & {
  Deno: { test(name: string, test: () => void): void };
}).Deno;

denoTest.test("client visibility matches admin removal and restoration rules", () => {
  const profiles = [
    {
      id: "hidden",
      full_name: "Ana",
      phone_digits: "111",
      created_at: "2026-01-01",
      profile_photo_path: null,
      admin_hidden_at: "2026-01-10T12:00:00Z",
    },
    {
      id: "restored",
      full_name: "Bia",
      phone_digits: "222",
      created_at: "2026-01-01",
      profile_photo_path: null,
      admin_hidden_at: "2026-01-10T12:00:00Z",
    },
    {
      id: "fresh",
      full_name: "Cris",
      phone_digits: "333",
      created_at: "2026-01-01",
      profile_photo_path: null,
      admin_hidden_at: null,
    },
    {
      id: "only_hidden",
      full_name: "Dani",
      phone_digits: "444",
      created_at: "2026-01-01",
      profile_photo_path: null,
      admin_hidden_at: null,
    },
  ];
  const appointments = [
    {
      client_id: "hidden",
      client_phone: null,
      client_hidden: false,
      status: "completed",
      appointment_date: "2026-01-02",
      start_time: "09:00:00",
      duration_minutes: 60,
      created_at: "2026-01-02T12:00:00Z",
    },
    {
      client_id: "restored",
      client_phone: null,
      client_hidden: false,
      status: "completed",
      appointment_date: "2026-01-02",
      start_time: "09:00:00",
      duration_minutes: 60,
      created_at: "2026-01-02T12:00:00Z",
    },
    {
      client_id: "restored",
      client_phone: null,
      client_hidden: false,
      status: "completed",
      appointment_date: "2026-01-11",
      start_time: "09:00:00",
      duration_minutes: 60,
      created_at: "2026-01-11T12:00:00Z",
    },
    {
      client_id: "only_hidden",
      client_phone: null,
      client_hidden: true,
      status: "completed",
      appointment_date: "2026-01-02",
      start_time: "09:00:00",
      duration_minutes: 60,
      created_at: "2026-01-02T12:00:00Z",
    },
  ];
  const result = buildClientAggregates(
    profiles,
    appointments,
    new Date("2026-02-01T12:00:00Z"),
  );
  if (result.find((item) => item.profile.id === "hidden")?.visible !== false) {
    throw new Error("A profile removed from the admin list was not hidden.");
  }
  const restored = result.find((item) => item.profile.id === "restored");
  if (!restored?.visible || restored.visibleAppointments.length !== 1) {
    throw new Error(
      "A booking after the removal marker must restore the profile and exclude older records.",
    );
  }
  if (result.find((item) => item.profile.id === "fresh")?.visible !== true) {
    throw new Error(
      "A newly registered profile without appointments remains visible.",
    );
  }
  if (
    result.find((item) => item.profile.id === "only_hidden")?.visible !== false
  ) {
    throw new Error(
      "A profile with only individually hidden appointments must be excluded.",
    );
  }
  if (result.filter((item) => item.visible).length !== 2) {
    throw new Error("Visible client count must use the same hidden-appointment rule.");
  }
});

denoTest.test("client metrics exclude hidden, canceled and no-show visits and include legacy phone links", () => {
  const profiles = [
    {
      id: "a",
      full_name: "Ana",
      phone_digits: "551199",
      created_at: "2026-01-01",
      profile_photo_path: null,
      admin_hidden_at: null,
    },
  ];
  const appointments = [
    {
      client_id: "a",
      client_phone: null,
      client_hidden: false,
      status: "completed",
      appointment_date: "2026-02-01",
      start_time: "08:00:00",
      duration_minutes: 60,
      created_at: "2026-02-01T11:00:00Z",
    },
    {
      client_id: null,
      client_phone: "+55 (11) 99",
      client_hidden: false,
      status: "pending",
      appointment_date: "2026-02-03",
      start_time: "10:00:00",
      duration_minutes: 60,
      created_at: "2026-02-02T11:00:00Z",
    },
    {
      client_id: "a",
      client_phone: null,
      client_hidden: false,
      status: "cancelled",
      appointment_date: "2026-02-02",
      start_time: "10:00:00",
      duration_minutes: 60,
      created_at: "2026-02-02T11:00:00Z",
    },
    {
      client_id: "a",
      client_phone: null,
      client_hidden: false,
      status: "no-show",
      appointment_date: "2026-02-02",
      start_time: "11:00:00",
      duration_minutes: 60,
      created_at: "2026-02-02T12:00:00Z",
    },
    {
      client_id: "a",
      client_phone: null,
      client_hidden: true,
      status: "completed",
      appointment_date: "2026-01-15",
      start_time: "10:00:00",
      duration_minutes: 60,
      created_at: "2026-01-15T12:00:00Z",
    },
  ];
  const [aggregate] = buildClientAggregates(
    profiles,
    appointments,
    new Date("2026-02-02T12:00:00Z"),
  );
  if (aggregate.attendedAppointments.length !== 1) {
    throw new Error(
      "Attendance count included a canceled, no-show or hidden record.",
    );
  }
  if (aggregate.futureAppointments.length !== 1) {
    throw new Error(
      "Future count did not include the legacy phone-linked appointment.",
    );
  }
  if (aggregate.lastAttendance?.appointment_date !== "2026-02-01") {
    throw new Error("Last attendance date is incorrect.");
  }
  if (aggregate.cancelledCount !== 1) {
    throw new Error("Cancellation count is incorrect.");
  }
});
