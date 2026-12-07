import assert from "node:assert/strict";
import test from "node:test";
import {buildMatrix, validateMatrix} from "../../scripts/mirian-ai-priority-matrix.mjs";

test("priority matrix has 600 individually traceable pending scenarios", () => {
  const matrix = buildMatrix();
  const counts = validateMatrix(matrix);
  assert.equal(matrix.length, 600);
  assert.deepEqual(Object.values(counts), [65, 35, 25, 35, 40, 25, 30, 25, 30, 20, 25, 20, 15, 20, 100, 50, 40]);
  assert.equal(new Set(matrix.map((item) => item.id)).size, 600);
  assert.ok(matrix.every((item) => item.result.status === "pending"));
  assert.ok(matrix.every((item) => item.supportingTestsAreNotFunctionalApproval));
  assert.ok(matrix.every((item) => item.expected.operation && item.expected.oracle && item.independentReference));
});
