import assert from "node:assert/strict";
import test from "node:test";
import {existsSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {assessEvidence, buildMatrix, restoreScenarioRuntimeMetadata, validateMatrix} from "../../scripts/mirian-ai-priority-matrix.mjs";

test("priority matrix has 560 individually traceable pending scenarios without audio features", () => {
  const matrix = buildMatrix();
  const counts = validateMatrix(matrix);
  assert.equal(matrix.length, 560);
  assert.deepEqual(Object.values(counts), [65, 35, 25, 35, 40, 25, 30, 25, 30, 20, 25, 20, 15, 20, 100, 50]);
  assert.equal(new Set(matrix.map((item) => item.id)).size, 560);
  assert.ok(matrix.every((item) => item.result.status === "pending"));
  assert.ok(matrix.every((item) => item.supportingTestsAreNotFunctionalApproval));
  assert.ok(matrix.every((item) => item.expected.operation && item.expected.oracle && item.independentReference));
  assert.ok(matrix.every((item) => ["A", "B", "C", "D"].includes(item.architecture.expectedRoute)));
  assert.ok(matrix.every((item) => item.architecture.actualRoute === null && item.architecture.attempts.length === 0));
  assert.ok(matrix.every((item) => item.architecture.crossCutting.includes("performance") && item.architecture.crossCutting.includes("regression")));
  assert.ok(matrix.some((item) => item.architecture.expectedRoute === "A"));
  assert.ok(matrix.some((item) => item.architecture.expectedRoute === "B"));
  assert.ok(matrix.some((item) => item.architecture.expectedRoute === "C"));
  assert.ok(matrix.some((item) => item.architecture.expectedRoute === "D"));
  assert.ok(matrix.some((item) => item.testType === "isolated-write-e2e-required"));
  assert.ok(matrix.some((item) => item.testType === "isolated-security-e2e-required"));
  assert.ok(matrix.every((item) => !/voice|speech|áudio|voz/i.test(`${item.feature} ${item.testType} ${item.expected.tool ?? ""}`)));
  assert.ok(matrix.every((item) => !/\b(me informe|quero saber)\s+(prepare|liste|mostre|consulte|remarque|cancele|agende|altere|exclua|restaure|verifique|confira)\b/i.test(item.command)));
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const missing = [...new Set(matrix.flatMap((item) => item.supportingTests))]
    .filter((file) => !existsSync(path.join(root, "frontend/supabase/functions/mirian-ai", file)) &&
      !existsSync(path.join(root, "frontend/supabase/functions/_shared", file)) &&
      !existsSync(path.join(root, "frontend/tests", file)));
  assert.deepEqual(missing, [], "Every mapped supporting test must exist in the repository.");
});

test("evidence accepts match aliases and expected security rejections", () => {
  const matrix = buildMatrix();
  const anonymous = matrix.find((item) => item.id === "SEC-001");
  const result = assessEvidence(anonymous, {
    scenarioId: anonymous.id,
    testType: anonymous.testType,
    httpStatus: 401,
    comparison: "exact-match",
    expected: "401",
    obtained: "401",
    evidence: "isolated-security-e2e:anonymous-401",
    independentReference: "No authenticated principal; isolated endpoint must reject access.",
  });
  assert.deepEqual(result, {passed:true, comparison:"match"});
  assert.equal(assessEvidence(anonymous, {
    scenarioId: anonymous.id, testType: anonymous.testType, httpStatus: 200,
    comparison: "exact-match", expected: "401", obtained: "200",
    evidence: "isolated-security-e2e:anonymous-200", independentReference: "No authenticated principal.",
  }).passed, false);
});

test("matrix accepts only traceable approvals and preserves failed cases for retest", () => {
  const matrix = buildMatrix();
  matrix[0].result = {obtained:"resposta conferida", comparison:"match", evidence:"isolated-e2e:request-1", status:"approved", correction:null};
  matrix[0].architecture.statusLabel = "APROVADO";
  matrix[1].result = {obtained:"resposta divergente", comparison:"mismatch", evidence:"isolated-e2e:request-2", status:"failed", correction:"diagnóstico pendente"};
  matrix[1].architecture.statusLabel = "REPROVADO";
  assert.equal(validateMatrix(matrix).Agendamentos, 65);
  matrix[3].result.status = "in_progress";
  matrix[3].architecture.statusLabel = "EM EXECUÇÃO";
  assert.equal(validateMatrix(matrix).Agendamentos, 65);
  matrix[2].result = {obtained:"resposta", comparison:"match", evidence:null, status:"approved", correction:null};
  matrix[2].architecture.statusLabel = "APROVADO";
  assert.throws(() => validateMatrix(matrix), /sem evidência comparável/);
});

test("matrix hydration restores prior mutable summaries instead of resetting unrelated scenario labels", () => {
  const current=buildMatrix()[0];
  const prior={architecture:{actualRoute:"A",evidenceLevelObtained:"isolated-e2e",environment:"isolated fixture",latencyMs:42,
    providerCalls:0,embeddingCalls:0,ragExecutions:0,neuronConsumption:0,securityEvidence:["SQL oracle"],statusLabel:"APROVADO",blockedReason:null,
    attempts:[{attemptId:"old-evidence"}]}};
  current.architecture.attempts=prior.architecture.attempts;
  restoreScenarioRuntimeMetadata(current,prior);
  assert.equal(current.architecture.statusLabel,"APROVADO");
  assert.equal(current.architecture.latencyMs,42);
  assert.deepEqual(current.architecture.attempts,[{attemptId:"old-evidence"}]);
});
