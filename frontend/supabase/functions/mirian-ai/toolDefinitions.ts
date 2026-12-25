import { type ChatTool } from "../_shared/aiProvider.ts";
import { BUSINESS_PERIODS } from "../_shared/timePeriod.ts";
import { MAX_IMAGE_ATTACHMENTS } from "../_shared/attachments.ts";
import { WRITES_ENABLED } from "./runtime.ts";

const ADMIN_TOOLS = [
  "create_client",
  "list_appointments",
  "count_clients",
  "query_clients",
  "get_client_data_quality",
  "search_clients",
  "get_client_details",
  "get_client_nail_history",
  "create_nail_record",
  "delete_nail_record",
  "get_finance_summary",
  "get_finance_comparison",
  "get_mirian_ai_usage",
  "get_services",
  "get_available_times",
  "get_schedule",
  "get_waitlist",
  "get_referrals",
  "get_pending_messages",
  "get_admin_push_status",
  "prepare_whatsapp_message",
  "create_appointment",
  "update_appointment",
  "cancel_appointment",
  "delete_appointment",
  "set_appointment_paid",
  "restore_appointment_as_completed",
  "swap_appointments",
  "create_waitlist_request",
  "cancel_waitlist_request",
  "create_schedule_block",
  "remove_schedule_block",
  "set_schedule_time_override",
  "create_service",
  "update_service",
  "delete_service",
  "update_client_profile",
  "hide_client_from_admin_list",
  "mark_confirmation_sent",
  "update_client_anamnesis",
  "reset_client_password",
  "set_client_profile_photo",
  "remove_client_profile_photo",
];
const CLIENT_TOOLS = [
  "get_services",
  "get_available_times",
  "get_my_profile",
  "get_my_appointments",
  "get_my_referrals",
  "get_my_notifications",
  "create_appointment",
  "update_appointment",
  "cancel_appointment",
  "create_waitlist_request",
  "cancel_waitlist_request",
  "update_my_profile",
  "mark_my_notifications_read",
  "set_my_profile_photo",
  "remove_my_profile_photo",
];
export const MUTATING_TOOLS = new Set([
  "create_client",
  "create_appointment",
  "update_appointment",
  "cancel_appointment",
  "delete_appointment",
  "delete_nail_record",
  "set_appointment_paid",
  "restore_appointment_as_completed",
  "swap_appointments",
  "create_waitlist_request",
  "cancel_waitlist_request",
  "create_schedule_block",
  "remove_schedule_block",
  "set_schedule_time_override",
  "create_service",
  "update_service",
  "delete_service",
  "update_client_profile",
  "hide_client_from_admin_list",
  "mark_confirmation_sent",
  "update_client_anamnesis",
  "reset_client_password",
  "mark_my_notifications_read",
  "set_client_profile_photo",
  "set_my_profile_photo",
  "remove_client_profile_photo",
  "remove_my_profile_photo",
  "create_nail_record",
]);

const schema = (
  properties: Record<string, unknown>,
  required: string[] = Object.keys(properties),
) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const string = (description: string, extra: Record<string, unknown> = {}) => ({
  type: "string",
  description,
  ...extra,
});
const integer = (description: string, extra: Record<string, unknown> = {}) => ({
  type: "integer",
  description,
  ...extra,
});

export const TOOL_DEFINITIONS: Record<
  string,
  { description: string; parameters: Record<string, unknown> }
> = {
  list_appointments: {
    description:
      "Consulta agenda. Escolha response_focus conforme o pedido: próximo/primeiro/último atendimento, contagem de atendimentos, contagem de clientes distintas, lista ou resumo. Para próximo atendimento sem período, use upcoming e não defina intervalo anual. Para período explícito, use period (fuso America/Sao_Paulo) ou datas ISO.",
    parameters: schema({
      response_focus: {
        type: "string",
        enum: ["upcoming", "first", "last", "appointment_count", "client_count", "list", "summary"],
        description: "Responda somente ao recorte solicitado.",
      },
      period: {
        type: "string",
        enum: [...BUSINESS_PERIODS, "custom"],
        nullable: true,
        description:
          "Período: hoje, amanhã, ontem, esta semana, semana seguinte, este mês, mês seguinte; ou custom com datas ISO.",
      },
      date_from: string("Data inicial YYYY-MM-DD; nula com period", {
        nullable: true,
      }),
      date_to: string("Data final YYYY-MM-DD; nula com period", {
        nullable: true,
      }),
      client_query: string("Nome ou telefone opcional"),
      status: string("Status opcional"),
      service_name: string("Serviço opcional"),
    }, [
      "period",
      "date_from",
      "date_to",
      "client_query",
      "status",
      "service_name",
      "response_focus",
    ]),
  },
  query_clients: {
    description:
      "Consulta os cadastros administrativos com filtros combináveis. Use response_focus=count, list ou frequency. Respeite a visibilidade do painel: admin_hidden_at oculta o perfil e atendimentos anteriores; um atendimento não oculto criado depois desse marcador restaura a cliente. Perfis sem marcador e sem atendimentos permanecem visíveis. Nunca conte nem retorne clientes ocultas. Segmentos: all, new (exige período de cadastro), recurring (mínimo de 2 atendimentos elegíveis), never_attended, without_future_appointments, without_photo, without_anamnesis, inactive_period (exige inactive_days), cancelled. Para nome/telefone, use query. Retorne apenas os campos solicitados.",
    parameters: schema({
      response_focus: {
        type: "string",
        enum: ["count", "list", "frequency"],
        description: "Retorne somente contagem, lista ou frequência solicitada.",
      },
      segment: {
        type: "string",
        enum: ["all", "new", "recurring", "never_attended", "without_future_appointments", "without_photo", "without_anamnesis", "inactive_period", "cancelled"],
        description: "Filtro principal; combine com query, período e filtros booleanos.",
      },
      query: string("Nome completo/parcial ou telefone; null sem pesquisa", { nullable: true }),
      registered_period: {
        type: "string",
        enum: [...BUSINESS_PERIODS, "custom"],
        nullable: true,
        description: "Período do cadastro; obrigatório para segment new.",
      },
      registered_from: string("Data inicial de cadastro YYYY-MM-DD", { nullable: true }),
      registered_to: string("Data final de cadastro YYYY-MM-DD", { nullable: true }),
      attendance_period: {
        type: "string",
        enum: [...BUSINESS_PERIODS, "custom"],
        nullable: true,
        description: "Período para filtros de frequência/cancelamento.",
      },
      attendance_from: string("Data inicial de atendimento YYYY-MM-DD", { nullable: true }),
      attendance_to: string("Data final de atendimento YYYY-MM-DD", { nullable: true }),
      inactive_days: integer("Dias sem atendimento definidos pela administradora; obrigatório para segment inactive_period", { nullable: true, minimum: 1, maximum: 3650 }),
      min_attendances: integer("Mínimo de atendimentos elegíveis", { nullable: true, minimum: 0, maximum: 5000 }),
      max_attendances: integer("Máximo de atendimentos elegíveis", { nullable: true, minimum: 0, maximum: 5000 }),
      has_future_appointments: { type: "boolean", nullable: true },
      has_photo: { type: "boolean", nullable: true },
      has_anamnesis: { type: "boolean", nullable: true },
      fields: {
        type: "array",
        items: { type: "string", enum: ["phone", "email", "created_at", "has_photo", "has_anamnesis", "visit_count", "last_attendance_date", "future_appointments", "cancellation_count"] },
        maxItems: 9,
        description: "Campos adicionais explicitamente solicitados; o nome sempre é incluído em listas.",
      },
      sort_by: {
        type: "string",
        enum: ["name", "registered_recent", "visit_count", "last_attendance"],
        nullable: true,
      },
      limit: integer("Máximo de 250 registros por página", { nullable: true, minimum: 1, maximum: 250 }),
      offset: integer("Deslocamento para paginação", { nullable: true, minimum: 0, maximum: 10000 }),
    }, ["response_focus", "segment"]),
  },
  get_client_data_quality: {
    description:
      "Admin-only audit of visible client registrations. Duplicate groups use the unique phone_digits key; incomplete means a blank required full_name, phone, or phone_digits. Email is optional. Return aggregate counts only, never client details.",
    parameters: schema({}),
  },
  count_clients: {
    description:
      "Contagem atual somente leitura dos cadastros de clientes visíveis no painel administrativo. Use apenas para o total geral sem filtros. Consulte query_clients para segmentos, períodos ou filtros. Nunca estime a quantidade a partir de agendamentos.",
    parameters: schema({}),
  },
  search_clients: {
    description:
      "Pesquisa clientes por nome ou telefone. Disponível apenas para administradora.",
    parameters: schema({
      query: string("Nome ou telefone, mínimo 2 caracteres"),
    }),
  },
  get_client_details: {
    description:
      "Consulta campos do cadastro. Selecione detail_scope: profile para dados cadastrais, last_appointment para o último atendimento, history para histórico ou full somente se a pessoa pedir tudo. Anamnese apenas quando expressamente solicitada.",
    parameters: schema({
      client_id: string("UUID do perfil da cliente"),
      detail_scope: {
        type: "string",
        enum: ["profile", "last_appointment", "history", "full"],
        description: "Evite buscar histórico para perguntas de cadastro.",
      },
      requested_fields: {
        type: "array",
        items: {
          type: "string",
          enum: ["phone", "email", "created_at", "profile_photo_path", "whatsapp_opt_in", "whatsapp_opt_out_at"],
        },
        maxItems: 6,
        description: "Campos cadastrais explicitamente pedidos.",
      },
      include_anamnesis: {
        type: "boolean",
        description: "Se a administradora pediu os dados da anamnese",
      },
    }),
  },
  get_client_nail_history: {
    description:
      "Consulta fotos do histórico das unhas. Use latest para a última foto/registro; list somente quando uma lista for solicitada.",
    parameters: schema({
      client_id: string("UUID do perfil da cliente"),
      response_focus: {
        type: "string",
        enum: ["latest", "list"],
        description: "Não carregue o histórico inteiro para localizar o último registro.",
      },
    }),
  },
  create_nail_record: {
    description:
      "Propoe criar um registro do historico das unhas usando fotos anexadas. Apenas admin; requer ao menos uma foto e confirmacao.",
    parameters: schema({
      client_id: string("UUID do perfil"),
      notes: string("Observacao opcional", { nullable: true }),
      attachment_ids: {
        type: "array",
        items: string("ID de anexo desta conversa"),
        minItems: 1,
        maxItems: MAX_IMAGE_ATTACHMENTS,
      },
    }),
  },
  delete_nail_record: {
    description:
      "Propõe excluir um registro de histórico de unhas e suas fotos. Exige confirmação explícita.",
    parameters: schema({ record_id: string("UUID do registro de unhas") }),
  },
  get_finance_summary: {
    description:
      "Consulta financeiro real. Selecione response_focus: completed_revenue, paid_completed, pending_completed, scheduled_forecast ou report. Use report somente quando a pessoa pedir resumo/relatório.",
    parameters: schema({
      response_focus: {
        type: "string",
        enum: ["completed_revenue", "paid_completed", "pending_completed", "pending_all_time", "scheduled_forecast", "report"],
        description: "Retorne somente o indicador solicitado.",
      },
      period: {
        type: "string",
        enum: [...BUSINESS_PERIODS, "custom"],
        nullable: true,
        description: "Período relativo ou custom quando houver datas exatas.",
      },
      date_from: string("Data inicial YYYY-MM-DD; nula com period", {
        nullable: true,
      }),
      date_to: string("Data final YYYY-MM-DD; nula com period", {
        nullable: true,
      }),
      group_by: {
        type: "string",
        enum: ["service", "client", "none"],
        description: "Agrupamento",
      },
    }, ["response_focus", "period", "date_from", "date_to", "group_by"]),
  },
  get_finance_comparison: {
    description:
      "Compara o faturamento de atendimentos concluídos e o ticket médio entre o mês atual e o mês anterior. Use para pedidos explícitos de comparação mensal; não escolha períodos diferentes.",
    parameters: schema({}),
  },
  get_mirian_ai_usage: {
    description:
      "Consulta o consumo agregado de Neurons e os limites gratuitos da Mirian IA no dia atual. Apenas administradora.",
    parameters: schema({}),
  },
  get_services: {
    description:
      "Consulta serviço. Para pergunta sobre preço ou duração, informe service_name e response_focus correspondente. Liste serviços somente se solicitado. A administradora pode incluir inativos.",
    parameters: schema({
      service_name: string("Nome do serviço quando especificado", { nullable: true }),
      response_focus: {
        type: "string",
        enum: ["price", "duration", "details", "list"],
        description: "Retorne apenas preço/duração ou lista conforme solicitado.",
      },
      include_inactive: {
        type: "boolean",
        description: "Incluir serviços inativos; apenas administradora",
      },
    }),
  },
  get_available_times: {
    description:
      "Consulta a disponibilidade real para uma data ou intervalo completo, executando o motor oficial do site para cada dia e serviço ativo, sem chamar o modelo por dia. Use response_focus=availability para sim/não, count para quantidade de horários distintos, days para dias com vagas e times para detalhar horários por serviço. Não conte o mesmo horário duas vezes no mesmo dia quando vários serviços permitem a mesma entrada. Disponibilidade passada não pode ser inferida do estado atual.",
    parameters: schema({
      response_focus: {
        type: "string",
        enum: ["availability", "count", "days", "times"],
        description: "Selecione somente o resultado solicitado.",
      },
      date: string("Uma data YYYY-MM-DD; use null para intervalo", { nullable: true }),
      period: {
        type: "string",
        enum: [...BUSINESS_PERIODS, "custom"],
        nullable: true,
        description: "Período relativo; use custom com date_from e date_to para datas exatas.",
      },
      date_from: string("Início inclusivo YYYY-MM-DD para período personalizado", { nullable: true }),
      date_to: string("Fim inclusivo YYYY-MM-DD para período personalizado", { nullable: true }),
      service_name: string(
        "Nome do serviço quando especificado; nulo se ausente",
        { nullable: true },
      ),
    }),
  },
  get_schedule: {
    description:
      "Consulta a grade pública base e os bloqueios personalizados, exceções de horário e fechamentos administrativos com dados reais. Use response_focus=hours para consultar os horários-base por dia na próxima semana, has_blocks para sim/não, block_count para contar registros, blocks para listar bloqueios ou reason para descobrir o motivo de um horário. Razões são visíveis somente para a administradora. A disponibilidade final depende das exceções e da agenda; resolva períodos no fuso America/Sao_Paulo.",
    parameters: schema({
      response_focus: {
        type: "string",
        enum: ["has_blocks", "block_count", "blocks", "reason", "summary", "hours"],
        description: "Foco da consulta solicitado.",
      },
      period: {
        type: "string",
        enum: [...BUSINESS_PERIODS, "custom"],
        nullable: true,
        description: "Período relativo ou custom quando houver datas exatas.",
      },
      date_from: string("Data inicial YYYY-MM-DD; nula com period", {
        nullable: true,
      }),
      date_to: string("Data final YYYY-MM-DD; nula com period", {
        nullable: true,
      }),
      target_date: string("Data do bloqueio investigado YYYY-MM-DD", { nullable: true }),
      target_time: string("Horário HH:MM para identificar bloqueio específico", { nullable: true }),
    }, ["response_focus", "period", "date_from", "date_to", "target_date", "target_time"]),
  },
  get_waitlist: {
    description:
      "Consulta lista de espera. Use response_focus=count para quantidade, list para nomes/serviços/datas ou report para dados completos explicitamente solicitados.",
    parameters: schema({
      response_focus: {
        type: "string",
        enum: ["count", "list", "report", "integrity"],
        description: "Retorne somente o recorte solicitado.",
      },
      include_history: {
        type: "boolean",
        description: "Incluir solicitações encerradas; apenas administradora",
      },
    }),
  },
  get_referrals: {
    description:
      "Consulta indicações e recompensas administrativas, ou as próprias indicações da cliente autenticada.",
    parameters: schema({}),
  },
  get_pending_messages: {
    description:
      "Consulta mensagens de WhatsApp pendentes. Use response_focus=count para quantidade; list para nomes e horários.",
    parameters: schema({
      response_focus: {
        type: "string",
        enum: ["count", "list"],
        description: "Responda apenas com quantidade ou lista, conforme solicitado.",
      },
      date: string("Data YYYY-MM-DD; opcional para filtrar", {
        nullable: true,
      }),
    }, ["response_focus", "date"]),
  },
  get_admin_push_status: {
    description:
      "Consulta somente leitura do estado do Web Push administrativo: inscrições da administradora, eventos, tentativas de envio e lembretes. Status sent confirma aceite pelo serviço de push, não exibição no dispositivo. Nunca retorne endpoints, chaves, tokens ou erros brutos. Use período explícito quando pedido.",
    parameters: schema({
      response_focus: {
        type: "string",
        enum: ["summary", "events", "failures", "subscriptions", "reminders", "pending", "opportunities"],
        description: "Selecione exatamente o dado pedido.",
      },
      period: {
        type: "string",
        enum: [...BUSINESS_PERIODS, "custom"],
        nullable: true,
        description: "Período de eventos/lembretes; custom requer date_from e date_to.",
      },
      date_from: string("Data inicial YYYY-MM-DD para período personalizado", { nullable: true }),
      date_to: string("Data final YYYY-MM-DD para período personalizado", { nullable: true }),
      event_type: string("Tipo do evento quando especificado", { nullable: true }),
      status: string("Status exato se solicitado; nunca invente", { nullable: true }),
      client_query: string("Nome da cliente apenas quando mencionado", { nullable: true }),
      appointment_time: string("Horário do atendimento HH:MM quando mencionado, para localizar o lembrete correspondente", { nullable: true, pattern: "^(?:[01]\\d|2[0-3]):[0-5]\\d$" }),
    }),
  },
  prepare_whatsapp_message: {
    description:
      "Prepara o texto existente e um link wa.me. Não envia a mensagem nem confirma envio.",
    parameters: schema({
      appointment_id: string("UUID do agendamento"),
      message_type: {
        type: "string",
        enum: ["attendance-confirmation", "two-hour-reminder"],
        description: "Tipo de mensagem",
      },
    }),
  },
  get_my_profile: {
    description: "Consulta o perfil da cliente autenticada.",
    parameters: schema({}),
  },
  get_my_appointments: {
    description: "Consulta somente os agendamentos da cliente autenticada.",
    parameters: schema({}),
  },
  get_my_referrals: {
    description:
      "Consulta indicações e resumo de recompensas da cliente autenticada.",
    parameters: schema({}),
  },
  get_my_notifications: {
    description: "Consulta notificações da cliente autenticada.",
    parameters: schema({
      unread_only: {
        type: "boolean",
        description: "Mostrar somente notificações não lidas",
      },
    }),
  },
  create_appointment: {
    description:
      "Propõe criar agendamento. Primeiro pesquise por nome/telefone e selecione um perfil único visível; para cliente nova, peça nome completo e telefone. Se faltar serviço, data ou horário, solicite somente o próximo dado faltante. Valide serviço e disponibilidade antes de propor; nunca invente campos e aguarde confirmação.",
    parameters: schema({
      client_id: string(
        "UUID do perfil existente; null para atendimento sem cadastro, apenas admin",
        { nullable: true },
      ),
      client_name: string(
        "Nome completo; null se ainda não informado",
        { nullable: true },
      ),
      client_phone: string(
        "Telefone; null se ainda não informado",
        { nullable: true },
      ),
      client_email: string("E-mail opcional; admin", { nullable: true }),
      service_name: string("Nome exato do serviço; null se não informado", { nullable: true }),
      date: string("Data YYYY-MM-DD; null se não informado", { nullable: true }),
      time: string("Horário HH:MM; null se não informado", { nullable: true }),
    }),
  },
  update_appointment: {
    description:
      "Propõe editar um agendamento administrativo: data, horário, serviço, nome, telefone, e-mail e gosto musical. Use null nos campos que não serão alterados. Para clientes, só permite remarcar a própria conta.",
    parameters: schema({
      appointment_id: string("UUID do agendamento"),
      date: string("Nova data YYYY-MM-DD ou null", { nullable: true }),
      time: string("Novo horário HH:MM ou null", { nullable: true }),
      service_name: string(
        "Novo nome exato do serviço ativo ou null; apenas admin",
        { nullable: true },
      ),
      client_name: string("Novo nome ou null; apenas admin", {
        nullable: true,
      }),
      client_phone: string("Novo telefone ou null; apenas admin", {
        nullable: true,
      }),
      client_email: string(
        "Novo e-mail, texto vazio para limpar, ou null para manter; apenas admin",
        { nullable: true },
      ),
      musical_taste: string(
        "Novo gosto musical, texto vazio para limpar, ou null para manter; apenas admin",
        { nullable: true },
      ),
    }),
  },
  cancel_appointment: {
    description:
      "Propõe cancelar agendamento. Mostre cliente, serviço, data e hora; aguarde confirmação.",
    parameters: schema({
      appointment_id: string("UUID do agendamento"),
      reason: string("Motivo opcional"),
    }),
  },
  delete_appointment: {
    description:
      "Propõe excluir definitivamente um agendamento permitido pelo painel. Não use para cancelamento normal.",
    parameters: schema({
      appointment_id: string("UUID do agendamento"),
      expected_status: string("Status atual esperado"),
    }),
  },
  set_appointment_paid: {
    description:
      "Propõe registrar se um atendimento foi pago ou está pendente. Confirme cliente, serviço, data e valor antes.",
    parameters: schema({
      appointment_id: string("UUID do agendamento"),
      is_paid: { type: "boolean", description: "true pago, false pendente" },
    }),
  },
  restore_appointment_as_completed: {
    description:
      "Propõe restaurar um agendamento cancelado passado como concluído.",
    parameters: schema({ appointment_id: string("UUID do agendamento") }),
  },
  swap_appointments: {
    description:
      "Propõe trocar data/horário de dois agendamentos. Mostre ambos e aguarde confirmação.",
    parameters: schema({
      first_appointment_id: string("Primeiro UUID"),
      second_appointment_id: string("Segundo UUID"),
    }),
  },
  create_waitlist_request: {
    description:
      "Propõe adicionar cliente à lista de espera administrativa ou a própria cliente à sua lista.",
    parameters: schema({
      client_id: string("UUID da cliente; apenas admin", { nullable: true }),
      service_id: integer("ID numérico do serviço"),
      selected_date: string("Data YYYY-MM-DD de um dia da semana desejada"),
      preferred_times: {
        type: "array",
        items: string("Horário HH:MM"),
        minItems: 1,
        maxItems: 24,
        description: "Horários em que a cliente pode. Pergunte se ela não disse; nunca invente.",
      },
    }),
  },
  cancel_waitlist_request: {
    description: "Propõe encerrar uma solicitação de espera.",
    parameters: schema({ request_id: string("UUID da solicitação") }),
  },
  create_schedule_block: {
    description:
      "Propõe bloquear intervalo e salvar o motivo. Verifique conflitos e aguarde confirmação.",
    parameters: schema({
      date: string("Data YYYY-MM-DD"),
      start_time: string("Início HH:MM"),
      end_time: string("Fim HH:MM"),
      reason: string("Motivo do bloqueio"),
    }),
  },
  remove_schedule_block: {
    description: "Propõe liberar um bloqueio existente.",
    parameters: schema({ block_id: string("UUID do bloqueio") }),
  },
  set_schedule_time_override: {
    description:
      "Propõe liberar ou remover um horário excepcional para uma data.",
    parameters: schema({
      date: string("Data YYYY-MM-DD"),
      time: string("Horário HH:MM"),
      is_available: {
        type: "boolean",
        description: "true libera o horário; false o remove",
      },
    }),
  },
  create_service: {
    description:
      "Propõe cadastrar um serviço com preço em centavos e duração em minutos.",
    parameters: schema({
      name: string("Nome"),
      description: string("Descrição"),
      duration_minutes: integer("Duração positiva em minutos"),
      price_cents: integer("Preço em centavos"),
      is_active: { type: "boolean", description: "Ativo para agendamento" },
    }),
  },
  update_service: {
    description: "Propõe alterar somente os campos informados de um serviço.",
    parameters: schema({
      service_id: integer("ID do serviço"),
      name: string("Nome opcional", { nullable: true }),
      description: string("Descrição opcional", { nullable: true }),
      duration_minutes: integer("Duração opcional em minutos", {
        nullable: true,
      }),
      price_cents: integer("Preço opcional em centavos", { nullable: true }),
      is_active: {
        type: "boolean",
        description: "Ativo/inativo",
        nullable: true,
      },
    }),
  },
  delete_service: {
    description: "Propõe excluir um serviço conforme as relações existentes.",
    parameters: schema({ service_id: integer("ID do serviço") }),
  },
  update_client_profile: {
    description: "Propõe atualizar dados básicos de uma cliente no painel.",
    parameters: schema({
      client_id: string("UUID do perfil"),
      full_name: string("Nome opcional", { nullable: true }),
      phone: string("Telefone opcional", { nullable: true }),
      email: string("E-mail opcional", { nullable: true }),
    }),
  },
  update_client_anamnesis: {
    description:
      "Propõe atualizar campos da anamnese da cliente, conforme o formulário administrativo. Dados de saúde são sensíveis; use somente quando a administradora solicitar explicitamente.",
    parameters: schema({
      client_id: string("UUID do perfil"),
      birth_date: string(
        "Nascimento YYYY-MM-DD, vazio para limpar, ou null para manter",
        { nullable: true },
      ),
      referral: string("Indicação, vazio para limpar, ou null para manter", {
        nullable: true,
      }),
      diabetes: string("Diabetes, vazio para limpar, ou null para manter", {
        nullable: true,
      }),
      bariatric: string(
        "Cirurgia bariátrica, vazio para limpar, ou null para manter",
        { nullable: true },
      ),
      chemotherapy: string(
        "Quimioterapia, vazio para limpar, ou null para manter",
        { nullable: true },
      ),
      thyroid: string(
        "Alteração da tireoide, vazio para limpar, ou null para manter",
        { nullable: true },
      ),
      nail_biting: string(
        "Hábito de roer unhas, vazio para limpar, ou null para manter",
        { nullable: true },
      ),
      allergies: string("Alergias, vazio para limpar, ou null para manter", {
        nullable: true,
      }),
      continuous_medication: string(
        "Medicação contínua, vazio para limpar, ou null para manter",
        { nullable: true },
      ),
      cleaning_products: string(
        "Produtos de limpeza, vazio para limpar, ou null para manter",
        { nullable: true },
      ),
    }, ["client_id"]),
  },
  update_my_profile: {
    description:
      "Propõe alterar os dados do próprio perfil da cliente autenticada.",
    parameters: schema({
      full_name: string("Nome opcional", { nullable: true }),
      phone: string("Telefone opcional", { nullable: true }),
      email: string("E-mail opcional", { nullable: true }),
    }),
  },
  hide_client_from_admin_list: {
    description:
      "Propõe ocultar uma cliente da lista administrativa sem apagar atendimentos ou histórico financeiro.",
    parameters: schema({ client_id: string("UUID do perfil") }),
  },
  mark_confirmation_sent: {
    description:
      "Propõe marcar confirmação de atendimento como enviada depois de a administradora confirmar o envio manual.",
    parameters: schema({ appointment_id: string("UUID do agendamento") }),
  },
  mark_my_notifications_read: {
    description: "Marca como lida uma notificação própria da cliente.",
    parameters: schema({
      notification_id: string(
        "UUID da notificação; use vazio para marcar todas",
        { nullable: true },
      ),
    }),
  },
  remove_my_profile_photo: {
    description: "Propõe remover a foto do próprio perfil autenticado.",
    parameters: schema({}),
  },
  remove_client_profile_photo: {
    description:
      "Propõe remover a foto do perfil de uma cliente selecionada pela administradora.",
    parameters: schema({ client_id: string("UUID do perfil da cliente") }),
  },
  set_my_profile_photo: {
    description:
      "Propoe substituir a foto do proprio perfil usando uma imagem anexada a esta conversa.",
    parameters: schema({
      attachment_ids: {
        type: "array",
        items: string("ID de anexo desta conversa"),
        minItems: 1,
        maxItems: 1,
      },
    }),
  },
  set_client_profile_photo: {
    description:
      "Propoe substituir a foto da cliente usando uma imagem anexada. Apenas admin.",
    parameters: schema({
      client_id: string("UUID do perfil"),
      attachment_ids: {
        type: "array",
        items: string("ID de anexo desta conversa"),
        minItems: 1,
        maxItems: 1,
      },
    }),
  },
  reset_client_password: {
    description:
      "Propõe redefinir senha somente quando a cliente confirmou que autorizou. Não invente uma senha.",
    parameters: schema({
      client_id: string("UUID do perfil"),
      password: string("Nova senha definida/autorizada pela cliente"),
      client_authorized: {
        type: "boolean",
        description: "Confirmação explícita de que a cliente autorizou",
      },
    }),
  },
};

export const tool = (name: string): ChatTool => ({
  type: "function" as const,
  function: {
    name,
    description: TOOL_DEFINITIONS[name].description,
    parameters: TOOL_DEFINITIONS[name].parameters,
  },
});

export function toolNamesFor(isAdmin: boolean) {
  const names = isAdmin ? ADMIN_TOOLS : CLIENT_TOOLS;
  return WRITES_ENABLED ? names : names.filter((name) => !MUTATING_TOOLS.has(name));
}
