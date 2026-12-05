import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  actualChatNeurons,
  type ChatMessage as ProviderChatMessage,
  type ChatTool,
  createMirianAiProvider,
  estimateChatNeurons,
  estimateEmbeddingNeurons,
  type MirianAiProvider,
} from "../_shared/aiProvider.ts";
import {
  knowledgeQueryForRequest,
  MIRIAN_AI_KNOWLEDGE,
  MIRIAN_AI_KNOWLEDGE_REVISION,
} from "../_shared/knowledge.ts";
import {
  buildWhatsAppMessage as buildSiteWhatsAppMessage,
  normalizeBrazilianWhatsAppNumber,
} from "../_shared/whatsapp.ts";
import {
  decodeConfirmedAttachments,
  type ImageAttachment,
  type ImageAttachmentMetadata,
  MAX_IMAGE_ATTACHMENTS,
  readAttachmentMetadata,
  requestedAttachmentIds,
} from "../_shared/attachments.ts";
import {
  createNailRecord,
  replaceProfilePhoto,
} from "../_shared/photoOperations.ts";
import {
  addKnownPrivateValues,
  createPrivacyContext,
} from "../_shared/privacy.ts";
import { selectToolNames } from "../_shared/toolSelection.ts";
import {
  assertModelContextSize,
  canonicalToolCallKey,
  invokeWithTransientRetry,
  isRetryableProviderError,
  MIRIAN_AI_EXECUTION_LIMITS,
  MirianAiExecutionGuard,
  MirianAiExecutionLimitError,
  parseToolArguments,
} from "../_shared/executionGuard.ts";

const allowedOrigins = new Set([
  "https://agendamentosmiriansilva.com.br",
  "https://www.agendamentosmiriansilva.com.br",
  "http://localhost:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174",
]);
const corsHeaders = {
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};
const MAX_MESSAGES = 12;
const MAX_MESSAGE_LENGTH = 4_000;
const MAX_TOOL_ROUNDS = 3;
const embeddingCache = new Map<string, number[]>();
const knowledgeCache = new Map<
  string,
  { expiresAt: number; items: Array<{ title: string; content: string }> }
>();
const ADMIN_TOOLS = [
  "list_appointments",
  "search_clients",
  "get_client_details",
  "get_client_nail_history",
  "create_nail_record",
  "delete_nail_record",
  "get_finance_summary",
  "get_mirian_ai_usage",
  "get_services",
  "get_available_times",
  "get_schedule",
  "get_waitlist",
  "get_referrals",
  "get_pending_messages",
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
const MUTATING_TOOLS = new Set([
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

type ChatMessage = { role: "user" | "assistant"; content: string };
type ToolArgs = Record<string, unknown>;
type ToolResult = {
  result: unknown;
  links?: Array<{ label: string; url: string }>;
};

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

const TOOL_DEFINITIONS: Record<
  string,
  { description: string; parameters: Record<string, unknown> }
> = {
  list_appointments: {
    description:
      "Consulta agendamentos administrativos por intervalo, cliente, serviço ou status. Use datas ISO.",
    parameters: schema({
      date_from: string("Data inicial YYYY-MM-DD"),
      date_to: string("Data final YYYY-MM-DD"),
      client_query: string("Nome ou telefone opcional"),
      status: string("Status opcional"),
      service_name: string("Serviço opcional"),
    }, ["date_from", "date_to", "client_query", "status", "service_name"]),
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
      "Consulta cadastro e histórico de uma cliente encontrada. Anamnese só quando expressamente solicitada.",
    parameters: schema({
      client_id: string("UUID do perfil da cliente"),
      include_anamnesis: {
        type: "boolean",
        description: "Se a administradora pediu os dados da anamnese",
      },
    }),
  },
  get_client_nail_history: {
    description:
      "Consulta registros e fotos de histórico das unhas de uma cliente.",
    parameters: schema({ client_id: string("UUID do perfil da cliente") }),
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
      "Calcula valores reais de atendimentos concluídos e agendados no período informado.",
    parameters: schema({
      date_from: string("Data inicial YYYY-MM-DD"),
      date_to: string("Data final YYYY-MM-DD"),
      group_by: {
        type: "string",
        enum: ["service", "client", "none"],
        description: "Agrupamento",
      },
    }),
  },
  get_mirian_ai_usage: {
    description:
      "Consulta o consumo agregado de Neurons e os limites gratuitos da Mirian AI no dia atual. Apenas administradora.",
    parameters: schema({}),
  },
  get_services: {
    description:
      "Consulta serviços e preços ativos; a administradora também vê inativos.",
    parameters: schema({
      include_inactive: {
        type: "boolean",
        description: "Incluir serviços inativos; apenas administradora",
      },
    }),
  },
  get_available_times: {
    description:
      "Consulta horários públicos livres para um serviço e data. A resposta é validada no banco.",
    parameters: schema({
      date: string("Data YYYY-MM-DD"),
      service_name: string("Nome exato do serviço"),
    }),
  },
  get_schedule: {
    description:
      "Consulta bloqueios, horários excepcionais e fechamentos administrativos no período.",
    parameters: schema({
      date_from: string("Data inicial YYYY-MM-DD"),
      date_to: string("Data final YYYY-MM-DD"),
    }),
  },
  get_waitlist: {
    description:
      "Consulta lista de espera administrativa ou solicitações próprias da cliente autenticada.",
    parameters: schema({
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
      "Lista confirmações e lembretes de WhatsApp pendentes que o painel prepara para envio manual.",
    parameters: schema({
      date: string("Data YYYY-MM-DD; opcional para filtrar", {
        nullable: true,
      }),
    }, []),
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
      "Propõe criar agendamento. Admin pode usar um perfil encontrado ou informar nome e telefone para atendimento sem cadastro, como no painel. Antes, valide o serviço e a disponibilidade; aguarde confirmação.",
    parameters: schema({
      client_id: string(
        "UUID do perfil existente; null para atendimento sem cadastro, apenas admin",
        { nullable: true },
      ),
      client_name: string(
        "Nome completo; obrigatório para admin quando não houver perfil",
      ),
      client_phone: string(
        "Telefone; obrigatório para admin quando não houver perfil",
      ),
      client_email: string("E-mail opcional; admin"),
      service_name: string("Nome exato do serviço"),
      date: string("Data YYYY-MM-DD"),
      time: string("Horário HH:MM"),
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
      selected_date: string("Data YYYY-MM-DD"),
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

const tool = (name: string): ChatTool => ({
  type: "function" as const,
  function: {
    name,
    description: TOOL_DEFINITIONS[name].description,
    parameters: TOOL_DEFINITIONS[name].parameters,
  },
});

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T12:00:00Z`));
}

function isTime(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function safeObject(value: unknown): ToolArgs {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Parâmetros da ferramenta inválidos.");
  }
  return value as ToolArgs;
}

function toolPayloadForModel(value: unknown) {
  const serialized = JSON.stringify(value) ?? "null";
  if (serialized.length <= 18_000) return serialized;
  return JSON.stringify({
    truncated: true,
    note:
      "A resposta excede o limite de contexto. Informe um intervalo ou filtro mais específico.",
    excerpt: serialized.slice(0, 17_000),
  });
}

function textArg(args: ToolArgs, key: string, max = 180, required = true) {
  const value = args[key];
  if (typeof value !== "string") {
    if (!required && value === null) return "";
    if (required) throw new Error(`Informe ${key}.`);
    return "";
  }
  const cleaned = value.trim();
  if (required && !cleaned) throw new Error(`Informe ${key}.`);
  if (cleaned.length > max) throw new Error(`O campo ${key} é muito longo.`);
  return cleaned;
}

function intArg(args: ToolArgs, key: string, min = 0, max = 2_000_000) {
  const value = args[key];
  if (!Number.isInteger(value) || Number(value) < min || Number(value) > max) {
    throw new Error(`Valor inválido para ${key}.`);
  }
  return Number(value);
}

async function writeAudit(
  client: SupabaseClient,
  requestId: string,
  actorId: string,
  eventType: "chat" | "tool" | "action",
  toolName: string | null,
  outcome: "proposed" | "succeeded" | "failed" | "denied",
  entityId?: string | null,
) {
  await client.from("mirian_ai_operation_logs").insert({
    request_id: requestId,
    actor_user_id: actorId,
    event_type: eventType,
    tool_name: toolName,
    outcome,
    entity_id: entityId ?? null,
  });
}

function hashText(value: string) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)).then((
    digest,
  ) =>
    [...new Uint8Array(digest)].map((byte) =>
      byte.toString(16).padStart(2, "0")
    ).join("")
  );
}

async function reserveExecutionBudget(
  client: SupabaseClient,
  guard: MirianAiExecutionGuard,
  kind: "llm" | "embedding" | "tool" | "rag",
  neurons: number,
  retry = false,
) {
  if (kind === "llm" || kind === "embedding") {
    const { data: circuit, error: circuitError } = await client.rpc(
      "mirian_ai_provider_circuit_gate",
    );
    if (circuitError || !circuit?.allowed) {
      throw new MirianAiExecutionLimitError(
        "provider-circuit-open",
        "O circuito de proteção do provedor está aberto ou indisponível. Nenhuma chamada foi feita.",
      );
    }
  }
  if (kind === "llm") guard.reserveChatCall(neurons, retry);
  else if (kind === "embedding") guard.reserveEmbeddingCall(neurons, retry);
  else if (kind === "rag") guard.reserveRagQuery();
  guard.assertActive();
  const { data, error } = await client.rpc("reserve_mirian_ai_execution", {
    p_command_id: guard.commandId,
    p_reserve_neurons: neurons,
    p_call_kind: kind,
    p_is_retry: retry,
  });
  if (error) {
    throw new MirianAiExecutionLimitError(
      "execution-ledger-unavailable",
      "Não foi possível confirmar o ledger de orçamento e execução. Bloqueei novas chamadas por segurança.",
    );
  }
  if (!data?.allowed) {
    const messages: Record<string, string> = {
      daily_neuron_budget_exhausted:
        "O limite preventivo diário de 7.000 Neurons foi atingido. Nenhuma chamada foi enviada ao provedor.",
      daily_reset_window:
        "Aguarde a renovação UTC da franquia antes de iniciar outra chamada. Nenhuma requisição foi enviada ao provedor.",
      command_neuron_budget_exhausted:
        "Este comando atingiu o limite preventivo de 250 Neurons. Separe o pedido em comandos menores; nenhuma nova chamada foi feita.",
      llm_call_limit:
        "Este comando atingiu o limite de cinco chamadas ao modelo. Parei sem chamar novamente a IA.",
      tool_execution_limit:
        "Este comando atingiu o limite de dez execuções de ferramentas. Parei sem executar outra operação.",
      rag_query_limit: "Este comando atingiu o limite de duas consultas RAG.",
      embedding_call_limit:
        "Este comando atingiu o limite seguro de indexações e embeddings.",
      retry_limit:
        "A tentativa transitória já foi repetida uma vez. Parei sem nova chamada.",
      command_missing_or_expired:
        "O comando expirou ou foi cancelado. Nenhuma nova chamada foi feita.",
    };
    const reason = String(data?.reason ?? "execution-budget-denied");
    throw new MirianAiExecutionLimitError(
      reason,
      messages[reason] ??
        "O limite de execução foi atingido. Parei sem novas chamadas.",
    );
  }
  return data.reservation_id ? String(data.reservation_id) : null;
}

async function settleNeuronBudget(
  client: SupabaseClient,
  reservationId: string | null,
  actualNeurons: number,
) {
  if (!reservationId) return;
  const { error } = await client.rpc("settle_mirian_ai_execution", {
    p_reservation_id: reservationId,
    p_actual_neurons: actualNeurons,
  });
  if (error) {
    console.error("Mirian AI: falha ao liquidar reserva da franquia gratuita.");
  }
}

function isFreeQuotaError(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const item = error as {
    status?: unknown;
    message?: unknown;
    cloudflareErrorCode?: unknown;
    cloudflareFailureKind?: unknown;
  };
  if (
    item.cloudflareErrorCode === 3040 &&
    item.cloudflareFailureKind === "capacity"
  ) return false;
  return item.cloudflareErrorCode === 3036 || item.status === 429 ||
    /quota|neurons|free allocation|rate limit|limite gratuito/i.test(
      String(item.message ?? ""),
    );
}

function freeQuotaError(error?: unknown) {
  const code = error && typeof error === "object"
    ? (error as { cloudflareErrorCode?: unknown }).cloudflareErrorCode
    : null;
  return new Error(
    code === 3036
      ? "A franquia gratuita diária da Mirian AI foi atingida. Nenhum provedor pago será utilizado."
      : "O limite gratuito da Mirian AI está temporariamente indisponível. Nenhum provedor pago será utilizado; aguarde a liberação da franquia.",
  );
}

function temporaryProviderError(error: unknown) {
  if (!error || typeof error !== "object") return null;
  const item = error as {
    cloudflareFailureKind?: unknown;
    cloudflareErrorCode?: unknown;
  };
  switch (item.cloudflareFailureKind) {
    case "capacity":
      return "A Cloudflare Workers AI está temporariamente sem capacidade. A Mirian AI tentou no máximo uma repetição controlada, dentro do orçamento, sem usar provedor pago.";
    case "rate_limit":
      return "A Cloudflare Workers AI aplicou um limite temporário. Nenhum provedor pago será utilizado; aguarde antes de tentar novamente.";
    case "upstream":
    case "communication":
      return "Houve uma falha temporária de comunicação com a Cloudflare Workers AI. Nenhum provedor pago será utilizado.";
    case "daily_quota":
      return freeQuotaError(error).message;
    default:
      return null;
  }
}

async function recordProviderFailure(client: SupabaseClient, error: unknown) {
  const status = error && typeof error === "object"
    ? Number((error as { status?: unknown }).status)
    : 0;
  const failureClass = isFreeQuotaError(error)
    ? "quota"
    : status === 401 || status === 403
    ? "authentication"
    : isRetryableProviderError(error)
    ? "transient"
    : "permanent";
  // A failure to persist circuit state cannot authorize a retry; the active invocation still fails closed.
  try {
    const { error: ledgerError } = await client.rpc(
      "record_mirian_ai_provider_failure",
      {
        p_failure_class: failureClass,
      },
    );
    if (ledgerError) {
      const safe = ledgerError && typeof ledgerError === "object"
        ? ledgerError as { status?: unknown; code?: unknown }
        : {};
      const status = typeof safe.status === "number" ? safe.status : null;
      const code = typeof safe.code === "string" &&
          /^[A-Z0-9_]{1,24}$/i.test(safe.code)
        ? safe.code
        : null;
      console.error("MIRIAN_AI_PROVIDER_FAILURE_RECORD " + JSON.stringify({
        persisted: false,
        httpStatus: status,
        databaseCode: code,
      }));
      return false;
    }
    return true;
  } catch (failure) {
    const safe = failure && typeof failure === "object"
      ? failure as { status?: unknown; code?: unknown }
      : {};
    const status = typeof safe.status === "number" ? safe.status : null;
    const code = typeof safe.code === "string" &&
        /^[A-Z0-9_]{1,24}$/i.test(safe.code)
      ? safe.code
      : null;
    console.error("MIRIAN_AI_PROVIDER_FAILURE_RECORD " + JSON.stringify({
      persisted: false,
      httpStatus: status,
      databaseCode: code,
    }));
    return false;
  }
}

async function callEmbedding(
  client: SupabaseClient,
  provider: MirianAiProvider,
  input: string,
  guard: MirianAiExecutionGuard,
) {
  if (input.length > MIRIAN_AI_EXECUTION_LIMITS.maxContextCharacters) {
    throw new MirianAiExecutionLimitError(
      "embedding-input-too-large",
      "O conteúdo para embedding excedeu o limite seguro de tamanho.",
    );
  }
  const estimate = estimateEmbeddingNeurons(
    new TextEncoder().encode(input).length,
  );
  let reservation: string | null = null;
  try {
    return await invokeWithTransientRetry({
      guard,
      reserve: async (retry) => {
        reservation = await reserveExecutionBudget(
          client,
          guard,
          "embedding",
          estimate,
          retry,
        );
      },
      invoke: async (signal) => {
        try {
          const response = await provider.client.embeddings.create({
            model: provider.embeddingModel,
            input,
          }, { signal });
          await settleNeuronBudget(client, reservation, estimate);
          return response;
        } catch (error) {
          // The provider may have processed the request before transport failed.
          // Keep its full reservation; an uncertain charge is never refunded.
          throw error;
        }
      },
      onFailure: (error) => recordProviderFailure(client, error),
    });
  } catch (error) {
    if (isFreeQuotaError(error)) throw freeQuotaError(error);
    throw error;
  }
}

async function syncKnowledgeIndex(
  client: SupabaseClient,
  provider: MirianAiProvider,
  isAdmin: boolean,
  guard: MirianAiExecutionGuard,
) {
  if (!isAdmin) return;
  const sourceKey = "mirian-ai-core";
  const { data: existing, error: readError } = await client
    .from("mirian_ai_knowledge_chunks")
    .select("chunk_index,content_hash,embedding_model")
    .eq("source_key", sourceKey);
  if (readError) throw readError;

  const model = provider.embeddingModel;
  const rows: Array<Record<string, unknown>> = [];
  for (let index = 0; index < MIRIAN_AI_KNOWLEDGE.length; index += 1) {
    const item = MIRIAN_AI_KNOWLEDGE[index];
    const contentHash = await hashText(
      `${MIRIAN_AI_KNOWLEDGE_REVISION}\n${item.audience}\n${item.title}\n${item.content}`,
    );
    const found = (existing ?? []).find((row) => row.chunk_index === index);
    if (
      found?.content_hash === contentHash && found.embedding_model === model
    ) continue;
    const embedded = await callEmbedding(client, provider, item.content, guard);
    const values = embedded.data[0]?.embedding;
    if (!values || values.length !== provider.embeddingDimensions) {
      throw new Error(
        "O modelo BGE-M3 retornou dimensões inesperadas; a indexação foi interrompida.",
      );
    }
    rows.push({
      source_key: sourceKey,
      chunk_index: index,
      audience: item.audience,
      title: item.title,
      content: item.content,
      content_hash: contentHash,
      embedding_model: model,
      embedding: JSON.stringify(values),
      updated_at: new Date().toISOString(),
    });
  }
  if (rows.length) {
    const { error } = await client.from("mirian_ai_knowledge_chunks").upsert(
      rows,
      { onConflict: "source_key,chunk_index" },
    );
    if (error) throw error;
  }
  if ((existing ?? []).length > MIRIAN_AI_KNOWLEDGE.length) {
    const { error } = await client.from("mirian_ai_knowledge_chunks").delete()
      .eq("source_key", sourceKey)
      .gte("chunk_index", MIRIAN_AI_KNOWLEDGE.length);
    if (error) throw error;
  }
}

async function retrieveKnowledge(
  client: SupabaseClient,
  provider: MirianAiProvider,
  query: string,
  isAdmin: boolean,
  guard: MirianAiExecutionGuard,
) {
  const cacheKey = `${provider.name}:${MIRIAN_AI_KNOWLEDGE_REVISION}:${
    isAdmin ? "admin" : "client"
  }:${query}`;
  const cached = knowledgeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.items;
  const embeddingKey =
    `${provider.name}:${MIRIAN_AI_KNOWLEDGE_REVISION}:${query}`;
  let vector = embeddingCache.get(embeddingKey);
  if (!vector) {
    const embedded = await callEmbedding(client, provider, query, guard);
    vector = embedded.data[0]?.embedding;
    if (!vector || vector.length !== provider.embeddingDimensions) {
      throw new Error("O modelo BGE-M3 retornou dimensões inesperadas.");
    }
    if (embeddingCache.size >= 32) embeddingCache.clear();
    embeddingCache.set(embeddingKey, vector);
  }
  await reserveExecutionBudget(client, guard, "rag", 0);
  const { data, error } = await client.rpc("search_mirian_ai_knowledge", {
    p_query_embedding: JSON.stringify(vector),
    p_match_count: 5,
  });
  if (error) throw error;
  const items = (data ?? []).map((
    row: { title: string; content: string; similarity: number },
  ) => ({
    title: row.title,
    content: row.content,
    similarity: row.similarity,
  }));
  if (knowledgeCache.size >= 32) knowledgeCache.clear();
  knowledgeCache.set(cacheKey, { expiresAt: Date.now() + 5 * 60_000, items });
  return items;
}

type MessageAppointment = {
  status: string;
  appointment_date: string;
  start_time: string;
  confirmation_sent_at: string | null;
  client_name?: string | null;
  service_name?: string | null;
};

function dueMessageTypes(appointment: MessageAppointment, now = new Date()) {
  if (!["pending", "confirmed"].includes(appointment.status)) {
    return [] as string[];
  }
  const at = new Date(
    `${appointment.appointment_date}T${
      String(appointment.start_time).slice(0, 8)
    }-03:00`,
  );
  if (Number.isNaN(at.getTime())) return [] as string[];
  const deltaMinutes = (at.getTime() - now.getTime()) / 60_000;
  // Mirror the current admin panel: one manual confirmation between 2 and 40 hours before.
  if (
    !appointment.confirmation_sent_at && deltaMinutes > 120 &&
    deltaMinutes <= 2_400
  ) return ["attendance-confirmation"];
  return [];
}

function buildWhatsAppMessage(
  appointment: MessageAppointment,
  messageType: string,
) {
  if (
    messageType !== "attendance-confirmation" &&
    messageType !== "two-hour-reminder"
  ) throw new Error("Tipo de mensagem inválido.");
  return buildSiteWhatsAppMessage({
    client_name: String(appointment.client_name ?? ""),
    service_name: String(appointment.service_name ?? ""),
    appointment_date: String(appointment.appointment_date ?? ""),
    start_time: String(appointment.start_time ?? ""),
  }, messageType);
}

function toolNamesFor(isAdmin: boolean) {
  return isAdmin ? ADMIN_TOOLS : CLIENT_TOOLS;
}

function dateRange(args: ToolArgs) {
  const from = textArg(args, "date_from", 10);
  const to = textArg(args, "date_to", 10);
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) {
    throw new Error("Informe um intervalo de datas válido.");
  }
  if (
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
        86_400_000 > 366
  ) throw new Error("O intervalo máximo é de 12 meses.");
  return { from, to };
}

async function getServices(
  client: SupabaseClient,
  isAdmin: boolean,
  args: ToolArgs,
) {
  const includeInactive = isAdmin && args.include_inactive === true;
  let query = client.from("services").select(
    "id,name,description,duration_minutes,price_cents,is_active,display_order",
  ).order("display_order").order("name");
  if (!includeInactive) query = query.eq("is_active", true);
  const { data, error } = await query.limit(100);
  if (error) throw error;
  return data ?? [];
}

async function getAvailableTimes(client: SupabaseClient, args: ToolArgs) {
  const date = textArg(args, "date", 10);
  const serviceName = textArg(args, "service_name", 160);
  if (!isIsoDate(date)) {
    throw new Error("Informe a data no formato AAAA-MM-DD.");
  }
  const { data: service, error: serviceError } = await client.from("services")
    .select("name,duration_minutes,is_active")
    .eq("name", serviceName)
    .eq("is_active", true)
    .maybeSingle();
  if (serviceError || !service) {
    throw new Error(
      "Serviço ativo não encontrado. Consulte os serviços disponíveis.",
    );
  }
  const { data, error } = await client.rpc("list_client_available_starts", {
    p_date: date,
    p_service_name: service.name,
    p_service_duration: service.duration_minutes,
    p_excluded_appointment_id: null,
  });
  if (error) throw error;
  return {
    date,
    service: service.name,
    available_times: (data ?? []).map((row: { start_time: string }) =>
      String(row.start_time).slice(0, 5)
    ),
  };
}

async function runReadTool(
  name: string,
  args: ToolArgs,
  client: SupabaseClient,
  isAdmin: boolean,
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

  if (name === "list_appointments") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const { from, to } = dateRange(args);
    let query = client.from("appointments")
      .select(
        "id,client_id,client_name,client_phone,client_email,service_name,appointment_date,start_time,duration_minutes,price_cents,status,is_paid,confirmation_sent_at,reminder_2h_sent_at,client_hidden",
      )
      .gte("appointment_date", from).lte("appointment_date", to)
      .order("appointment_date").order("start_time").limit(500);
    const clientQuery = textArg(args, "client_query", 100, false);
    const status = textArg(args, "status", 32, false);
    const service = textArg(args, "service_name", 120, false);
    if (clientQuery) {
      query = query.or(
        `client_name.ilike.%${
          clientQuery.replace(/[,()%]/g, " ")
        }%,client_phone.ilike.%${clientQuery.replace(/[,()%]/g, " ")}%`,
      );
    }
    if (status) query = query.eq("status", status);
    if (service) query = query.ilike("service_name", `%${service}%`);
    const { data, error } = await query;
    if (error) throw error;
    return { result: data ?? [] };
  }

  if (name === "search_clients") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const queryText = textArg(args, "query", 120);
    if (queryText.length < 2) {
      throw new Error("Informe pelo menos dois caracteres para pesquisar.");
    }
    const sanitized = queryText.replace(/[%_]/g, " ");
    const { data, error } = await client.from("client_profiles")
      .select(
        "id,full_name,phone,email,created_at,profile_photo_path,admin_hidden_at",
      )
      .or(
        `full_name.ilike.%${sanitized}%,phone.ilike.%${sanitized}%,phone_digits.ilike.%${
          sanitized.replace(/\D/g, "")
        }%`,
      )
      .is("admin_hidden_at", null).order("full_name").limit(20);
    if (error) throw error;
    return { result: data ?? [] };
  }

  if (name === "get_client_details") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const clientId = textArg(args, "client_id", 36);
    const { data: profile, error: profileError } = await client.from(
      "client_profiles",
    )
      .select(
        "id,full_name,phone,email,created_at,updated_at,profile_photo_path,admin_hidden_at,whatsapp_opt_in,whatsapp_opt_out_at",
      )
      .eq("id", clientId).maybeSingle();
    if (profileError || !profile) throw new Error("Cliente não encontrada.");
    const { data: appointments, error: apptError } = await client.from(
      "appointments",
    )
      .select(
        "id,service_name,appointment_date,start_time,duration_minutes,price_cents,status,is_paid,client_hidden",
      )
      .eq("client_id", clientId).order("appointment_date", { ascending: false })
      .order("start_time", { ascending: false }).limit(100);
    if (apptError) throw apptError;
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
      .limit(50);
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

  if (name === "get_schedule") {
    if (!isAdmin) throw new Error("Acesso restrito à administradora.");
    const { from, to } = dateRange(args);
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
        "id,start_date,end_date,reason,closure_type",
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
    return {
      result: {
        blocks: blocks.data ?? [],
        overrides: overrides.data ?? [],
        closures: closures.data ?? [],
        holidays: holidays.data ?? [],
      },
    };
  }

  if (name === "get_waitlist") {
    if (isAdmin) {
      const { data, error } = await client.rpc("admin_list_waitlist_requests", {
        p_include_history: args.include_history === true,
      });
      if (error) throw error;
      return { result: data ?? [] };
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
    }).format(new Date(now.getTime() + 40 * 60 * 60 * 1000));
    const query = client.from("appointments")
      .select(
        "id,client_name,client_phone,service_name,appointment_date,start_time,status,confirmation_sent_at,reminder_2h_sent_at",
      )
      .gte("appointment_date", date || today).lte(
        "appointment_date",
        date || lastDueDate,
      )
      .in("status", ["pending", "confirmed"]).order("appointment_date").order(
        "start_time",
      ).limit(200);
    const { data, error } = await query;
    if (error) throw error;
    const due = (data ?? []).flatMap((appointment) =>
      (!date || appointment.appointment_date === date)
        ? dueMessageTypes(appointment, now).map((type) => ({
          appointment,
          message_type: type,
        }))
        : []
    );
    return { result: due };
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

async function runMutationTool(
  name: string,
  args: ToolArgs,
  client: SupabaseClient,
  isAdmin: boolean,
  userId: string,
  attachments: ImageAttachment[] = [],
): Promise<ToolResult> {
  if (name === "create_appointment") {
    const serviceName = textArg(args, "service_name", 160);
    const date = textArg(args, "date", 10);
    const time = textArg(args, "time", 5);
    if (!isIsoDate(date) || !isTime(time)) {
      throw new Error("Data ou horário inválido.");
    }
    const { data: service, error: serviceError } = await client.from("services")
      .select("id,name,duration_minutes,price_cents,is_active")
      .eq("name", serviceName).eq("is_active", true).maybeSingle();
    if (serviceError || !service) {
      throw new Error("Serviço ativo não encontrado.");
    }
    if (!isAdmin) {
      const available = await getAvailableTimes(client, {
        date,
        service_name: service.name,
      });
      if (
        !available.available_times.includes(time)
      ) {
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

  if (name === "update_appointment") {
    const id = textArg(args, "appointment_id", 36);
    const requestedDate = textArg(args, "date", 10, false);
    const requestedTime = textArg(args, "time", 5, false);
    const requestedService = textArg(args, "service_name", 160, false);
    if (!isAdmin) {
      if (requestedService || !requestedDate || !requestedTime) {
        throw new Error(
          "Na sua conta, informe a nova data e o novo horário. A troca de serviço deve ser feita pela administração.",
        );
      }
      if (!isIsoDate(requestedDate) || !isTime(requestedTime)) {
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
    if (readError || !current) throw new Error("Agendamento não encontrado.");
    if (!["pending", "confirmed"].includes(current.status)) {
      throw new Error("Somente agendamentos ativos podem ser remarcados.");
    }
    const date = requestedDate || current.appointment_date;
    const time = requestedTime || String(current.start_time).slice(0, 5);
    if (!isIsoDate(date) || !isTime(time)) {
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
    await validateAdminSlot(client, date, time, serviceName, duration, id);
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
    if (error) throw error;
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
    if (isAdmin) {
      const clientId = textArg(args, "client_id", 36);
      const { data, error } = await client.rpc(
        "admin_create_waitlist_request",
        {
          p_client_id: clientId,
          p_service_id: serviceId,
          p_selected_date: date,
        },
      );
      if (error) throw error;
      return { result: { created: true, request: data } };
    }
    const { data, error } = await client.rpc("create_my_waitlist_request", {
      p_service_id: serviceId,
      p_selected_date: date,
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

async function proposalSummary(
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
    return `Adicionar ${clientName} à lista de espera para ${service.name}, data de interesse ${
      String(args.selected_date)
    }`;
  }
  if (name === "cancel_waitlist_request" && isAdmin) {
    const { data: request, error } = await client.from("waiting_list_requests")
      .select("id,client_id,service_name_snapshot,selected_date,status")
      .eq("id", String(args.request_id)).maybeSingle();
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
  return actionSummary(name, args);
}

function systemPrompt(
  isAdmin: boolean,
  knowledge: Array<{ title: string; content: string }>,
  attachments: ImageAttachmentMetadata[] = [],
) {
  const date = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
  const base = isAdmin
    ? "Você é Mirian AI, assistente operacional do painel Mirian Silva Nail Design. Use somente ferramentas para dados atuais. Não invente resultados, não use SQL e não diga que executou uma operação antes de receber a confirmação do backend. Antes de criar ou remarcar, consulte agenda, serviço e disponibilidade. A ferramenta de alteração criará uma proposta e o sistema aguardará a confirmação da administradora. Dados pessoais são enviados como marcadores opacos; preserve cada marcador exatamente e use-o como argumento quando for necessário identificar um registro."
    : "Você é Mirian AI no site Mirian Silva Nail Design. Responda apenas sobre a própria conta da pessoa autenticada. Nunca solicite nem aceite ID de outra cliente. Não invente disponibilidade nem diga que uma operação terminou sem resposta real do backend. Alterações aguardam uma confirmação explícita no sistema. Dados pessoais são enviados como marcadores opacos; preserve cada marcador exatamente e use-o como argumento quando for necessário identificar um registro.";
  const attachmentContext = attachments.length
    ? `\nImagens anexadas ao comando atual (IDs opacos):\n${
      attachments.map((item) => `- ${item.id}`).join("\n")
    }\nOs nomes de arquivo foram removidos antes do envio ao modelo. As imagens nao foram analisadas visualmente. Use-as somente quando a pessoa pedir para salvar foto de perfil ou criar registro do historico; escolha os IDs nas ferramentas.`
    : "";
  return `${base}\nHoje e ${date}, no fuso America/Sao_Paulo. Responda em portugues brasileiro.\nPara WhatsApp, apenas prepare o texto e o link; abrir a conversa nao significa envio.${attachmentContext}\nConhecimento recuperado:\n${
    knowledge.map((item) => `- ${item.title}: ${item.content}`).join("\n")
  }`;
}

async function checkRateLimit(client: SupabaseClient, userId: string) {
  const since = new Date(Date.now() - 60_000).toISOString();
  const { count, error } = await client.from("mirian_ai_operation_logs").select(
    "id",
    { count: "exact", head: true },
  )
    .eq("actor_user_id", userId).eq("event_type", "chat").gte(
      "created_at",
      since,
    );
  if (error) throw error;
  if ((count ?? 0) >= 12) {
    throw new Error(
      "Você atingiu o limite temporário de comandos. Aguarde um minuto e tente novamente.",
    );
  }
}

function actionCompletionMessage(name: string, rawResult: unknown) {
  const result = rawResult && typeof rawResult === "object"
    ? rawResult as Record<string, unknown>
    : {};
  const rowValue = result.appointment ?? result.service ?? result.block ??
    result.override ?? result.request ?? result.profile;
  const row = rowValue && typeof rowValue === "object"
    ? rowValue as Record<string, unknown>
    : {};
  const date = row.appointment_date ?? row.block_date ?? row.override_date ??
    row.selected_date;
  const time = String(row.start_time ?? "").slice(0, 5);
  const when = date ? ` em ${date}${time ? ` às ${time}` : ""}` : "";
  const service = row.service_name
    ? ` (${row.service_name})`
    : row.name
    ? ` (${row.name})`
    : "";
  const messages: Record<string, string> = {
    create_appointment: `Agendamento criado${service}${when}.`,
    update_appointment: `Agendamento atualizado${service}${when}.`,
    cancel_appointment: "Agendamento cancelado.",
    delete_appointment: "Agendamento excluído.",
    set_appointment_paid: result.is_paid
      ? "Pagamento marcado como recebido."
      : "Pagamento marcado como pendente.",
    restore_appointment_as_completed: "Agendamento restaurado como concluído.",
    swap_appointments: "Horários trocados com sucesso.",
    create_waitlist_request:
      `Solicitação adicionada à lista de espera${service}${when}.`,
    cancel_waitlist_request: "Solicitação encerrada na lista de espera.",
    create_schedule_block: `Horário bloqueado${when}${
      row.reason ? `: ${row.reason}` : ""
    }.`,
    remove_schedule_block: `Bloqueio liberado${when}.`,
    set_schedule_time_override: `Exceção de horário salva${when}.`,
    create_service: `Serviço cadastrado: ${row.name ?? "concluído"}.`,
    update_service: `Serviço atualizado: ${row.name ?? "concluído"}.`,
    delete_service: `Serviço removido: ${row.name ?? "concluído"}.`,
    update_client_profile: `Cadastro atualizado${
      row.full_name ? `: ${row.full_name}` : ""
    }.`,
    update_client_anamnesis: "Anamnese da cliente atualizada.",
    update_my_profile: "Seu perfil foi atualizado.",
    hide_client_from_admin_list:
      "Cliente ocultada da lista administrativa; histórico preservado.",
    mark_confirmation_sent:
      "Confirmação marcada como enviada após a confirmação manual.",
    mark_my_notifications_read: "Notificação marcada como lida.",
    remove_client_profile_photo: "Foto de perfil removida.",
    remove_my_profile_photo: "Sua foto de perfil foi removida.",
    delete_nail_record: "Registro do histórico de unhas excluído.",
    create_nail_record: `Registro do historico das unhas criado com ${
      result.photos_added ?? 0
    } foto(s).`,
    set_client_profile_photo: `Foto de perfil de ${
      result.profile_name ?? "cliente"
    } substituida.`,
    set_my_profile_photo: "Sua foto de perfil foi atualizada.",
    reset_client_password: "Senha redefinida conforme autorização registrada.",
  };
  const base = messages[name] ?? "A operação foi concluída com sucesso.";
  return result.warning ? `${base} ${String(result.warning)}` : base;
}

async function handleChat(
  client: SupabaseClient,
  provider: MirianAiProvider,
  userId: string,
  isAdmin: boolean,
  body: Record<string, unknown>,
  requestId: string,
  guard: MirianAiExecutionGuard,
  userEmail?: string | null,
) {
  await checkRateLimit(client, userId);
  const privacy = createPrivacyContext();
  await addKnownPrivateValues(privacy, client, isAdmin, userEmail);
  const incoming = body.messages;
  const attachments = readAttachmentMetadata(body.attachments);
  if (
    !Array.isArray(incoming) || incoming.length < 1 ||
    incoming.length > MAX_MESSAGES
  ) throw new Error("Histórico de conversa inválido.");
  const messages: ChatMessage[] = incoming.map((item) => {
    const candidate = safeObject(item);
    const role = candidate.role;
    if (
      (role !== "user" && role !== "assistant") ||
      typeof candidate.content !== "string"
    ) throw new Error("Mensagem de conversa inválida.");
    const content = candidate.content.trim();
    if (!content || content.length > MAX_MESSAGE_LENGTH) {
      throw new Error("Uma mensagem está vazia ou excede o limite permitido.");
    }
    return { role, content: privacy.maskText(content) };
  });
  const lastUser = [...messages].reverse().find((item) => item.role === "user");
  if (!lastUser) throw new Error("Envie um comando para começar.");

  let knowledge: Array<{ title: string; content: string }> = [];
  const retrievalQuery = knowledgeQueryForRequest(lastUser.content);
  if (retrievalQuery) {
    try {
      await syncKnowledgeIndex(client, provider, isAdmin, guard);
      knowledge = await retrieveKnowledge(
        client,
        provider,
        retrievalQuery,
        isAdmin,
        guard,
      );
    } catch (error) {
      if (error instanceof MirianAiExecutionLimitError) throw error;
      if (isFreeQuotaError(error)) throw freeQuotaError();
      console.error(
        "Mirian AI RAG indisponível:",
        error instanceof Error ? error.message : "erro",
      );
    }
  }
  const allowedNames = toolNamesFor(isAdmin);
  const selectedNames = selectToolNames(lastUser.content, allowedNames);
  const tools = selectedNames.map(tool);
  const modelMessages: ProviderChatMessage[] = [
    { role: "system", content: systemPrompt(isAdmin, knowledge, attachments) },
    ...messages,
  ];
  const proposals: Array<
    {
      id: string;
      tool_name: string;
      summary: string;
      expires_at: string;
      attachment_ids?: string[];
    }
  > = [];
  const links: Array<{ label: string; url: string }> = [];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    guard.assertActive();
    const serializedRequest = JSON.stringify({
      messages: modelMessages,
      tools,
    });
    assertModelContextSize(serializedRequest.length);
    const reservationEstimate = estimateChatNeurons(
      new TextEncoder().encode(serializedRequest).length,
      MIRIAN_AI_EXECUTION_LIMITS.maxOutputTokens,
    );
    let completion: Awaited<
      ReturnType<MirianAiProvider["client"]["chat"]["completions"]["create"]>
    >;
    let reservation: string | null = null;
    try {
      completion = await invokeWithTransientRetry({
        guard,
        reserve: async (retry) => {
          reservation = await reserveExecutionBudget(
            client,
            guard,
            "llm",
            reservationEstimate,
            retry,
          );
        },
        invoke: async (signal) => {
          try {
            const response = await provider.client.chat.completions.create({
              model: provider.model,
              messages: modelMessages,
              tools,
              tool_choice: "auto",
              store: false,
              max_tokens: MIRIAN_AI_EXECUTION_LIMITS.maxOutputTokens,
            }, { signal });
            const usage = response.usage;
            await settleNeuronBudget(
              client,
              reservation,
              usage
                ? actualChatNeurons(
                  usage.prompt_tokens,
                  usage.completion_tokens,
                )
                : reservationEstimate,
            );
            return response;
          } catch (error) {
            // Without usage telemetry, a failed request may still have been
            // processed. Keep its complete reservation and fail closed.
            throw error;
          }
        },
        onFailure: (error) => recordProviderFailure(client, error),
      });
    } catch (error) {
      if (isFreeQuotaError(error)) throw freeQuotaError();
      throw error;
    }
    const assistant = completion.choices[0]?.message;
    if (!assistant || typeof assistant !== "object") {
      throw new MirianAiExecutionLimitError(
        "malformed-model-response",
        "Recebi uma resposta inválida do modelo. Parei sem repetir a chamada.",
      );
    }
    modelMessages.push(assistant);
    const calls = assistant.tool_calls ?? [];
    if (!calls.length) {
      const reply = assistant.content?.trim() ||
        (proposals.length
          ? "Revise e confirme as operações propostas abaixo."
          : "Não consegui montar uma resposta. Pode reformular o pedido?");
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return { reply: privacy.restoreText(reply), proposals, links };
    }

    const toolResults: Array<
      { tool_call_id: string; role: "tool"; content: string }
    > = [];
    let stopReply: string | null = null;
    for (const call of calls) {
      guard.assertActive();
      const name = call.function.name;
      let parsedArgs: Record<string, unknown>;
      try {
        parsedArgs = parseToolArguments(call.function.arguments || "{}");
        guard.reserveTool(name, parsedArgs);
        await reserveExecutionBudget(client, guard, "tool", 0);
      } catch (error) {
        if (error instanceof MirianAiExecutionLimitError) {
          stopReply = error.message;
          break;
        }
        stopReply =
          "Recebi uma resposta de ferramenta inválida. Parei sem executar a ação.";
        break;
      }
      if (!allowedNames.includes(name) || !TOOL_DEFINITIONS[name]) {
        toolResults.push({
          tool_call_id: call.id,
          role: "tool",
          content: JSON.stringify({ error: "Ferramenta não autorizada." }),
        });
        await writeAudit(client, requestId, userId, "tool", name, "denied");
        continue;
      }
      const args = safeObject(privacy.resolve(parsedArgs));
      try {
        if (
          [
            "create_nail_record",
            "set_my_profile_photo",
            "set_client_profile_photo",
          ].includes(name)
        ) {
          if (name === "create_nail_record" && !isAdmin) {
            throw new Error("Acesso restrito a administradora.");
          }
          const requested = requestedAttachmentIds(args);
          if (
            requested.some((id) => !attachments.some((item) => item.id === id))
          ) {
            throw new Error(
              "Anexe novamente as imagens necessarias para esta acao.",
            );
          }
          if (name !== "create_nail_record" && requested.length !== 1) {
            throw new Error(
              "Para substituir foto de perfil, anexe apenas uma imagem.",
            );
          }
        }
        if (MUTATING_TOOLS.has(name)) {
          const summary = await proposalSummary(name, args, client, isAdmin);
          const idempotencyKey = await hashText(
            canonicalToolCallKey(name, args),
          );
          const { data, error } = await client.rpc(
            "create_mirian_ai_pending_action",
            {
              p_payload: { name, args, summary },
              p_idempotency_key: idempotencyKey,
            },
          );
          if (error || !data?.id) {
            throw error ?? new Error("Não consegui persistir a proposta.");
          }
          proposals.push({
            id: data.id,
            tool_name: name,
            summary,
            expires_at: data.expires_at,
            ...(Array.isArray(args.attachment_ids)
              ? { attachment_ids: args.attachment_ids as string[] }
              : {}),
          });
          await writeAudit(client, requestId, userId, "tool", name, "proposed");
          toolResults.push({
            tool_call_id: call.id,
            role: "tool",
            content: toolPayloadForModel(
              privacy.sanitizeToolResult(
                { proposal_created: true, summary },
                name,
              ),
            ),
          });
        } else {
          const result = await runReadTool(name, args, client, isAdmin);
          if (result.links) links.push(...result.links);
          toolResults.push({
            tool_call_id: call.id,
            role: "tool",
            content: toolPayloadForModel(
              privacy.sanitizeToolResult(result.result, name),
            ),
          });
          await writeAudit(
            client,
            requestId,
            userId,
            "tool",
            name,
            "succeeded",
          );
        }
      } catch (error) {
        const message = error instanceof Error
          ? error.message
          : "Não foi possível concluir a consulta.";
        toolResults.push({
          tool_call_id: call.id,
          role: "tool",
          content: JSON.stringify({ error: privacy.maskText(message) }),
        });
        await writeAudit(client, requestId, userId, "tool", name, "failed");
      }
    }
    if (stopReply) {
      await writeAudit(client, requestId, userId, "chat", null, "failed");
      return { reply: stopReply, proposals, links };
    }
    modelMessages.push(...toolResults);
    if (proposals.length) {
      await writeAudit(client, requestId, userId, "chat", null, "proposed");
      return {
        reply: "Confira os detalhes da proposta e confirme para executar.",
        proposals,
        links,
      };
    }
  }
  await writeAudit(client, requestId, userId, "chat", null, "succeeded");
  return {
    reply:
      "Concluí as consultas possíveis. Se faltar algum filtro, me diga qual período, cliente ou serviço deseja ver.",
    proposals,
    links,
  };
}

async function handleConfirmation(
  client: SupabaseClient,
  userId: string,
  isAdmin: boolean,
  body: Record<string, unknown>,
  requestId: string,
  guard: MirianAiExecutionGuard,
) {
  const actionId = typeof body.pending_action_id === "string"
    ? body.pending_action_id
    : "";
  if (!/^[0-9a-f-]{36}$/i.test(actionId)) {
    throw new Error("A proposta expirou ou não foi encontrada.");
  }
  const { data: claim, error: claimError } = await client.rpc(
    "claim_mirian_ai_pending_action",
    { p_action_id: actionId },
  );
  if (claimError || !claim) {
    throw new Error(
      "Não consegui validar o estado persistido desta proposta. Não executei a operação.",
    );
  }
  if (claim.status === "succeeded") {
    return {
      reply: String(claim.message || "Esta operação já havia sido concluída."),
      result: claim.result,
      links: [],
    };
  }
  if (claim.status === "processing" || claim.status === "indeterminate") {
    return {
      reply:
        "Esta operação já foi iniciada, mas o resultado ainda não pôde ser confirmado. Não a executei novamente; confira os dados atuais antes de criar outra proposta.",
      links: [],
    };
  }
  if (claim.status !== "claimed") {
    throw new Error(
      "A proposta expirou, já foi usada ou não foi encontrada. Não executei a operação.",
    );
  }
  let writeStarted = false;
  let actionName = "unknown";
  try {
    const payload = safeObject(claim.payload);
    const name = textArg(payload, "name", 80);
    actionName = name;
    if (!toolNamesFor(isAdmin).includes(name) || !MUTATING_TOOLS.has(name)) {
      throw new Error("Esta operação não está autorizada para sua sessão.");
    }
    const args = safeObject(payload.args);
    const requiredIds =
      ["create_nail_record", "set_my_profile_photo", "set_client_profile_photo"]
          .includes(name)
        ? requestedAttachmentIds(args)
        : [];
    const attachments = decodeConfirmedAttachments(
      body.attachments,
      requiredIds,
    );
    await reserveExecutionBudget(client, guard, "tool", 0);
    guard.assertActive();
    // From this point on a database write may have partially completed. A crash/error
    // is therefore indeterminate and must never cause an automatic replay.
    writeStarted = true;
    const outcome = await runMutationTool(
      name,
      args,
      client,
      isAdmin,
      userId,
      attachments,
    );
    const result = outcome.result && typeof outcome.result === "object"
      ? outcome.result as Record<string, unknown>
      : {};
    const appointment =
      result.appointment && typeof result.appointment === "object"
        ? result.appointment as Record<string, unknown>
        : {};
    const entityId = typeof appointment.id === "string" ? appointment.id : null;
    const reply = actionCompletionMessage(name, outcome.result);
    const { data: completed, error: completionError } = await client.rpc(
      "finish_mirian_ai_pending_action",
      {
        p_action_id: actionId,
        p_status: "succeeded",
        p_result: outcome.result ?? null,
        p_message: reply,
      },
    );
    if (completionError || completed !== true) {
      throw new MirianAiExecutionLimitError(
        "action-result-not-persisted",
        "A operação foi enviada, mas não consegui registrar o resultado de forma segura. Ela ficará bloqueada contra repetição; consulte o estado atual antes de tentar novamente.",
      );
    }
    await writeAudit(
      client,
      requestId,
      userId,
      "action",
      name,
      "succeeded",
      entityId,
    );
    return {
      reply,
      result: outcome.result,
      links: outcome.links ?? [],
    };
  } catch (error) {
    await client.rpc("finish_mirian_ai_pending_action", {
      p_action_id: actionId,
      p_status: writeStarted ? "indeterminate" : "pending",
      p_result: null,
      p_message: writeStarted
        ? "A operação foi iniciada; o resultado requer conferência antes de qualquer repetição."
        : "A operação não foi enviada; corrija a solicitação e confirme novamente.",
    });
    await writeAudit(client, requestId, userId, "action", actionName, "failed");
    throw error;
  }
}

Deno.serve(async (request) => {
  const origin = request.headers.get("Origin") ?? "";
  const responseHeaders = new Headers(corsHeaders);
  if (allowedOrigins.has(origin)) {
    responseHeaders.set("Access-Control-Allow-Origin", origin);
  }
  const responseJson = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: responseHeaders });
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: responseHeaders });
  }
  if (request.method !== "POST") {
    return responseJson({ error: "Método não permitido." }, 405);
  }
  let body: Record<string, unknown>;
  try {
    body = safeObject(await request.json());
  } catch {
    return responseJson({ error: "Requisição inválida." }, 400);
  }
  const suppliedCommandId = typeof body.command_id === "string" &&
      /^[0-9a-f-]{36}$/i.test(body.command_id)
    ? body.command_id
    : null;
  const requestId = suppliedCommandId ?? crypto.randomUUID();
  const guard = new MirianAiExecutionGuard({
    commandId: requestId,
    signal: request.signal,
  });
  let commandClient: SupabaseClient | null = null;
  let commandStarted = false;
  let commandStatus:
    | "completed"
    | "cancelled"
    | "failed"
    | "limited"
    | "timed_out" = "failed";
  try {
    const authorization = request.headers.get("Authorization") ?? "";
    const token = authorization.replace(/^Bearer\s+/i, "").trim();
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!token || !supabaseUrl || !anonKey) {
      return responseJson(
        { error: "Entre na sua conta para usar o Mirian AI." },
        401,
      );
    }
    const client = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        headers: { Authorization: `Bearer ${token}` },
        fetch: (input, init = {}) => {
          const signals = [request.signal, guard.signal, init.signal].filter((
            signal,
          ): signal is AbortSignal => Boolean(signal));
          return fetch(input, { ...init, signal: AbortSignal.any(signals) });
        },
      },
    });
    const { data: userData, error: authError } = await client.auth.getUser(
      token,
    );
    if (authError || !userData.user) {
      return responseJson(
        { error: "Sua sessão expirou. Entre novamente." },
        401,
      );
    }
    const userId = userData.user.id;
    const { data: adminData, error: adminError } = await client.rpc("is_admin");
    if (adminError) {
      return responseJson(
        { error: "Não foi possível validar suas permissões." },
        403,
      );
    }
    const isAdmin = adminData === true;

    commandClient = client;
    if (body.mode === "cancel") {
      if (!suppliedCommandId) {
        return responseJson(
          { error: "Identificador do comando inválido." },
          400,
        );
      }
      const { data: cancelled, error } = await client.rpc(
        "cancel_mirian_ai_command",
        { p_command_id: suppliedCommandId },
      );
      if (error) {
        return responseJson({
          error:
            "Não consegui registrar o cancelamento. A execução permanece protegida pelos limites automáticos.",
        }, 503);
      }
      return responseJson({
        reply: cancelled
          ? "Comando interrompido."
          : "O comando já havia terminado ou não estava mais ativo.",
      });
    }
    const { data: started, error: startError } = await client.rpc(
      "start_mirian_ai_command",
      { p_command_id: requestId },
    );
    if (startError || !started?.allowed) {
      commandStatus = "limited";
      return responseJson({
        error: startError
          ? "O ledger de execução está indisponível. Nenhuma operação foi iniciada."
          : "Já existe um comando administrativo em andamento. Aguarde sua conclusão antes de iniciar outro.",
      }, 429);
    }
    commandStarted = true;
    try {
      if (body.mode === "dismiss") {
        const id = textArg(body, "pending_action_id", 36);
        const { data: dismissed, error } = await client.rpc(
          "dismiss_mirian_ai_pending_action",
          { p_action_id: id },
        );
        if (error || dismissed !== true) {
          throw error ?? new Error("A proposta não está mais pendente.");
        }
        commandStatus = "completed";
        return responseJson({
          reply: "Proposta cancelada.",
          proposals: [],
          links: [],
        });
      }
      if (body.mode === "confirm") {
        const confirmed = await handleConfirmation(
          client,
          userId,
          isAdmin,
          body,
          requestId,
          guard,
        );
        commandStatus = "completed";
        return responseJson(confirmed);
      }
      if (body.mode !== "chat") {
        return responseJson({ error: "Modo de solicitação inválido." }, 400);
      }
      const provider = createMirianAiProvider(Deno.env);
      const response = await handleChat(
        client,
        provider,
        userId,
        isAdmin,
        body,
        requestId,
        guard,
        userData.user.email,
      );
      commandStatus = "completed";
      return responseJson(response);
    } catch (error) {
      const item = error && typeof error === "object"
        ? error as {
          name?: unknown;
          status?: unknown;
          cloudflareErrorCode?: unknown;
          cloudflareFailureKind?: unknown;
        }
        : {};
      const errorName = ["Error", "TypeError", "ReferenceError", "SyntaxError", "RangeError", "DOMException", "AbortError", "TimeoutError"]
        .includes(String(item.name))
        ? String(item.name)
        : "NonError";
      const failureKind = ["daily_quota", "capacity", "rate_limit", "authentication", "upstream", "request", "communication"]
        .includes(String(item.cloudflareFailureKind))
        ? String(item.cloudflareFailureKind)
        : null;
      console.error("MIRIAN_AI_REQUEST_FAILURE " + JSON.stringify({
        errorName,
        httpStatus: typeof item.status === "number" ? item.status : null,
        cloudflareErrorCode: typeof item.cloudflareErrorCode === "number" ? item.cloudflareErrorCode : null,
        failureKind,
        executionLimitCode: error instanceof MirianAiExecutionLimitError ? error.code : null,
      }));
      const safeProviderMessage = temporaryProviderError(error);
      const message = error instanceof MirianAiExecutionLimitError
        ? error.message
        : isFreeQuotaError(error)
        ? freeQuotaError(error).message
        : safeProviderMessage ??
          "Não foi possível concluir a solicitação. Nenhuma nova tentativa automática foi iniciada.";
      if (error instanceof MirianAiExecutionLimitError) {
        commandStatus = error.code === "command-timeout"
          ? "timed_out"
          : error.code === "command-cancelled"
          ? "cancelled"
          : "limited";
      }
      return responseJson(
        { error: message },
        error instanceof MirianAiExecutionLimitError &&
          error.code === "command-timeout"
          ? 504
          : isFreeQuotaError(error)
          ? 429
          : isRetryableProviderError(error)
          ? 503
          : 400,
      );
    }
  } catch (error) {
    const item = error && typeof error === "object"
      ? error as {
        name?: unknown;
        status?: unknown;
        cloudflareErrorCode?: unknown;
        cloudflareFailureKind?: unknown;
      }
      : {};
    const errorName = ["Error", "TypeError", "ReferenceError", "SyntaxError", "RangeError", "DOMException", "AbortError", "TimeoutError"]
      .includes(String(item.name))
      ? String(item.name)
      : "NonError";
    const failureKind = ["daily_quota", "capacity", "rate_limit", "authentication", "upstream", "request", "communication"]
      .includes(String(item.cloudflareFailureKind))
      ? String(item.cloudflareFailureKind)
      : null;
    console.error("MIRIAN_AI_HANDLER_FAILURE " + JSON.stringify({
      errorName,
      httpStatus: typeof item.status === "number" ? item.status : null,
      cloudflareErrorCode: typeof item.cloudflareErrorCode === "number" ? item.cloudflareErrorCode : null,
      failureKind,
    }));
    const safeMessage = temporaryProviderError(error) ??
      (error instanceof MirianAiExecutionLimitError
        ? error.message
        : isFreeQuotaError(error)
        ? freeQuotaError(error).message
        : "Falha interna ao processar o comando. Nenhum provedor pago será utilizado.");
    return responseJson(
      {error: safeMessage},
      error instanceof MirianAiExecutionLimitError &&
          error.code === "command-timeout"
        ? 504
        : isFreeQuotaError(error)
        ? 429
        : isRetryableProviderError(error)
        ? 503
        : 500,
    );
  } finally {
    try {
      guard.close();
    } catch {
      console.error("MIRIAN_AI_CLEANUP_FAILURE " + JSON.stringify({
        stage: "execution_guard_close",
      }));
    }
    if (commandStarted && commandClient) {
      try {
        const { error } = await commandClient.rpc("finish_mirian_ai_command", {
          p_command_id: requestId,
          p_status: commandStatus,
        });
        if (error) {
          console.error("MIRIAN_AI_CLEANUP_FAILURE " + JSON.stringify({
            stage: "finish_command_rpc",
          }));
        }
      } catch {
        console.error("MIRIAN_AI_CLEANUP_FAILURE " + JSON.stringify({
          stage: "finish_command_rpc",
        }));
      }
    }
  }
});
