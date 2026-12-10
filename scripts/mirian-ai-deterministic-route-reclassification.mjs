import assert from "node:assert/strict";
import {copyFileSync, readFileSync, writeFileSync, appendFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {deterministicAdminReadPlan} from "../frontend/supabase/functions/_shared/toolSelection.ts";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const checkpointRoot=path.join(root,".codex-checkpoints");
const matrixPath=path.join(checkpointRoot,"mirian-ai-priority-matrix.json");
const auditPath=path.join(checkpointRoot,"mirian-ai-provider-free-preflight-audit-20261209.json");
const reportPath=path.join(checkpointRoot,"mirian-ai-deterministic-route-reclassification-20261209.json");
const apply=process.argv.includes("--apply");
const matrix=JSON.parse(readFileSync(matrixPath,"utf8"));
const audit=JSON.parse(readFileSync(auditPath,"utf8"));
const oldBlocked=new Set(audit.records.filter(row=>row.currentStatus==="failed"&&row.proposedStatus==="blocked").map(row=>row.id));
const operationTools={
  "Última cliente do dia":"list_appointments",
  "Agenda diária":"list_appointments",
  "Agenda semanal":"list_appointments",
  "Agenda mensal":"list_appointments",
  "Agenda por data":"list_appointments",
  "Filtro por status":"list_appointments",
  "Faturamento diário":"get_finance_summary",
  "Faturamento semanal":"get_finance_summary",
  "Faturamento mensal":"get_finance_summary",
  "Previsão":"get_finance_summary",
  "Contar bloqueios":"get_schedule",
  "Listar ativos e inativos":"get_services",
  "Consultar ativas":"get_waitlist",
};
const selected=[];
for(const scenario of matrix.scenarios.filter(item=>oldBlocked.has(item.id))){
  const plan=deterministicAdminReadPlan([{role:"user",content:scenario.command}]);
  if(!plan)continue;
  assert.equal(scenario.architecture.expectedRoute,"A",`${scenario.id}: only Route A is eligible for deterministic pre-provider execution.`);
  assert.equal(plan.name,operationTools[scenario.operation],`${scenario.id}: deterministic plan must match the scenario's expected tool.`);
  selected.push({id:scenario.id,operation:scenario.operation,command:scenario.command,expectedTool:scenario.expected.tool,plan:{name:plan.name,args:plan.args}});
}
assert.equal(selected.length,65,"Only the reviewed 13 read-only operation groups (5 variants each) may be unblocked in this pass.");
const groups=[...new Set(selected.map(row=>row.operation))].sort();
const proposal={
  recordedAt:new Date().toISOString(),
  branch:matrix.branch,
  sourceSha256:"c78066e13dd0ace3e9da9bb509ca1eec98f462da850b35428c41c1d3628a4dac",
  count:selected.length,
  groups,
  classification:"Route A structured read; strict parser returns the expected tool and explicit period/filter. No write tools, natural-language mutations, Route C or Route D are included.",
  evidence:[
    "frontend/supabase/functions/_shared/toolSelection.ts: deterministicAdminReadPlan",
    "frontend/supabase/functions/mirian-ai/index.ts:4104-4202 direct branches precede initializeProvider",
    "frontend/supabase/functions/mirian-ai/tool_selection_test.ts",
  ],
  cases:selected,
  applied:false,
};
if(apply){
  const backupPath=path.join(checkpointRoot,`mirian-ai-priority-matrix-pre-route-unblock-${new Date().toISOString().replaceAll(":","-")}.json`);
  copyFileSync(matrixPath,backupPath);
  const rows=[];
  for(const item of selected){
    const scenario=matrix.scenarios.find(value=>value.id===item.id);
    assert.equal(scenario.result.status,"blocked",`${item.id}: state changed during the preflight audit.`);
    const previous=structuredClone(scenario.result);
    const reason="A new strict read-only parser now emits the expected structured tool plan with explicit filters before initializeProvider; functional approval still requires isolated E2E and independent SQL oracle.";
    const correction={auditId:"deterministic-route-reclassification-2026-12-09",fromStatus:"blocked",toStatus:"pending",reason,priorEvidence:previous.evidence,classificationEvidence:[reportPath,...proposal.evidence]};
    scenario.stateCorrections??=[];
    scenario.stateCorrections.push(correction);
    scenario.result={...previous,status:"pending",comparison:"strict-deterministic-plan-awaiting-isolated-e2e-and-sql",obtained:"Plano de leitura determinístico compatível; execução funcional ainda pendente.",correction,correctionEvidence:correction.classificationEvidence};
    scenario.architecture.statusLabel="PENDENTE";
    scenario.architecture.blockedReason=null;
    scenario.architecture.attempts.push({attemptId:`preflight-deterministic-route-2026-12-09:${item.id}`,level:"preexecution-classification",environment:"worktree source analysis; no request or database write",expectedRoute:"A",actualRoute:"A",evidence:reportPath,observed:JSON.stringify(item.plan),comparison:"strict-parser-tool-plan-matches-expected-route; E2E and SQL oracle not run",status:"pending",providerCalls:0,embeddingCalls:0,ragExecutions:0,neuronConsumption:0});
    rows.push({id:item.id,from:"blocked",to:"pending",plan:item.plan});
  }
  const count=(status)=>matrix.scenarios.filter(item=>item.result.status===status).length;
  matrix.summary={...matrix.summary,total:matrix.scenarios.length,approved:count("approved"),failed:count("failed"),blocked:count("blocked"),inProgress:count("in_progress"),pending:count("pending")};
  matrix.summary.completionPercent=Number((matrix.summary.approved/matrix.summary.total*100).toFixed(2));
  for(const route of ["A","B","C","D"]){
    const items=matrix.scenarios.filter(item=>item.architecture.expectedRoute===route);
    matrix.summary.routeDistribution[route]={total:items.length,approved:items.filter(x=>x.result.status==="approved").length,failed:items.filter(x=>x.result.status==="failed").length,blocked:items.filter(x=>x.result.status==="blocked").length,inProgress:items.filter(x=>x.result.status==="in_progress").length,pending:items.filter(x=>x.result.status==="pending").length};
  }
  matrix.generatedAt=new Date().toISOString();
  writeFileSync(matrixPath,JSON.stringify(matrix,null,2),"utf8");
  proposal.applied=true;
  proposal.appliedAt=new Date().toISOString();
  proposal.backupPath=backupPath;
  proposal.changes=rows;
  appendFileSync(path.join(checkpointRoot,"mirian-ai-current.md"),`\n### Route A determinística desbloqueada para reteste — ${proposal.appliedAt}\n\n65 IDs (13 grupos de leitura, variantes 5x) passaram a pendente porque o parser estrito agora produz a ferramenta e o escopo esperados antes de inicializar o provider. Nenhum foi aprovado; execução E2E e oráculo SQL seguem obrigatórios. Relatório por ID: ${path.basename(reportPath)}; backup da matriz anterior: ${path.basename(backupPath)}. SHA da Edge atualizada: ${proposal.sourceSha256}.\n`,`utf8`);
}
writeFileSync(reportPath,JSON.stringify(proposal,null,2),"utf8");
console.log(JSON.stringify({count:selected.length,groups,applied:proposal.applied,backupPath:proposal.backupPath??null,reportPath}));
