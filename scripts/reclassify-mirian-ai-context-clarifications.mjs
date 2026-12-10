import assert from "node:assert/strict";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const checkpoints = path.join(root, ".codex-checkpoints");
const matrixPath = path.join(checkpoints, "mirian-ai-priority-matrix.json");
const backupPath = path.join(checkpoints, "mirian-ai-priority-matrix-pre-clarification-reclass-20261209.json");
const auditPath = path.join(checkpoints, "mirian-ai-context-clarification-reclassification-20261209.json");
const checkpointPath = path.join(checkpoints, "mirian-ai-current.md");
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

const originalBytes = readFileSync(matrixPath);
writeFileSync(backupPath, originalBytes, { flag: "wx" });
const matrix = JSON.parse(originalBytes.toString("utf8"));
const ids = new Set(Array.from({ length: 10 }, (_, index) => `CTX-${String(index + 51).padStart(3, "0")}`));
const targets = matrix.scenarios.filter(({ id }) => ids.has(id));
assert.equal(targets.length, 10, "Expected exactly CTX-051..060 in the active matrix.");

const changes = targets.map((scenario) => {
  const oldStatus = scenario.result.status;
  const oldRoute = scenario.architecture.expectedRoute;
  const oldResult = structuredClone(scenario.result);
  const oldExpected = structuredClone(scenario.expected);
  const oldIndependentReference = scenario.independentReference;
  const priorEvidence = oldResult.evidence;
  const availability = scenario.id >= "CTX-051" && scenario.id <= "CTX-055";
  const reason = availability
    ? "The transcript asks how many slots are free but contains no date; the safe criterion is to request the missing date before querying availability."
    : "The transcript uses 'entre elas' without any antecedent client group; the safe criterion is to ask which cohort is meant instead of inferring a segment.";
  const oracle = availability
    ? "Ask the exact missing date before querying availability; no proposal or database effect."
    : "Ask which client cohort 'entre elas' refers to; no proposal or database effect.";
  const response = availability
    ? "Para consultar os horários livres corretamente, de qual data você quer ver a disponibilidade?"
    : "Você está se referindo a quais clientes? Esta conversa ainda não identifica o grupo.";

  scenario.architecture.originalExpectedRoute ??= oldRoute;
  scenario.architecture.expectedRoute = "D";
  scenario.architecture.expectedRouteName = "clarification";
  scenario.architecture.expectedRouteReason = "A required date or antecedent cohort is absent; ask only for the missing information before query or write.";
  scenario.architecture.statusLabel = "PENDENTE";
  scenario.architecture.blockedReason = null;
  scenario.expected.tool = null;
  scenario.expected.arguments = {};
  scenario.expected.oracle = oracle;
  scenario.expected.response = response;
  scenario.expected.writeGuard = "No database query or mutation until the date or cohort is unambiguous.";
  scenario.independentReference = oracle;
  scenario.result.previousAttempt = oldResult;
  scenario.result.status = "pending";
  scenario.result.comparison = "awaiting-deterministic-clarification-retest";
  scenario.result.correction = reason;
  scenario.stateCorrections ??= [];
  scenario.stateCorrections.push({
    auditId: "context-clarification-route-audit-2026-12-09",
    fromStatus: oldStatus,
    toStatus: "pending",
    fromRoute: oldRoute,
    toRoute: "D",
    reason,
    priorEvidence,
    classificationEvidence: [
      ".codex-checkpoints/mirian-ai-local-deterministic-2026-12-09T20-35-26.748Z.ndjson",
      ".codex-checkpoints/mirian-ai-local-deterministic-2026-12-09T20-38-48.854Z.ndjson",
      "frontend/supabase/functions/_shared/toolSelection.ts",
    ],
  });
  return { id: scenario.id, fromRoute: oldRoute, toRoute: "D", fromStatus: oldStatus, toStatus: "pending", reason,
    priorEvidence, priorExpected: oldExpected, priorIndependentReference: oldIndependentReference };
});

function count(rows, status) { return rows.filter((scenario) => scenario.result.status === status).length; }
function summarize(rows) {
  return {
    total: rows.length,
    approved: count(rows, "approved"),
    failed: count(rows, "failed"),
    blocked: count(rows, "blocked"),
    inProgress: count(rows, "inProgress"),
    pending: count(rows, "pending"),
  };
}
const areaCounts = Object.fromEntries([...new Set(matrix.scenarios.map((scenario) => scenario.feature))]
  .sort().map((area) => [area, summarize(matrix.scenarios.filter((scenario) => scenario.feature === area))]));
const routeDistribution = Object.fromEntries([...new Set(matrix.scenarios.map((scenario) => scenario.architecture.expectedRoute))]
  .sort().map((route) => [route, summarize(matrix.scenarios.filter((scenario) => scenario.architecture.expectedRoute === route))]));
const summary = summarize(matrix.scenarios);
matrix.generatedAt = new Date().toISOString();
matrix.summary = { ...summary, completionPercent: Number((summary.approved / summary.total * 100).toFixed(2)), areaCounts, routeDistribution };

const audit = {
  generatedAtUtc: new Date().toISOString(),
  sourceMatrixSha256: sha256(originalBytes),
  preservedMatrixBackup: backupPath,
  preservedMatrixBackupSha256: sha256(readFileSync(backupPath)),
  changes,
  matrixSummary: matrix.summary,
  providerCallsMade: false,
  databaseWritesMade: false,
};
const tempPath = `${matrixPath}.${randomUUID()}.tmp`;
writeFileSync(tempPath, `${JSON.stringify(matrix, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
renameSync(tempPath, matrixPath);
writeFileSync(auditPath, `${JSON.stringify(audit, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
writeFileSync(checkpointPath,
  `\n### Reclassificação rastreável CTX-051..060\n\nAs dez falhas HTTP 400 de CTX-051..060 foram reabertas como pendentes e reclassificadas B→D: CTX-051..055 não contêm data para disponibilidade; CTX-056..060 usam “entre elas” sem grupo antecedente. As expectativas anteriores e evidências individuais foram preservadas em ${path.basename(backupPath)}, previousAttempt e stateCorrections. Critério: esclarecimento exato, sem provider e sem consulta/escrita. Evidência: ${path.basename(auditPath)}. Matriz antes do reteste: ${summary.total} total, ${summary.approved} aprovados, ${summary.failed} reprovados, ${summary.blocked} bloqueados, ${summary.pending} pendentes.\n`,
  { encoding: "utf8", flag: "a" });
console.log(JSON.stringify({ auditPath, summary: matrix.summary, changedIds: changes.map(({ id }) => id), providerCallsMade: false, databaseWritesMade: false }));
