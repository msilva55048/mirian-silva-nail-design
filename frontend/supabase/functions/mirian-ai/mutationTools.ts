import { type SupabaseClient } from "@supabase/supabase-js";
import { type ImageAttachment } from "../_shared/attachments.ts";
import { createNailRecord, replaceProfilePhoto } from "../_shared/photoOperations.ts";
import { safeFailureDiagnostic } from "../_shared/safeDiagnostics.ts";
import { readTimeArgument } from "../_shared/timeArgument.ts";
import { intArg, isIsoDate, isTime, safeObject, textArg } from "./toolArguments.ts";
import { type ToolArgs, type ToolResult } from "./types.ts";

async function validateAdminSlot(
  client: SupabaseClient,
  date: string,
  time: string,
  serviceName: string,
  duration: number,
  excludedId?: string,
) {
  if (!isIsoDate(date) || !isTime(time)) {
    throw new Error("Data ou horário inválido.");
  }
  const { data, error } = await client.rpc("list_admin_available_starts", {
    p_date: date,
    p_service_name: serviceName,
    p_service_duration: duration,
    p_excluded_appointment_id: excludedId ?? null,
  });
  if (error) throw error;
  const available = (data ?? []).some((row: { start_time: string }) =>
    String(row.start_time).slice(0, 5) === time
  );
  if (!available) {
    throw new Error(
      "Esse horário não está disponível no painel. Consulte os horários novamente.",
    );
  }
}

export async function runMutationTool(
  name: string,
  args: ToolArgs,
  client: SupabaseClient,
  isAdmin: boolean,
  userId: string,
  attachments: ImageAttachment[] = [],
): Promise<ToolResult> {
  if (name === "create_client") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const digits = textArg(args, "phone_digits", 11);
    if (!/^\d{10,11}$/.test(digits)) throw new Error("Informe o telefone com DDD.");
    const { data, error } = await client.from("client_profiles").insert({
      full_name: textArg(args, "full_name", 120),
      phone: textArg(args, "phone", 30),
      phone_digits: digits,
    }).select("id,full_name").single();
    if (error) throw error;
    return { result: { created: true, client: data } };
  }

  if (name === "create_appointment") {
    const serviceName = textArg(args, "service_name", 160);
    const date = textArg(args, "date", 10);
    const time = readTimeArgument(args.time);
    if (!isIsoDate(date)) {
      throw new Error("Data ou horário inválido.");
    }
    const { data: service, error: serviceError } = await client.from("services")
      .select("id,name,duration_minutes,price_cents,is_active")
      .eq("name", serviceName).eq("is_active", true).maybeSingle();
    if (serviceError || !service) {
      throw new Error("Serviço ativo não encontrado.");
    }
    if (!isAdmin) {
      const { data: availableStarts, error: availabilityError } = await client.rpc(
        "list_client_available_starts",
        {
          p_date: date,
          p_service_name: service.name,
          p_service_duration: service.duration_minutes,
          p_excluded_appointment_id: null,
        },
      );
      if (availabilityError) throw availabilityError;
      if (!(availableStarts ?? []).some((row: { start_time: string }) =>
        String(row.start_time).slice(0, 5) === time
      )) {
        throw new Error(
          "Esse horário não está mais disponível. Consulte novamente as opções abertas.",
        );
      }
      const { data, error } = await client.rpc("create_my_appointment", {
        p_service_name: service.name,
        p_appointment_date: date,
        p_start_time: time,
      });
      if (error) throw error;
      return { result: { created: true, appointment_id: data } };
    }
    const clientId = textArg(args, "client_id", 36, false);
    let profile:
      | { id: string; full_name: string; phone: string; email: string | null }
      | null = null;
    if (clientId) {
      const { data, error } = await client.from("client_profiles").select(
        "id,full_name,phone,email",
      ).eq("id", clientId).maybeSingle();
      if (error || !data) throw new Error("Cliente não encontrada.");
      profile = data as {
        id: string;
        full_name: string;
        phone: string;
        email: string | null;
      };
    }
    const clientName = profile?.full_name ?? textArg(args, "client_name", 120);
    const clientPhone = profile?.phone ?? textArg(args, "client_phone", 30);
    const clientEmail = profile?.email ??
      (textArg(args, "client_email", 180, false) || null);
    if (
      clientName.trim().length < 3 || clientPhone.replace(/\D/g, "").length < 10
    ) {
      throw new Error(
        "Para atender sem cadastro, informe nome completo e telefone válido.",
      );
    }
    await validateAdminSlot(
      client,
      date,
      time,
      service.name,
      service.duration_minutes,
    );
    const { data, error } = await client.rpc(
      "admin_create_client_appointment",
      {
        p_client_profile_id: profile?.id ?? null,
        p_client_name: clientName,
        p_client_phone: clientPhone,
        p_client_email: clientEmail,
        p_service_name: service.name,
        p_appointment_date: date,
        p_start_time: time,
        p_duration_minutes: service.duration_minutes,
        p_price_cents: service.price_cents,
      },
    );
    if (error) throw error;
    const created = Array.isArray(data) ? data[0] : data;
    return { result: { created: true, appointment: created } };
  }

  if (name === "cancel_appointment" && isAdmin && Array.isArray(args.appointment_ids)) {
    // Vários de uma vez, numa única atualização.
    const ids = args.appointment_ids.filter((id): id is string => typeof id === "string" && id.length <= 36);
    if (!ids.length || ids.length > 20) throw new Error("Lista de agendamentos inválida.");
    const { data, error } = await client.from("appointments").update({ status: "cancelled" })
      .in("id", ids).in("status", ["pending", "confirmed"]).select("id,status");
    if (error) throw error;
    if ((data?.length ?? 0) !== ids.length) {
      throw new Error(`Foram cancelados ${data?.length ?? 0} de ${ids.length} agendamentos; confira a agenda.`);
    }
    return { result: { cancelled: true, appointments: data } };
  }

  if (name === "cancel_appointment") {
    const appointmentId = textArg(args, "appointment_id", 36);
    if (!isAdmin) {
      const { error } = await client.rpc("cancel_my_appointment", {
        p_appointment_id: appointmentId,
      });
      if (error) throw error;
      return { result: { cancelled: true, appointment_id: appointmentId } };
    }
    const { data, error } = await client.from("appointments").update({
      status: "cancelled",
    })
      .eq("id", appointmentId).in("status", ["pending", "confirmed"]).select(
        "id,status",
      ).maybeSingle();
    if (error) throw error;
    if (!data) {
      throw new Error(
        "O agendamento não foi alterado; confira o status atual.",
      );
    }
    return { result: { cancelled: true, appointment: data } };
  }

  if (name === "update_appointment" && isAdmin && args.completed_date) {
    // O mesmo caminho do painel: o banco confere se o horário ainda é futuro e não mudou.
    const id = textArg(args, "appointment_id", 36);
    const completed = textArg(args, "completed_date", 10);
    const { data: current, error: readError } = await client.from("appointments")
      .select("client_id,status,appointment_date,start_time").eq("id", id).maybeSingle();
    if (readError || !current) throw new Error("Agendamento não encontrado.");
    const { data, error } = await client.rpc("admin_anticipate_appointment", {
      p_appointment_id: id, p_expected_client_id: current.client_id, p_expected_status: current.status,
      p_expected_date: current.appointment_date, p_expected_time: current.start_time, p_completed_date: completed,
    });
    if (error) throw error;
    const updated = Array.isArray(data) ? data[0] : data;
    if (!updated?.id) throw new Error("O banco não retornou o atendimento atualizado.");
    return { result: { updated: true, appointment: { id: updated.id, status: updated.status, appointment_date: updated.appointment_date } } };
  }

  if (name === "update_appointment") {
    const id = textArg(args, "appointment_id", 36);
    const requestedDate = textArg(args, "date", 10, false);
    const requestedTime = readTimeArgument(args.time, { required: false });
    const requestedService = textArg(args, "service_name", 160, false);
    if (!isAdmin) {
      if (requestedService || !requestedDate || !requestedTime) {
        throw new Error(
          "Na sua conta, informe a nova data e o novo horário. A troca de serviço deve ser feita pela administração.",
        );
      }
      if (!isIsoDate(requestedDate) || !requestedTime) {
        throw new Error("Data ou horário inválido.");
      }
      const { error } = await client.rpc("reschedule_my_appointment", {
        p_appointment_id: id,
        p_new_date: requestedDate,
        p_new_time: requestedTime,
      });
      if (error) throw error;
      return {
        result: {
          rescheduled: true,
          appointment_id: id,
          date: requestedDate,
          time: requestedTime,
        },
      };
    }
    const { data: current, error: readError } = await client.from(
      "appointments",
    )
      .select(
        "id,client_name,client_phone,client_email,musical_taste,service_name,appointment_date,start_time,duration_minutes,price_cents,status",
      )
      .eq("id", id).maybeSingle();
    if (readError || !current) {
      if (readError) console.error("MIRIAN_AI_UPDATE_APPOINTMENT_FAILURE " + JSON.stringify({stage:"appointment-read",...safeFailureDiagnostic(readError)}));
      throw new Error("Agendamento não encontrado.");
    }
    if (!["pending", "confirmed"].includes(current.status)) {
      throw new Error("Somente agendamentos ativos podem ser remarcados.");
    }
    const date = requestedDate || current.appointment_date;
    const time = requestedTime || String(current.start_time).slice(0, 5);
    if (!isIsoDate(date) || !time) {
      throw new Error("Data ou horário inválido.");
    }
    let serviceName = current.service_name;
    let duration = current.duration_minutes;
    let priceCents = current.price_cents;
    if (requestedService) {
      const { data: service, error: serviceError } = await client.from(
        "services",
      )
        .select("name,duration_minutes,price_cents").eq(
          "name",
          requestedService,
        ).eq("is_active", true).maybeSingle();
      if (serviceError || !service) {
        throw new Error(
          "O novo serviço ativo não foi encontrado. Consulte os serviços atuais.",
        );
      }
      serviceName = service.name;
      duration = service.duration_minutes;
      priceCents = service.price_cents;
    }
    const clientName =
      typeof args.client_name === "string" && args.client_name.trim()
        ? textArg(args, "client_name", 120)
        : current.client_name;
    const clientPhone =
      typeof args.client_phone === "string" && args.client_phone.trim()
        ? textArg(args, "client_phone", 30)
        : current.client_phone;
    if (
      clientName.trim().length < 3 || clientPhone.replace(/\D/g, "").length < 10
    ) {
      throw new Error(
        "Informe nome completo e telefone válido para editar o agendamento.",
      );
    }
    const clientEmail = typeof args.client_email === "string"
      ? (args.client_email.trim() || null)
      : current.client_email;
    const musicalTaste = typeof args.musical_taste === "string"
      ? (args.musical_taste.trim() || null)
      : current.musical_taste;
    try {
      await validateAdminSlot(client, date, time, serviceName, duration, id);
    } catch (error) {
      console.error("MIRIAN_AI_UPDATE_APPOINTMENT_FAILURE " + JSON.stringify({stage:"slot-validation",...safeFailureDiagnostic(error)}));
      throw error;
    }
    const { data, error } = await client.from("appointments").update({
      appointment_date: date,
      start_time: time,
      service_name: serviceName,
      duration_minutes: duration,
      price_cents: priceCents,
      client_name: clientName,
      client_phone: clientPhone,
      client_email: clientEmail,
      musical_taste: musicalTaste,
    })
      .eq("id", id).eq("status", current.status).eq(
        "appointment_date",
        current.appointment_date,
      )
      .eq("start_time", current.start_time).eq(
        "service_name",
        current.service_name,
      )
      .select(
        "id,appointment_date,start_time,service_name,duration_minutes,price_cents,client_name,client_phone,client_email,musical_taste,status",
      ).maybeSingle();
    if (error) {
      console.error("MIRIAN_AI_UPDATE_APPOINTMENT_FAILURE " + JSON.stringify({stage:"appointment-write",...safeFailureDiagnostic(error)}));
      throw error;
    }
    if (!data) {
      throw new Error(
        "O agendamento mudou durante a operação; consulte novamente.",
      );
    }
    return { result: { updated: true, appointment: data } };
  }

  if (name === "delete_appointment") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const id = textArg(args, "appointment_id", 36);
    const status = textArg(args, "expected_status", 32);
    const { data, error } = await client.rpc("admin_delete_appointment", {
      p_appointment_id: id,
      p_expected_status: status,
    });
    if (error) throw error;
    if (data !== true) {
      throw new Error(
        "O agendamento não foi excluído; o status pode ter mudado.",
      );
    }
    return { result: { deleted: true, appointment_id: id } };
  }
  if (name === "set_appointment_paid") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const id = textArg(args, "appointment_id", 36);
    if (typeof args.is_paid !== "boolean") {
      throw new Error("Informe se o atendimento foi pago ou está pendente.");
    }
    const { data, error } = await client.from("appointments").update({
      is_paid: args.is_paid,
    })
      .eq("id", id).select("id,is_paid").maybeSingle();
    if (error) throw error;
    if (!data) {
      throw new Error(
        "Agendamento não encontrado ou sem permissão para atualizar.",
      );
    }
    return {
      result: { updated: true, appointment_id: id, is_paid: data.is_paid },
    };
  }
  if (name === "restore_appointment_as_completed") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const id = textArg(args, "appointment_id", 36);
    const { data, error } = await client.rpc(
      "admin_restore_cancelled_appointment_as_completed",
      { p_appointment_id: id },
    );
    if (error) throw error;
    if (data !== true) {
      throw new Error("O agendamento não pôde ser restaurado.");
    }
    return { result: { restored_as_completed: true, appointment_id: id } };
  }
  if (name === "swap_appointments") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const { data, error } = await client.rpc("admin_swap_appointments", {
      p_first_appointment_id: textArg(args, "first_appointment_id", 36),
      p_second_appointment_id: textArg(args, "second_appointment_id", 36),
    });
    if (error) throw error;
    return { result: data };
  }
  if (name === "create_waitlist_request") {
    const serviceId = intArg(args, "service_id", 1, 2_000_000);
    const date = textArg(args, "selected_date", 10);
    if (!isIsoDate(date)) throw new Error("Informe uma data válida.");
    const times = args.preferred_times;
    if (!Array.isArray(times) || !times.length || times.length > 24 || !times.every(isTime)) {
      throw new Error("Informe em quais horários a cliente pode.");
    }
    if (isAdmin) {
      const clientId = textArg(args, "client_id", 36);
      const { data, error } = await client.rpc(
        "admin_create_waitlist_request",
        {
          p_client_id: clientId,
          p_service_id: serviceId,
          p_selected_date: date,
          p_preferred_times: times,
        },
      );
      if (error) throw error;
      return { result: { created: true, request: data } };
    }
    const { data, error } = await client.rpc("create_my_waitlist_request", {
      p_service_id: serviceId,
      p_selected_date: date,
      p_preferred_times: times,
    });
    if (error) throw error;
    return { result: { created: true, request: data } };
  }
  if (name === "cancel_waitlist_request") {
    const id = textArg(args, "request_id", 36);
    const { data, error } = isAdmin
      ? await client.rpc("admin_cancel_waitlist_request", { p_request_id: id })
      : await client.rpc("cancel_my_waitlist_request", { p_request_id: id });
    if (error) throw error;
    return { result: { cancelled: true, request: data } };
  }
  if (name === "create_schedule_block" && isAdmin && Array.isArray(args.ranges)) {
    // Vários intervalos livres do mesmo dia, um bloqueio para cada.
    if (!args.ranges.length || args.ranges.length > 8) throw new Error("Lista de intervalos inválida.");
    const created: ToolResult[] = [];
    for (const range of args.ranges) {
      const { start_time, end_time } = safeObject(range);
      created.push(await runMutationTool(name, { date: args.date, start_time, end_time, reason: args.reason }, client, isAdmin, userId, attachments));
    }
    return { result: { created: true, blocks: created.length } };
  }
  if (name === "create_schedule_block") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const date = textArg(args, "date", 10);
    const start = textArg(args, "start_time", 5);
    const end = textArg(args, "end_time", 5);
    const reason = textArg(args, "reason", 240);
    if (!isIsoDate(date) || !isTime(start) || !isTime(end) || start >= end) {
      throw new Error("Informe data e intervalo válidos.");
    }
    const { data: appointments, error: apptError } = await client.from(
      "appointments",
    )
      .select("id,start_time,duration_minutes,status,client_name").eq(
        "appointment_date",
        date,
      )
      .not("status", "in", "(cancelled,canceled,cancelado,no-show,no_show)")
      .limit(500);
    if (apptError) throw apptError;
    const startMinutes = Number(start.slice(0, 2)) * 60 +
      Number(start.slice(3));
    const endMinutes = Number(end.slice(0, 2)) * 60 + Number(end.slice(3));
    const conflicts = (appointments ?? []).filter((item) => {
      const begins = Number(item.start_time.slice(0, 2)) * 60 +
        Number(item.start_time.slice(3, 5));
      const finishes = begins + Math.max(30, item.duration_minutes ?? 0);
      return begins < endMinutes && finishes > startMinutes;
    });
    if (conflicts.length) {
      throw new Error(
        `O intervalo conflita com ${conflicts.length} agendamento(s). Remarque-os antes de bloquear.`,
      );
    }
    const { data, error } = await client.from("schedule_blocks").insert({
      block_date: date,
      start_time: start,
      end_time: end,
      reason,
    }).select("id,block_date,start_time,end_time,reason").single();
    if (error) throw error;
    return { result: { created: true, block: data } };
  }
  if (name === "remove_schedule_block") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const id = textArg(args, "block_id", 36);
    const { data, error } = await client.from("schedule_blocks").delete().eq(
      "id",
      id,
    ).select("id,block_date,start_time,end_time,reason").maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Bloqueio não encontrado.");
    return { result: { removed: true, block: data } };
  }
  if (name === "set_schedule_time_override") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const date = textArg(args, "date", 10);
    const time = textArg(args, "time", 5);
    if (
      !isIsoDate(date) || !isTime(time) ||
      typeof args.is_available !== "boolean"
    ) throw new Error("Data, horário ou ação inválida.");
    const { data, error } = await client.from("schedule_time_overrides").upsert(
      {
        override_date: date,
        start_time: time,
        is_available: args.is_available,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "override_date,start_time" },
    ).select("id,override_date,start_time,is_available").single();
    if (error) throw error;
    return { result: { saved: true, override: data } };
  }
  if (name === "create_service") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const duration = intArg(args, "duration_minutes", 1, 720);
    const price = intArg(args, "price_cents", 0, 10_000_000);
    const { data, error } = await client.from("services").insert({
      name: textArg(args, "name", 120),
      description: textArg(args, "description", 600, false),
      duration_minutes: duration,
      price_cents: price,
      is_active: args.is_active !== false,
    }).select("id,name,description,duration_minutes,price_cents,is_active")
      .single();
    if (error) throw error;
    return { result: { created: true, service: data } };
  }
  if (name === "update_service") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const id = intArg(args, "service_id", 1, 2_000_000);
    const updates: Record<string, unknown> = {};
    for (const key of ["name", "description"] as const) {
      if (typeof args[key] === "string") {
        updates[key] = textArg(args, key, key === "name" ? 120 : 600, false);
      }
    }
    if (args.duration_minutes !== undefined && args.duration_minutes !== null) {
      updates.duration_minutes = intArg(args, "duration_minutes", 1, 720);
    }
    if (args.price_cents !== undefined && args.price_cents !== null) {
      updates.price_cents = intArg(args, "price_cents", 0, 10_000_000);
    }
    if (typeof args.is_active === "boolean") updates.is_active = args.is_active;
    if (!Object.keys(updates).length) {
      throw new Error("Nenhuma alteração informada.");
    }
    const { data, error } = await client.from("services").update({
      ...updates,
      updated_at: new Date().toISOString(),
    }).eq("id", id).select(
      "id,name,description,duration_minutes,price_cents,is_active",
    ).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Serviço não encontrado.");
    return { result: { updated: true, service: data } };
  }
  if (name === "delete_service") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const id = intArg(args, "service_id", 1, 2_000_000);
    const { data, error } = await client.from("services").delete().eq("id", id)
      .select("id,name").maybeSingle();
    if (error) throw error;
    if (!data) {
      throw new Error(
        "Serviço não encontrado ou ainda associado a dados existentes.",
      );
    }
    return { result: { deleted: true, service: data } };
  }
  if (name === "update_client_profile") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const id = textArg(args, "client_id", 36);
    const updates: Record<string, string> = {};
    for (const field of ["full_name", "phone", "email"] as const) {
      if (typeof args[field] === "string" && args[field].trim()) {
        updates[field] = textArg(args, field, field === "email" ? 180 : 120);
      }
    }
    if (!Object.keys(updates).length) {
      throw new Error("Nenhum dado para alterar.");
    }
    const { data, error } = await client.from("client_profiles").update({
      ...updates,
      updated_at: new Date().toISOString(),
    }).eq("id", id).select("id,full_name,phone,email,updated_at").maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Cliente não encontrada.");
    return { result: { updated: true, profile: data } };
  }
  if (name === "update_client_anamnesis") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const clientId = textArg(args, "client_id", 36);
    const { data: profile, error: profileError } = await client.from(
      "client_profiles",
    ).select("id").eq("id", clientId).maybeSingle();
    if (profileError || !profile) throw new Error("Cliente não encontrada.");
    const fields = [
      "birth_date",
      "referral",
      "diabetes",
      "bariatric",
      "chemotherapy",
      "thyroid",
      "nail_biting",
      "allergies",
      "continuous_medication",
      "cleaning_products",
    ] as const;
    const updates: Record<string, string | null> = {
      client_id: clientId,
      updated_at: new Date().toISOString(),
    };
    for (const field of fields) {
      if (typeof args[field] !== "string") continue;
      const value = textArg(
        args,
        field,
        field === "birth_date" ? 10 : 1000,
        false,
      ).trim();
      if (field === "birth_date" && value && !isIsoDate(value)) {
        throw new Error("Data de nascimento inválida; use AAAA-MM-DD.");
      }
      updates[field] = value || null;
    }
    if (Object.keys(updates).length === 2) {
      throw new Error("Informe ao menos um campo da anamnese para alterar.");
    }
    const { data, error } = await client.from("client_anamnesis").upsert(
      updates,
      { onConflict: "client_id" },
    ).select(
      "client_id,birth_date,referral,diabetes,bariatric,chemotherapy,thyroid,nail_biting,allergies,continuous_medication,cleaning_products,updated_at",
    ).single();
    if (error) throw error;
    return { result: { updated: true, anamnesis: data } };
  }
  if (name === "update_my_profile") {
    const { data, error } = await client.rpc("update_my_client_profile", {
      p_full_name: textArg(args, "full_name", 120, false) || null,
      p_phone: textArg(args, "phone", 30, false) || null,
      p_email: textArg(args, "email", 180, false) || null,
    });
    if (error) throw error;
    return { result: { updated: true, profile: data ?? [] } };
  }
  if (name === "hide_client_from_admin_list") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const id = textArg(args, "client_id", 36);
    const { data, error } = await client.from("appointments").update({
      client_hidden: true,
    }).eq("client_id", id).select("id").limit(500);
    if (error) throw error;
    return {
      result: {
        hidden_from_admin_list: true,
        affected_appointments: data?.length ?? 0,
      },
    };
  }
  if (name === "mark_confirmation_sent") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const id = textArg(args, "appointment_id", 36);
    const { data, error } = await client.rpc(
      "mark_appointment_confirmation_sent",
      { p_appointment_id: id },
    );
    if (error) throw error;
    return { result: { marked_sent: true, appointment_id: id, sent_at: data } };
  }
  if (name === "mark_my_notifications_read") {
    const id = textArg(args, "notification_id", 36, false);
    if (id) {
      const { error } = await client.rpc("mark_client_notification_read", {
        p_notification_id: id,
      });
      if (error) throw error;
      return { result: { marked_read: 1 } };
    }
    const { error } = await client.rpc("mark_all_client_notifications_read");
    if (error) throw error;
    return { result: { marked_all_read: true } };
  }
  if (name === "set_my_profile_photo" || name === "set_client_profile_photo") {
    if (attachments.length !== 1) {
      throw new Error(
        "Anexe exatamente uma imagem para substituir a foto de perfil.",
      );
    }
    const targetClientId = name === "set_client_profile_photo"
      ? textArg(args, "client_id", 36)
      : null;
    return {
      result: await replaceProfilePhoto(
        client,
        userId,
        isAdmin,
        targetClientId,
        attachments[0],
      ),
    };
  }

  if (name === "create_nail_record") {
    return {
      result: await createNailRecord(
        client,
        isAdmin,
        textArg(args, "client_id", 36),
        textArg(args, "notes", 2000, false),
        attachments,
      ),
    };
  }

  if (
    name === "remove_my_profile_photo" || name === "remove_client_profile_photo"
  ) {
    let profileQuery = client.from("client_profiles").select(
      "id,full_name,profile_photo_path",
    );
    if (isAdmin && name === "remove_client_profile_photo") {
      profileQuery = profileQuery.eq("id", textArg(args, "client_id", 36));
    } else if (!isAdmin && name === "remove_my_profile_photo") {
      profileQuery = profileQuery.eq("user_id", userId);
    } else throw new Error("Acesso restrito ao perfil autorizado.");
    const { data: profile, error: profileError } = await profileQuery
      .maybeSingle();
    if (profileError || !profile) {
      throw new Error("Perfil de cliente não encontrado.");
    }
    if (!profile.profile_photo_path) {
      throw new Error("Este perfil não tem uma foto para remover.");
    }
    const { error: pathError } = await client.rpc(
      "set_client_profile_photo_path",
      { p_client_id: profile.id, p_photo_path: null },
    );
    if (pathError) throw pathError;
    const { error: storageError } = await client.storage.from(
      "client-profile-photos",
    ).remove([profile.profile_photo_path]);
    return {
      result: {
        removed: true,
        profile_name: profile.full_name,
        file_removed: !storageError,
        ...(storageError
          ? {
            warning:
              "A foto foi removida do perfil, mas o arquivo armazenado não pôde ser apagado.",
          }
          : {}),
      },
    };
  }
  if (name === "delete_nail_record") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const recordId = textArg(args, "record_id", 36);
    const { data: record, error: recordError } = await client.from(
      "nail_records",
    ).select("id,client_id").eq("id", recordId).maybeSingle();
    if (recordError || !record) {
      throw new Error("Registro de unhas não encontrado.");
    }
    const { data: photos, error: photosError } = await client.from(
      "nail_record_photos",
    ).select("id,photo_path").eq("nail_record_id", recordId);
    if (photosError) throw photosError;
    const paths = (photos ?? []).map((photo) => photo.photo_path);
    if (paths.length) {
      const { error: storageError } = await client.storage.from("nail-records")
        .remove(paths);
      if (storageError) {
        throw new Error(
          "Não foi possível apagar as fotos; o registro foi preservado.",
        );
      }
    }
    const { error: photoDeleteError } = await client.from("nail_record_photos")
      .delete().eq("nail_record_id", recordId);
    if (photoDeleteError) throw photoDeleteError;
    const { error: recordDeleteError } = await client.from("nail_records")
      .delete().eq("id", recordId);
    if (recordDeleteError) throw recordDeleteError;
    return {
      result: {
        deleted: true,
        record_id: recordId,
        deleted_photos: paths.length,
      },
    };
  }
  if (name === "reset_client_password") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    if (args.client_authorized !== true) {
      throw new Error(
        "A cliente precisa confirmar a autorização para redefinir a senha.",
      );
    }
    const { data, error } = await client.functions.invoke(
      "admin-reset-client-password",
      {
        body: {
          clientProfileId: textArg(args, "client_id", 36),
          password: textArg(args, "password", 100),
          clientAuthorized: true,
        },
      },
    );
    if (error) throw error;
    return { result: { reset: data?.ok === true } };
  }
  throw new Error("Operação não reconhecida.");
}
