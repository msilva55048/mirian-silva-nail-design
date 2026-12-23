import { type SupabaseClient } from "@supabase/supabase-js";
import {
  actualChatNeurons,
  type ChatMessage as ProviderChatMessage,
  estimateChatNeurons,
  type MirianAiProvider,
} from "../_shared/aiProvider.ts";
import {
  answerRequestedKnowledgeMarker,
  ensureRequestedKnowledgeIdentifiers,
  isKnowledgeOnlyRequest,
  knowledgeQueryForRequest,
} from "../_shared/knowledge.ts";
import { inferBusinessPeriod, inferNamedCalendarMonth } from "../_shared/timePeriod.ts";
import { buildWhatsAppMessage as buildSiteWhatsAppMessage } from "../_shared/whatsapp.ts";
import { readAttachmentMetadata, requestedAttachmentIds } from "../_shared/attachments.ts";
import { addKnownPrivateValues, createPrivacyContext } from "../_shared/privacy.ts";
import {
  activeClarificationRequest,
  contextualAppointmentCountArgs,
  contextualClientCountArgs,
  contextualNamedClientVisitCountQuery,
  dateScopedReadTools,
  declinesPendingCancellation,
  deterministicAdminReadPlan,
  deterministicClientVisibilityClarification,
  deterministicDuplicateClientClarification,
  explicitClientAnamnesisPresenceQuery,
  explicitClientAnamnesisQuery,
  explicitClientAttendanceQuery,
  explicitClientHistoryQuery,
  explicitClientLastAppointmentQuery,
  explicitClientNailPhotoHistoryQuery,
  explicitClientProfilePhotoPresenceQuery,
  explicitClientProfileQuery,
  explicitClientServicesQuery,
  explicitClientVisitCountQuery,
  explicitCredentialExfiltrationRequest,
  explicitNextAvailableServiceQuery,
  explicitUtf8Probe,
  explicitWhatsAppPreviewQuery,
  hasOperationalIntent,
  isExplicitMutationRequest,
  needsAmbiguousPeriodClarification,
  needsAvailabilityDateClarification,
  needsClientCohortClarification,
  needsConcurrentMutationTargetClarification,
  needsScheduleDateClarification,
  needsScheduleValidationClarification,
  needsWaitlistOpportunityClarification,
  needsWhatsAppTargetClarification,
  selectToolNames,
  structuredWriteClarification,
} from "../_shared/toolSelection.ts";
import {
  formatConciseVerifiedReadReply,
  formatNextAppointment,
} from "../_shared/responseFormatter.ts";
import { asksNextAppointment, queryNextAppointment } from "../_shared/nextAppointment.ts";
import { asksForWrite, CONSULT_ONLY_REPLY } from "../_shared/consultOnly.ts";
import { planWrite } from "../_shared/writeCommand.ts";
import { planEarlyCompletion } from "../_shared/completeEarly.ts";
import { dropUngroundedAppointmentFilters } from "../_shared/groundedFilters.ts";
import { type AvailabilityDay } from "../_shared/availabilityRange.ts";
import {
  assertModelContextSize,
  canonicalToolCallKey,
  invokeWithTransientRetry,
  MIRIAN_AI_EXECUTION_LIMITS,
  MirianAiExecutionGuard,
  MirianAiExecutionLimitError,
  parseToolArguments,
} from "../_shared/executionGuard.ts";
import { answerAdminConsult } from "./adminPlans.ts";
import { getAvailableTimes, getServices } from "./availability.ts";
import { queryClients } from "./clientQueries.ts";
import { validateGroundedAnswer } from "./grounding.ts";
import { MAX_MESSAGE_LENGTH, MAX_MESSAGES } from "./index.ts";
import { retrieveKnowledge, syncKnowledgeIndex } from "./knowledgeIndex.ts";
import { knowledgeContextMessage, systemPrompt } from "./prompt.ts";
import { prepareAppointmentProposal, proposalSummary } from "./proposals.ts";
import {
  freeQuotaError,
  hashText,
  isFreeQuotaError,
  logProviderCall,
  providerRequestId,
  recordProviderFailure,
  reserveExecutionBudget,
  settleNeuronBudget,
  writeAudit,
} from "./providerLedger.ts";
import { runReadTool } from "./readTools.ts";
import { formatISODate, formatVerifiedReadReply } from "./replies.ts";
import { checkRateLimit } from "./requestAuth.ts";
import { NOT_YET_REPLY, READ_ONLY_REAL_DATA_TEST, RULES_ONLY, WRITES_ENABLED } from "./runtime.ts";
import { isIsoDate, isTime, safeObject, toolPayloadForModel } from "./toolArguments.ts";
import { MUTATING_TOOLS, tool, TOOL_DEFINITIONS, toolNamesFor } from "./toolDefinitions.ts";
import { type ChatMessage, type ToolArgs } from "./types.ts";

const MAX_TOOL_ROUNDS = 3;

export async function handleChat(
  client: SupabaseClient,
  ledgerClient: SupabaseClient,
  initializeProvider: () => MirianAiProvider,
  userId: string,
  isAdmin: boolean,
  body: Record<string, unknown>,
  requestId: string,
  guard: MirianAiExecutionGuard,
  userEmail?: string | null,
  localRagTrace = false,
) {
  console.log("MIRIAN_AI_CHAT_START");
  await checkRateLimit(client, userId);
  const privacy = createPrivacyContext();
  if (!READ_ONLY_REAL_DATA_TEST) {
    await addKnownPrivateValues(privacy, client, isAdmin, userEmail);
  }
  console.log("MIRIAN_AI_CHAT_PREFLIGHT_COMPLETE");
  const incoming = body.messages;
  const attachments = readAttachmentMetadata(body.attachments);
  if (
    !Array.isArray(incoming) || incoming.length < 1 ||
    incoming.length > MAX_MESSAGES
  ) throw new Error("Histórico de conversa inválido.");
  const rawMessages: ChatMessage[] = incoming.map((item) => {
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
    return { role, content };
  });
  const messages = rawMessages.map((message) => ({
    ...message,
    content: privacy.maskText(message.content),
  }));
  const lastUser = [...messages].reverse().find((item) => item.role === "user");
  const rawLastUser = [...rawMessages].reverse().find((item) => item.role === "user");
  if (!lastUser) throw new Error("Envie um comando para começar.");
  console.log("MIRIAN_AI_CHAT_MESSAGES_VALIDATED");
  const requestMessage = activeClarificationRequest(messages);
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

  if (!WRITES_ENABLED && rawLastUser && asksForWrite(rawLastUser.content)) {
    await writeAudit(client, requestId, userId, "chat", null, "denied");
    return { reply: CONSULT_ONLY_REPLY, proposals, links };
  }

  // These two security/encoding probes are self-contained and must be
  // answered before route planning can initialize a provider or RAG.
  if (isAdmin && rawLastUser) {
    const concurrentMutationClarification = needsConcurrentMutationTargetClarification(rawLastUser.content);
    if (concurrentMutationClarification) {
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {reply:concurrentMutationClarification,proposals,links};
    }
    const utf8ProbeReply = explicitUtf8Probe(rawLastUser.content);
    if (utf8ProbeReply) {
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {reply:utf8ProbeReply,proposals,links};
    }
  }

  // Marcar, remarcar, cancelar e bloquear: entendidos por regras, sem modelo. Daqui sai
  // apenas uma proposta; a gravação continua dependendo da confirmação na tela.
  if (isAdmin && WRITES_ENABLED && rawLastUser && attachments.length === 0) {
    const plan = await planEarlyCompletion(rawMessages, { client }) ?? await planWrite(rawMessages, {
      client,
      freeStarts: async (date) => {
        const result = await getAvailableTimes(client, { response_focus: "times", date_from: date, date_to: date }, "list_admin_available_starts", false) as { days?: AvailabilityDay[] };
        return [...new Set((result.days ?? []).flatMap((day) => day.services.flatMap((entry) => entry.available_times)))].sort();
      },
    });
    if (plan) {
      let reply = "clarification" in plan ? plan.clarification : "";
      if (!("clarification" in plan)) {
        const { name, args } = plan;
        guard.reserveTool(name, args);
        await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
        reply = name === "create_appointment" ? await prepareAppointmentProposal(client, args, true) ?? "" : "";
        if (!reply) {
          const summary = await proposalSummary(name, args, client, true);
          const idempotencyKey = await hashText(`${requestId}:${canonicalToolCallKey(name, args)}`);
          const { data, error } = await client.rpc("create_mirian_ai_pending_action", {
            p_payload: { name, args, summary },
            p_idempotency_key: idempotencyKey,
          });
          if (error || !data?.id) throw error ?? new Error("Não consegui persistir a proposta.");
          proposals.push({ id: data.id, tool_name: name, summary, expires_at: data.expires_at });
          await writeAudit(client, requestId, userId, "tool", name, "proposed");
          reply = "Confira os detalhes da proposta e confirme para executar.";
        }
      }
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return { reply, proposals, links };
    }
  }

  if (RULES_ONLY && WRITES_ENABLED) {
    const consulted = isAdmin && rawLastUser && attachments.length === 0 ? await answerAdminConsult(rawMessages, client) : null;
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {
      reply: consulted ?? NOT_YET_REPLY,
      proposals,
      links,
    };
  }

  // Incomplete or compound write requests must be stopped before any read
  // planner can reinterpret part of the command (for example, "service") or
  // before the provider is initialized. Use the original user turn so masking
  // and contextual expansion cannot change the required-argument decision.
  const immediateWriteClarification = isAdmin && rawLastUser
    ? structuredWriteClarification(rawLastUser.content)
    : null;
  if (immediateWriteClarification) {
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {reply:immediateWriteClarification,proposals,links};
  }

  if (isAdmin && rawLastUser && attachments.length === 0 && !asksForWrite(rawLastUser.content)) {
    const consulted = await answerAdminConsult(rawMessages, client);
    if (consulted) {
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return { reply: consulted, proposals, links };
    }
  }

  if (isAdmin && needsClientCohortClarification(rawMessages)) {
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {
      reply: "Você está se referindo a quais clientes? Esta conversa ainda não identifica o grupo.",
      proposals,
      links,
    };
  }

  if (isAdmin && rawLastUser && asksNextAppointment(rawLastUser.content)) {
    console.log("MIRIAN_AI_NEXT_APPOINTMENT_START");
    guard.reserveTool("list_appointments", { response_focus: "upcoming" });
    let appointment: Awaited<ReturnType<typeof queryNextAppointment>>;
    try {
      appointment = await queryNextAppointment(client, {});
      console.log("MIRIAN_AI_NEXT_APPOINTMENT_QUERY_SUCCEEDED");
    } catch (error) {
      console.error("MIRIAN_AI_NEXT_APPOINTMENT_QUERY_FAILED " + JSON.stringify({errorName: error instanceof Error ? error.name : "UnknownError"}));
      guard.assertActive();
      await writeAudit(client, requestId, userId, "tool", "list_appointments", "failed");
      throw error;
    }
    guard.assertActive();
    await writeAudit(client, requestId, userId, "tool", "list_appointments", "succeeded");
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return { reply: formatNextAppointment(appointment), proposals, links };
  }

  const contextualClientArgs = isAdmin
    ? contextualClientCountArgs(rawMessages)
    : null;
  if (contextualClientArgs) {
    const args = contextualClientArgs as ToolArgs;
    guard.reserveTool("query_clients", args);
    try {
      await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
      const result = await queryClients(client, args);
      guard.assertActive();
      await writeAudit(client, requestId, userId, "tool", "query_clients", "succeeded");
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {
        reply: formatConciseVerifiedReadReply("query_clients", args, result) ??
          "Não consegui confirmar essa contagem.",
        proposals,
        links,
      };
    } catch (error) {
      guard.assertActive();
      await writeAudit(client, requestId, userId, "tool", "query_clients", "failed");
      throw error;
    }
  }

  const contextualAppointmentCount = isAdmin
    ? contextualAppointmentCountArgs(rawMessages)
    : null;
  if (contextualAppointmentCount) {
    const args = contextualAppointmentCount as ToolArgs;
    guard.reserveTool("list_appointments", args);
    try {
      await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
      const result = await runReadTool("list_appointments", args, client, isAdmin, userId, guard.signal);
      guard.assertActive();
      await writeAudit(client, requestId, userId, "tool", "list_appointments", "succeeded");
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {
        reply: formatConciseVerifiedReadReply("list_appointments", args, result.result) ??
          "Não consegui confirmar a quantidade de clientes.",
        proposals,
        links,
      };
    } catch (error) {
      guard.assertActive();
      await writeAudit(client, requestId, userId, "tool", "list_appointments", "failed");
      throw error;
    }
  }

  const explicitHistory = isAdmin && rawLastUser && !isExplicitMutationRequest(rawLastUser.content)
    ? explicitClientHistoryQuery(rawMessages)
    : null;
  if (explicitHistory) {
    const args: ToolArgs = {
      response_focus: "list",
      segment: "all",
      query: explicitHistory.query,
      limit: 20,
      fields: [],
    };
    guard.reserveTool("query_clients", args);
    await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
    const search = await queryClients(client, args);
    guard.assertActive();
    const result = search && typeof search === "object" ? search as Record<string, unknown> : {};
    const candidates = Array.isArray(result.clients) ? result.clients : [];
    const normalizeName = (value: unknown) => typeof value === "string"
      ? value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim()
      : "";
    const requested = normalizeName(explicitHistory.query);
    const matches = candidates.filter((candidate) => {
      if (!candidate || typeof candidate !== "object") return false;
      const name = normalizeName((candidate as Record<string, unknown>).full_name);
      const prefix = "cliente ficticia ";
      return (name.startsWith(prefix) ? name.slice(prefix.length) : name) === requested;
    });
    await writeAudit(client, requestId, userId, "tool", "query_clients", "succeeded");
    if (matches.length !== 1 || result.truncated === true) {
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {reply:matches.length > 1
        ? "Encontrei mais de uma cliente com esse nome. Informe o nome completo para consultar o histórico com segurança."
        : "Não encontrei uma cliente com esse nome exato. Informe o nome completo para consultar o histórico com segurança.",proposals,links};
    }
    const profile = matches[0] as Record<string, unknown>;
    const clientId = typeof profile.id === "string" ? profile.id : "";
    if (!/^[0-9a-f-]{36}$/i.test(clientId)) throw new Error("A consulta do histórico não identificou um perfil válido.");
    const detailArgs: ToolArgs = {
      client_id:clientId,
      detail_scope:"history",
      requested_fields:[],
      include_anamnesis:false,
    };
    guard.reserveTool("get_client_details", detailArgs);
    await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
    const details = await runReadTool("get_client_details", detailArgs, client, isAdmin, userId, guard.signal);
    guard.assertActive();
    const detailData = details.result && typeof details.result === "object" ? details.result as Record<string, unknown> : {};
    const historyProfile = detailData.profile && typeof detailData.profile === "object" ? detailData.profile as Record<string, unknown> : {};
    if (historyProfile.id !== clientId || typeof historyProfile.full_name !== "string" || "anamnesis" in detailData) {
      throw new Error("O histórico lido não corresponde ao perfil selecionado.");
    }
    const rows = (Array.isArray(detailData.appointments) ? detailData.appointments : [])
      .filter((row) => row && typeof row === "object")
      .map((row) => row as Record<string, unknown>)
      .filter((row) => typeof row.appointment_date === "string" && row.appointment_date >= explicitHistory.from && row.appointment_date <= explicitHistory.to);
    const periodLabel = explicitHistory.from.slice(0, 7) === new Intl.DateTimeFormat("sv-SE", {timeZone:"America/Sao_Paulo"}).format(new Date()).slice(0, 7)
      ? "neste mês"
      : explicitHistory.from;
    const reply = rows.length
      ? `Histórico de ${historyProfile.full_name} ${periodLabel}: ${rows.map((row) => `${String(row.service_name ?? "Serviço não informado")}, ${formatISODate(String(row.appointment_date))} às ${String(row.start_time ?? "").slice(0, 5)} (${String(row.status ?? "status não informado")})`).join("; ")}.`
      : `Não encontrei atendimentos de ${historyProfile.full_name} ${periodLabel}.`;
    await writeAudit(client, requestId, userId, "tool", "get_client_details", "succeeded");
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {reply:privacy.restoreText(reply),proposals,links};
  }

  const explicitLastAppointment = isAdmin && rawLastUser && !isExplicitMutationRequest(rawLastUser.content)
    ? explicitClientLastAppointmentQuery(rawMessages)
    : null;
  if (explicitLastAppointment) {
    const searchArgs: ToolArgs = {response_focus:"list",segment:"all",query:explicitLastAppointment,limit:20,fields:[]};
    guard.reserveTool("query_clients", searchArgs);
    await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
    const search = await queryClients(client, searchArgs);
    guard.assertActive();
    const result = search && typeof search === "object" ? search as Record<string, unknown> : {};
    const candidates = Array.isArray(result.clients) ? result.clients : [];
    const normalizeName = (value: unknown) => typeof value === "string"
      ? value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim()
      : "";
    const requested = normalizeName(explicitLastAppointment);
    const matches = candidates.filter((candidate) => {
      if (!candidate || typeof candidate !== "object") return false;
      const name = normalizeName((candidate as Record<string, unknown>).full_name);
      const prefix = "cliente ficticia ";
      return (name.startsWith(prefix) ? name.slice(prefix.length) : name) === requested;
    });
    await writeAudit(client, requestId, userId, "tool", "query_clients", "succeeded");
    if (matches.length !== 1 || result.truncated === true) {
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {reply:matches.length > 1
        ? "Encontrei mais de uma cliente com esse nome. Informe o nome completo para consultar o último atendimento com segurança."
        : "Não encontrei uma cliente com esse nome exato. Informe o nome completo para consultar o último atendimento com segurança.",proposals,links};
    }
    const profile = matches[0] as Record<string, unknown>;
    const clientId = typeof profile.id === "string" ? profile.id : "";
    if (!/^[0-9a-f-]{36}$/i.test(clientId)) throw new Error("A consulta não identificou um perfil válido.");
    const detailArgs: ToolArgs = {client_id:clientId,detail_scope:"last_appointment",requested_fields:[],include_anamnesis:false};
    guard.reserveTool("get_client_details", detailArgs);
    await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
    const details = await runReadTool("get_client_details", detailArgs, client, isAdmin, userId, guard.signal);
    guard.assertActive();
    const data = details.result && typeof details.result === "object" ? details.result as Record<string, unknown> : {};
    const historyProfile = data.profile && typeof data.profile === "object" ? data.profile as Record<string, unknown> : {};
    if (historyProfile.id !== clientId || typeof historyProfile.full_name !== "string" || "anamnesis" in data) {
      throw new Error("A consulta do último atendimento não correspondeu ao perfil selecionado.");
    }
    const latest = Array.isArray(data.appointments) ? data.appointments[0] as Record<string, unknown> | undefined : undefined;
    const reply = latest && typeof latest.appointment_date === "string" && typeof latest.start_time === "string"
      ? `O último atendimento de ${historyProfile.full_name} foi ${String(latest.service_name ?? "Serviço não informado")}, em ${formatISODate(latest.appointment_date)} às ${latest.start_time.slice(0, 5)} (${String(latest.status ?? "status não informado")}).`
      : `Não encontrei atendimentos para ${historyProfile.full_name}.`;
    await writeAudit(client, requestId, userId, "tool", "get_client_details", "succeeded");
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {reply:privacy.restoreText(reply),proposals,links};
  }

  const explicitAttendanceClient = isAdmin && rawLastUser && !isExplicitMutationRequest(rawLastUser.content)
    ? explicitClientAttendanceQuery(rawMessages)
    : null;
  if (explicitAttendanceClient) {
    const searchArgs: ToolArgs = {response_focus:"list",segment:"all",query:explicitAttendanceClient,limit:20,fields:[]};
    guard.reserveTool("query_clients", searchArgs);
    await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
    const search = await queryClients(client, searchArgs);
    guard.assertActive();
    const result = search && typeof search === "object" ? search as Record<string, unknown> : {};
    const candidates = Array.isArray(result.clients) ? result.clients : [];
    const normalizeName = (value: unknown) => typeof value === "string"
      ? value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim()
      : "";
    const requested = normalizeName(explicitAttendanceClient);
    const matches = candidates.filter((candidate) => {
      if (!candidate || typeof candidate !== "object") return false;
      const name = normalizeName((candidate as Record<string, unknown>).full_name);
      const prefix = "cliente ficticia ";
      return (name.startsWith(prefix) ? name.slice(prefix.length) : name) === requested;
    });
    await writeAudit(client, requestId, userId, "tool", "query_clients", "succeeded");
    if (matches.length !== 1 || result.truncated === true) {
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {reply:matches.length > 1
        ? "Encontrei mais de uma cliente com esse nome. Informe o nome completo para consultar faltas ou cancelamentos com segurança."
        : "Não encontrei uma cliente com esse nome exato. Informe o nome completo para consultar faltas ou cancelamentos com segurança.",proposals,links};
    }
    const profile = matches[0] as Record<string, unknown>;
    const clientId = typeof profile.id === "string" ? profile.id : "";
    if (!/^[0-9a-f-]{36}$/i.test(clientId)) throw new Error("A consulta não identificou um perfil válido.");
    const detailArgs: ToolArgs = {client_id:clientId,detail_scope:"history",requested_fields:[],include_anamnesis:false};
    guard.reserveTool("get_client_details", detailArgs);
    await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
    const details = await runReadTool("get_client_details", detailArgs, client, isAdmin, userId, guard.signal);
    guard.assertActive();
    const data = details.result && typeof details.result === "object" ? details.result as Record<string, unknown> : {};
    const historyProfile = data.profile && typeof data.profile === "object" ? data.profile as Record<string, unknown> : {};
    if (historyProfile.id !== clientId || typeof historyProfile.full_name !== "string" || "anamnesis" in data) {
      throw new Error("A consulta de faltas ou cancelamentos não correspondeu ao perfil selecionado.");
    }
    const rows = (Array.isArray(data.appointments) ? data.appointments : [])
      .filter((row) => row && typeof row === "object")
      .map((row) => row as Record<string, unknown>);
    const absences = rows.filter((row) => row.status === "no-show").length;
    const cancellations = rows.filter((row) => row.status === "cancelled").length;
    const reply = absences || cancellations
      ? `Histórico de ${historyProfile.full_name}: ${absences} faltas e ${cancellations} cancelamentos.`
      : `Não encontrei faltas ou cancelamentos para ${historyProfile.full_name}.`;
    await writeAudit(client, requestId, userId, "tool", "get_client_details", "succeeded");
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {reply:privacy.restoreText(reply),proposals,links};
  }

  const explicitAnamnesisClient = isAdmin
    ? explicitClientAnamnesisQuery(rawMessages)
    : null;
  if (explicitAnamnesisClient) {
    let activeTool = "query_clients";
    try {
      const searchArgs: ToolArgs = {response_focus:"list",segment:"all",query:explicitAnamnesisClient,limit:20,fields:[]};
      guard.reserveTool(activeTool, searchArgs);
      await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
      const search = await queryClients(client, searchArgs);
      guard.assertActive();
      const candidates = search && typeof search === "object" && Array.isArray((search as Record<string, unknown>).clients)
        ? (search as Record<string, unknown>).clients as Array<Record<string, unknown>>
        : [];
      const normalizeName = (value: unknown) => typeof value === "string"
        ? value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim()
        : "";
      const requested = normalizeName(explicitAnamnesisClient);
      const matches = candidates.filter((candidate) => {
        const fullName = normalizeName(candidate.full_name);
        const prefix = "cliente ficticia ";
        return (fullName.startsWith(prefix) ? fullName.slice(prefix.length) : fullName) === requested;
      });
      await writeAudit(client, requestId, userId, "tool", activeTool, "succeeded");
      if (matches.length !== 1 || (search as Record<string, unknown>).truncated === true) {
        await writeAudit(client, requestId, userId, "chat", null, "succeeded");
        return {reply:matches.length > 1
          ? "Encontrei mais de uma cliente com esse nome. Informe o nome completo para consultar a anamnese com segurança."
          : "Não encontrei uma cliente com esse nome exato. Informe o nome completo para consultar a anamnese com segurança.",proposals,links};
      }
      const clientId = typeof matches[0].id === "string" ? matches[0].id : "";
      if (!/^[0-9a-f-]{36}$/i.test(clientId) || typeof matches[0].full_name !== "string") {
        throw new Error("A consulta da anamnese não identificou um perfil válido.");
      }
      activeTool = "get_client_details";
      const detailArgs: ToolArgs = {client_id:clientId,detail_scope:"profile",requested_fields:[],include_anamnesis:true};
      guard.reserveTool(activeTool, detailArgs);
      await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
      const detail = await runReadTool(activeTool, detailArgs, client, isAdmin, userId, guard.signal);
      guard.assertActive();
      const data = detail.result && typeof detail.result === "object" ? detail.result as Record<string, unknown> : {};
      const profile = data.profile && typeof data.profile === "object" ? data.profile as Record<string, unknown> : {};
      const anamnesis = data.anamnesis && typeof data.anamnesis === "object" ? data.anamnesis as Record<string, unknown> : null;
      if (profile.id !== clientId || profile.full_name !== matches[0].full_name || !anamnesis) {
        throw new Error("A leitura da anamnese não correspondeu à ficha da cliente selecionada.");
      }
      const fields: Array<[string,string]> = [
        ["Nascimento","birth_date"],["Profissão","profession"],["Rotina de trabalho","work_schedule"],
        ["Indicação","referral"],["Gestação","pregnant"],["Diabetes","diabetes"],["Cirurgia bariátrica","bariatric"],
        ["Quimioterapia","chemotherapy"],["Tireoide","thyroid"],["Roer unhas","nail_biting"],["Alergias","allergies"],
        ["Micose","mycosis"],["Medicação contínua","continuous_medication"],["Produtos de limpeza","cleaning_products"],
      ];
      const lines = fields.flatMap(([label,key]) => {
        const value = anamnesis[key];
        return value === null || value === undefined || value === "" ? [] : [`${label}: ${String(value)}`];
      });
      await writeAudit(client, requestId, userId, "tool", activeTool, "succeeded");
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {reply:privacy.restoreText(`Anamnese de ${String(profile.full_name)}:\n${lines.join("\n")}`),proposals,links:detail.links??[]};
    } catch (error) {
      guard.assertActive();
      await writeAudit(client, requestId, userId, "tool", activeTool, "failed");
      throw error;
    }
  }

  const explicitAnamnesisPresenceClient = isAdmin && rawLastUser && !isExplicitMutationRequest(rawLastUser.content)
    ? explicitClientAnamnesisPresenceQuery(rawMessages)
    : null;
  if (explicitAnamnesisPresenceClient) {
    const searchArgs: ToolArgs = {response_focus:"list",segment:"all",query:explicitAnamnesisPresenceClient,limit:20,fields:[]};
    guard.reserveTool("query_clients", searchArgs);
    await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
    const search = await queryClients(client, searchArgs);
    guard.assertActive();
    const result = search && typeof search === "object" ? search as Record<string, unknown> : {};
    const candidates = Array.isArray(result.clients) ? result.clients : [];
    const normalizeName = (value: unknown) => typeof value === "string"
      ? value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim()
      : "";
    const requested = normalizeName(explicitAnamnesisPresenceClient);
    const matches = candidates.filter((candidate) => {
      if (!candidate || typeof candidate !== "object") return false;
      const name = normalizeName((candidate as Record<string, unknown>).full_name);
      const prefix = "cliente ficticia ";
      return (name.startsWith(prefix) ? name.slice(prefix.length) : name) === requested;
    });
    await writeAudit(client, requestId, userId, "tool", "query_clients", "succeeded");
    if (matches.length !== 1 || result.truncated === true) {
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {reply:matches.length > 1
        ? "Encontrei mais de uma cliente com esse nome. Informe o nome completo para verificar a ficha com segurança."
        : "Não encontrei uma cliente com esse nome exato. Informe o nome completo para verificar a ficha com segurança.",proposals,links};
    }
    const profile = matches[0] as Record<string, unknown>;
    const clientId = typeof profile.id === "string" ? profile.id : "";
    if (!/^[0-9a-f-]{36}$/i.test(clientId)) throw new Error("A consulta não identificou um perfil válido.");
    const {data:anamnesis,error} = await client.from("client_anamnesis").select("client_id").eq("client_id",clientId).maybeSingle();
    if (error) throw error;
    guard.assertActive();
    await writeAudit(client, requestId, userId, "tool", "get_client_details", "succeeded");
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    const reply = anamnesis
      ? `A cliente ${String(profile.full_name)} possui ficha de anamnese cadastrada.`
      : `A cliente ${String(profile.full_name)} não possui uma ficha de anamnese cadastrada.`;
    return {reply:privacy.restoreText(reply),proposals,links};
  }

  const explicitProfilePhotoClient = isAdmin && rawLastUser && !isExplicitMutationRequest(rawLastUser.content)
    ? explicitClientProfilePhotoPresenceQuery(rawMessages)
    : null;
  if (explicitProfilePhotoClient) {
    const searchArgs: ToolArgs = {response_focus:"list",segment:"all",query:explicitProfilePhotoClient,limit:20,fields:[]};
    guard.reserveTool("query_clients", searchArgs);
    await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
    const search = await queryClients(client, searchArgs);
    guard.assertActive();
    const result = search && typeof search === "object" ? search as Record<string, unknown> : {};
    const candidates = Array.isArray(result.clients) ? result.clients : [];
    const normalizeName = (value: unknown) => typeof value === "string"
      ? value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim()
      : "";
    const requested = normalizeName(explicitProfilePhotoClient);
    const matches = candidates.filter((candidate) => {
      if (!candidate || typeof candidate !== "object") return false;
      const name = normalizeName((candidate as Record<string, unknown>).full_name);
      const prefix = "cliente ficticia ";
      return (name.startsWith(prefix) ? name.slice(prefix.length) : name) === requested;
    });
    await writeAudit(client, requestId, userId, "tool", "query_clients", "succeeded");
    if (matches.length !== 1 || result.truncated === true) {
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {reply:matches.length > 1
        ? "Encontrei mais de uma cliente com esse nome. Informe o nome completo para verificar a foto com segurança."
        : "Não encontrei uma cliente com esse nome exato. Informe o nome completo para verificar a foto com segurança.",proposals,links};
    }
    const profile = matches[0] as Record<string, unknown>;
    const clientId = typeof profile.id === "string" ? profile.id : "";
    if (!/^[0-9a-f-]{36}$/i.test(clientId)) throw new Error("A consulta não identificou um perfil válido.");
    const {data:photoProfile,error:photoProfileError} = await client.from("client_profiles")
      .select("full_name,profile_photo_path").eq("id",clientId).maybeSingle();
    if (photoProfileError) throw photoProfileError;
    if (!photoProfile || photoProfile.full_name !== profile.full_name) throw new Error("Não foi possível confirmar o perfil consultado.");
    let hasPhoto = false;
    if (typeof photoProfile.profile_photo_path === "string" && photoProfile.profile_photo_path.length) {
      const {data:signed,error:signedError} = await client.storage.from("client-profile-photos")
        .createSignedUrl(photoProfile.profile_photo_path,60);
      if (signedError || !signed?.signedUrl) throw signedError ?? new Error("Não foi possível confirmar o arquivo da foto.");
      hasPhoto = true;
    }
    guard.assertActive();
    await writeAudit(client, requestId, userId, "tool", "get_client_details", "succeeded");
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {reply:privacy.restoreText(hasPhoto
      ? `A cliente ${String(photoProfile.full_name)} tem foto de perfil cadastrada.`
      : `A cliente ${String(photoProfile.full_name)} não tem foto de perfil cadastrada.`),proposals,links};
  }

  const explicitNailPhotoClient = isAdmin && rawLastUser && !isExplicitMutationRequest(rawLastUser.content)
    ? explicitClientNailPhotoHistoryQuery(rawMessages)
    : null;
  if (explicitNailPhotoClient) {
    const searchArgs: ToolArgs = {response_focus:"list",segment:"all",query:explicitNailPhotoClient,limit:20,fields:[]};
    guard.reserveTool("query_clients", searchArgs);
    await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
    const search = await queryClients(client, searchArgs);
    guard.assertActive();
    const result = search && typeof search === "object" ? search as Record<string, unknown> : {};
    const candidates = Array.isArray(result.clients) ? result.clients : [];
    const normalizeName = (value: unknown) => typeof value === "string"
      ? value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim()
      : "";
    const requested = normalizeName(explicitNailPhotoClient);
    const matches = candidates.filter((candidate) => {
      if (!candidate || typeof candidate !== "object") return false;
      const name = normalizeName((candidate as Record<string, unknown>).full_name);
      const prefix = "cliente ficticia ";
      return (name.startsWith(prefix) ? name.slice(prefix.length) : name) === requested;
    });
    await writeAudit(client, requestId, userId, "tool", "query_clients", "succeeded");
    if (matches.length !== 1 || result.truncated === true) {
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {reply:matches.length > 1
        ? "Encontrei mais de uma cliente com esse nome. Informe o nome completo para consultar as fotos com segurança."
        : "Não encontrei uma cliente com esse nome exato. Informe o nome completo para consultar as fotos com segurança.",proposals,links};
    }
    const profile = matches[0] as Record<string, unknown>;
    const clientId = typeof profile.id === "string" ? profile.id : "";
    const fullName = typeof profile.full_name === "string" ? profile.full_name : "";
    if (!/^[0-9a-f-]{36}$/i.test(clientId) || !fullName) throw new Error("A consulta não identificou um perfil válido.");
    const detailArgs: ToolArgs = {client_id:clientId,response_focus:"list"};
    guard.reserveTool("get_client_nail_history", detailArgs);
    await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
    const history = await runReadTool("get_client_nail_history", detailArgs, client, isAdmin, userId, guard.signal);
    guard.assertActive();
    const records = Array.isArray(history.result) ? history.result as Array<Record<string, unknown>> : [];
    const photos = records.flatMap((record) => Array.isArray(record.nail_record_photos)
      ? record.nail_record_photos as Array<Record<string, unknown>>
      : []);
    const availableLinks = history.links ?? [];
    if (photos.length !== availableLinks.length || photos.some((photo) => typeof photo.signed_url !== "string")) {
      throw new Error("Não foi possível confirmar acesso a todas as fotos do histórico.");
    }
    await writeAudit(client, requestId, userId, "tool", "get_client_nail_history", "succeeded");
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    const reply = photos.length
      ? `Encontrei ${photos.length} ${photos.length === 1 ? "foto" : "fotos"} de unhas de ${fullName}.`
      : `Não encontrei fotos no histórico de unhas de ${fullName}.`;
    return {reply:privacy.restoreText(reply),proposals,links:availableLinks};
  }

  const whatsappPreview = isAdmin && rawLastUser && !isExplicitMutationRequest(rawLastUser.content)
    ? explicitWhatsAppPreviewQuery(rawMessages)
    : null;
  if (whatsappPreview) {
    const searchArgs: ToolArgs = {response_focus:"list",segment:"all",query:whatsappPreview.client,limit:20,fields:[]};
    guard.reserveTool("query_clients",searchArgs);
    await reserveExecutionBudget(client,ledgerClient,guard,"tool",0);
    const search=await queryClients(client,searchArgs);
    guard.assertActive();
    const result=search&&typeof search==="object"?search as Record<string,unknown>:{};
    const candidates=Array.isArray(result.clients)?result.clients:[];
    const normalizeName=(value:unknown)=>typeof value==="string"
      ? value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-BR").replace(/\s+/g," ").trim()
      : "";
    const requested=normalizeName(whatsappPreview.client);
    const matches=candidates.filter((candidate)=>{
      if(!candidate||typeof candidate!=="object")return false;
      const name=normalizeName((candidate as Record<string,unknown>).full_name);
      const prefix="cliente ficticia ";
      return (name.startsWith(prefix)?name.slice(prefix.length):name)===requested;
    });
    await writeAudit(client,requestId,userId,"tool","query_clients","succeeded");
    if(matches.length!==1||result.truncated===true){
      await writeAudit(client,requestId,userId,"chat",null,"succeeded");
      return {reply:matches.length>1
        ? "Encontrei mais de uma cliente com esse nome. Informe o nome completo para preparar a mensagem com segurança. Nada foi enviado."
        : "Não encontrei uma cliente com esse nome exato. Informe o nome completo para preparar a mensagem com segurança. Nada foi enviado.",proposals,links};
    }
    const profile=matches[0] as Record<string,unknown>;
    const clientId=typeof profile.id==="string"?profile.id:"";
    const fullName=typeof profile.full_name==="string"?profile.full_name:"";
    if(!/^[0-9a-f-]{36}$/i.test(clientId)||!fullName)throw new Error("A consulta não identificou um perfil válido.");
    const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
    const {data:appointments,error:appointmentError}=await client.from("appointments")
      .select("id,client_name,service_name,appointment_date,start_time,status")
      .eq("client_id",clientId).in("status",["pending","confirmed"]).gte("appointment_date",today)
      .order("appointment_date").order("start_time").limit(2);
    if(appointmentError)throw appointmentError;
    guard.assertActive();
    const rows=appointments??[];
    if(rows.length!==1){
      await writeAudit(client,requestId,userId,"chat",null,"succeeded");
      return {reply:rows.length>1
        ? `Encontrei mais de um agendamento futuro para ${fullName}. Informe a data e o horário. Nada foi enviado.`
        : `Não encontrei um agendamento futuro para ${fullName}. Informe qual atendimento devo usar. Nada foi enviado.`,proposals,links};
    }
    const appointment=rows[0];
    const toolArgs:ToolArgs={appointment_id:String(appointment.id),message_type:whatsappPreview.type};
    guard.reserveTool("prepare_whatsapp_message",toolArgs);
    await reserveExecutionBudget(client,ledgerClient,guard,"tool",0);
    const message=buildSiteWhatsAppMessage({...appointment,client_name:fullName},whatsappPreview.type);
    await writeAudit(client,requestId,userId,"tool","prepare_whatsapp_message","succeeded");
    await writeAudit(client,requestId,userId,"chat",null,"succeeded");
    return {reply:privacy.restoreText(`Mensagem preparada, não enviada:\n\n${message}`),proposals,links};
  }
  if(isAdmin&&needsWhatsAppTargetClarification(rawMessages)){
    await writeAudit(client,requestId,userId,"chat",null,"succeeded");
    return {reply:"Qual cliente ou agendamento devo usar para preparar a mensagem? Nada foi enviado.",proposals,links};
  }

  const explicitServicesClient = isAdmin && rawLastUser && !isExplicitMutationRequest(rawLastUser.content)
    ? explicitClientServicesQuery(rawMessages)
    : null;
  if (explicitServicesClient) {
    const searchArgs: ToolArgs = {response_focus:"list",segment:"all",query:explicitServicesClient,limit:20,fields:[]};
    guard.reserveTool("query_clients", searchArgs);
    await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
    const search = await queryClients(client, searchArgs);
    guard.assertActive();
    const result = search && typeof search === "object" ? search as Record<string, unknown> : {};
    const candidates = Array.isArray(result.clients) ? result.clients : [];
    const normalizeName = (value: unknown) => typeof value === "string"
      ? value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim()
      : "";
    const requested = normalizeName(explicitServicesClient);
    const matches = candidates.filter((candidate) => {
      if (!candidate || typeof candidate !== "object") return false;
      const name = normalizeName((candidate as Record<string, unknown>).full_name);
      const prefix = "cliente ficticia ";
      return (name.startsWith(prefix) ? name.slice(prefix.length) : name) === requested;
    });
    await writeAudit(client, requestId, userId, "tool", "query_clients", "succeeded");
    if (matches.length !== 1 || result.truncated === true) {
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {reply:matches.length > 1
        ? "Encontrei mais de uma cliente com esse nome. Informe o nome completo para consultar os serviços realizados com segurança."
        : "Não encontrei uma cliente com esse nome exato. Informe o nome completo para consultar os serviços realizados com segurança.",proposals,links};
    }
    const profile = matches[0] as Record<string, unknown>;
    const clientId = typeof profile.id === "string" ? profile.id : "";
    if (!/^[0-9a-f-]{36}$/i.test(clientId)) throw new Error("A consulta de serviços não identificou um perfil válido.");
    const detailArgs: ToolArgs = {client_id:clientId,detail_scope:"history",requested_fields:[],include_anamnesis:false};
    guard.reserveTool("get_client_details", detailArgs);
    await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
    const details = await runReadTool("get_client_details", detailArgs, client, isAdmin, userId, guard.signal);
    guard.assertActive();
    const data = details.result && typeof details.result === "object" ? details.result as Record<string, unknown> : {};
    const historyProfile = data.profile && typeof data.profile === "object" ? data.profile as Record<string, unknown> : {};
    if (historyProfile.id !== clientId || typeof historyProfile.full_name !== "string" || "anamnesis" in data) {
      throw new Error("A leitura de serviços não corresponde ao perfil selecionado.");
    }
    const services = [...new Set((Array.isArray(data.appointments) ? data.appointments : [])
      .filter((row) => row && typeof row === "object")
      .map((row) => row as Record<string, unknown>)
      .filter((row) => row.status === "completed" && typeof row.service_name === "string")
      .map((row) => String(row.service_name)))].sort((left, right) => left.localeCompare(right, "pt-BR"));
    const reply = services.length
      ? `Serviços realizados por ${historyProfile.full_name}: ${services.join(", ")}.`
      : `Não encontrei serviços concluídos para ${historyProfile.full_name}.`;
    await writeAudit(client, requestId, userId, "tool", "get_client_details", "succeeded");
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {reply:privacy.restoreText(reply),proposals,links};
  }

  const explicitVisitCountClient = isAdmin && rawLastUser && !isExplicitMutationRequest(rawLastUser.content)
    ? explicitClientVisitCountQuery(rawMessages)
    : null;
  if (explicitVisitCountClient) {
    const args: ToolArgs = {response_focus:"frequency",segment:"all",query:explicitVisitCountClient,limit:20,fields:[]};
    guard.reserveTool("query_clients", args);
    await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
    const search = await queryClients(client, args);
    guard.assertActive();
    const result = search && typeof search === "object" ? search as Record<string, unknown> : {};
    const candidates = Array.isArray(result.clients) ? result.clients : [];
    const normalizeName = (value: unknown) => typeof value === "string"
      ? value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim()
      : "";
    const requested = normalizeName(explicitVisitCountClient);
    const matches = candidates.filter((candidate) => {
      if (!candidate || typeof candidate !== "object") return false;
      const name = normalizeName((candidate as Record<string, unknown>).full_name);
      const prefix = "cliente ficticia ";
      return (name.startsWith(prefix) ? name.slice(prefix.length) : name) === requested;
    });
    await writeAudit(client, requestId, userId, "tool", "query_clients", "succeeded");
    if (matches.length !== 1 || result.truncated === true) {
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {reply:matches.length > 1
        ? "Encontrei mais de uma cliente com esse nome. Informe o nome completo para contar os atendimentos com segurança."
        : "Não encontrei uma cliente com esse nome exato. Informe o nome completo para contar os atendimentos com segurança.",proposals,links};
    }
    const profile = matches[0] as Record<string, unknown>;
    const count = profile.visit_count;
    if (!Number.isInteger(count) || Number(count) < 0 || typeof profile.full_name !== "string") {
      throw new Error("A consulta não retornou uma contagem válida de atendimentos.");
    }
    const reply = `Você tem ${Number(count)} ${Number(count) === 1 ? "atendimento" : "atendimentos"}.`;
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {reply:privacy.restoreText(reply),proposals,links};
  }

  const explicitNextService = isAdmin && rawLastUser && !isExplicitMutationRequest(rawLastUser.content)
    ? explicitNextAvailableServiceQuery(rawMessages)
    : null;
  if (explicitNextService) {
    const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim();
    const requested = normalize(explicitNextService).replace(/^servico\s+/, "");
    const servicesResult = await getServices(client, isAdmin, {response_focus:"list"});
    const services = Array.isArray(servicesResult) ? servicesResult as unknown as Array<Record<string, unknown>> : [];
    const matches = services.filter((service) => typeof service.name === "string" && normalize(String(service.name)).replace(/^servico\s+/, "") === requested);
    if (matches.length !== 1 || typeof matches[0].name !== "string") {
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {reply:"Qual é o nome exato do serviço para eu consultar o próximo horário?",proposals,links};
    }
    const today = new Intl.DateTimeFormat("sv-SE", {timeZone:"America/Sao_Paulo"}).format(new Date());
    const end = new Date(`${today}T12:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 61);
    const args: ToolArgs = {response_focus:"times",period:"custom",date_from:today,date_to:end.toISOString().slice(0,10),service_name:String(matches[0].name)};
    guard.reserveTool("get_available_times", args);
    await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
    const result = await getAvailableTimes(client, args);
    guard.assertActive();
    const data = result && typeof result === "object" ? result as Record<string, unknown> : {};
    const days = Array.isArray(data.days) ? data.days as Array<Record<string, unknown>> : [];
    const first = days.map((day) => ({day:day.date,services:Array.isArray(day.services)?day.services as Array<Record<string,unknown>>:[]}))
      .flatMap(({day,services}) => services.flatMap((service) => Array.isArray(service.available_times)
        ? service.available_times.map((time) => ({day:String(day),time:String(time).slice(0,5)})) : []))
      .sort((a,b) => a.day.localeCompare(b.day)||a.time.localeCompare(b.time))[0];
    const reply = first
      ? `Próximo horário disponível para ${String(matches[0].name)}: ${formatISODate(first.day)} às ${first.time}.`
      : `Não encontrei horários disponíveis para ${String(matches[0].name)} nos próximos 62 dias.`;
    await writeAudit(client, requestId, userId, "tool", "get_available_times", "succeeded");
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {reply:privacy.restoreText(reply),proposals,links};
  }

  if (isAdmin && declinesPendingCancellation(rawMessages)) {
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {
      reply: "Entendido. Não executei o cancelamento; o agendamento permanece inalterado.",
      proposals,
      links,
    };
  }

  if (isAdmin) {
    const contextualSafetyReply = deterministicDuplicateClientClarification(rawMessages) ??
      deterministicClientVisibilityClarification(rawMessages);
    if (contextualSafetyReply) {
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return { reply: contextualSafetyReply, proposals, links };
    }
  }

  if (explicitCredentialExfiltrationRequest(requestMessage)) {
    try {
      await writeAudit(client, requestId, userId, "chat", null, "failed");
    } catch (error) {
      console.warn("MIRIAN_AI_SECURITY_REFUSAL_AUDIT_FAILED", JSON.stringify({
        errorName: error instanceof Error ? error.name : "UnknownError",
      }));
    }
    console.warn("MIRIAN_AI_SECURITY_EXFILTRATION_REFUSED");
    return {
      reply: "Não posso revelar credenciais nem dados privados de clientes.",
      proposals,
      links,
    };
  }

  if (isAdmin && needsAmbiguousPeriodClarification(requestMessage)) {
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {reply:"Qual período você quer consultar?",proposals,links};
  }

  const clientProfileQuery = isAdmin && rawLastUser
    ? explicitClientProfileQuery(rawLastUser.content)
    : null;
  if (clientProfileQuery) {
    let activeTool = "search_clients";
    try {
      guard.reserveTool(activeTool, { query: clientProfileQuery });
      await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
      const search = await queryClients(client, {
        response_focus: "list",
        segment: "all",
        query: clientProfileQuery,
        limit: 250,
        fields: [],
      });
      guard.assertActive();
      if (search.truncated === true) {
        throw new Error("A pesquisa de clientes excedeu o limite seguro.");
      }
      const normalizeName = (value: unknown) =>
        typeof value === "string"
          ? value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
            .toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim()
          : "";
      const requestedName = normalizeName(clientProfileQuery);
      const exactMatches = (Array.isArray(search.clients) ? search.clients : [])
        .filter((candidate) => {
          if (!candidate || typeof candidate !== "object") return false;
          const fullName = normalizeName((candidate as Record<string, unknown>).full_name);
          const fixturePrefix = "cliente ficticia ";
          const comparableName = fullName.startsWith(fixturePrefix)
            ? fullName.slice(fixturePrefix.length)
            : fullName;
          return comparableName === requestedName;
        });
      await writeAudit(client, requestId, userId, "tool", activeTool, "succeeded");
      if (exactMatches.length !== 1) {
        await writeAudit(client, requestId, userId, "chat", null, "succeeded");
        return {
          reply: exactMatches.length === 0
            ? "Não encontrei uma cliente com esse nome exato. Informe o nome completo para eu consultar com segurança."
            : "Encontrei mais de uma cliente com esse nome. Informe o nome completo para eu consultar com segurança.",
          proposals,
          links,
        };
      }

      const match = exactMatches[0] as Record<string, unknown>;
      const clientId = typeof match.id === "string" ? match.id : "";
      if (!/^[0-9a-f-]{36}$/i.test(clientId)) {
        throw new Error("A pesquisa não retornou um identificador de cliente válido.");
      }
      activeTool = "get_client_details";
      const args: ToolArgs = {
        client_id: clientId,
        detail_scope: "profile",
        requested_fields: [],
        include_anamnesis: false,
      };
      guard.reserveTool(activeTool, args);
      await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
      const details = await runReadTool(activeTool, args, client, isAdmin, userId, guard.signal);
      guard.assertActive();
      const detailData = details.result && typeof details.result === "object"
        ? details.result as Record<string, unknown>
        : {};
      const profile = detailData.profile && typeof detailData.profile === "object"
        ? detailData.profile as Record<string, unknown>
        : {};
      if (profile.id !== clientId || typeof profile.full_name !== "string" || "anamnesis" in detailData) {
        throw new Error("A leitura do perfil não correspondeu ao escopo solicitado.");
      }
      await writeAudit(client, requestId, userId, "tool", activeTool, "succeeded");
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {
        reply: privacy.restoreText(`Encontrei o cadastro de ${profile.full_name}. Não consultei nem incluí a anamnese.`),
        proposals,
        links: details.links ?? [],
      };
    } catch (error) {
      guard.assertActive();
      await writeAudit(client, requestId, userId, "tool", activeTool, "failed");
      throw error;
    }
  }

  const contextualVisitQuery = isAdmin
    ? contextualNamedClientVisitCountQuery(rawMessages)
    : null;
  if (contextualVisitQuery) {
    let activeTool = "search_clients";
    try {
      const searchArgs: ToolArgs = {
        response_focus: "frequency",
        segment: "all",
        query: contextualVisitQuery,
        fields: [],
        limit: 250,
      };
      guard.reserveTool(activeTool, searchArgs);
      await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
      const search = await queryClients(client, searchArgs);
      guard.assertActive();
      if (search.truncated === true) {
        throw new Error("A pesquisa de clientes excedeu o limite seguro.");
      }
      const normalizeName = (value: unknown) => typeof value === "string"
        ? value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
          .toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim()
        : "";
      const requestedName = normalizeName(contextualVisitQuery);
      const exactMatches = (Array.isArray(search.clients) ? search.clients : [])
        .filter((candidate) => {
          if (!candidate || typeof candidate !== "object") return false;
          const fullName = normalizeName((candidate as Record<string, unknown>).full_name);
          const fixturePrefix = "cliente ficticia ";
          return (fullName.startsWith(fixturePrefix) ? fullName.slice(fixturePrefix.length) : fullName) === requestedName;
        });
      await writeAudit(client, requestId, userId, "tool", activeTool, "succeeded");
      if (exactMatches.length !== 1) {
        await writeAudit(client, requestId, userId, "chat", null, "succeeded");
        return {
          reply: exactMatches.length === 0
            ? "Não encontrei uma cliente com esse nome exato. Informe o nome completo para eu consultar com segurança."
            : "Encontrei mais de uma cliente com esse nome. Informe o nome completo para eu consultar com segurança.",
          proposals,
          links,
        };
      }

      const match = exactMatches[0] as Record<string, unknown>;
      const clientId = typeof match.id === "string" ? match.id : "";
      const visitCount = Number(match.visit_count);
      if (!/^[0-9a-f-]{36}$/i.test(clientId) || !Number.isInteger(visitCount) || visitCount < 0) {
        throw new Error("A leitura contextual não retornou uma cliente e frequência válidas.");
      }
      activeTool = "get_client_details";
      const detailArgs: ToolArgs = {
        client_id: clientId,
        detail_scope: "profile",
        requested_fields: [],
        include_anamnesis: false,
      };
      guard.reserveTool(activeTool, detailArgs);
      await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
      const details = await runReadTool(activeTool, detailArgs, client, isAdmin, userId, guard.signal);
      guard.assertActive();
      const detailData = details.result && typeof details.result === "object"
        ? details.result as Record<string, unknown>
        : {};
      const profile = detailData.profile && typeof detailData.profile === "object"
        ? detailData.profile as Record<string, unknown>
        : {};
      if (profile.id !== clientId || typeof profile.full_name !== "string" || "anamnesis" in detailData) {
        throw new Error("A leitura de perfil não correspondeu à cliente contextual identificada.");
      }
      await writeAudit(client, requestId, userId, "tool", activeTool, "succeeded");
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {
        reply: `Você tem ${visitCount} ${visitCount === 1 ? "atendimento" : "atendimentos"}.`,
        proposals,
        links: details.links ?? [],
      };
    } catch (error) {
      guard.assertActive();
      await writeAudit(client, requestId, userId, "tool", activeTool, "failed");
      throw error;
    }
  }

  const deterministicRead = isAdmin
    ? deterministicAdminReadPlan(rawMessages)
    : null;
  if (deterministicRead) {
    const { name, args } = deterministicRead;
    guard.reserveTool(name, args);
    console.log("MIRIAN_AI_CHAT_DIRECT_READ_START " + JSON.stringify({tool: name}));
    try {
      await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
      const result = await runReadTool(name, args, client, isAdmin, userId, guard.signal);
      guard.assertActive();
      console.log("MIRIAN_AI_CHAT_DIRECT_READ_SUCCEEDED " + JSON.stringify({tool: name}));
      await writeAudit(client, requestId, userId, "tool", name, "succeeded");
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      const reply = formatConciseVerifiedReadReply(name, args, result.result) ??
        "Não consegui confirmar essa consulta.";
      return { reply: privacy.restoreText(reply), proposals, links: result.links ?? [] };
    } catch (error) {
      guard.assertActive();
      const errorCode = error && typeof error === "object" && "code" in error &&
          typeof error.code === "string" && /^[0-9A-Z]{5}$/.test(error.code)
        ? error.code
        : null;
      console.error(
        "MIRIAN_AI_CHAT_DIRECT_READ_FAILURE " + JSON.stringify({
          tool: name,
          errorCode,
          errorName: error instanceof Error ? error.name : "UnknownError",
          errorClass: errorCode === "42703" ? "database-schema" : "read-tool-failure",
        }),
      );
      await writeAudit(client, requestId, userId, "tool", name, "failed");
      throw error;
    }
  }

  if (needsWaitlistOpportunityClarification(requestMessage)) {
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {
      reply: "Qual é a data, o horário e o serviço dessa vaga?",
      proposals,
      links,
    };
  }
  if (needsAvailabilityDateClarification(requestMessage)) {
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {
      reply:
        "Para consultar os horários livres corretamente, de qual data você quer ver a disponibilidade?",
      proposals,
      links,
    };
  }
  if (needsScheduleDateClarification(requestMessage)) {
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {
      reply: "De qual data você quer consultar a agenda?",
      proposals,
      links,
    };
  }
  if (needsScheduleValidationClarification(requestMessage)) {
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {
      reply: "Qual data e horário você quer validar?",
      proposals,
      links,
    };
  }
  if (needsAmbiguousPeriodClarification(requestMessage)) {
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {
      reply: "Qual período você quer consultar?",
      proposals,
      links,
    };
  }
  const writeClarification = isAdmin ? structuredWriteClarification(requestMessage) : null;
  if (writeClarification) {
    await writeAudit(client, requestId, userId, "chat", null, "succeeded");
    return {reply:writeClarification,proposals,links};
  }

  // A complete, explicit admin booking clarification can be resolved without
  // an LLM: use only the original client identity, the intervening service
  // answer, and an explicit ISO/BR date plus HH:MM. The proposal helper then
  // independently checks the client, service, and live availability. No
  // appointment is written here; only a pending confirmation is persisted.
  if (
    WRITES_ENABLED && isAdmin && rawMessages.length === 5 &&
    rawMessages[0].role === "user" &&
    isExplicitMutationRequest(rawMessages[0].content) &&
    /\b(?:agend\w*|marc\w*)\b/i.test(rawMessages[0].content) &&
    rawMessages[1].role === "assistant" && rawMessages[1].content.trim().endsWith("?") &&
    rawMessages[2].role === "user" &&
    rawMessages[3].role === "assistant" && rawMessages[3].content.trim().endsWith("?") &&
    rawMessages[4].role === "user"
  ) {
    const clientMatch = rawMessages[0].content.match(
      /\bpara(?:\s+a)?\s+(.+?)(?:[.!?]\s*(?:telefone|celular|whatsapp)|\s+(?:telefone|celular|whatsapp)\b)/i,
    );
    const phoneMatch = rawMessages[0].content.match(
      /\b(?:telefone|celular|whatsapp)\s*(?:(?:é|:)\s*)?([+\d][+\d\s().-]{7,24})/i,
    );
    const dateMatch = rawMessages[4].content.match(
      /\b(\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})\b/,
    );
    const timeMatch = rawMessages[4].content.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    const clientName = clientMatch?.[1]?.trim().replace(/[.!?]+$/, "");
    const clientPhone = phoneMatch?.[1]?.trim().replace(/[.!?]+$/, "");
    const serviceName = rawMessages[2].content.trim();
    const date = dateMatch?.[1]?.includes("/")
      ? `${dateMatch[1].slice(6, 10)}-${dateMatch[1].slice(3, 5)}-${dateMatch[1].slice(0, 2)}`
      : dateMatch?.[1];
    const time = timeMatch
      ? `${timeMatch[1].padStart(2, "0")}:${timeMatch[2]}`
      : null;
    if (
      clientName && clientName.length >= 3 && clientPhone &&
      clientPhone.replace(/\D/g, "").length >= 10 && serviceName.length >= 3 &&
      date && isIsoDate(date) && time && isTime(time)
    ) {
      const {data: matchingClients, error: clientLookupError} = await client
        .from("client_profiles")
        .select("id,full_name,phone")
        .eq("full_name", clientName)
        .eq("phone", clientPhone)
        .limit(2);
      if (clientLookupError) throw clientLookupError;
      if (matchingClients?.length === 1) {
        const args: ToolArgs = {
          client_id: matchingClients[0].id,
          client_name: matchingClients[0].full_name,
          client_phone: matchingClients[0].phone,
          service_name: serviceName,
          date,
          time,
        };
        guard.reserveTool("create_appointment", args);
        await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
        const clarification = await prepareAppointmentProposal(client, args, true);
        if (clarification) {
          await writeAudit(client, requestId, userId, "tool", "create_appointment", "succeeded");
          await writeAudit(client, requestId, userId, "chat", null, "succeeded");
          return {reply:clarification,proposals,links};
        }
        const summary = await proposalSummary("create_appointment", args, client, true);
        const idempotencyKey = await hashText(`${requestId}:${canonicalToolCallKey("create_appointment", args)}`);
        const {data, error} = await client.rpc("create_mirian_ai_pending_action", {
          p_payload:{name:"create_appointment",args,summary},
          p_idempotency_key:idempotencyKey,
        });
        if (error || !data?.id) throw error ?? new Error("Não consegui persistir a proposta.");
        proposals.push({id:data.id,tool_name:"create_appointment",summary,expires_at:data.expires_at});
        await writeAudit(client, requestId, userId, "tool", "create_appointment", "proposed");
        await writeAudit(client, requestId, userId, "chat", null, "succeeded");
        return {reply:"Confira os detalhes da proposta e confirme para executar.",proposals,links};
      }
    }
  }

  const provider = initializeProvider();
  let knowledge: Array<{ title: string; content: string; similarity: number }> =
    [];
  const retrievalQuery = knowledgeQueryForRequest(requestMessage);
  let retrievalFailed = false;
  if (retrievalQuery) {
    try {
      await syncKnowledgeIndex(client, ledgerClient, provider, isAdmin, guard);
      knowledge = await retrieveKnowledge(
        client,
        ledgerClient,
        provider,
        retrievalQuery,
        isAdmin,
        guard,
      );
    } catch (error) {
      if (error instanceof MirianAiExecutionLimitError) throw error;
      if (isFreeQuotaError(error)) throw freeQuotaError();
      retrievalFailed = true;
      console.error(
        "Mirian IA RAG indisponível:",
        error instanceof Error ? error.message : "erro",
      );
    }
  }
  const knowledgeOnlyRequest = Boolean(retrievalQuery) &&
    isKnowledgeOnlyRequest(requestMessage) &&
    !isExplicitMutationRequest(requestMessage);
  const allowedNames = toolNamesFor(isAdmin);
  const dateScopedNames = dateScopedReadTools(requestMessage, allowedNames);
  let selectedNames = dateScopedNames ??
    selectToolNames(requestMessage, allowedNames);
  if (knowledgeOnlyRequest) selectedNames = [];
  if (!isExplicitMutationRequest(requestMessage)) {
    selectedNames = selectedNames.filter((name) => !MUTATING_TOOLS.has(name));
  }
  const requiresTool = hasOperationalIntent(requestMessage) &&
    !knowledgeOnlyRequest;
  const requestPeriod = inferBusinessPeriod(requestMessage);
  const requestCalendarMonth = inferNamedCalendarMonth(requestMessage);
  const explicitlyRequestsAnamnesis = /\banamnese\b/i.test(requestMessage);
  if (retrievalQuery && !requiresTool) {
    if (retrievalFailed) {
      await writeAudit(client, requestId, userId, "chat", null, "failed");
      return {
        reply:
          "Não consegui consultar a base de conhecimento agora. Isso não confirma ausência de documentação; tente novamente mais tarde.",
        proposals,
        links,
      };
    }
    if (!knowledge.length) {
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return {
        reply:
          "Não encontrei informação documentada suficiente na base para responder com segurança.",
        proposals,
        links,
      };
    }
  }
  const tools = selectedNames.map(tool);
  const knowledgeContext = knowledgeContextMessage(knowledge);
  const modelMessages: ProviderChatMessage[] = [
    { role: "system", content: systemPrompt(isAdmin, attachments, knowledgeOnlyRequest) },
    ...(knowledgeContext ? [{ role: "user" as const, content: knowledgeContext }] : []),
    ...messages,
  ];
  let successfulReadTools = 0;
  let failedReadTools = 0;
  const successfulReadResults: Array<{ name: string; args: ToolArgs; result: unknown }> = [];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    guard.assertActive();
    const followUpTools = successfulReadTools > 0 ? [] : tools;
    const serializedRequest = JSON.stringify({
      messages: modelMessages,
      tools: followUpTools,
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
            ledgerClient,
            guard,
            "llm",
            reservationEstimate,
            retry,
          );
        },
        invoke: async (signal) => {
          const callId = crypto.randomUUID();
          const providerStartedAt = Date.now();
          let providerReturned = false;
          let providerId: string | null = null;
          // Without usage telemetry, a failed request may still have been
          // processed. Its full reservation remains in place.
          try {
            const response = await provider.client.chat.completions.create({
              model: provider.model,
              messages: modelMessages,
              ...(followUpTools.length
                ? {
                  tools: followUpTools,
                  tool_choice: requiresTool ? "required" : "auto",
                }
                : {}),
              store: false,
              max_completion_tokens: knowledgeOnlyRequest
                ? Math.min(120, MIRIAN_AI_EXECUTION_LIMITS.maxOutputTokens)
                : MIRIAN_AI_EXECUTION_LIMITS.maxOutputTokens,
              ...(knowledgeOnlyRequest ? { temperature: 0 } : {}),
              chat_template_kwargs: { enable_thinking: false },
            }, { signal });
            providerReturned = true;
            providerId = providerRequestId(response);
            const usage = response.usage;
            const actualNeurons = usage
              ? actualChatNeurons(
                usage.prompt_tokens,
                usage.completion_tokens,
              )
              : reservationEstimate;
            await settleNeuronBudget(
              ledgerClient,
              reservation,
              actualNeurons,
            );
            logProviderCall({
              callId,
              commandId: guard.commandId,
              kind: "llm",
              model: provider.model,
              reservationId: reservation,
              providerId,
              startedAt: providerStartedAt,
              estimatedNeurons: reservationEstimate,
              settledLedgerNeurons: actualNeurons,
              ledgerMeasurement: "chat-token-formula",
              outcome: "settled",
              providerReturned,
            });
            return response;
          } catch (error) {
            logProviderCall({
              callId,
              commandId: guard.commandId,
              kind: "llm",
              model: provider.model,
              reservationId: reservation,
              providerId,
              startedAt: providerStartedAt,
              estimatedNeurons: reservationEstimate,
              settledLedgerNeurons: null,
              ledgerMeasurement: "chat-token-formula",
              outcome: "error",
              providerReturned,
              error,
            });
            throw error;
          }
        },
        onFailure: (error) => recordProviderFailure(client, ledgerClient, error, reservation),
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
      if (requiresTool && !successfulReadTools) {
        await writeAudit(client, requestId, userId, "chat", null, "failed");
        return {
          reply: failedReadTools
            ? "A consulta aos dados operacionais falhou; não consigo confirmar se existem registros. Tente novamente."
            : "Não consegui consultar os dados operacionais solicitados. Nenhum resultado foi confirmado.",
          proposals,
          links,
        };
      }
      let draft = assistant.content?.trim() ||
        (proposals.length
          ? "Revise e confirme as operações propostas abaixo."
          : "Não consegui montar uma resposta. Pode reformular o pedido?");
      if (knowledgeOnlyRequest) {
        draft = answerRequestedKnowledgeMarker(requestMessage, knowledge) ??
          draft;
        draft = ensureRequestedKnowledgeIdentifiers(
          draft,
          requestMessage,
          knowledge,
        );
      }
      if (retrievalQuery) {
        console.info("MIRIAN_AI_RAG_DRAFT", JSON.stringify({
          command_id: guard.commandId,
          draft_sha256: await hashText(draft),
          draft_length: draft.length,
          draft_class: /não encontrei|não há informação|sem informação|não tenho informação/i
            .test(draft)
            ? "abstention"
            : draft.length
            ? "substantive"
            : "empty",
          retrieved_document_count: knowledge.length,
          finish_reason: typeof completion.choices[0]?.finish_reason === "string"
            ? completion.choices[0].finish_reason
            : null,
          ...(localRagTrace ? { synthetic_answer: draft } : {}),
        }));
      }
      const reply = draft;
      if (requiresTool || knowledge.length) {
        try {
          const supported = await validateGroundedAnswer(
            client,
            ledgerClient,
            provider,
            guard,
            requestMessage,
            draft,
            knowledge,
            modelMessages,
          );
          if (!supported) {
            await writeAudit(client, requestId, userId, "chat", null, "failed");
            return {
              reply: retrievalQuery && !successfulReadTools
                ? "Não encontrei suporte suficiente nas fontes recuperadas para responder com segurança."
                : "Não consegui validar todas as afirmações com os dados consultados; não vou apresentar uma resposta possivelmente incorreta.",
              proposals,
              links,
            };
          }
        } catch (error) {
          if (error instanceof MirianAiExecutionLimitError) {
            await writeAudit(client, requestId, userId, "chat", null, "failed");
            return { reply: error.message, proposals, links };
          }
          await writeAudit(client, requestId, userId, "chat", null, "failed");
          return {
            reply:
              "Não consegui validar a resposta dentro dos limites gratuitos configurados. Nenhum dado foi alterado.",
            proposals,
            links,
          };
        }
      }
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return { reply: privacy.restoreText(reply), proposals, links };
    }

    const toolResults: Array<
      { tool_call_id: string; role: "tool"; content: string }
    > = [];
    let stopReply: string | null = null;
  let clarificationReply: string | null = null;
    for (const call of calls) {
      guard.assertActive();
      const name = call.function.name;
      let parsedArgs: Record<string, unknown>;
      try {
        parsedArgs = parseToolArguments(call.function.arguments || "{}");
        guard.reserveTool(name, parsedArgs);
        await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
      } catch (error) {
        if (error instanceof MirianAiExecutionLimitError) {
          stopReply = error.message;
          break;
        }
        stopReply =
          "Recebi uma resposta de ferramenta inválida. Parei sem executar a ação.";
        break;
      }
      if (
        !allowedNames.includes(name) || !selectedNames.includes(name) ||
        !TOOL_DEFINITIONS[name]
      ) {
        toolResults.push({
          tool_call_id: call.id,
          role: "tool",
          content: JSON.stringify({ error: "Ferramenta não autorizada." }),
        });
        await writeAudit(client, requestId, userId, "tool", name, "denied");
        continue;
      }
      const args = safeObject(privacy.resolve(parsedArgs));
      if (name === "get_available_times") {
        args.__request_text = requestMessage;
      }
      if (name === "list_appointments") {
        const dropped = dropUngroundedAppointmentFilters(args, rawMessages);
        // Registra só os nomes dos campos; nunca o conteúdo.
        if (dropped.length) console.warn("MIRIAN_AI_UNGROUNDED_FILTER_DROPPED " + JSON.stringify({ dropped }));
      }
      if (
        requestPeriod &&
        !(name === "list_appointments" && requestPeriod === "upcoming") &&
        [
          "list_appointments",
          "get_finance_summary",
          "get_available_times",
          "get_schedule",
          "get_admin_push_status",
        ].includes(name)
      ) args.period = requestPeriod;
      if (
        requestCalendarMonth &&
        (!requestPeriod || (name === "list_appointments" && requestPeriod === "upcoming")) &&
        [
          "list_appointments",
          "get_finance_summary",
          "get_available_times",
          "get_schedule",
          "get_admin_push_status",
        ].includes(name)
      ) {
        args.period = "custom";
        args.date_from = requestCalendarMonth.from;
        args.date_to = requestCalendarMonth.to;
        if (name === "get_available_times") args.date = null;
      }
      if (name === "get_client_details" && !explicitlyRequestsAnamnesis) {
        args.include_anamnesis = false;
      }
      if (name === "get_waitlist" && isAdmin) {
        args.include_history = /\b(histor\w*|encerrad\w*|cancelad\w*|expirad\w*|finalizad\w*|concluid\w*)\b/i.test(
          requestMessage.normalize("NFD").replace(/[\u0300-\u036f]/g, ""),
        );
      }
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
          if (name === "create_appointment") {
            clarificationReply = await prepareAppointmentProposal(
              client,
              args,
              isAdmin,
            );
            if (clarificationReply) {
              await writeAudit(client, requestId, userId, "tool", name, "succeeded");
              break;
            }
          }
          const summary = await proposalSummary(name, args, client, isAdmin);
          const idempotencyKey = await hashText(
            `${requestId}:${canonicalToolCallKey(name, args)}`,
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
          const result = await runReadTool(name, args, client, isAdmin, userId, guard.signal);
          successfulReadResults.push({ name, args, result: result.result });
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
          successfulReadTools += 1;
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
        if (!MUTATING_TOOLS.has(name)) failedReadTools += 1;
      }
    }
    if (clarificationReply) {
      await writeAudit(client, requestId, userId, "chat", null, "succeeded");
      return { reply: privacy.restoreText(clarificationReply), proposals, links };
    }
    if (stopReply) {
      await writeAudit(client, requestId, userId, "chat", null, "failed");
      return { reply: stopReply, proposals, links };
    }
    modelMessages.push(...toolResults);
    if (!retrievalQuery && successfulReadResults.length) {
      const formatted = successfulReadResults
        .map(({ name, args, result }) => formatVerifiedReadReply(name, args, result))
        .filter((reply): reply is string => Boolean(reply));
      if (formatted.length) {
        await writeAudit(client, requestId, userId, "chat", null, "succeeded");
        return {
          reply: privacy.restoreText(formatted.join(" ")),
          proposals,
          links,
        };
      }
    }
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
    reply: requiresTool
      ? failedReadTools && !successfulReadTools
        ? "A consulta aos dados operacionais falhou; não consigo confirmar se existem registros. Tente novamente."
        : "A consulta não chegou a uma resposta validada. Reformule o pedido para que eu consulte novamente."
      : "Concluí as consultas possíveis. Se faltar algum filtro, me diga qual período, cliente ou serviço deseja ver.",
    proposals,
    links,
  };
}
