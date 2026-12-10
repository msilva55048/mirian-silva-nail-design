import {readFileSync,writeFileSync} from "node:fs";
const root=new URL("../",import.meta.url);const file=name=>new URL(name,root).pathname.replace(/^\//,"").replaceAll("%20"," ");
const current=JSON.parse(readFileSync(file(".codex-checkpoints/mirian-ai-priority-matrix.json"),"utf8"));
const repair=JSON.parse(readFileSync(file(".codex-checkpoints/mirian-ai-transcript-schema-repair-20261209.json"),"utf8"));
const backup=JSON.parse(readFileSync(file(repair.backup),"utf8"));
const wanted=new Set(repair.changes.map(x=>x.id));if(wanted.size!==20)throw new Error(`Expected 20 transcript targets; got ${wanted.size}`);
const rows=[];
for(const id of [...wanted].sort()){
 const old=backup.scenarios.find(x=>x.id===id),now=current.scenarios.find(x=>x.id===id);if(!old||!now)throw new Error(`Missing transcript case ${id}`);
 const source=old.conversation??[];const expected=source.map(x=>typeof x==="string"?{role:"assistant",content:x}:x);const actual=now.conversation??[];
 const intentionPreserved=JSON.stringify(expected)===JSON.stringify(actual);
 const schemaValid=actual.length>0&&actual.every(x=>x&&["user","assistant"].includes(x.role)&&typeof x.content==="string"&&x.content.trim().length>0);
 if(!intentionPreserved||!schemaValid)throw new Error(`Transcript repair invalid for ${id}`);
 const lastUser=[...actual].reverse().find(x=>x.role==="user")?.content??now.command;
 const hasDirect=Boolean(now.architecture.expectedRoute==="A"?false:false);
 const executed=now.result.status==="approved"&&now.architecture.attempts.some(a=>a.level==="isolated-e2e-observation"&&a.status==="approved");
 const pendingReason=executed?null:id.startsWith("CTX-02")?"Faltam no transcript a solicitação inicial da cliente e sua identidade; não criar proposta sem pedido e alvo explícitos. Uma inferência de agenda em contexto seria insegura, e provider permanece suspenso.":"E2E contextual depende de interpretação/síntese ou de contexto não representado por um plano determinístico estrito; nenhuma chamada ao provider foi feita.";
 rows.push({id,expectedRoute:now.architecture.expectedRoute,schemaValid,intentionPreserved,messageCount:actual.length,lastUserText:lastUser,scenarioStatus:now.result.status,e2eExecuted:executed,pendingReason,providerCalls:0,embeddingCalls:0,ragExecutions:0});
}
const output={generatedAt:new Date().toISOString(),count:rows.length,schemaValid:rows.filter(x=>x.schemaValid).length,intentionPreserved:rows.filter(x=>x.intentionPreserved).length,e2eApproved:rows.filter(x=>x.e2eExecuted).length,pending:rows.filter(x=>!x.e2eExecuted).map(x=>x.id),rows};
writeFileSync(file(".codex-checkpoints/mirian-ai-transcript-validation-20261209.json"),JSON.stringify(output,null,2));console.log(JSON.stringify({count:output.count,schemaValid:output.schemaValid,intentionPreserved:output.intentionPreserved,e2eApproved:output.e2eApproved,pending:output.pending}));
