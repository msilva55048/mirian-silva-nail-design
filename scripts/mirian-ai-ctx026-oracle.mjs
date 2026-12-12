const isUuid = (value) => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);

/** Derive CTX-026 approval only from the independent SQL/HTTP observations. */
export function assessCtx026Evidence(result, cleanup, expectedSourceSha256) {
  const checks = {
    scenarioIdentity: result?.recordType === "ctx026-independent-correction-e2e" && result?.scenarioId === "CTX-026",
    originalActionPreserved: result?.originalActionTouched === false,
    syntheticActionsAreDistinct: isUuid(result?.invalidActionId) && isUuid(result?.validActionId) &&
      result.invalidActionId !== result.validActionId &&
      result.invalidActionId !== "269b5580-58fa-44b1-9e1b-5443c11022e3" &&
      result.validActionId !== "269b5580-58fa-44b1-9e1b-5443c11022e3",
    currentCandidate: /^[0-9a-f]{64}$/i.test(expectedSourceSha256 ?? "") &&
      result?.confirmationSourceSha256 === expectedSourceSha256,
    invalidConfirmationRejected: result?.invalidHttpStatus === 400 && result?.invalidErrorSanitized === true &&
      result?.invalidStateAfter?.status === "pending" &&
      result.invalidStateAfter.appointment_date === result?.initialState?.date &&
      result.invalidStateAfter.start_time === result?.initialState?.time &&
      result.invalidStateAfter.failed_audit === 1,
    validConfirmationPersisted: result?.validBefore?.status === "pending" &&
      result?.validConfirmationHttpStatus === 200 && result?.validTime === "10:00" && result?.validStateAfter?.action_status === "succeeded" &&
      result.validStateAfter.appointment_date === result?.initialState?.date &&
      result.validStateAfter.start_time === result?.validTime && result.validStateAfter.audit_count === 1 &&
      result.validStateAfter.invalid_action_status === "pending",
    replayWasIdempotent: result?.replayHttpStatus === 200 && result?.replayStateAfter?.action_status === "succeeded" &&
      result.replayStateAfter.appointments === 1 && result.replayStateAfter.success_audits === 1 &&
      result.replayStateAfter.invalid_action_status === "pending",
    providerFree: result?.providerCalls === 0 && result?.embeddingCalls === 0 && result?.ragExecutions === 0 && result?.neurons === 0,
    cleanupVerified: result?.cleanupVerified === true && cleanup?.pending_actions === 0 && cleanup?.appointments === 0 &&
      cleanup?.reservations === 0 && cleanup?.command_runs === 0,
  };
  const failedChecks = Object.entries(checks).filter(([, passed]) => !passed).map(([name]) => name);
  return {
    passed: failedChecks.length === 0,
    comparison: failedChecks.length === 0 ? "match" : "ctx026-independent-oracle-mismatch",
    checks,
    failedChecks,
  };
}
