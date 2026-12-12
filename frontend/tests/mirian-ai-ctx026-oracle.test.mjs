import assert from "node:assert/strict";
import test from "node:test";
import {assessCtx026Evidence} from "../../scripts/mirian-ai-ctx026-oracle.mjs";
import {assertOnlyEvidenceScenariosChanged} from "../../scripts/mirian-ai-ctx026-matrix-integrity.mjs";

const fingerprint = "a".repeat(64);
const evidence = () => ({
  recordType:"ctx026-independent-correction-e2e",scenarioId:"CTX-026",originalActionTouched:false,
  invalidActionId:"11111111-1111-4111-8111-111111111111",validActionId:"22222222-2222-4222-8222-222222222222",
  confirmationSourceSha256:fingerprint,initialState:{date:"2026-12-14",time:"09:00",status:"pending",synthetic:true},
  invalidHttpStatus:400,invalidErrorSanitized:true,
  invalidStateAfter:{status:"pending",appointment_date:"2026-12-14",start_time:"09:00",failed_audit:1},
  validBefore:{status:"pending"},validConfirmationHttpStatus:200,validTime:"10:00",
  validStateAfter:{action_status:"succeeded",appointment_date:"2026-12-14",start_time:"10:00",audit_count:1,invalid_action_status:"pending"},
  replayHttpStatus:200,replayStateAfter:{action_status:"succeeded",appointments:1,success_audits:1,invalid_action_status:"pending"},
  providerCalls:0,embeddingCalls:0,ragExecutions:0,neurons:0,cleanupVerified:true,
});
const cleanup = () => ({pending_actions:0,appointments:0,reservations:0,command_runs:0});

test("CTX-026 returns canonical match only when every independent E2E invariant passes", () => {
  const assessment=assessCtx026Evidence(evidence(),cleanup(),fingerprint);
  assert.equal(assessment.passed,true);
  assert.equal(assessment.comparison,"match");
  assert.deepEqual(assessment.failedChecks,[]);
});

test("CTX-026 cannot be approved from a preselected approved status or descriptive comparison", () => {
  const candidate=evidence();
  candidate.evaluation={status:"approved",comparison:"invalid-validation-remains-pending-valid-confirmation-audited-and-idempotent"};
  candidate.validStateAfter.audit_count=0;
  const assessment=assessCtx026Evidence(candidate,cleanup(),fingerprint);
  assert.equal(assessment.passed,false);
  assert.equal(assessment.comparison,"ctx026-independent-oracle-mismatch");
  assert.deepEqual(assessment.failedChecks,["validConfirmationPersisted"]);
});

test("CTX-026 cannot approve a successful write at a time different from the user's confirmed 10:00", () => {
  const candidate=evidence();
  candidate.validTime="11:00";
  candidate.validStateAfter.start_time="11:00";
  const assessment=assessCtx026Evidence(candidate,cleanup(),fingerprint);
  assert.equal(assessment.passed,false);
  assert.deepEqual(assessment.failedChecks,["validConfirmationPersisted"]);
});

test("CTX-026 cannot reuse the protected indeterminate action or stale candidate evidence", () => {
  const candidate=evidence();
  candidate.invalidActionId="269b5580-58fa-44b1-9e1b-5443c11022e3";
  candidate.confirmationSourceSha256="b".repeat(64);
  const assessment=assessCtx026Evidence(candidate,cleanup(),fingerprint);
  assert.equal(assessment.passed,false);
  assert.deepEqual(assessment.failedChecks,["syntheticActionsAreDistinct","currentCandidate"]);
});

test("CTX-026 cannot be approved when cleanup leaves a synthetic action or reservation", () => {
  const assessment=assessCtx026Evidence(evidence(),{...cleanup(),pending_actions:1,reservations:1},fingerprint);
  assert.equal(assessment.passed,false);
  assert.deepEqual(assessment.failedChecks,["cleanupVerified"]);
});

test("matrix persistence allows only scenarios backed by this run's evidence rows", () => {
  const before=[{id:"CTX-026",status:"pending",expected:{oracle:"independent"}},{id:"CTX-027",status:"pending",command:"baseline"}];
  const after=[{id:"CTX-026",status:"approved",expected:{oracle:"independent"}},{id:"CTX-027",status:"pending",command:"baseline"}];
  assert.deepEqual(assertOnlyEvidenceScenariosChanged(before,after,[{scenarioId:"CTX-026"}]),["CTX-026"]);
  const changedTwo=[after[0],{...before[1],status:"approved"}];
  assert.deepEqual(assertOnlyEvidenceScenariosChanged(before,changedTwo,[{scenarioId:"CTX-026"},{scenarioId:"CTX-027"}]),["CTX-026","CTX-027"]);
  assert.throws(()=>assertOnlyEvidenceScenariosChanged(before,changedTwo,[{scenarioId:"CTX-026"}]),/no matching independent evidence row/);
  assert.throws(()=>assertOnlyEvidenceScenariosChanged(before,after,[{scenarioId:"CTX-027"}]),/isolated CTX-026 evidence row is required/);
});
