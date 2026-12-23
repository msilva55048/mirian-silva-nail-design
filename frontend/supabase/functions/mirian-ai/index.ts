import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createMirianAiProvider } from "../_shared/aiProvider.ts";
import { formatConciseVerifiedReadReply } from "../_shared/responseFormatter.ts";
import { asksForWrite, CONSULT_ONLY_REPLY } from "../_shared/consultOnly.ts";
import { aiJsonResponse, readUtf8Json } from "../_shared/responseEncoding.ts";
import { MirianAiExecutionGuard, MirianAiExecutionLimitError } from "../_shared/executionGuard.ts";
import {
  classifyAdminCheckFailure,
  classifyUserValidationFailure,
} from "../_shared/authClassification.ts";
import { isReadOnlyNetworkRequestAllowed } from "../_shared/readOnlyNetworkPolicy.ts";
import { isReadOnlyToolAllowed } from "../_shared/readOnlyToolPolicy.ts";
import { transientInfrastructureStatus } from "../_shared/infrastructureFailure.ts";
import { createLocalFaultError, localFaultForRequest } from "../_shared/localFaultInjection.ts";
import {
  answerAdminConsult,
  readOnlyAdminPlan,
  readOnlyQuestionClarification,
} from "./adminPlans.ts";
import { handleChat } from "./chat.ts";
import { handleConfirmation } from "./confirmation.ts";
import { freeQuotaError, isFreeQuotaError } from "./providerLedger.ts";
import { runReadTool } from "./readTools.ts";
import { formatVerifiedReadReply } from "./replies.ts";
import { authRequestDiagnostic } from "./requestAuth.ts";
import {
  allowedOrigins,
  corsHeaders,
  effectiveRuntimeVersion,
  localSupabaseRuntime,
  MIRIAN_AI_SOURCE_DIGEST,
  MIRIAN_AI_SOURCE_IDENTITY_STATUS,
  READ_ONLY_REAL_DATA_TEST,
  WRITES_ENABLED,
} from "./runtime.ts";
import { safeObject, textArg } from "./toolArguments.ts";
import { type ChatMessage, type ToolResult } from "./types.ts";

export const MAX_MESSAGES = 12;
export const MAX_MESSAGE_LENGTH = 4_000;

const handleRequest = async (request: Request) => {
  const origin = request.headers.get("Origin") ?? "";
  const responseHeaders = new Headers(corsHeaders);
  if (allowedOrigins.has(origin)) {
    responseHeaders.set("Access-Control-Allow-Origin", origin);
  }
  const responseJson = (body: unknown, status = 200) => {
    const version = effectiveRuntimeVersion;
    responseHeaders.set("X-Mirian-AI-Function-Version", version);
    if (localSupabaseRuntime || READ_ONLY_REAL_DATA_TEST) {
      responseHeaders.set(
        "X-Mirian-AI-Source-Identity-Status",
        MIRIAN_AI_SOURCE_IDENTITY_STATUS,
      );
    }
    if (MIRIAN_AI_SOURCE_DIGEST) {
      responseHeaders.set("X-Mirian-AI-Source-SHA256", MIRIAN_AI_SOURCE_DIGEST);
    }
    responseHeaders.set(
      "Access-Control-Expose-Headers",
      "X-Mirian-AI-Function-Version, X-Mirian-AI-Source-SHA256, X-Mirian-AI-Source-Identity-Status",
    );
    const taggedBody = body && typeof body === "object" && !Array.isArray(body)
      ? {
        ...body as Record<string, unknown>,
        mirian_ai_version: version,
        mirian_ai_source_sha256: MIRIAN_AI_SOURCE_DIGEST,
      }
      : {
        result: body,
        mirian_ai_version: version,
        mirian_ai_source_sha256: MIRIAN_AI_SOURCE_DIGEST,
      };
    return aiJsonResponse(taggedBody, status, responseHeaders);
  };
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: responseHeaders });
  }
  if (request.method !== "POST") {
    return responseJson({ error: "Método não permitido." }, 405);
  }
  let body: Record<string, unknown>;
  try {
    body = safeObject(await readUtf8Json(request));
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
    signal: READ_ONLY_REAL_DATA_TEST ? undefined : request.signal,
  });
  let commandClient: SupabaseClient | null = null;
  let ledgerClient: SupabaseClient | null = null;
  let commandStarted = false;
  let commandStatus:
    | "completed"
    | "cancelled"
    | "failed"
    | "limited"
    | "timed_out" = "failed";
  let localInjectedFaultStatus:503|504|null=null;
  let diagnosticStage = "handler_start";
  try {
    console.log("MIRIAN_AI_HANDLER_START");
    const authorization = request.headers.get("Authorization") ?? "";
    const token = authorization.replace(/^Bearer\s+/i, "").trim();
    if (token) authRequestDiagnostic(request, token);
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!token || !supabaseUrl || !anonKey) {
      return responseJson(
        { error: "Entre na sua conta para usar a Mirian IA." },
        401,
      );
    }
    let faultInjectionAdminAuthorized = false;
    const client = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        headers: { Authorization: `Bearer ${token}` },
        fetch: (input, init = {}) => {
          const requestUrl = new URL(input instanceof Request ? input.url : input.toString());
          const requestMethod = (init.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
          const resolvedFault = localFaultForRequest({
            localRuntime:localSupabaseRuntime && Deno.env.get("SUPABASE_URL") === supabaseUrl,
            adminAuthorized:faultInjectionAdminAuthorized,
            scenarioId:request.headers.get("x-mirian-ai-local-fault-case"),
            method:requestMethod,
            pathname:requestUrl.pathname,
          });
          if (resolvedFault) {
            localInjectedFaultStatus=resolvedFault.fault==="timeout"?504:503;
            console.log("MIRIAN_AI_LOCAL_FAULT_INJECTED", JSON.stringify({
              scenarioId:resolvedFault.scenarioId,method:requestMethod,path:requestUrl.pathname,fault:resolvedFault.fault,
            }));
            return Promise.reject(createLocalFaultError(resolvedFault.fault));
          }
          if (READ_ONLY_REAL_DATA_TEST) {
            const method = requestMethod;
            if (
              requestUrl.origin !== new URL(supabaseUrl).origin ||
              !isReadOnlyNetworkRequestAllowed(method, requestUrl.pathname)
            ) {
              throw new Error("Read-only real-data test blocked a non-allowlisted request.");
            }
            return fetch(input, { ...init, signal: AbortSignal.timeout(10_000) })
              .catch((error: unknown) => {
                const cause = error instanceof Error && "cause" in error
                  ? (error as Error & { cause?: unknown }).cause
                  : null;
                const causeRecord = cause && typeof cause === "object"
                  ? cause as Record<string, unknown>
                  : {};
                console.log("MIRIAN_AI_READ_ONLY_FETCH_FAILED", JSON.stringify({
                  method,
                  path: requestUrl.pathname,
                  name: error instanceof Error ? error.name : "unknown",
                  causeName: cause instanceof Error ? cause.name : null,
                  causeMessage: cause instanceof Error ? cause.message.slice(0, 320) : null,
                  causeCode: typeof causeRecord.code === "string" &&
                      /^[A-Z0-9_]{1,40}$/.test(causeRecord.code)
                    ? causeRecord.code
                    : null,
                }));
                throw error;
              });
          }
          const signals = [
            request.signal,
            guard.signal,
            init.signal,
          ].filter((
            signal,
          ): signal is AbortSignal => Boolean(signal));
          return fetch(input, { ...init, signal: AbortSignal.any(signals) });
        },
      },
    });
    diagnosticStage = "supabase_user_authentication";
    const authLookupStartedAt = Date.now();
    // Sai junto com a validação do login; só é usado depois que o login for aceito.
    const earlyAdminCheck = Promise.resolve(client.rpc("is_admin")).then((result) => result, () => null);
    let { data: userData, error: authError } = await client.auth.getUser(token);
    if (
      READ_ONLY_REAL_DATA_TEST &&
      authError &&
      classifyUserValidationFailure(authError).kind === "communication"
    ) {
      console.warn("MIRIAN_AI_AUTH_TRANSIENT_RETRY", JSON.stringify({attempt: 2}));
      await new Promise((resolve) => setTimeout(resolve, 350));
      ({ data: userData, error: authError } = await client.auth.getUser(token));
    }
    if (authError || !userData.user) {
      if (READ_ONLY_REAL_DATA_TEST) {
        console.log("MIRIAN_AI_AUTH_REJECTED", JSON.stringify({
          status: authError?.status ?? null,
          code: authError?.code ?? null,
          name: authError?.name ?? null,
          elapsedMs: Date.now() - authLookupStartedAt,
          userReturned: Boolean(userData.user),
        }));
      }
      const classification = classifyUserValidationFailure(authError);
      return responseJson(
        { error: classification.kind === "communication"
          ? "Não foi possível validar a sessão por falha de comunicação com o Supabase Auth. Tente novamente."
          : classification.kind === "validation-unavailable"
          ? "O Supabase Auth não confirmou a sessão; tente novamente."
          : "O Supabase Auth rejeitou o token. A sessão pode ter expirado ou sido invalidada; entre novamente." },
        classification.httpStatus,
      );
    }
    console.log("MIRIAN_AI_AUTH_VALID", JSON.stringify({userReturned: true, elapsedMs: Date.now() - authLookupStartedAt}));    const userId = userData.user.id;
    diagnosticStage = "admin_authorization";
    let adminResult: Awaited<ReturnType<typeof client.rpc>>;
    try {
      adminResult = await earlyAdminCheck ?? await client.rpc("is_admin");
    } catch (error) {
      const record = error && typeof error === "object" ? error as Record<string, unknown> : {};
      const errorName = typeof record.name === "string" ? record.name : "";
      if (
        !READ_ONLY_REAL_DATA_TEST ||
        !["TypeError", "TimeoutError", "AbortError", "AuthRetryableFetchError"].includes(errorName)
      ) throw error;
      console.warn("MIRIAN_AI_ADMIN_CHECK_TRANSIENT_RETRY", JSON.stringify({attempt: 2, errorName}));
      await new Promise((resolve) => setTimeout(resolve, 350));
      adminResult = await client.rpc("is_admin");
    }
    const { data: adminData, error: adminError } = adminResult;
    if (adminError) {
      const classification = classifyAdminCheckFailure(adminError);
      return responseJson(
        { error: classification.kind === "invalid-token"
          ? "O token não foi aceito ao validar as permissões. Entre novamente."
          : "Não foi possível consultar o serviço de autorização. Tente novamente." },
        classification.httpStatus,
      );
    }    const isAdmin = adminData === true;
    faultInjectionAdminAuthorized = isAdmin;
    console.log(isAdmin ? "MIRIAN_AI_ADMIN_AUTHORIZED" : "MIRIAN_AI_ADMIN_NOT_AUTHORIZED");

    // A Mirian IA é exclusiva da administradora: nenhum modo é atendido para clientes,
    // e a recusa acontece antes de abrir comando, gastar cota ou chamar o provider.
    if (!isAdmin) {
      return responseJson({ error: "A Mirian IA é exclusiva da administradora." }, 403);
    }
    if (!WRITES_ENABLED && body.mode === "confirm") {
      return responseJson({ error: CONSULT_ONLY_REPLY }, 403);
    }

    // Somente consulta: responde direto do banco e encerra aqui. Não abre comando,
    // não grava registro, não chama modelo e não prepara nenhuma alteração.
    if (!WRITES_ENABLED && !READ_ONLY_REAL_DATA_TEST) {
      const reply = (text: string) => responseJson({ reply: text, proposals: [], links: [] });
      if (body.mode === "cancel") return reply("Comando interrompido.");
      if (body.mode !== "chat") return responseJson({ error: CONSULT_ONLY_REPLY }, 403);
      const messages = Array.isArray(body.messages) ? body.messages as ChatMessage[] : [];
      const question = [...messages].reverse().find((item) => item.role === "user");
      if (!question) return responseJson({ error: "Modo de solicitação inválido." }, 400);
      if (Array.isArray(body.attachments) && body.attachments.length) return reply(CONSULT_ONLY_REPLY);
      if (asksForWrite(question.content)) return reply(CONSULT_ONLY_REPLY);
      diagnosticStage = "readonly_consult";
      const consulted = await answerAdminConsult(messages, client);
      console.log("MIRIAN_AI_CONSULT_TIMING", JSON.stringify({ answered: Boolean(consulted), totalMs: Date.now() - authLookupStartedAt }));
      return reply(consulted ?? "Ainda não entendi essa pergunta. Tente dizer o que quer saber e de qual dia ou cliente, como: quem vem amanhã?");
    }
    if (READ_ONLY_REAL_DATA_TEST) {
      if (body.mode === "auth_probe") {
        return isAdmin
          ? responseJson({ authenticated: true, administrator: true })
          : responseJson({ error: "Sua conta não tem permissão administrativa." }, 403);
      }
      const messages = Array.isArray(body.messages) ? body.messages as ChatMessage[] : [];
      const attachments = Array.isArray(body.attachments) ? body.attachments : [];
      if (isAdmin && body.mode === "chat" && attachments.length === 0) {
        const question = [...messages].reverse().find((item) => item.role === "user");
        if (question && !asksForWrite(question.content)) {
          diagnosticStage = "readonly_consult";
          const consulted = await answerAdminConsult(messages, client);
          console.log("MIRIAN_AI_CONSULT_TIMING", JSON.stringify({answered: Boolean(consulted), totalMs: Date.now() - authLookupStartedAt}));
          if (consulted) return responseJson({reply: consulted, proposals: [], links: []});
        }
      }
      const plan = body.mode === "chat" && attachments.length === 0
        ? readOnlyAdminPlan(messages)
        : null;
      if (!isAdmin) {
        return responseJson({ error: "Sua conta não tem permissão administrativa." }, 403);
      }
      const lastQuestion = [...messages].reverse().find((item) => item.role === "user");
      if (body.mode === "chat" && lastQuestion && asksForWrite(lastQuestion.content)) {
        return responseJson({ reply: CONSULT_ONLY_REPLY, proposals: [], links: [] });
      }
      if (!plan || !isReadOnlyToolAllowed(plan.name, plan.args)) {
        const clarification = readOnlyQuestionClarification(messages);
        if (clarification) return responseJson({reply: clarification, proposals: [], links: []});
        return responseJson({ error: "Ainda não entendi essa pergunta. Tente dizer o que quer saber e de qual dia ou cliente, como: quem vem amanhã?" }, 400);
      }
      diagnosticStage = "readonly_tool_execution";
      console.log("MIRIAN_AI_READ_ONLY_TOOL_START", JSON.stringify({tool: plan.name}));
      let result: ToolResult;
      try {
        result = await runReadTool(plan.name, plan.args, client, true, userId, guard.signal);
      } catch (error) {
        const record = error && typeof error === "object" ? error as Record<string, unknown> : {};
        const rawMessage = typeof record.message === "string"
          ? record.message
          : typeof error === "string" ? error : "";
        const messageClass = /timeout|network|fetch|connection|socket|connect|abort/i.test(rawMessage)
          ? "transport"
          : /permission|jwt|rls|not allowed/i.test(rawMessage)
          ? "authorization"
          : /does not exist|schema cache|invalid input|parse|operator/i.test(rawMessage)
          ? "query-or-schema"
          : rawMessage ? "other" : "none";
        const constructorName = error && typeof error === "object"
          ? Object.getPrototypeOf(error)?.constructor?.name
          : typeof error;
        console.error("MIRIAN_AI_READ_ONLY_TOOL_FAILURE", JSON.stringify({
          tool: plan.name,
          name: typeof record.name === "string" ? record.name : null,
          code: typeof record.code === "string" && /^[A-Z0-9_]{1,40}$/.test(record.code) ? record.code : null,
          status: Number.isInteger(record.status) ? record.status : null,
          constructor: typeof constructorName === "string" && /^[A-Za-z0-9_$]{1,40}$/.test(constructorName) ? constructorName : "other",
          messageClass,
        }));
        throw error;
      }
      const resultValue = result.result && typeof result.result === "object" && !Array.isArray(result.result)
        ? result.result as Record<string, unknown>
        : null;
      if (typeof resultValue?.clarification_required === "string") {
        return responseJson({reply: resultValue.clarification_required, proposals: [], links: []});
      }
      const reply = formatConciseVerifiedReadReply(plan.name, plan.args, result.result) ??
        formatVerifiedReadReply(plan.name, plan.args, result.result);
      if (!reply) return responseJson({ error: "Não foi possível formatar a resposta verificada." }, 502);
      return responseJson({reply, proposals: [], links: []});
    }
    if (!READ_ONLY_REAL_DATA_TEST && (body.mode === "chat" || body.mode === "confirm")) {
      const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if (!serviceRoleKey) {
        return responseJson({error:"O ledger privado de execução está indisponível."},503);
      }
      ledgerClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: {persistSession:false,autoRefreshToken:false},
        global: {
          fetch: (input, init = {}) => {
            const requestUrl = new URL(input instanceof Request ? input.url : input.toString());
            const requestMethod = (init.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
            const resolvedFault = localFaultForRequest({
              localRuntime:localSupabaseRuntime && Deno.env.get("SUPABASE_URL") === supabaseUrl,
              adminAuthorized:faultInjectionAdminAuthorized,
              scenarioId:request.headers.get("x-mirian-ai-local-fault-case"),
              method:requestMethod,
              pathname:requestUrl.pathname,
            });
            if (resolvedFault) {
              localInjectedFaultStatus=resolvedFault.fault==="timeout"?504:503;
              console.log("MIRIAN_AI_LOCAL_FAULT_INJECTED", JSON.stringify({
                scenarioId:resolvedFault.scenarioId,method:requestMethod,path:requestUrl.pathname,fault:resolvedFault.fault,
              }));
              return Promise.reject(createLocalFaultError(resolvedFault.fault));
            }
            const signals = [request.signal,guard.signal,init.signal]
              .filter((signal): signal is AbortSignal => Boolean(signal));
            return fetch(input,{...init,signal:AbortSignal.any(signals)});
          },
        },
      });
    }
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
    if (!READ_ONLY_REAL_DATA_TEST) {
    diagnosticStage = "execution_ledger_reservation";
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
    }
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
        diagnosticStage = "pending_action_confirmation";
        const confirmed = await handleConfirmation(
          client,
          ledgerClient!,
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
      diagnosticStage = "chat_pipeline";
      const response = await handleChat(
        client,
        ledgerClient!,
        () => {
          diagnosticStage = "provider_initialization";
          const provider = createMirianAiProvider(Deno.env);
          diagnosticStage = "chat_pipeline";
          return provider;
        },
        userId,
        isAdmin,
        body,
        requestId,
        guard,
        userData.user.email,
        localSupabaseRuntime &&
          request.headers.get("x-mirian-ai-local-rag-trace") === "synthetic-only",
      );
      commandStatus = "completed";
      return responseJson(response);
    } catch (error) {
      const infrastructureStatus = transientInfrastructureStatus(error) ?? localInjectedFaultStatus;
      const message = error instanceof MirianAiExecutionLimitError
        ? error.message
        : error instanceof Error && error.message.startsWith("Você atingiu o limite temporário")
        ? error.message
        : isFreeQuotaError(error)
        ? freeQuotaError().message
        : "Não foi possível concluir a solicitação. Nenhuma nova tentativa automática foi iniciada. Tire um print desta conversa e envie para correção.";
      if (error instanceof MirianAiExecutionLimitError) {
        commandStatus = error.code === "command-timeout"
          ? "timed_out"
          : error.code === "command-cancelled"
          ? "cancelled"
          : "limited";
      }
      return responseJson(
        { error: message },
        infrastructureStatus ?? (error instanceof MirianAiExecutionLimitError &&
          error.code === "command-timeout"
          ? 504
          : /limite temporário|limite gratuito|limite preventivo|atingiu o limite/i
              .test(message)
          ? 429
          : 400),
      );
    }
  } catch (error) {
    const infrastructureStatus = transientInfrastructureStatus(error) ?? localInjectedFaultStatus;
    const rawName = error instanceof Error ? error.name : "";
    const safeNames = new Set([
      "Error", "TypeError", "ReferenceError", "RangeError", "SyntaxError",
      "AggregateError", "DOMException", "AbortError", "TimeoutError",
      "MirianAiExecutionLimitError",
    ]);
    const errorName = safeNames.has(rawName) ? rawName : "UnknownError";
    const errorCode = error instanceof MirianAiExecutionLimitError
      ? error.code
      : undefined;
    console.error("MIRIAN_AI_HANDLER_FAILURE " + JSON.stringify({
      stage: diagnosticStage,
      errorName,
      ...(errorCode ? { errorCode } : {}),
    }));
    return responseJson(
      { error: "Não foi possível concluir a solicitação. Nenhuma nova tentativa automática foi iniciada." },
      infrastructureStatus ?? 500,
    );
  } finally {
    try {
      guard.close();
    } catch {
      // Cleanup must never replace a completed or handled command response.
      console.error("Mirian IA: falha ao limpar o timer; resposta preservada.");
    }
    if (commandStarted && commandClient) {
      try {
        const { error } = await commandClient.rpc("finish_mirian_ai_command", {
          p_command_id: requestId,
          p_status: commandStatus,
        });
        if (error) {
          console.error(
            "Mirian IA: o fechamento do ledger do comando falhou; o lease expira automaticamente.",
          );
        }
      } catch {
        console.error(
          "Mirian IA: o fechamento do ledger do comando falhou; o lease expira automaticamente.",
        );
      }
    }
  }
};

if (READ_ONLY_REAL_DATA_TEST) {
  Deno.serve({
    hostname: "127.0.0.1",
    port: Number(Deno.env.get("MIRIAN_AI_READ_ONLY_PORT") ?? "8000"),
  }, handleRequest);
} else {
  Deno.serve(handleRequest);
}
