import { type SupabaseClient } from "@supabase/supabase-js";
import { nextAppointmentClarification } from "../_shared/appointmentClarification.ts";
import { plainPortuguese } from "../_shared/plainPortuguese.ts";
import { waitlistWeekText } from "../_shared/waitlistTimes.ts";
import { queryClients } from "./clientQueries.ts";
import { isIsoDate, isTime, safeObject, textArg } from "./toolArguments.ts";
import { type ToolArgs } from "./types.ts";

function actionSummary(name: string, args: ToolArgs) {
  const date = typeof args.date === "string" ? args.date : "";
  const time = typeof args.time === "string" ? args.time : "";
  const service = typeof args.service_name === "string"
    ? args.service_name
    : "";
  const appointmentId = typeof args.appointment_id === "string"
    ? args.appointment_id
    : "";
  const labels: Record<string, string> = {
    create_appointment: `Criar ${service || "agendamento"}${
      date ? ` em ${date}` : ""
    }${time ? ` às ${time}` : ""}`,
    update_appointment: `Remarcar agendamento para ${date} às ${time}`,
    cancel_appointment: `Cancelar agendamento ${appointmentId}`,
    delete_appointment: `Excluir definitivamente agendamento ${appointmentId}`,
    delete_nail_record: `Excluir registro de unhas ${
      String(args.record_id ?? "")
    }`,
    set_appointment_paid: `${
      args.is_paid === true
        ? "Marcar como pago"
        : "Marcar como pendente de pagamento"
    } agendamento ${appointmentId}`,
    restore_appointment_as_completed:
      `Restaurar agendamento como concluído ${appointmentId}`,
    swap_appointments: "Trocar horários de dois agendamentos",
    create_waitlist_request: `Adicionar solicitação à lista de espera em ${
      String(args.selected_date ?? "")
    }`,
    cancel_waitlist_request: "Encerrar solicitação da lista de espera",
    create_schedule_block: `Bloquear ${date}, ${
      String(args.start_time ?? "")
    }–${String(args.end_time ?? "")}: ${String(args.reason ?? "")}`,
    remove_schedule_block: "Liberar um bloqueio de horário",
    set_schedule_time_override: `${
      args.is_available === true ? "Liberar" : "Remover"
    } horário ${String(args.time ?? "")} em ${date}`,
    create_service: `Cadastrar serviço ${String(args.name ?? "")}`,
    update_service: `Alterar serviço ${
      String(args.name ?? args.service_id ?? "")
    }`,
    delete_service: `Excluir serviço ${String(args.service_id ?? "")}`,
    update_client_profile: `Alterar cadastro da cliente ${
      String(args.client_id ?? "")
    }`,
    update_my_profile: "Alterar dados do próprio perfil",
    remove_my_profile_photo: "Remover foto do próprio perfil",
    remove_client_profile_photo: `Remover foto do perfil da cliente ${
      String(args.client_id ?? "")
    }`,
    hide_client_from_admin_list:
      "Ocultar cliente da lista administrativa, preservando histórico e atendimentos",
    mark_confirmation_sent: "Marcar confirmação de atendimento como enviada",
    create_nail_record: `Criar registro do historico de unhas para a cliente ${
      String(args.client_id ?? "")
    } com ${
      Array.isArray(args.attachment_ids) ? args.attachment_ids.length : 0
    } foto(s)`,
    set_my_profile_photo: "Substituir a foto do proprio perfil",
    set_client_profile_photo: `Substituir a foto de perfil da cliente ${
      String(args.client_id ?? "")
    }`,
    reset_client_password: `Redefinir senha da cliente ${
      String(args.client_id ?? "")
    }`,
  };
  return labels[name] ?? "Confirmar operação";
}

export async function prepareAppointmentProposal(
  client: SupabaseClient,
  args: ToolArgs,
  isAdmin: boolean,
): Promise<string | null> {
  if (isAdmin) {
    const clientId = textArg(args, "client_id", 36, false);
    const clientName = textArg(args, "client_name", 120, false);
    const clientPhone = textArg(args, "client_phone", 30, false);
    if (!clientId && clientName.length >= 2) {
      const search = await queryClients(client, {
        response_focus: "list",
        segment: "all",
        query: clientName,
        fields: ["phone"],
        limit: 100,
        offset: 0,
      });
      if (search.truncated === true) return "Qual o nome completo da cliente?";
      const rows = Array.isArray(search.clients)
        ? search.clients as Array<Record<string, unknown>>
        : [];
      const normalize = (value: unknown) => String(value ?? "")
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase("pt-BR").replace(/[^a-z0-9 ]/g, " ")
        .replace(/\s+/g, " ").trim();
      const exact = rows.filter((row) => normalize(row.full_name) === normalize(clientName));
      const candidates = exact.length ? exact : rows;
      if (candidates.length === 1 && typeof candidates[0].id === "string") {
        args.client_id = candidates[0].id;
        args.client_name = candidates[0].full_name;
        args.client_phone = candidates[0].phone ?? clientPhone;
      } else if (candidates.length > 1) {
        return "Encontrei mais de uma cliente com esse nome. Qual o nome completo?";
      } else if (clientPhone.replace(/\D/g, "").length < 10) {
        return `Não encontrei ${clientName} no cadastro. Qual o telefone completo para o agendamento?`;
      }
    }
  }

  const serviceName = textArg(args, "service_name", 160, false);
  const clarification = nextAppointmentClarification({
    isAdmin,
    clientId: textArg(args, "client_id", 36, false),
    clientName: textArg(args, "client_name", 120, false),
    clientPhone: textArg(args, "client_phone", 30, false),
    serviceName,
    date: textArg(args, "date", 10, false),
    time: textArg(args, "time", 5, false),
  });
  if (clarification) return clarification;
  if (!serviceName) return "Qual serviço deseja agendar?";
  const { data: service, error: serviceError } = await client.from("services")
    .select("name,duration_minutes,is_active")
    .eq("name", serviceName).eq("is_active", true).maybeSingle();
  if (serviceError) throw serviceError;
  if (!service) return "Não encontrei esse serviço ativo. Qual serviço deseja?";
  const date = textArg(args, "date", 10, false);
  if (!isIsoDate(date)) return "Qual a data correta do agendamento?";
  const time = textArg(args, "time", 5, false);
  if (!isTime(time)) return "Qual o horário correto?";
  if (isAdmin) {
    const { data, error } = await client.rpc("list_admin_available_starts", {
      p_date: date,
      p_service_name: service.name,
      p_service_duration: service.duration_minutes,
      p_excluded_appointment_id: null,
    });
    if (error) throw error;
    const available = (data ?? []).some((row: { start_time: string }) =>
      String(row.start_time).slice(0, 5) === time
    );
    if (!available) return "Esse horário não está disponível. Qual horário prefere?";
  }
  return null;
}

export async function proposalSummary(...input: Parameters<typeof rawProposalSummary>) {
  return plainPortuguese(await rawProposalSummary(...input));
}

async function rawProposalSummary(
  name: string,
  args: ToolArgs,
  client: SupabaseClient,
  isAdmin: boolean,
) {
  if (name === "create_nail_record") {
    if (!isAdmin) throw new Error("Acesso restrito a administradora.");
    const { data: profile, error } = await client.from("client_profiles")
      .select("id,full_name").eq("id", String(args.client_id)).maybeSingle();
    if (error || !profile) {
      throw new Error(
        "A cliente nao foi encontrada para confirmar o registro.",
      );
    }
    const count = Array.isArray(args.attachment_ids)
      ? args.attachment_ids.length
      : 0;
    const notes = typeof args.notes === "string" && args.notes.trim()
      ? `; observacao: ${args.notes.trim().slice(0, 200)}`
      : "";
    return `Criar historico das unhas de ${profile.full_name} com ${count} foto(s)${notes}`;
  }
  if (name === "set_my_profile_photo" || name === "set_client_profile_photo") {
    let query = client.from("client_profiles").select(
      "id,full_name,profile_photo_path",
    );
    if (isAdmin && name === "set_client_profile_photo") {
      query = query.eq("id", String(args.client_id));
    } else if (!isAdmin && name === "set_my_profile_photo") {
      query = query.eq(
        "user_id",
        (await client.auth.getUser()).data.user?.id ?? "",
      );
    } else throw new Error("Acesso restrito ao perfil autorizado.");
    const { data, error } = await query.maybeSingle();
    if (error || !data) {
      throw new Error(
        "O perfil nao foi encontrado para confirmar a nova foto.",
      );
    }
    return `Substituir a foto de perfil de ${data.full_name} usando a imagem anexada`;
  }

  if (name === "cancel_appointment" && Array.isArray(args.appointment_ids)) {
    const { data, error } = await client.from("appointments")
      .select("id,client_name,service_name,appointment_date,start_time")
      .in("id", args.appointment_ids as string[]).order("appointment_date").order("start_time");
    if (error || data?.length !== args.appointment_ids.length) {
      throw new Error("Não consegui carregar os dados atuais dos agendamentos para confirmar a ação.");
    }
    const list = data.map((row) =>
      `${row.appointment_date.split("-").reverse().join("/")} às ${String(row.start_time).slice(0, 5)}, ${row.service_name}`
    ).join("; ");
    return `Cancelar os ${data.length} agendamentos de ${data[0].client_name}: ${list}`;
  }

  const appointmentId = typeof args.appointment_id === "string"
    ? args.appointment_id
    : "";
  if (
    [
      "update_appointment",
      "cancel_appointment",
      "delete_appointment",
      "set_appointment_paid",
      "restore_appointment_as_completed",
      "mark_confirmation_sent",
    ].includes(name) && appointmentId
  ) {
    const { data, error } = await client.from("appointments")
      .select(
        "id,client_name,service_name,appointment_date,start_time,status,duration_minutes,price_cents",
      )
      .eq("id", appointmentId).maybeSingle();
    if (error || !data) {
      throw new Error(
        "Não consegui carregar os dados atuais do agendamento para confirmar a ação.",
      );
    }
    const current =
      `${data.client_name} — ${data.service_name}, ${data.appointment_date} às ${
        String(data.start_time).slice(0, 5)
      } (${data.status})`;
    if (name === "update_appointment" && typeof args.completed_date === "string") {
      return `Concluir antes da hora: ${data.client_name} — ${data.service_name}, marcado para ${data.appointment_date} às ${String(data.start_time).slice(0, 5)}. Fica registrado como concluído em ${args.completed_date}, sem horário, e sai da agenda futura.`;
    }
    if (name === "update_appointment") {
      const date = typeof args.date === "string" && args.date
        ? args.date
        : data.appointment_date;
      const time = typeof args.time === "string" && args.time
        ? args.time
        : String(data.start_time).slice(0, 5);
      let serviceText = "";
      if (typeof args.service_name === "string" && args.service_name) {
        const { data: service, error: serviceError } = await client.from(
          "services",
        )
          .select("name,duration_minutes,price_cents").eq(
            "name",
            args.service_name,
          ).eq("is_active", true).maybeSingle();
        if (serviceError || !service) {
          throw new Error(
            "O novo serviço não foi encontrado para confirmar a alteração.",
          );
        }
        serviceText =
          `; serviço: ${service.name}, ${service.duration_minutes} min, ${
            new Intl.NumberFormat("pt-BR", {
              style: "currency",
              currency: "BRL",
            }).format(service.price_cents / 100)
          }`;
      }
      const changes: string[] = [];
      if (typeof args.client_name === "string" && args.client_name.trim()) {
        changes.push(`nome: ${args.client_name.trim()}`);
      }
      if (typeof args.client_phone === "string" && args.client_phone.trim()) {
        changes.push(`telefone: ${args.client_phone.trim()}`);
      }
      if (typeof args.client_email === "string") {
        changes.push(`e-mail: ${args.client_email.trim() || "remover"}`);
      }
      if (typeof args.musical_taste === "string") {
        changes.push(
          `gosto musical: ${args.musical_taste.trim() || "remover"}`,
        );
      }
      return `Alterar ${current} para ${date} às ${time}${serviceText}${
        changes.length ? `; ${changes.join("; ")}` : ""
      }`;
    }
    if (name === "cancel_appointment") {
      return `Cancelar agendamento: ${current}`;
    }
    if (name === "delete_appointment") {
      return `Excluir definitivamente o agendamento: ${current}`;
    }
    if (name === "set_appointment_paid") {
      return `${
        args.is_paid === true
          ? "Marcar pagamento recebido"
          : "Marcar pagamento pendente"
      } para ${current}`;
    }
    if (name === "restore_appointment_as_completed") {
      return `Restaurar como concluído: ${current}`;
    }
    return `Marcar a confirmação como enviada para: ${current}. Confirme somente depois do envio manual.`;
  }
  if (name === "create_appointment") {
    let clientName = typeof args.client_name === "string"
      ? args.client_name
      : "";
    let clientPhone = typeof args.client_phone === "string"
      ? args.client_phone
      : "";
    if (isAdmin) {
      const clientId = typeof args.client_id === "string" ? args.client_id : "";
      if (clientId) {
        const { data, error } = await client.from("client_profiles").select(
          "full_name,phone",
        ).eq("id", clientId).maybeSingle();
        if (error || !data?.full_name) {
          throw new Error(
            "A cliente selecionada não foi encontrada. Pesquise novamente.",
          );
        }
        clientName = data.full_name;
        clientPhone = data.phone ?? clientPhone;
      } else if (
        clientName.trim().length < 3 ||
        clientPhone.replace(/\D/g, "").length < 10
      ) {
        throw new Error(
          "Informe nome completo e telefone, ou selecione uma cliente cadastrada.",
        );
      }
    }
    const { data: service, error: serviceError } = await client.from("services")
      .select("duration_minutes,price_cents").eq(
        "name",
        String(args.service_name),
      ).eq("is_active", true).maybeSingle();
    if (serviceError || !service) {
      throw new Error(
        "O serviço ativo não foi encontrado. Consulte os serviços atuais.",
      );
    }
    const value = typeof service?.price_cents === "number"
      ? ` · ${
        new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
          .format(service.price_cents / 100)
      }`
      : "";
    const duration = typeof service?.duration_minutes === "number"
      ? ` · ${service.duration_minutes} min`
      : "";
    return `Criar agendamento para ${clientName || "minha conta"}${
      clientPhone ? ` (${clientPhone})` : ""
    }: ${String(args.service_name)}, ${String(args.date)} às ${
      String(args.time)
    }${duration}${value}`;
  }
  if (name === "swap_appointments") {
    const ids = [
      String(args.first_appointment_id),
      String(args.second_appointment_id),
    ];
    const { data, error } = await client.from("appointments").select(
      "id,client_name,service_name,appointment_date,start_time,status",
    ).in("id", ids);
    if (error || data?.length !== 2) {
      throw new Error(
        "Não consegui carregar os dois agendamentos para confirmar a troca.",
      );
    }
    const describe = (
      item: {
        client_name: string;
        service_name: string;
        appointment_date: string;
        start_time: string;
        status: string;
      },
    ) =>
      `${item.client_name} - ${item.service_name}, ${item.appointment_date} às ${
        String(item.start_time).slice(0, 5)
      } (${item.status})`;
    return `Trocar os horários de ${describe(data[0])} e ${describe(data[1])}`;
  }
  if (name === "remove_schedule_block") {
    const { data, error } = await client.from("schedule_blocks").select(
      "block_date,start_time,end_time,reason",
    ).eq("id", String(args.block_id)).maybeSingle();
    if (error || !data) {
      throw new Error(
        "Não consegui carregar o bloqueio para confirmar a liberação.",
      );
    }
    return `Liberar bloqueio de ${data.block_date}, ${
      String(data.start_time).slice(0, 5)
    }–${String(data.end_time).slice(0, 5)}: ${data.reason}`;
  }
  if (name === "delete_nail_record") {
    const { data: record, error } = await client.from("nail_records").select(
      "id,client_id,notes,created_at",
    ).eq("id", String(args.record_id)).maybeSingle();
    if (error || !record) {
      throw new Error("O registro de unhas não foi encontrado.");
    }
    const [{ data: profile }, { data: photos, error: photoError }] =
      await Promise.all([
        client.from("client_profiles").select("full_name").eq(
          "id",
          record.client_id,
        ).maybeSingle(),
        client.from("nail_record_photos").select("id,photo_path").eq(
          "nail_record_id",
          record.id,
        ),
      ]);
    if (photoError) throw photoError;
    return `Excluir registro de unhas de ${
      profile?.full_name ?? "cliente"
    }, criado em ${record.created_at}, com ${photos?.length ?? 0} foto(s)${
      record.notes ? ` e observação: ${record.notes}` : ""
    }`;
  }
  if (name === "create_waitlist_request") {
    const { data: service, error: serviceError } = await client.from("services")
      .select("name").eq("id", Number(args.service_id)).maybeSingle();
    if (serviceError || !service) {
      throw new Error("O serviço da lista de espera não foi encontrado.");
    }
    let clientName = "minha conta";
    if (isAdmin) {
      const clientId = typeof args.client_id === "string" ? args.client_id : "";
      if (!clientId) {
        throw new Error(
          "Selecione uma cliente para adicionar à lista de espera.",
        );
      }
      const { data: profile, error } = await client.from("client_profiles")
        .select("full_name").eq("id", clientId).maybeSingle();
      if (error || !profile) {
        throw new Error("A cliente selecionada não foi encontrada.");
      }
      clientName = profile.full_name;
    }
    if (!Array.isArray(args.preferred_times) || !args.preferred_times.length) {
      throw new Error("Em quais horários a cliente pode?");
    }
    return `Adicionar ${clientName} à lista de espera para ${service.name}, ${
      waitlistWeekText(String(args.selected_date))
    }, nos horários ${args.preferred_times.join(", ")}`;
  }
  if (name === "cancel_waitlist_request" && isAdmin) {
    // O banco não deixa ler a tabela direto: a lista vem pela mesma função que o painel usa.
    const { data: list, error } = await client.rpc("admin_list_waitlist_requests", { p_include_history: false });
    const request = ((list ?? []) as Array<{ id: string; client_id: string; service_name_snapshot: string; selected_date: string; status: string }>)
      .find((row) => row.id === String(args.request_id));
    if (error || !request) {
      throw new Error(
        "Não consegui carregar a solicitação da lista de espera.",
      );
    }
    const { data: profile } = await client.from("client_profiles").select(
      "full_name",
    ).eq("id", request.client_id).maybeSingle();
    return `Encerrar solicitação de ${
      profile?.full_name ?? "cliente"
    }: ${request.service_name_snapshot}, data ${request.selected_date} (status ${request.status})`;
  }
  if (name === "create_service") {
    const price = Number(args.price_cents);
    return `Cadastrar serviço ${String(args.name)}: ${
      Number(args.duration_minutes)
    } min, ${
      new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
        .format(price / 100)
    }, ${args.is_active === false ? "inativo" : "ativo"}`;
  }
  if (name === "update_service" || name === "delete_service") {
    const { data: current, error } = await client.from("services")
      .select("id,name,description,duration_minutes,price_cents,is_active")
      .eq("id", Number(args.service_id)).maybeSingle();
    if (error || !current) {
      throw new Error(
        "O serviço não foi encontrado para confirmar a alteração.",
      );
    }
    if (name === "delete_service") {
      return `Excluir definitivamente o serviço ${current.name} (${current.duration_minutes} min, ${
        new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
          .format(current.price_cents / 100)
      })`;
    }
    return `Alterar serviço ${current.name}: ${
      JSON.stringify({
        before: current,
        after: {
          ...current,
          name: args.name ?? current.name,
          description: args.description ?? current.description,
          duration_minutes: args.duration_minutes ?? current.duration_minutes,
          price_cents: args.price_cents ?? current.price_cents,
          is_active: args.is_active ?? current.is_active,
        },
      })
    }`;
  }
  if (
    name === "hide_client_from_admin_list" || name === "reset_client_password"
  ) {
    const { data: profile, error } = await client.from("client_profiles")
      .select("full_name").eq("id", String(args.client_id)).maybeSingle();
    if (error || !profile) {
      throw new Error(
        "A cliente não foi encontrada para confirmar a operação.",
      );
    }
    return name === "hide_client_from_admin_list"
      ? `Ocultar ${profile.full_name} da lista administrativa, preservando agendamentos e histórico`
      : `Redefinir a senha da cliente ${profile.full_name}; prossiga somente com autorização explícita da cliente`;
  }
  if (name === "remove_client_profile_photo") {
    const { data: profile, error } = await client.from("client_profiles")
      .select("full_name,profile_photo_path").eq("id", String(args.client_id))
      .maybeSingle();
    if (error || !profile) throw new Error("A cliente não foi encontrada.");
    if (!profile.profile_photo_path) {
      throw new Error(
        `${profile.full_name} não tem foto de perfil para remover.`,
      );
    }
    return `Remover a foto de perfil de ${profile.full_name}`;
  }
  if (name === "remove_my_profile_photo") {
    return "Remover a foto do seu próprio perfil";
  }
  if (name === "update_client_profile") {
    const { data, error } = await client.from("client_profiles").select(
      "full_name,phone,email",
    ).eq("id", String(args.client_id)).maybeSingle();
    if (error || !data) {
      throw new Error(
        "Não consegui carregar o cadastro para confirmar a alteração.",
      );
    }
    return `Alterar cadastro de ${data.full_name}: ${
      JSON.stringify({
        before: { phone: data.phone, email: data.email },
        after: {
          phone: args.phone ?? data.phone,
          email: args.email ?? data.email,
          full_name: args.full_name ?? data.full_name,
        },
      })
    }`;
  }
  if (name === "create_client") {
    return `Cadastrar cliente ${String(args.full_name)}, telefone ${String(args.phone)}`;
  }
  if (name === "set_schedule_time_override") {
    const day = String(args.date).split("-").reverse().join("/");
    return `${args.is_available ? "Abrir" : "Fechar"} o horário das ${String(args.time)} de ${day}`;
  }
  if (name === "create_schedule_block" && Array.isArray(args.ranges)) {
    const list = args.ranges.map((range) => `das ${String(safeObject(range).start_time)} às ${String(safeObject(range).end_time)}`).join(" e ");
    return `Bloquear ${String(args.date).split("-").reverse().join("/")}, ${list} — motivo: ${String(args.reason)}`;
  }
  if (name === "create_schedule_block") {
    const day = String(args.date).split("-").reverse().join("/");
    const allDay = args.start_time === "00:00" && args.end_time === "23:59";
    return `Bloquear ${day}, ${allDay ? "o dia todo" : `das ${String(args.start_time)} às ${String(args.end_time)}`} — motivo: ${String(args.reason)}`;
  }
  return actionSummary(name, args);
}
