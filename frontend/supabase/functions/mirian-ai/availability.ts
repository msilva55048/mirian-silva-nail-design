import { type SupabaseClient } from "@supabase/supabase-js";
import { resolveBusinessPeriod } from "../_shared/timePeriod.ts";
import {
  availabilityCountsByDay,
  type AvailabilityDay,
  expandInclusiveDateRange,
  filterServicesFromRequest,
  keepFixedStarts,
} from "../_shared/availabilityRange.ts";
import { isIsoDate, textArg } from "./toolArguments.ts";
import { type ToolArgs } from "./types.ts";

export async function getServices(
  client: SupabaseClient,
  isAdmin: boolean,
  args: ToolArgs,
) {
  const includeInactive = isAdmin && args.include_inactive === true;
  const responseFocus = args.response_focus;
  const fields = responseFocus === "price"
    ? "name,price_cents,is_active"
    : responseFocus === "duration"
    ? "name,duration_minutes,is_active"
    : responseFocus === "details"
    ? "name,description,duration_minutes,price_cents,is_active"
    : "name,duration_minutes,price_cents,is_active,display_order";
  let query = client.from("services").select(fields)
    .order("display_order").order("name");
  if (!includeInactive) query = query.eq("is_active", true);
  const serviceName = textArg(args, "service_name", 160, false);
  if (serviceName) query = query.ilike("name", `%${serviceName.replace(/[%_]/g, " ")}%`);
  const { data, error } = await query.limit(serviceName ? 10 : 100);
  if (error) throw error;
  return data ?? [];
}

// startsRpc: a consulta da administradora usa a grade do painel, não a de agendamento das clientes.
export async function getAvailableTimes(client: SupabaseClient, args: ToolArgs, startsRpc = "list_client_available_starts", fixedStartsOnly = true) {
  const relative = typeof args.period === "string" && args.period !== "custom"
    ? resolveBusinessPeriod(args.period)
    : null;
  const date = textArg(args, "date", 10, false);
  const fromArg = textArg(args, "date_from", 10, false);
  const toArg = textArg(args, "date_to", 10, false);
  const serviceName = textArg(args, "service_name", 160, false);
  const responseFocus = args.response_focus;
  let from = relative?.from ?? fromArg ?? date;
  const to = relative?.to ?? toArg ?? date;
  if (!isIsoDate(from) || !isIsoDate(to)) {
    throw new Error("Informe uma data ou um intervalo no formato AAAA-MM-DD.");
  }
  if ((fromArg && !toArg) || (!fromArg && toArg)) {
    throw new Error("Informe as duas datas do intervalo personalizado.");
  }
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
  if (to < today) return { historical_unavailable: true, from, to };
  const historicalDaysOmitted = from < today;
  if (historicalDaysOmitted) from = today;
  const dates = expandInclusiveDateRange(from, to, 62);
  const serviceQuery = client.from("services")
    .select("name,duration_minutes,is_active")
    .eq("is_active", true).order("display_order").order("name").limit(100);
  const { data: services, error: serviceError } = await serviceQuery;
  if (serviceError) throw serviceError;
  if (!services?.length) {
    return { from, to, any_available: null, no_active_services: true };
  }
  const requestText = typeof args.__request_text === "string"
    ? String(args.__request_text)
    : "";
  const matchedServices = requestText
    ? filterServicesFromRequest(services, requestText)
    : serviceName
    ? services.filter((service) => service.name.toLocaleLowerCase("pt-BR") === serviceName.toLocaleLowerCase("pt-BR"))
    : services;
  if (!matchedServices.length) return { service_not_found: true };
  // Horários fixos por data: grade oficial do site mais os horários abertos pela Mirian.
  const baseStarts = new Map<string, number[]>();
  const openedStarts = new Map<string, string[]>();
  if (fixedStartsOnly) {
    const { data: opened, error: openedError } = await client.from("schedule_time_overrides")
      .select("override_date,start_time").eq("is_available", true)
      .gte("override_date", from).lte("override_date", to).limit(1_000);
    if (openedError) throw openedError;
    for (const row of (opened ?? []) as Array<{ override_date: string; start_time: string }>) {
      openedStarts.set(row.override_date, [...openedStarts.get(row.override_date) ?? [], String(row.start_time)]);
    }
    let nextDate = 0;
    await Promise.all(Array.from({ length: Math.min(8, dates.length) }, async () => {
      while (nextDate < dates.length) {
        const day = dates[nextDate++];
        const { data, error } = await client.rpc("client_booking_base_start_minutes", { p_date: day });
        if (error) throw error;
        baseStarts.set(day, ((data ?? []) as unknown[]).map(Number));
      }
    }));
  }
  const tasks = dates.flatMap((day) => matchedServices.map((service) => ({ day, service })));
  const results: Array<{ day: string; service: string; available_times: string[] }> = new Array(tasks.length);
  let nextTask = 0;
  await Promise.all(Array.from({ length: Math.min(8, tasks.length) }, async () => {
    while (true) {
      const index = nextTask++;
      if (index >= tasks.length) return;
      const { day, service } = tasks[index];
      const { data, error } = await client.rpc(startsRpc, {
        p_date: day,
        p_service_name: service.name,
        p_service_duration: service.duration_minutes,
        p_excluded_appointment_id: null,
      });
      if (error) throw error;
      const times = ((data ?? []) as Array<{ start_time: string }>).map((row) => String(row.start_time).slice(0, 5));
      results[index] = {
        day,
        service: service.name,
        available_times: fixedStartsOnly
          ? keepFixedStarts(times, service.duration_minutes, baseStarts.get(day) ?? [], openedStarts.get(day))
          : times,
      };
    }
  }));
  const byDate = dates.map((day) => ({
    date: day,
    services: results.filter((item) => item.day === day).map(({ service, available_times }) => ({ service, available_times })),
  })) satisfies AvailabilityDay[];
  const counts = availabilityCountsByDay(byDate);
  const totalCount = counts.reduce((sum, day) => sum + day.count, 0);
  const anyAvailable = totalCount > 0;
  const common = { from, to, any_available: anyAvailable, historical_days_omitted: historicalDaysOmitted };
  if (responseFocus === "availability") return common;
  if (responseFocus === "count") return { ...common, total_count: totalCount };
  if (responseFocus === "days") return { ...common, days: counts.filter((day) => day.count > 0).map(({ date, count }) => ({ date, count })) };
  return { ...common, total_count: totalCount, days: byDate.map((day, index) => ({ ...day, available_times: counts[index].times, count: counts[index].count })) };
}
