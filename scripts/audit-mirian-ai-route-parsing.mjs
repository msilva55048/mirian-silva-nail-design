import { readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";

const root = new URL("../", import.meta.url);
const matrixPath = new URL(".codex-checkpoints/mirian-ai-priority-matrix.json", root);
const catalogPath = new URL(".codex-checkpoints/mirian-ai-blocked-catalog-20261209.json", root);
const outputPath = new URL(".codex-checkpoints/mirian-ai-route-parsing-audit-20261209.json", root);
const matrix = JSON.parse(await readFile(matrixPath, "utf8"));
const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
const eligible = catalog.rows.filter((row) => row.expectedRoute === "A" || row.expectedRoute === "C");
const ids = new Set(eligible.map((row) => row.id));
const scenarios = matrix.scenarios.filter((scenario) => ids.has(scenario.id));
if (scenarios.length !== ids.size) throw new Error("Matrix/catalog ID coverage mismatch.");

const toolModuleUrl = new URL("../frontend/supabase/functions/_shared/toolSelection.ts", import.meta.url).href;
const evalSource = `import { readFileSync } from "node:fs";
import { deterministicAdminReadPlan, isExplicitMutationRequest, selectToolNames } from ${JSON.stringify(toolModuleUrl)};
const matrix = JSON.parse(readFileSync(new URL(Deno.args[0]), "utf8"));
const catalog = JSON.parse(readFileSync(new URL(Deno.args[1]), "utf8"));
const ids = new Set(catalog.rows.filter((r) => r.expectedRoute === "A" || r.expectedRoute === "C").map((r) => r.id));
const scenarios = matrix.scenarios.filter((s) => ids.has(s.id));
const allTools = [...new Set(scenarios.flatMap((s) => typeof s.expected?.tool === "string" ? [s.expected.tool] : []))];
const rows = scenarios.map((s) => {
  const message = s.command ?? "";
  const plan = deterministicAdminReadPlan([{role:"user",content:message}]);
  const selected = selectToolNames(message, allTools);
  const expected = typeof s.expected?.tool === "string" ? s.expected.tool : null;
  return {id:s.id,route:s.architecture?.expectedRoute,operation:s.operation,command:message,expectedTool:expected,deterministicPlan:plan,intentPrunerIncludesExpectedTool:expected ? selected.includes(expected) : false,explicitMutation:isExplicitMutationRequest(message),expectedArguments:s.expected?.arguments ?? null,status:s.result?.status ?? null};
});
console.log(JSON.stringify(rows));`;

const result = spawnSync("deno", ["eval", "--allow-read", evalSource, matrixPath.href, catalogPath.href], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
if (result.status !== 0) throw new Error(`Deno parser audit failed (${result.status}): ${result.stderr.trim().split(/\r?\n/).slice(-5).join(" | ")}`);
const rows = JSON.parse(result.stdout);
const summary = {
  total: rows.length,
  routeA: rows.filter((row) => row.route === "A").length,
  routeC: rows.filter((row) => row.route === "C").length,
  deterministicPlanMatch: rows.filter((row) => row.planMatchesExpected).length,
  deterministicPlanMismatchOrMissing: rows.filter((row) => !row.planMatchesExpected).length,
  explicitMutation: rows.filter((row) => row.explicitMutation).length,
  intentPrunerIncludesExpectedTool: rows.filter((row) => row.intentPrunerIncludesExpectedTool).length,
  routeCExplicitMutationIntent: rows.filter((row) => row.route === "C" && row.explicitMutation).length,
  routeCNoExplicitMutationIntent: rows.filter((row) => row.route === "C" && !row.explicitMutation).length,
  executedRequests: 0,
  providerCalls: 0,
};
await writeFile(outputPath, JSON.stringify({ generatedAt: new Date().toISOString(), scope: "static parser classification only; not E2E and no tool execution", summary, rows }, null, 2) + "\n", "utf8");
console.log(JSON.stringify({ output: outputPath.pathname, summary }));
