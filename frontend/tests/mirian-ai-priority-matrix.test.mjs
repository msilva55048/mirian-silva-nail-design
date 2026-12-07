import assert from "node:assert/strict";
import test from "node:test";
import {existsSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {assessEvidence, buildMatrix, validateMatrix} from "../../scripts/mirian-ai-priority-matrix.mjs";

test("priority matrix has 600 individually traceable pending scenarios", () => {
  const matrix = buildMatrix();
  const counts = validateMatrix(matrix);
  assert.equal(matrix.length, 600);
  assert.deepEqual(Object.values(counts), [65, 35, 25, 35, 40, 25, 30, 25, 30, 20, 25, 20, 15, 20, 100, 50, 40]);
  assert.equal(new Set(matrix.map((item) => item.id)).size, 600);
  assert.ok(matrix.every((item) => item.result.status === "pending"));
  assert.ok(matrix.every((item) => item.supportingTestsAreNotFunctionalApproval));
  assert.ok(matrix.every((item) => item.expected.operation && item.expected.oracle && item.independentReference));
  assert.ok(matrix.some((item) => item.testType === "isolated-write-e2e-required"));
  assert.ok(matrix.some((item) => item.testType === "isolated-security-e2e-required"));
  assert.ok(matrix.some((item) => item.testType === "real-browser-audio-required"));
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
  matrix[1].result = {obtained:"resposta divergente", comparison:"mismatch", evidence:"isolated-e2e:request-2", status:"failed", correction:"diagnóstico pendente"};
  assert.equal(validateMatrix(matrix).Agendamentos, 65);
  matrix[2].result = {obtained:"resposta", comparison:"match", evidence:null, status:"approved", correction:null};
  assert.throws(() => validateMatrix(matrix), /sem evidência comparável/);
});
