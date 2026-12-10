import {copyFileSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
const cp=path.join(root,'.codex-checkpoints');
const matrixPath=path.join(cp,'mirian-ai-priority-matrix.json');
const firstPath=path.join(cp,'mirian-ai-local-deterministic-2026-12-10T00-36-28.565Z.ndjson');
const retestName='mirian-ai-local-deterministic-2026-12-10T00-53-44.339Z.ndjson';
const retestPath=path.join(cp,retestName);
const matrix=JSON.parse(readFileSync(matrixPath,'utf8'));
const first=readFileSync(firstPath,'utf8').trim().split(/\r?\n/).map(JSON.parse);
const second=readFileSync(retestPath,'utf8').trim().split(/\r?\n/).map(JSON.parse);
const failures=new Map(first.filter((row)=>row.recordType==='matrix-campaign-observation'&&/^WAIT-01[1-5]$/.test(row.scenarioId)).map((row)=>[row.scenarioId,row]));
const verified=second.filter((row)=>row.recordType==='matrix-campaign-observation'&&/^WAIT-01[1-5]$/.test(row.scenarioId));
const cleanup=[...second].reverse().find((row)=>row.recordType==='synthetic-fixture-cleanup');
if(failures.size!==5||verified.length!==5||!cleanup?.cleanupVerified)throw new Error('Waitlist retest evidence or cleanup is incomplete.');
for(const row of verified){
  const s=matrix.scenarios.find((item)=>item.id===row.scenarioId);
  const failed=failures.get(row.scenarioId);
  if(!s||s.result.status!=='approved'||row.evaluation.status!=='approved'||row.providerCalls!==0||row.proposalCount!==0||row.independentOracle?.result?.unchanged!==true){
    throw new Error(`Waitlist retest does not prove a safe clarification for ${row.scenarioId}.`);
  }
  s.stateCorrections??=[];
  if(s.stateCorrections.some((entry)=>entry.evidence===`${retestName}:${row.scenarioId}`))continue;
  s.stateCorrections.push({at:new Date().toISOString(),from:'failed',to:'approved',
    reason:'A correção moveu o esclarecimento para antes dos planos de leitura e da inicialização do provider. Reteste E2E autenticado confirmou pergunta exata, zero propostas, SQL antes/depois idêntico e zero chamadas ao provider; tentativa falha anterior permanece nos attempts e no NDJSON.',
    evidence:`${retestName}:${row.scenarioId}`,sourceSha256:row.sourceSha256,
    priorResult:{obtained:failed.reply,comparison:failed.evaluation.comparison,evidence:`${path.basename(firstPath)}:${row.scenarioId}`,
      status:'failed',correction:'Resposta incompatível durante a tentativa anterior, que inicializou LLM antes de esclarecer a escrita.',httpStatus:failed.httpStatus,
      testType:s.testType,independentReference:'Snapshot SQL isolado antes/depois e resposta observada.',functionVersion:failed.functionVersion}});
}
const counts={total:matrix.scenarios.length,approved:matrix.scenarios.filter((s)=>s.result.status==='approved').length,
  failed:matrix.scenarios.filter((s)=>s.result.status==='failed').length,blocked:matrix.scenarios.filter((s)=>s.result.status==='blocked').length,
  pending:matrix.scenarios.filter((s)=>s.result.status==='pending').length};
if(counts.total!==560||counts.approved+counts.failed+counts.blocked+counts.pending!==560)throw new Error('Matrix total invariant failed.');
matrix.summary.approved=counts.approved;matrix.summary.failed=counts.failed;matrix.summary.blocked=counts.blocked;matrix.summary.pending=counts.pending;
matrix.summary.total=counts.total;matrix.summary.completionPercent=Number((counts.approved/counts.total*100).toFixed(2));
matrix.generatedAt=new Date().toISOString();
const backup=path.join(cp,'mirian-ai-priority-matrix-pre-waitlist-retest-reconcile-20261210.json');
copyFileSync(matrixPath,backup);
const temp=matrixPath+'.reconcile.tmp';writeFileSync(temp,JSON.stringify(matrix,null,2));renameSync(temp,matrixPath);
const report={at:new Date().toISOString(),retestEvidence:retestName,priorFailureEvidence:path.basename(firstPath),ids:verified.map((row)=>row.scenarioId),
  results:{approved:5,failed:0,blocked:0,pending:0,providerCalls:0,neurons:0,embeddings:0,rag:0},cleanupVerified:true,
  counts,backup,productionTouched:false};
writeFileSync(path.join(cp,'mirian-ai-waitlist-retest-reconciliation-20261210.json'),JSON.stringify(report,null,2));
const currentPath=path.join(cp,'mirian-ai-current.md');
writeFileSync(currentPath,readFileSync(currentPath,'utf8')+`\n\n## Reteste seguro de lista de espera — ${new Date().toISOString()}\n- WAIT-011..015 reexecutados após mover a clarificação para antes dos planos de leitura e do provider. 5/5 E2Es autenticados aprovados com esclarecimento exato, zero propostas, snapshots SQL idênticos e zero chamadas/Neurons. Evidência: ${retestName}.\n- As falhas anteriores e os 112 Neurons observados permanecem na trilha de tentativas/stateCorrections; os cinco estados atuais foram corrigidos com o reteste rastreável. Limpeza Auth/fixtures confirmada.\n- Matriz: ${counts.approved} aprovados, ${counts.failed} reprovados, ${counts.blocked} bloqueados e ${counts.pending} pendentes = ${counts.total}.\n`);
console.log(JSON.stringify(report));
