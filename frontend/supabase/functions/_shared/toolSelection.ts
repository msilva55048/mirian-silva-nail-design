const NORMALIZE = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase(
    "pt-BR",
  );

const TOOL_GROUPS: Record<string, string[]> = {
  appointments: [
    "list_appointments",
    "get_schedule",
    "get_available_times",
    "get_services",
    "search_clients",
    "get_client_details",
    "create_appointment",
    "update_appointment",
    "cancel_appointment",
    "delete_appointment",
    "set_appointment_paid",
    "restore_appointment_as_completed",
    "swap_appointments",
  ],
  finance: [
    "get_finance_summary",
    "list_appointments",
    "get_services",
    "search_clients",
    "get_client_details",
    "set_appointment_paid",
  ],
  monitoring: ["get_mirian_ai_usage"],
  clients: [
    "search_clients",
    "get_client_details",
    "get_client_nail_history",
    "create_nail_record",
    "delete_nail_record",
    "update_client_profile",
    "update_client_anamnesis",
    "hide_client_from_admin_list",
    "set_client_profile_photo",
    "remove_client_profile_photo",
    "reset_client_password",
    "set_my_profile_photo",
    "remove_my_profile_photo",
    "list_appointments",
  ],
  services: [
    "get_services",
    "get_available_times",
    "create_service",
    "update_service",
    "delete_service",
    "create_appointment",
    "update_appointment",
  ],
  schedule: [
    "get_schedule",
    "get_available_times",
    "create_schedule_block",
    "remove_schedule_block",
    "set_schedule_time_override",
    "list_appointments",
    "create_appointment",
    "update_appointment",
    "swap_appointments",
  ],
  waitlist: [
    "get_waitlist",
    "create_waitlist_request",
    "cancel_waitlist_request",
    "get_available_times",
    "get_services",
    "create_appointment",
  ],
  referral: ["get_referrals", "get_my_referrals"],
  messages: [
    "get_pending_messages",
    "prepare_whatsapp_message",
    "mark_confirmation_sent",
    "get_schedule",
    "list_appointments",
  ],
  notifications: ["get_my_notifications", "mark_my_notifications_read"],
  profile: [
    "get_my_profile",
    "update_my_profile",
    "set_my_profile_photo",
    "remove_my_profile_photo",
    "get_my_appointments",
    "get_my_referrals",
    "get_my_notifications",
    "create_appointment",
    "update_appointment",
    "cancel_appointment",
    "create_waitlist_request",
    "cancel_waitlist_request",
    "get_services",
    "get_available_times",
    "get_client_details",
    "search_clients",
  ],
};

const INTENTS: Array<{ group: keyof typeof TOOL_GROUPS; pattern: RegExp }> = [
  {
    group: "finance",
    pattern:
      /\b(financeiro|faturamento|receita|pagamento|pago|pendente|valor recebido|quanto entrou|quanto falta pagar)\b/,
  },
  {
    group: "monitoring",
    pattern:
      /\b(consumo da ia|consumo da mirian ai|franquia gratuita|limite gratuito|neurons|neuronios|uso da ia|uso da mirian ai)\b/,
  },
  {
    group: "appointments",
    pattern:
      /\b(agendamento|agendamentos|agenda|atendimento|remarcar|remarcacao|cancelar|cancelamento|marcar|encaixe|horario|horarios|disponibilidade)\b/,
  },
  {
    group: "clients",
    pattern:
      /\b(cliente|clientes|cadastro|telefone|anamnese|alergia|historico das unhas|foto de perfil|senha)\b/,
  },
  {
    group: "services",
    pattern:
      /\b(servico|servicos|preco|precos|duracao|catalogo|alongamento|esmalte)\b/,
  },
  {
    group: "schedule",
    pattern:
      /\b(bloqueio|bloquear|bloqueie|bloqueia|bloqueado|liberar horario|excecao|fechado|fechamento|feriado|expediente)\b/,
  },
  {
    group: "waitlist",
    pattern:
      /\b(lista de espera|fila de espera|encaixe|oportunidade de horario)\b/,
  },
  {
    group: "referral",
    pattern: /\b(indicacao|indicacoes|recompensa|desconto|beneficio)\b/,
  },
  {
    group: "messages",
    pattern:
      /\b(whatsapp|mensagem|lembrete|confirmacao|enviar|enviada|pendente de envio)\b/,
  },
  {
    group: "notifications",
    pattern: /\b(notificacao|notificacoes|push|marcar como lida)\b/,
  },
  {
    group: "profile",
    pattern:
      /\b(meu perfil|minha conta|meus agendamentos|minhas notificacoes|minhas indicacoes|minha foto|editar meus dados|meu nome|meu telefone|meu email|minha senha)\b/,
  },
];

/** Prunes unrelated schemas for clear intents; ambiguous and composite requests retain the full tool allowlist. */
export function selectToolNames(message: string, allowedNames: string[]) {
  const normalized = NORMALIZE(message);
  const selectedGroups = INTENTS.filter((intent) =>
    intent.pattern.test(normalized)
  ).map((intent) => intent.group);
  if (selectedGroups.length === 0) return allowedNames;
  const selected = new Set(
    selectedGroups.flatMap((group) => TOOL_GROUPS[group]),
  );
  return allowedNames.filter((name) => selected.has(name));
}
