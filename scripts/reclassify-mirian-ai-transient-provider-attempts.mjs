import {copyFileSync, readFileSync, writeFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const cp=path.join(root,".codex-checkpoints");
const matrixPath=path.join(cp,"mirian-ai-priority-matrix.json");
const evidenceName="mirian-ai-local-deterministic-2026-12-10T01-25-58.646Z.ndjson";
const evidencePath=path.join(cp,evidenceName);
const matrix=JSON.parse(readFileSync(matrixPath,"utf8"));
const records=readFileSync(evidencePath,"utf8").trim().split(/\r?\n/).map(JSON.parse)
  .filter(x=>x.recordType==="matrix-campaign-observation");
const ids=["CTX-008","CTX-061","CTX-062","CTX-063","CTX-064","CTX-065"];
const backupPath=path.join(cp,`mirian-ai-priority-matrix-pre-provider-infra-reclass-${new Date().toISOString().replaceAll(":","-")}.json`);
copyFileSync(matrixPath,backupPath);
const changes=[];
for(const id of ids){
  const item=matrix.scenarios.find(x=>x.id===id);
  const record=records.find(x=>x.scenarioId===id);
  if(!item||!record)throw new Error(`Missing scenario or individual attempt: ${id}`);
  if(item.result.status!=="failed")throw new Error(`${id} is ${item.result.status}; refusing unexpected state correction.`);
  const transient=(record.errorClass==="TimeoutError")||(record.httpStatus===429&&record.providerCalls===0);
  if(!transient)throw new Error(`${id} does not have a proven timeout or pre-provider 429.`);
  const prior=structuredClone(item.result);
  item.history??=[];
  item.history.push({recordedAt:new Date().toISOString(),priorResult:prior,
    reason:`Reclassificação de resultado de transporte/infraestrutura, sem reprovar função: ${record.errorClass??`HTTP ${record.httpStatus}`} antes de comparação funcional; chamada(s) de provider observada(s)=${record.providerCalls}. Tentativa individual preservada em ${evidenceName}.`});
  item.result={...prior,status:"blocked",comparison:record.errorClass==="TimeoutError"?"provider-transport-timeout-no-functional-result":"http-429-rate-limit-before-provider-no-functional-result",
    correction:"Tentativa histórica preservada; sem resultado funcional suficiente. Reteste isolado em janela de rate limit controlada necessário.",evidence:evidenceName};
  item.architecture.statusLabel="BLOQUEADO";
  changes.push({id,from:"failed",to:"blocked",httpStatus:record.httpStatus,errorClass:record.errorClass??null,
    providerCalls:record.providerCalls,neurons:record.neurons,evidence:evidenceName,reason:item.result.comparison});
}
const count=status=>matrix.scenarios.filter(x=>x.result.status===status).length;
const areaCounts={};
for(const feature of new Set(matrix.scenarios.map(x=>x.feature)))areaCounts[feature]={total:matrix.scenarios.filter(x=>x.feature===feature).length,...Object.fromEntries(["approved","failed","blocked","in_progress","pending"].map(status=>[status,status==="in_progress"?count(status):matrix.scenarios.filter(x=>x.feature===feature&&x.result.status===status).length]))};
const routeDistribution={};
for(const route of ["A","B","C","D"])routeDistribution[route]={total:matrix.scenarios.filter(x=>x.architecture.expectedRoute===route).length,...Object.fromEntries(["approved","failed","blocked","in_progress","pending"].map(status=>[status,status==="in_progress"?matrix.scenarios.filter(x=>x.architecture.expectedRoute===route&&x.result.status===status).length:matrix.scenarios.filter(x=>x.architecture.expectedRoute===route&&x.result.status===status).length]))};
const approved=count("approved"),failed=count("failed"),blocked=count("blocked"),inProgress=count("in_progress"),pending=count("pending");
if(approved+failed+blocked+inProgress+pending!==560)throw new Error("Scenario state count does not reconcile to 560.");
matrix.summary={total:560,approved,failed,blocked,inProgress,pending,completionPercent:Number((approved/560*100).toFixed(2)),areaCounts,routeDistribution};
matrix.generatedAt=new Date().toISOString();
writeFileSync(matrixPath,JSON.stringify(matrix,null,2),"utf8");
const artifact={generatedAt:matrix.generatedAt,worktree:"homolog/mirian-ai-functional",matrixBackup:path.basename(backupPath),evidence:evidenceName,changes,summary:matrix.summary};
writeFileSync(path.join(cp,"mirian-ai-transient-provider-attempt-reclassification-20261210.json"),JSON.stringify(artifact,null,2),"utf8");
const checkpointPath=path.join(cp,"mirian-ai-current.md");
writeFileSync(checkpointPath,readFileSync(checkpointPath,"utf8")+`\n### Correção de classificação de infraestrutura ${matrix.generatedAt}\n\nSeis tentativas B foram reclassificadas de falha para bloqueio técnico, sem apagar o histórico: CTX-008 e CTX-061 atingiram TimeoutError; CTX-062..065 receberam HTTP 429 antes de qualquer chamada ao provider. As tentativas individuais permanecem em ${evidenceName}; backup da matriz em ${path.basename(backupPath)}; trilha por ID em mirian-ai-transient-provider-attempt-reclassification-20261210.json. Reteste funcional ainda necessário. Totais da matriz: ${approved} aprovados, ${failed} reprovados, ${blocked} bloqueados, ${pending} pendentes (= ${approved+failed+blocked+pending}).\n` ,"utf8");
console.log(JSON.stringify({changes,summary:matrix.summary,backup:path.basename(backupPath)}));
