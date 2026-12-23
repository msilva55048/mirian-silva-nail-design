import { type SupabaseClient } from "@supabase/supabase-js";
import { decodeConfirmedAttachments, requestedAttachmentIds } from "../_shared/attachments.ts";
import { safeFailureDiagnostic } from "../_shared/safeDiagnostics.ts";
import { trackMutationStart } from "../_shared/mutationStartTracking.ts";
import { MirianAiExecutionGuard, MirianAiExecutionLimitError } from "../_shared/executionGuard.ts";
import { runMutationTool } from "./mutationTools.ts";
import { reserveExecutionBudget, writeAudit } from "./providerLedger.ts";
import { actionCompletionMessage } from "./replies.ts";
import { RULE_ACTIONS, RULES_ONLY } from "./runtime.ts";
import { safeObject, textArg } from "./toolArguments.ts";
import { MUTATING_TOOLS, toolNamesFor } from "./toolDefinitions.ts";

export async function handleConfirmation(
  client: SupabaseClient,
  ledgerClient: SupabaseClient,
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
    if (!toolNamesFor(isAdmin).includes(name) || !MUTATING_TOOLS.has(name) || (RULES_ONLY && !(isAdmin && RULE_ACTIONS.has(name)))) {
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
    await reserveExecutionBudget(client, ledgerClient, guard, "tool", 0);
    guard.assertActive();
    // Parsing, argument validation, and read-only preconditions happen inside the
    // mutation handler before this callback fires. Only the first actual side-effect
    // boundary makes a crash/error indeterminate; rejected inputs remain retryable.
    const outcome = await runMutationTool(
      name,
      args,
      trackMutationStart(client, () => {
        writeStarted = true;
      }),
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
    console.error("MIRIAN_AI_CONFIRMATION_FAILURE " + JSON.stringify({
      tool: MUTATING_TOOLS.has(actionName) ? actionName : "unknown",
      mutationStarted: writeStarted,
      ...safeFailureDiagnostic(error),
    }));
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
