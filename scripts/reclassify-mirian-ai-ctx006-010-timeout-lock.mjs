import {copyFileSync, readFileSync, writeFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const cp=path.join(root,".codex-checkpoints");
const evidenceName="mirian-ai-local-deterministic-2026-12-10T08-46-45.118Z.ndjson";
const matrixPath=path.join(cp,"mirian-ai-priority-matrix.json");
const records=readFileSync(path.join(cp,evidenceName),"utf8").trim().split(/\r?\n/).map(JSON.parse)
  .filter(row=>row.recordType==="matrix-campaign-observation");
const matrix=JSON.parse(readFileSync(matrixPath,"utf8"));
const ids=["CTX-007","CTX-008","CTX-009","CTX-010"];
const backupName=`mirian-ai-priority-matrix-pre-ctx006-010-timeout-lock-${new Date().toISOString().replaceAll(":","-")}.json`;
copyFileSync(matrixPath,path.join(cp,backupName));
const changes=[];
for(const id of ids){
  const scenario=matrix.scenarios.find(item=>item.id===id);
  const record=records.find(item=>item.scenarioId===id);
  if(!scenario||!record||scenario.result.status!=="failed") throw new Error(`Unexpected matrix state/evidence for ${id}`);
  const timeout=record.errorClass==="TimeoutError"&&record.httpStatus===null;
  const lock429=record.httpStatus===429&&record.providerCalls===0&&/comando administrativo em andamento/i.test(record.responseError??"");
  if(!timeout&&!lock429) throw new Error(`No verified infrastructure-only condition for ${id}`);
  const previous=structuredClone(scenario.result);
  scenario.history??=[];
  scenario.history.push({recordedAt:new Date().toISOString(),priorResult:previous,
    reason:`Resultado sem comparação funcional: ${timeout?"cliente do runner expirou aos 12s antes do limite de 45s do Edge; houve chamadas do provider e o comando pode continuar no servidor":"Edge recusou antes do provider por lock administrativo ainda ativo"}. Evidência individual preservada em ${evidenceName}; classificado como bloqueio de infraestrutura, não falha funcional.`});
  scenario.result={...previous,status:"blocked",comparison:timeout?"provider-runner-timeout-before-edge-deadline":"admin-command-lock-429-before-provider",
    correction:"Runner corrigido para aguardar 50s (acima do deadline Edge de 45s); retestar individualmente após esgotar o comando anterior.",evidence:evidenceName};
  scenario.architecture.statusLabel="BLOQUEADO";
  changes.push({id,from:"failed",to:"blocked",httpStatus:record.httpStatus,errorClass:record.errorClass,providerCalls:record.providerCalls,
    neurons:record.neurons,comparison:scenario.result.comparison,evidence:evidenceName});
}
const count=status=>matrix.scenarios.filter(item=>item.result.status===status).length;
const areaCounts={},routeDistribution={};
for(const feature of new Set(matrix.scenarios.map(item=>item.feature))){
  const rows=matrix.scenarios.filter(item=>item.feature===feature);
  areaCounts[feature]={total:rows.length,approved:rows.filter(item=>item.result.status==="approved").length,failed:rows.filter(item=>item.result.status==="failed").length,blocked:rows.filter(item=>item.result.status==="blocked").length,inProgress:rows.filter(item=>item.result.status==="in_progress").length,pending:rows.filter(item=>item.result.status==="pending").length};
}
for(const route of ["A","B","C","D"]){
  const rows=matrix.scenarios.filter(item=>item.architecture.expectedRoute===route);
  routeDistribution[route]={total:rows.length,approved:rows.filter(item=>item.result.status==="approved").length,failed:rows.filter(item=>item.result.status==="failed").length,blocked:rows.filter(item=>item.result.status==="blocked").length,inProgress:rows.filter(item=>item.result.status==="in_progress").length,pending:rows.filter(item=>item.result.status==="pending").length};
}
const approved=count("approved"),failed=count("failed"),blocked=count("blocked"),inProgress=count("in_progress"),pending=count("pending");
if(approved+failed+blocked+inProgress+pending!==560) throw new Error("Matrix totals do not reconcile.");
matrix.summary={total:560,approved,failed,blocked,inProgress,pending,completionPercent:Number((approved/560*100).toFixed(2)),areaCounts,routeDistribution};
matrix.generatedAt=new Date().toISOString();
writeFileSync(matrixPath,JSON.stringify(matrix,null,2),"utf8");
const artifact={generatedAt:matrix.generatedAt,worktree:"homolog/mirian-ai-functional",evidence:evidenceName,backup:backupName,changes,summary:matrix.summary,
  rootCause:"Harness used 12s request deadline while Edge permits 45s. CTX-007 could still hold the command lock after client timeout; subsequent cases received explicit 429 before provider."};
writeFileSync(path.join(cp,"mirian-ai-ctx006-010-timeout-lock-reconciliation-20261210.json"),JSON.stringify(artifact,null,2),"utf8");
const checkpoint=path.join(cp,"mirian-ai-current.md");
writeFileSync(checkpoint,readFileSync(checkpoint,"utf8")+`\n### Reconciliação provider CTX-006..010 ${matrix.generatedAt}\n\nCTX-006 permaneceu pendente: HTTP 200 não foi comparado ao SQL independente. CTX-007 foi reclassificado de falha para bloqueio por TimeoutError do runner aos 12s (Edge limita a execução em 45s; chamadas externas registradas: 2, 83 neurônios no ledger local), sem resposta funcional. CTX-008..010 foram reclassificados de falha para bloqueio porque receberam HTTP 429 antes do provider com mensagem de lock administrativo ainda ativo. A causa comum foi o timeout do runner menor que o deadline do Edge. Corrigido para 50s; retestes serão individuais e sequenciais. Evidência: ${evidenceName}; backup: ${backupName}; reconciliação por ID: mirian-ai-ctx006-010-timeout-lock-reconciliation-20261210.json. Totais: ${approved} aprovados, ${failed} reprovados, ${blocked} bloqueados, ${pending} pendentes (560).\n`,"utf8");
console.log(JSON.stringify({total:560,approved,failed,blocked,pending,changes:changes.map(({id,from,to,comparison})=>({id,from,to,comparison})),artifact:"mirian-ai-ctx006-010-timeout-lock-reconciliation-20261210.json"}));
