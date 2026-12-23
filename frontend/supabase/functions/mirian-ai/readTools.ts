import { type SupabaseClient } from "@supabase/supabase-js";
import { resolveBusinessPeriod } from "../_shared/timePeriod.ts";
import { normalizeBrazilianWhatsAppNumber } from "../_shared/whatsapp.ts";
import { queryNextAppointment } from "../_shared/nextAppointment.ts";
import { addCalendarDays } from "../_shared/availabilityRange.ts";
import { getAvailableTimes, getServices } from "./availability.ts";
import { queryClients, summarizeClientDataQuality } from "./clientQueries.ts";
import { buildWhatsAppMessage, dueMessageTypes, type MessageAppointment } from "./messages.ts";
import { getAdminPushStatus } from "./pushStatus.ts";
import { READ_ONLY_REAL_DATA_TEST } from "./runtime.ts";
import { dateRange, isIsoDate, isTime, textArg } from "./toolArguments.ts";
import { type ToolArgs, type ToolResult } from "./types.ts";

export async function runReadTool(
  name: string,
  args: ToolArgs,
  client: SupabaseClient,
  isAdmin: boolean,
  userId: string,
  signal: AbortSignal,
): Promise<ToolResult> {
  if (name === "get_mirian_ai_usage") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const { data, error } = await client.rpc("get_mirian_ai_neuron_usage");
    if (error) throw error;
    return { result: data };
  }
  if (name === "get_services") {
    return { result: await getServices(client, isAdmin, args) };
  }
  if (name === "get_available_times") {
    return { result: await getAvailableTimes(client, args) };
  }
  if (name === "query_clients") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    return { result: await queryClients(client, args) };
  }
  if (name === "get_client_data_quality") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const pageSize = 1_000;
    const maxRows = 20_000;
    const profiles: Array<{full_name: string; phone: string; phone_digits: string}> = [];
    for (let offset = 0; offset < maxRows; offset += pageSize) {
      const {data, error} = await client.from("client_profiles")
        .select("full_name,phone,phone_digits")
        .is("admin_hidden_at", null)
        .order("id")
        .range(offset, offset + pageSize - 1);
      if (error) throw error;
      const rows = (data ?? []) as Array<{full_name: string; phone: string; phone_digits: string}>;
      profiles.push(...rows);
      if (rows.length < pageSize) return {result: summarizeClientDataQuality(profiles)};
    }
    return {result: {...summarizeClientDataQuality(profiles), truncated: true}};
  }
  if (name === "count_clients") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    return {
      result: await queryClients(client, {
        response_focus: "count",
        segment: "all",
      }),
    };
  }

  if (name === "list_appointments") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const focus = String(args.response_focus ?? "summary");
    let clientQuery = textArg(args, "client_query", 100, false);
    const status = textArg(args, "status", 32, false);
    const service = textArg(args, "service_name", 120, false);
    const minimalFields = "id,client_id,client_name,service_name,appointment_date,start_time,status";
    if (focus === "upcoming") {
      if (READ_ONLY_REAL_DATA_TEST && clientQuery) {
        const safeName = clientQuery.replace(/[%_,()]/g, " ").trim();
        const {data: profiles, error: profileError} = await client.from("client_profiles")
          .select("full_name")
          .is("admin_hidden_at", null)
          .ilike("full_name", `${safeName}%`)
          .order("full_name")
          .limit(2);
        if (profileError) throw profileError;
        if (!profiles?.length) {
          return {result: {focus, clarification_required: "Não localizei uma cliente com esse nome. Informe o nome completo para eu consultar com segurança."}};
        }
        if (profiles.length > 1) {
          return {result: {focus, clarification_required: "Encontrei mais de uma cliente com esse nome. Informe o nome completo para eu consultar com segurança."}};
        }
        clientQuery = String(profiles[0].full_name ?? "");
      }
      const hasDates = Boolean(args.date_from || args.date_to);
      const hasScopedPeriod = Boolean(args.period && args.period !== "upcoming");
      const period = hasScopedPeriod || hasDates
        ? dateRange({ ...args, period: hasScopedPeriod ? args.period : undefined })
        : undefined;
      const appointment = await queryNextAppointment(client, { period, clientQuery, service, status });
      return { result: { focus, appointment, period } };
    }
    if (focus === "first" || focus === "last") {
      const { from, to } = dateRange(args);
      let query = client.from("appointments").select(minimalFields)
        .not("status", "in", "(cancelled,no-show)")
        .gte("appointment_date", from).lte("appointment_date", to);
      if (clientQuery) {
        const safe = clientQuery.replace(/[,()%]/g, " ");
        query = query.or(`client_name.ilike.%${safe}%,client_phone.ilike.%${safe}%`);
      }
      if (service) query = query.ilike("service_name", `%${service.replace(/[%_]/g, " ")}%`);
      const ascending = focus !== "last";
      const { data, error } = await query.order("appointment_date", { ascending })
        .order("start_time", { ascending }).limit(1);
      if (error) throw error;
      return { result: { focus, appointment: data?.[0] ?? null, period: { from, to } } };
    }

    if (focus === "appointment_count") {
      const unscopedConfirmedCount = status === "confirmed" &&
        !args.period && !args.date_from && !args.date_to;
      const range = unscopedConfirmedCount ? null : dateRange(args);
      let query = client.from("appointments").select("id", { count: "exact", head: true })
        ;
      if (range) query = query.gte("appointment_date", range.from).lte("appointment_date", range.to);
      if (!status) query = query.not("status", "in", "(cancelled,no-show)");
      if (clientQuery) {
        const safe = clientQuery.replace(/[,()%]/g, " ");
        query = query.or(`client_name.ilike.%${safe}%,client_phone.ilike.%${safe}%`);
      }
      if (status) query = query.eq("status", status);
      if (service) query = query.ilike("service_name", `%${service.replace(/[%_]/g, " ")}%`);
      const { count, error } = await query;
      if (error) throw error;
      return { result: { focus, count: count ?? 0, period: range } };
    }

    if (focus === "client_count") {
      const { from, to } = dateRange(args);
      let query = client.from("appointments").select("client_id,client_name", { count: "exact" })
        .gte("appointment_date", from).lte("appointment_date", to);
      if (!status) query = query.not("status", "in", "(cancelled,no-show)");
      if (clientQuery) {
        const safe = clientQuery.replace(/[,()%]/g, " ");
        query = query.or(`client_name.ilike.%${safe}%,client_phone.ilike.%${safe}%`);
      }
      if (status) query = query.eq("status", status);
      if (service) query = query.ilike("service_name", `%${service.replace(/[%_]/g, " ")}%`);
      const { data, error, count } = await query.limit(2_000);
      if (error) throw error;
      const rows = (data ?? []) as unknown as Array<{
        client_id: string | null;
        client_name: string | null;
      }>;
      if ((count ?? rows.length) > rows.length) return { result: { focus, truncated: true } };
      const keys = rows.map((row) => row.client_id
        ? `id:${row.client_id}`
        : `name:${String(row.client_name ?? "").trim().toLocaleLowerCase("pt-BR")}`)
        .filter((key: string) => key !== "name:");
      return { result: { focus, count: new Set(keys).size, period: { from, to } } };
    }

    const { from, to } = dateRange(args);
    let query = client.from("appointments")
      .select(focus === "list"
        ? minimalFields
        : "id,client_id,client_name,service_name,appointment_date,start_time,duration_minutes,price_cents,status,is_paid", { count: "exact" })
      .gte("appointment_date", from).lte("appointment_date", to)
      .order("appointment_date").order("start_time").limit(focus === "list" ? 100 : 500);
      if (clientQuery) {
        const safe = clientQuery.replace(/[,()%]/g, " ");
        query = query.or(`client_name.ilike.%${safe}%,client_phone.ilike.%${safe}%`);
      }
      if (status) query = query.eq("status", status);
      // Na agenda, cancelada e falta não são atendimentos; só aparecem se pedidas.
      else if (focus === "list") query = query.not("status", "in", "(cancelled,no-show)");
      if (service) query = query.ilike("service_name", `%${service.replace(/[%_]/g, " ")}%`);
    const { data, error, count } = await query;
    if (error) throw error;
    const rows = (data ?? []) as unknown as Array<{
      id: string;
      client_id: string | null;
      client_name: string | null;
      service_name: string | null;
      appointment_date: string;
      start_time: string;
      duration_minutes: number | null;
      price_cents: number | null;
      status: string;
      is_paid: boolean | null;
    }>;
    const actionable = rows.filter((row) =>
      !["cancelled", "no-show"].includes(String(row.status))
    );
    const clientKeys = actionable.map((row) =>
      row.client_id
        ? `id:${row.client_id}`
        : `name:${
          String(row.client_name ?? "").trim().toLocaleLowerCase("pt-BR")
        }`
    ).filter((key) => key !== "name:");
    const statusCounts = rows.reduce((counts, row) => {
      const key = String(row.status ?? "unknown");
      counts[key] = (counts[key] ?? 0) + 1;
      return counts;
    }, {} as Record<string, number>);
    const truncated = (count ?? rows.length) > rows.length;
    return {
      result: {
        period: { from, to },
        summary: {
          total_records_including_cancelled: count ?? rows.length,
          appointment_count_excluding_cancelled_and_no_show: truncated
            ? null
            : actionable.length,
          distinct_clients_excluding_cancelled_and_no_show: truncated
            ? null
            : new Set(clientKeys).size,
          by_status_including_cancelled: statusCounts,
          first_appointment_excluding_cancelled_and_no_show: truncated
            ? null
            : actionable[0] ?? null,
          next_upcoming_appointment: truncated
            ? null
            : actionable.find((row) =>
              ["pending", "confirmed"].includes(String(row.status)) &&
              new Date(
                  `${row.appointment_date}T${
                    String(row.start_time).slice(0, 8)
                  }-03:00`,
                ).getTime() >= Date.now()
            ) ?? null,
          last_appointment_excluding_cancelled_and_no_show: truncated
            ? null
            : actionable.at(-1) ?? null,
          truncated,
        },
        appointments: rows,
      },
    };
  }

  if (name === "search_clients") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const queryText = textArg(args, "query", 120);
    if (queryText.length < 2) {
      throw new Error("Informe pelo menos dois caracteres para pesquisar.");
    }
    const result = await queryClients(client, {
      response_focus: "list",
      segment: "all",
      query: queryText,
      limit: 20,
      fields: [],
    });
    return { result: result && typeof result === "object" && Array.isArray((result as Record<string, unknown>).clients)
      ? (result as Record<string, unknown>).clients
      : result };
  }

  if (name === "get_client_details") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const clientId = textArg(args, "client_id", 36);
    const detailScope = String(args.detail_scope ?? "profile");
    const allowedProfileFields = new Set([
      "phone", "email", "created_at", "profile_photo_path",
      "whatsapp_opt_in", "whatsapp_opt_out_at",
    ]);
    const requestedFields = Array.isArray(args.requested_fields)
      ? args.requested_fields.filter((field): field is string =>
        typeof field === "string" && allowedProfileFields.has(field)
      )
      : [];
    const profileFields = ["id", "full_name", ...requestedFields];
    const { data: profile, error: profileError } = await client.from(
      "client_profiles",
    )
      .select(profileFields.join(","))
      .eq("id", clientId).maybeSingle();
    if (profileError) throw profileError;
    if (!profile) throw new Error("Cliente não encontrada.");
    let appointments: unknown[] = [];
    if (["last_appointment", "history", "full"].includes(detailScope)) {
      const { data, error } = await client.from("appointments")
        .select("service_name,appointment_date,start_time,status")
        .eq("client_id", clientId).order("appointment_date", { ascending: false })
        .order("start_time", { ascending: false })
        .limit(detailScope === "last_appointment" ? 1 : 100);
      if (error) throw error;
      appointments = data ?? [];
    }
    let anamnesis = null;
    if (args.include_anamnesis === true) {
      const { data, error } = await client.from("client_anamnesis")
        .select(
          "birth_date,referral,pregnant,diabetes,bariatric,chemotherapy,thyroid,nail_biting,allergies,mycosis,continuous_medication,cleaning_products,profession,work_schedule",
        )
        .eq("client_id", clientId).maybeSingle();
      if (error) throw error;
      anamnesis = data;
    }
    return {
      result: {
        profile,
        appointments: appointments ?? [],
        ...(anamnesis ? { anamnesis } : {}),
      },
    };
  }

  if (name === "get_client_nail_history") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const clientId = textArg(args, "client_id", 36);
    const { data, error } = await client.from("nail_records")
      .select(
        "id,notes,created_at,nail_record_photos(id,photo_path,created_at)",
      )
      .eq("client_id", clientId).order("created_at", { ascending: false })
      .limit(args.response_focus === "latest" ? 1 : 50);
    if (error) throw error;
    const links: Array<{ label: string; url: string }> = [];
    const records = await Promise.all(
      (data ?? []).map(
        async (
          record: {
            nail_record_photos?: Array<
              { photo_path: string; [key: string]: unknown }
            >;
          },
          recordIndex: number,
        ) => {
          const photos = await Promise.all(
            (record.nail_record_photos ?? []).map(
              async (
                photo: { photo_path: string; [key: string]: unknown },
                photoIndex: number,
              ) => {
                const { data: signed, error: signedError } = await client
                  .storage.from("nail-records").createSignedUrl(
                    photo.photo_path,
                    3600,
                  );
                if (signedError || !signed?.signedUrl) {
                  return { ...photo, signed_url: null };
                }
                links.push({
                  label: `Foto ${recordIndex + 1}.${
                    photoIndex + 1
                  } do histórico`,
                  url: signed.signedUrl,
                });
                return { ...photo, signed_url: signed.signedUrl };
              },
            ),
          );
          return { ...record, nail_record_photos: photos };
        },
      ),
    );
    return { result: records, links };
  }

  if (name === "get_finance_summary") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    if (args.response_focus === "pending_all_time") {
      const {data,error,count} = await client.from("appointments")
        .select("price_cents", {count:"exact"})
        .eq("status", "completed")
        .eq("is_paid", false)
        .limit(2_000);
      if (error) throw error;
      const rows = data ?? [];
      if ((count ?? rows.length) > rows.length) return {result:{focus:"pending_all_time",truncated:true}};
      const cents = rows.reduce((total,row)=>total+(row.price_cents ?? 0),0);
      return {result:{focus:"pending_all_time",pending_total_cents:cents,pending_count:rows.length,truncated:false}};
    }
    const { from, to } = dateRange(args);
    const groupBy = args.group_by === "service" || args.group_by === "client"
      ? args.group_by
      : "none";
    const { data, error } = await client.from("appointments")
      .select(
        "id,client_name,service_name,appointment_date,status,price_cents,is_paid",
      )
      .gte("appointment_date", from).lte("appointment_date", to)
      .order("appointment_date").limit(2_000);
    if (error) throw error;
    const rows = data ?? [];
    const completed = rows.filter((item) => item.status === "completed");
    const scheduled = rows.filter((item) =>
      ["pending", "confirmed"].includes(item.status)
    );
    const sum = (items: Array<{ price_cents: number | null }>) =>
      items.reduce((total, item) => total + (item.price_cents ?? 0), 0);
    const grouped = new Map<
      string,
      { count: number; total_cents: number; paid_cents: number }
    >();
    if (groupBy !== "none") {
      for (const item of completed) {
        const key = groupBy === "service"
          ? item.service_name
          : item.client_name;
        const group = grouped.get(key) ??
          { count: 0, total_cents: 0, paid_cents: 0 };
        group.count += 1;
        group.total_cents += item.price_cents ?? 0;
        if (item.is_paid) group.paid_cents += item.price_cents ?? 0;
        grouped.set(key, group);
      }
    }
    return {
      result: {
        period: { from, to },
        completed: {
          count: completed.length,
          total_cents: sum(completed),
          paid_cents: sum(completed.filter((item) => item.is_paid)),
          unpaid_cents: sum(completed.filter((item) => !item.is_paid)),
        },
        scheduled: { count: scheduled.length, total_cents: sum(scheduled) },
        cancelled_count: rows.filter((item) =>
          item.status === "cancelled"
        ).length,
        ...(groupBy === "none" ? {} : {
          group_by: groupBy,
          groups: [...grouped.entries()].map(([key, value]) => ({
            key,
            ...value,
          })).sort((a, b) => b.total_cents - a.total_cents),
        }),
        truncated: rows.length === 2_000,
      },
    };
  }

  if (name === "get_finance_comparison") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const currentPeriod = resolveBusinessPeriod("this_month");
    const previousPeriod = resolveBusinessPeriod("last_month");
    if (!currentPeriod || !previousPeriod) {
      throw new Error("Não consegui determinar os dois períodos financeiros.");
    }
    const readPeriod = async (period: { from: string; to: string }) => {
      const { data, error } = await client.from("appointments")
        .select("price_cents,status")
        .gte("appointment_date", period.from)
        .lte("appointment_date", period.to)
        .limit(2_001);
      if (error) throw error;
      const rows = data ?? [];
      if (rows.length > 2_000) return { period, truncated: true };
      const completed = rows.filter((row) => row.status === "completed");
      const revenueCents = completed.reduce(
        (sum, row) => sum + (Number(row.price_cents) || 0),
        0,
      );
      return {
        period,
        count: completed.length,
        revenue_cents: revenueCents,
        average_ticket_cents: completed.length
          ? Math.round(revenueCents / completed.length)
          : null,
        truncated: false,
      };
    };
    const [current, previous] = await Promise.all([
      readPeriod(currentPeriod),
      readPeriod(previousPeriod),
    ]);
    return { result: { current, previous } };
  }

  if (name === "get_schedule") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const { from, to } = dateRange(args);
    if (args.response_focus === "hours") {
      const dates: string[] = [];
      for (let date = from; date <= to; date = addCalendarDays(date, 1)) dates.push(date);
      const baseHours = await Promise.all(dates.map(async (date) => {
        const { data, error } = await client.rpc("client_booking_base_start_minutes", {p_date: date});
        if (error) throw error;
        return {date, starts: Array.isArray(data) ? data.map((minute) => {
          const value = Number(minute);
          if (!Number.isInteger(value) || value < 0 || value >= 1440) throw new Error("Invalid base schedule result.");
          return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
        }) : []};
      }));
      const [overrides, closures, holidays] = await Promise.all([
        client.from("schedule_time_overrides").select("override_date,start_time,is_available")
          .gte("override_date", from).lte("override_date", to).order("override_date").limit(300),
        client.from("business_closures").select("start_date,end_date")
          .lte("start_date", to).gte("end_date", from).order("start_date").limit(100),
        client.from("booking_holidays").select("holiday_date,scope")
          .gte("holiday_date", from).lte("holiday_date", to).order("holiday_date").limit(100),
      ]);
      for (const result of [overrides, closures, holidays]) if (result.error) throw result.error;
      return {result:{focus:"hours",from,to,base_hours:baseHours,
        exceptions:{unavailable_overrides:(overrides.data ?? []).filter((item: {is_available:boolean})=>!item.is_available).length,
          closures:(closures.data ?? []).length,
          business_holidays:(holidays.data ?? []).filter((item:{scope:string})=>item.scope!=="client").length}}};
    }
    const [blocks, overrides, closures, holidays] = await Promise.all([
      client.from("schedule_blocks").select(
        "id,block_date,start_time,end_time,reason",
      ).gte("block_date", from).lte("block_date", to).order("block_date").limit(
        300,
      ),
      client.from("schedule_time_overrides").select(
        "id,override_date,start_time,is_available",
      ).gte("override_date", from).lte("override_date", to).order(
        "override_date",
      ).limit(300),
      client.from("business_closures").select(
        "id,start_date,end_date,reason",
      ).lte("start_date", to).gte("end_date", from).order("start_date").limit(
        100,
      ),
      client.from("booking_holidays").select("holiday_date,holiday_name,scope")
        .gte("holiday_date", from).lte("holiday_date", to).order("holiday_date")
        .limit(100),
    ]);
    for (const result of [blocks, overrides, closures, holidays]) {
      if (result.error) throw result.error;
    }
    const blockRows = blocks.data ?? [];
    const unavailableOverrides = (overrides.data ?? []).filter((item: { is_available: boolean }) => !item.is_available);
    const closureRows = closures.data ?? [];
    const holidayRows = (holidays.data ?? []).filter((item: { scope: string }) => item.scope !== "client");
    const hasBlockedTime = blockRows.length > 0 || unavailableOverrides.length > 0 ||
      closureRows.length > 0 || holidayRows.length > 0;
    const targetDate = textArg(args, "target_date", 10, false);
    const targetTime = textArg(args, "target_time", 5, false).slice(0, 5);
    if (args.response_focus === "reason" && (!isIsoDate(targetDate) || !isTime(targetTime))) {
      return { result: { clarification_required: "Qual a data e o horário do bloqueio?" } };
    }
    if (args.response_focus === "reason") {
      const overlapsTime = (start: string, end: string) =>
        start.slice(0, 5) <= targetTime && targetTime < end.slice(0, 5);
      const foundBlocks = blockRows.filter((item: { block_date: string; start_time: string; end_time: string }) =>
        item.block_date === targetDate && overlapsTime(item.start_time, item.end_time)
      );
      const foundOverrides = unavailableOverrides.filter((item: { override_date: string; start_time: string }) =>
        item.override_date === targetDate && item.start_time.slice(0, 5) === targetTime
      );
      const foundClosures = closureRows.filter((item: { start_date: string; end_date: string }) =>
        item.start_date <= targetDate && item.end_date >= targetDate
      );
      const foundHolidays = holidayRows.filter((item: { holiday_date: string }) => item.holiday_date === targetDate);
      return {
        result: {
          target_date: targetDate,
          target_time: targetTime,
          reasons: [
            ...foundBlocks.map((item: { reason: string }) => ({ reason: item.reason })),
            ...foundOverrides.map(() => ({ reason: "Horário configurado como indisponível pela administradora." })),
            ...foundClosures.map((item: { reason: string }) => ({ reason: item.reason })),
            ...foundHolidays.map((item: { holiday_name: string }) => ({ reason: item.holiday_name })),
          ],
        },
      };
    }
    if (args.response_focus === "has_blocks") {
      return { result: { any_blocked: hasBlockedTime } };
    }
    if (args.response_focus === "block_count") {
      return { result: { count: blockRows.length } };
    }
    return {
      result: {
        blocks: blockRows,
        overrides: unavailableOverrides,
        closures: closureRows,
        holidays: holidayRows,
      },
    };
  }

  if (name === "get_waitlist") {
    if (isAdmin) {
      const { data, error } = await client.rpc("admin_list_waitlist_requests", {
        p_include_history: args.response_focus === "integrity" || args.include_history === true,
      });
      if (error) throw error;
      const requests = data ?? [];
      if (args.response_focus === "integrity") {
        const active = requests.filter((item: Record<string, unknown>) => item.status === "active");
        const expired = requests.filter((item: Record<string, unknown>) => item.status === "expired" ||
          (item.status === "active" && typeof item.expires_at === "string" && Date.parse(item.expires_at) <= Date.now()));
        const duplicates = new Map<string, number>();
        for (const item of active as Array<Record<string, unknown>>) {
          const key = `${String(item.client_id)}:${String(item.service_id)}:${String(item.week_start)}`;
          duplicates.set(key, (duplicates.get(key) ?? 0) + 1);
        }
        return {result:{focus:"integrity",active_count:active.length,expired_count:expired.length,
          duplicate_groups:[...duplicates.values()].filter((count) => count > 1).length,
          priority_basis:"week_start,selected_date,created_at"}};
      }
      if (args.response_focus === "count") {
        const clientCount = new Set(requests.map((item: Record<string, unknown>) => item.client_id)).size;
        return { result: { count: clientCount } };
      }
      const clientIds = [...new Set(requests
        .map((item: Record<string, unknown>) => item.client_id)
        .filter((id: unknown): id is string => typeof id === "string"))];
      const { data: profiles, error: profilesError } = clientIds.length
        ? await client.from("client_profiles").select("id,full_name").in("id", clientIds)
        : { data: [], error: null };
      if (profilesError) throw profilesError;
      const names = new Map((profiles ?? []).map((profile: { id: string; full_name: string }) => [profile.id, profile.full_name]));
      return {
        result: requests.map((item: Record<string, unknown>) => ({
          ...item,
          client_name: typeof item.client_id === "string"
            ? names.get(item.client_id) ?? null
            : null,
          service_name: item.service_name_snapshot ?? null,
        })),
      };
    }
    const { data, error } = await client.rpc("get_my_waitlist_requests");
    if (error) throw error;
    return { result: data ?? [] };
  }

  if (name === "get_referrals") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const { data, error } = await client.rpc("get_admin_referrals");
    if (error) throw error;
    return { result: data ?? [] };
  }
  if (name === "get_my_referrals") {
    const [referrals, summary] = await Promise.all([
      client.rpc("get_my_active_referrals"),
      client.rpc("get_my_referral_summary"),
    ]);
    if (referrals.error) throw referrals.error;
    if (summary.error) throw summary.error;
    return {
      result: { referrals: referrals.data ?? [], summary: summary.data ?? [] },
    };
  }
  if (name === "get_my_profile") {
    const { data, error } = await client.rpc("get_my_client_profile");
    if (error) throw error;
    return { result: data ?? [] };
  }
  if (name === "get_my_appointments") {
    const { data, error } = await client.rpc("get_my_client_appointments_v2");
    if (error) throw error;
    return { result: data ?? [] };
  }
  if (name === "get_my_notifications") {
    let query = client.from("client_notifications").select(
      "id,type,title,message,data,entity_type,entity_id,created_at,read_at",
    )
      .order("created_at", { ascending: false }).limit(100);
    if (args.unread_only === true) query = query.is("read_at", null);
    const { data, error } = await query;
    if (error) throw error;
    return { result: data ?? [] };
  }
  if (name === "get_pending_messages") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const date = textArg(args, "date", 10, false);
    if (date && !isIsoDate(date)) {
      throw new Error("Informe a data no formato AAAA-MM-DD.");
    }
    const now = new Date();
    const today = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "America/Sao_Paulo",
    }).format(now);
    const lastDueDate = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "America/Sao_Paulo",
    }).format(new Date(now.getTime() + 24 * 60 * 60 * 1000));
    const fields = args.response_focus === "list"
      ? "id,client_name,service_name,appointment_date,start_time,status,confirmation_sent_at,reminder_2h_sent_at"
      : "id,appointment_date,start_time,status,confirmation_sent_at,reminder_2h_sent_at";
    const query = client.from("appointments")
      .select(fields)
      .gte("appointment_date", date || today).lte(
        "appointment_date",
        date || lastDueDate,
      )
      .in("status", ["pending", "confirmed"]).order("appointment_date").order(
        "start_time",
      ).limit(200);
    const { data, error } = await query;
    if (error) throw error;
    const due = ((data ?? []) as unknown as MessageAppointment[]).flatMap((appointment) =>
      (!date || appointment.appointment_date === date)
        ? dueMessageTypes(appointment, now).map((type) => ({
          appointment,
          message_type: type,
        }))
        : []
    );
    return { result: args.response_focus === "count" ? { count: due.length } : due };
  }
  if (name === "get_admin_push_status") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    return { result: await getAdminPushStatus(userId, args, signal) };
  }
  if (name === "prepare_whatsapp_message") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const appointmentId = textArg(args, "appointment_id", 36);
    const messageType = textArg(args, "message_type", 40);
    const { data: appointment, error } = await client.from("appointments")
      .select(
        "id,client_name,client_phone,service_name,appointment_date,start_time,status,confirmation_sent_at,reminder_2h_sent_at",
      )
      .eq("id", appointmentId).maybeSingle();
    if (error || !appointment) throw new Error("Agendamento não encontrado.");
    const number = normalizeBrazilianWhatsAppNumber(appointment.client_phone);
    if (!number) {
      throw new Error(
        "Telefone inválido para abrir o WhatsApp. Confira o DDD e o número no cadastro.",
      );
    }
    const message = buildWhatsAppMessage(appointment, messageType);
    const url = `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
    return {
      result: { prepared_only: true, message, status: "not_sent" },
      links: [{ label: "Abrir WhatsApp", url }],
    };
  }

  throw new Error("Ferramenta de consulta não reconhecida.");
}
