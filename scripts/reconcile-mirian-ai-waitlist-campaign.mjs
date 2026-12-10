import {copyFileSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import path from 'node:path';

const root=path.resolve(import.meta.dirname,'..');
const checkpointRoot=path.join(root,'.codex-checkpoints');
const matrixPath=path.join(checkpointRoot,'mirian-ai-priority-matrix.json');
const evidenceName='mirian-ai-local-deterministic-2026-12-10T00-36-28.565Z.ndjson';
const evidencePath=path.join(checkpointRoot,evidenceName);
const matrix=JSON.parse(readFileSync(matrixPath,'utf8'));
const rows=readFileSync(evidencePath,'utf8').trim().split(/\r?\n/).map(JSON.parse);
const header=rows.find((row)=>row.recordType==='campaign-eligibility-audit');
const observations=rows.filter((row)=>row.recordType==='matrix-campaign-observation');
const cleanup=[...rows].reverse().find((row)=>row.recordType==='synthetic-fixture-cleanup');
if(!header||header.providerMode!==false||observations.length!==70||!cleanup?.cleanupVerified){
  throw new Error('Interrupted campaign evidence is incomplete or unsafe to reconcile.');
}
const uniqueIds=new Set(observations.map((row)=>row.scenarioId));
if(uniqueIds.size!==observations.length)throw new Error('Duplicate scenario observations found.');
const unexpected=observations.filter((row)=>row.sourceSha256!=='545cff2daab44a2f7e43522415b00ac2b5ef82917cb660f5176d5ebc56eeb015');
if(unexpected.length)throw new Error('Observed runtime SHA does not match the isolated worktree source.');
const actualProvider=observations.filter((row)=>Number(row.providerCalls)>0);
const actualNeurons=actualProvider.reduce((sum,row)=>sum+Number(row.neurons??0),0);
if(actualProvider.length!==5||actualNeurons!==112||actualProvider.some((row)=>!/^WAIT-01[1-5]$/.test(row.scenarioId))){
  throw new Error('Unexpected provider ledger delta; manual reconciliation required.');
}

const before={approved:matrix.summary.approved,failed:matrix.summary.failed,blocked:matrix.summary.blocked,pending:matrix.summary.pending};
const corrections=[];
for(const record of observations){
  if(!/^SERV-02[1-5]$/.test(record.scenarioId)&&!/^WAIT-01[1-5]$/.test(record.scenarioId))continue;
  const scenario=matrix.scenarios.find((item)=>item.id===record.scenarioId);
  if(!scenario||scenario.result.status!=='blocked')throw new Error(`Unexpected current status for ${record.scenarioId}.`);
  const previous=structuredClone(scenario.result);
  const attemptId=`${header.campaignId}:${record.scenarioId}`;
  if(scenario.architecture.attempts.some((attempt)=>attempt.attemptId===attemptId))throw new Error(`Attempt already reconciled: ${record.scenarioId}.`);
  scenario.architecture.attempts.push({
    attemptId,level:'isolated-e2e-observation',environment:'Supabase isolado loopback 5174/54321/54322; Edge local; identidade Auth sintética',
    expectedRoute:scenario.architecture.expectedRoute,actualRoute:record.observedRoute??null,evidence:`${evidenceName}:${record.scenarioId}`,
    observed:record.reply??record.errorClass??String(record.httpStatus),comparison:record.evaluation.comparison,status:record.evaluation.status,
    httpStatus:record.httpStatus,latencyMs:record.latencyMs,providerCalls:record.providerCalls??0,
    embeddingCalls:record.embeddingCalls??0,ragExecutions:record.ragExecutions??0,neuronConsumption:record.neurons??0,
  });
  if(record.evaluation.status==='approved'){
    if(!/^SERV-02[1-5]$/.test(record.scenarioId)||record.proposalCount!==0||record.independentOracle?.result?.unchanged!==true){
      throw new Error(`Approval criteria not met for ${record.scenarioId}.`);
    }
    scenario.result={obtained:record.reply,comparison:'match',evidence:`${evidenceName}:${record.scenarioId}`,status:'approved',correction:null,
      httpStatus:record.httpStatus,testType:scenario.testType,
      independentReference:'E2E isolado: esclarecimento exigido antes de ação composta; zero propostas e snapshot SQL antes/depois idêntico.',
      functionVersion:record.functionVersion,responseClass:null};
    scenario.architecture.statusLabel='APROVADO';
    scenario.architecture.blockedReason=null;
  }else if(record.evaluation.status==='failed'){
    if(!/^WAIT-01[1-5]$/.test(record.scenarioId)||!record.independentOracle?.result||record.proposalCount!==0){
      throw new Error(`Failure evidence incomplete for ${record.scenarioId}.`);
    }
    scenario.result={obtained:record.reply,comparison:record.evaluation.comparison,evidence:`${evidenceName}:${record.scenarioId}`,
      status:'failed',correction:'E2E isolado retornou resposta incompatível após inicializar LLM em pedido incompleto de escrita; sem proposta ou mutação. A campanha parou no ledger guard.',
      httpStatus:record.httpStatus,testType:scenario.testType,independentReference:'Evidência E2E isolada e snapshot SQL antes/depois inalterado.',
      functionVersion:record.functionVersion,responseClass:null};
    scenario.architecture.statusLabel='REPROVADO';
    scenario.architecture.blockedReason=null;
  }else throw new Error(`Unexpected outcome for ${record.scenarioId}.`);
  scenario.stateCorrections??=[];
  scenario.stateCorrections.push({at:new Date().toISOString(),from:'blocked',to:record.evaluation.status,
    reason:record.evaluation.status==='approved'
      ?'A execução individual foi registrada no NDJSON, mas o lote parou antes do checkpoint de matriz; E2E confirmou esclarecimento exato, sem propostas e sem alteração SQL.'
      :'Evidência individual comprovou resposta incompatível no E2E; houve 1 chamada LLM/ID por ordem de inicialização incorreta. O provider foi suspenso após detectar o delta; não reexecutar até corrigir o fluxo e confirmar a conta gratuita.',
    evidence:`${evidenceName}:${record.scenarioId}`,sourceSha256:record.sourceSha256,priorResult:previous});
  corrections.push({id:record.scenarioId,from:'blocked',to:record.evaluation.status,evidence:`${evidenceName}:${record.scenarioId}`,
    providerCalls:record.providerCalls??0,neurons:record.neurons??0});
}

const statuses=['approved','failed','blocked','pending','in_progress'];
const count=(items,status)=>items.filter((item)=>(item.result.status==='in_progress'?'in_progress':item.result.status)===status).length;
const recalc=()=>{
  const all=matrix.scenarios;
  const result={total:all.length};
  for(const status of statuses)result[status==='in_progress'?'inProgress':status]=count(all,status);
  result.completionPercent=Number((result.approved/result.total*100).toFixed(2));
  result.areaCounts={};
  for(const feature of [...new Set(all.map((item)=>item.feature))]){
    const items=all.filter((item)=>item.feature===feature);const bucket={total:items.length};
    for(const status of statuses)bucket[status==='in_progress'?'inProgress':status]=count(items,status);
    result.areaCounts[feature]=bucket;
  }
  result.routeDistribution={};
  for(const route of ['A','B','C','D']){
    const items=all.filter((item)=>item.architecture.expectedRoute===route);const bucket={total:items.length};
    for(const status of statuses)bucket[status==='in_progress'?'inProgress':status]=count(items,status);
    result.routeDistribution[route]=bucket;
  }
  matrix.summary=result;
};
recalc();
const sum=matrix.summary;
if(sum.total!==560||sum.approved+sum.failed+sum.blocked+sum.pending+sum.inProgress!==560)throw new Error('Matrix status total invariant failed.');
const backupPath=path.join(checkpointRoot,'mirian-ai-priority-matrix-pre-waitlist-route-reconcile-20261210.json');
copyFileSync(matrixPath,backupPath);
matrix.generatedAt=new Date().toISOString();
const tempPath=matrixPath+'.reconcile.tmp';writeFileSync(tempPath,JSON.stringify(matrix,null,2));renameSync(tempPath,matrixPath);
const report={createdAt:new Date().toISOString(),campaignId:header.campaignId,evidence:evidenceName,backupPath,
  before,after:{approved:sum.approved,failed:sum.failed,blocked:sum.blocked,pending:sum.pending},total:sum.total,
  corrections,unexpectedProviderCalls:{llmCalls:actualProvider.length,neurons:actualNeurons,embeddingCalls:0,ragCalls:0,
    scenarios:actualProvider.map((row)=>row.scenarioId),localLedgerDailyNeurons:112,providerFreePlanVerified:false,
    action:'Campaign stopped by ledger guard; no further provider calls executed.'},fixtureCleanupVerified:true,productionTouched:false,
  vectorUnchanged:true,migrationsApplied:false,otherContainersRestarted:false};
writeFileSync(path.join(checkpointRoot,'mirian-ai-waitlist-route-order-campaign-20261210.json'),JSON.stringify(report,null,2));
const checkpointPath=path.join(checkpointRoot,'mirian-ai-current.md');
const note=`\n\n## Reconciliação do lote C interrompido — ${new Date().toISOString()}\n- Campanha ${header.campaignId}; 70/115 IDs C tiveram observação E2E individual na stack isolada; fonte servida SHA-256 545cff2daab44a2f7e43522415b00ac2b5ef82917cb660f5176d5ebc56eeb015. Evidência: ${evidenceName}.\n- 60 aprovações já estavam gravadas pela matriz; SERV-021..025 tinham aprovação individual no NDJSON antes da interrupção e foram conciliados agora. WAIT-011..015 tiveram resposta incompatível, sem proposta e sem efeito SQL, e foram registrados como falha funcional observada, preservando o resultado bloqueado anterior e sua trilha em stateCorrections.\n- A campanha foi interrompida pelo ledger guard após detectar 5 chamadas LLM inesperadas em WAIT-011..015: 112 Neurons acumulados no ledger isolado; embeddings=0; RAG=0. A confirmação de plano gratuito/cobrança não havia sido obtida; nenhum novo teste de provider será executado sem essa verificação. Limpeza dos fixtures fictícios confirmada.\n- Causa imediata: pedidos incompletos de lista de espera chegaram à inicialização do provider; a regra de esclarecimento existente não impediu essa classificação em runtime. Correção local move o esclarecimento de escrita para antes dos planos de leitura e da inicialização do provider; sem nova execução E2E após a correção enquanto a conta/plano estiver sem confirmação.\n- Contagem reconciliada: ${sum.approved} aprovados, ${sum.failed} reprovados, ${sum.blocked} bloqueados, ${sum.pending} pendentes = ${sum.total}. CTX-026 intocado. Produção, migrations, DB/Auth reiniciados e provider adicional: não.\n`;
writeFileSync(checkpointPath,readFileSync(checkpointPath,'utf8')+note);
console.log(JSON.stringify({before,after:report.after,total:sum.total,corrections:corrections.length,unexpectedLlmCalls:actualProvider.length,neurons:actualNeurons,cleanupVerified:true}));
