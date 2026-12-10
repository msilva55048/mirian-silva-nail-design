import {readdir, readFile, writeFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const cp=path.join(root,".codex-checkpoints");
const current=JSON.parse(await readFile(path.join(cp,"mirian-ai-priority-matrix.json"),"utf8"));
const snapshotFiles=(await readdir(cp)).filter((f)=>/^mirian-ai-priority-matrix-pre-.*\.json$/.test(f)).sort();
const snapshots=[];
for(const file of snapshotFiles){
  const doc=JSON.parse(await readFile(path.join(cp,file),"utf8"));
  snapshots.push({file,generatedAt:doc.generatedAt??null,byId:new Map(doc.scenarios.map((s)=>[s.id,s.result?.status??"unknown"]))});
}
const observations=new Map(current.scenarios.map((s)=>[s.id,[]]));
const evidenceFiles=(await readdir(cp)).filter((f)=>f.startsWith("mirian-ai-local-deterministic-")&&f.endsWith(".ndjson"));
for(const file of evidenceFiles){
  const text=await readFile(path.join(cp,file),"utf8");
  for(const line of text.split(/\r?\n/)){
    if(!line)continue;
    try{
      const row=JSON.parse(line);
      if(row.recordType!=="matrix-campaign-observation"||!observations.has(row.scenarioId))continue;
      observations.get(row.scenarioId).push({file,evidence:row.evidence??null,completedAt:row.completedAt??row.startedAt??null,status:row.evaluation?.status??"unknown",comparison:row.evaluation?.comparison??null,httpStatus:row.httpStatus??null,providerCalls:row.providerCalls??null,embeddingCalls:row.embeddingCalls??null,ragExecutions:row.ragExecutions??null});
    }catch{}
  }
}
const count=(rows,key)=>Object.fromEntries([...new Set(rows.map((r)=>r[key]))].sort().map((status)=>[status,rows.filter((r)=>r[key]===status).length]));
const rows=current.scenarios.map((s)=>{
  const obs=observations.get(s.id).sort((a,b)=>String(a.completedAt).localeCompare(String(b.completedAt)));
  const transitions=snapshots.map((snapshot)=>({snapshot:snapshot.file,from:snapshot.byId.get(s.id)??"missing",to:s.result?.status??"unknown"})).filter((t)=>t.from!==t.to);
  return {id:s.id,feature:s.feature,operation:s.operation,command:s.command,conversation:s.conversation??[],route:s.architecture?.expectedRoute??null,currentStatus:s.result?.status??"unknown",currentEvidence:s.result?.evidence??null,currentComparison:s.result?.comparison??null,currentReason:s.result?.correction??s.result?.obtained??null,testType:s.testType??null,attemptCount:s.architecture?.attempts?.length??0,lastAttempt:s.architecture?.attempts?.at(-1)??null,stateCorrections:s.stateCorrections??[],history:s.history??[],snapshotTransitions:transitions,observations:obs,latestObservation:obs.at(-1)??null};
});
const categories=count(rows,"currentStatus");
const latestObservationMismatches=rows.filter((r)=>r.latestObservation&&r.currentStatus!==r.latestObservation.status).map((r)=>({id:r.id,matrixStatus:r.currentStatus,latestObservationStatus:r.latestObservation.status,evidence:r.latestObservation.evidence,comparison:r.latestObservation.comparison}));
const report={generatedAt:new Date().toISOString(),source: ".codex-checkpoints/mirian-ai-priority-matrix.json",total:rows.length,counts:categories,snapshotCounts:snapshots.map((s)=>({file:s.file,generatedAt:s.generatedAt,counts:Object.fromEntries([...new Set(s.byId.values())].sort().map((status)=>[status,[...s.byId.values()].filter((v)=>v===status).length]))})),ndjsonEvidenceFiles:evidenceFiles.length,uniqueIdsWithCampaignObservation:rows.filter((r)=>r.observations.length).length,latestObservationMismatches,scenarios:rows};
if(rows.length!==560||Object.values(categories).reduce((a,b)=>a+b,0)!==560)throw new Error("The current matrix does not reconcile to exactly 560 IDs.");
await writeFile(path.join(cp,"mirian-ai-matrix-id-reconciliation-20261209.json"),JSON.stringify(report,null,2),"utf8");
console.log(JSON.stringify({total:report.total,counts:report.counts,snapshots:report.snapshotCounts,uniqueIdsWithCampaignObservation:report.uniqueIdsWithCampaignObservation,latestObservationMismatchCount:latestObservationMismatches.length,output:".codex-checkpoints/mirian-ai-matrix-id-reconciliation-20261209.json"}));
