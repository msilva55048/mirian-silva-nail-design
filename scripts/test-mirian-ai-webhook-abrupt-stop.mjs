import assert from "node:assert/strict";
import {spawn,spawnSync} from "node:child_process";
import {appendFileSync,mkdirSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {assertWebhookReady,DOCKER_CONTEXT,ISOLATED_DB_CONTAINER,readWebhookState,restoreWebhookTrigger} from "./mirian-ai-webhook-recovery.mjs";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const evidencePath=path.join(root,".codex-checkpoints",`mirian-ai-webhook-abrupt-stop-${new Date().toISOString().replaceAll(":","-")}.json`);
const disableSql='ALTER TABLE public.appointment_push_events DISABLE TRIGGER "admin-web-push";';
const childSource=`const {spawnSync}=require('node:child_process');const r=spawnSync('docker',['--context','${DOCKER_CONTEXT}','exec','${ISOLATED_DB_CONTAINER}','psql','-U','postgres','-d','postgres','-X','-v','ON_ERROR_STOP=1','-c',${JSON.stringify(disableSql)}],{encoding:'utf8',timeout:10000});if(r.status!==0)process.exit(4);process.stdout.write('ARMED\\n');setInterval(()=>{},1000);`;
function runDisable(){
  const result=spawnSync("docker",["--context",DOCKER_CONTEXT,"exec",ISOLATED_DB_CONTAINER,"psql","-U","postgres","-d","postgres","-X","-v","ON_ERROR_STOP=1","-c",disableSql],{encoding:"utf8",timeout:10_000});
  assert.equal(result.status,0,"Could not arm the isolated trigger interruption test; output withheld.");
}
async function armAndKill(){
  const child=spawn(process.execPath,["-e",childSource],{stdio:["ignore","pipe","ignore"]});
  await new Promise((resolve,reject)=>{
    let output="";
    const timer=setTimeout(()=>reject(new Error("Isolated interruption child did not arm.")),15_000);
    child.stdout.on("data",chunk=>{output+=chunk.toString();if(output.includes("ARMED")){clearTimeout(timer);resolve();}});
    child.once("error",error=>{clearTimeout(timer);reject(error);});
    child.once("exit",code=>{clearTimeout(timer);if(code!==null&&code!==0)reject(new Error("Interruption child could not arm isolated trigger."));});
  });
  child.kill("SIGKILL");
  await new Promise(resolve=>child.once("exit",resolve));
  return true;
}

const initial=readWebhookState();
assertWebhookReady(initial);
const observations=[];
try {
  await armAndKill();
  const afterAbruptStop=readWebhookState();
  assert.equal(Number(afterAbruptStop.enabledCount),0,"Abrupt-stop reproduction did not leave the DDL state disabled as expected.");
  assert.throws(()=>assertWebhookReady(afterAbruptStop),/Fail closed: the isolated admin-web-push trigger is disabled/);
  observations.push({case:"SIGKILL-after-disable",triggerObservedEnabled:false,newFixtureRunAllowed:false});
  const abruptRestore=restoreWebhookTrigger();
  observations.push({case:"explicit-recovery-after-SIGKILL",...abruptRestore});

  const timed=spawnSync(process.execPath,["-e",childSource],{encoding:"utf8",timeout:1_500,maxBuffer:1024*1024});
  assert.equal(timed.error?.code,"ETIMEDOUT","Timeout scenario did not terminate its isolated child as expected.");
  const afterTimeout=readWebhookState();
  assert.equal(Number(afterTimeout.enabledCount),0,"Timeout reproduction did not leave the isolated DDL state disabled.");
  assert.throws(()=>assertWebhookReady(afterTimeout),/trigger is disabled/);
  observations.push({case:"runner-timeout",triggerObservedEnabled:false,newFixtureRunAllowed:false});
  observations.push({case:"explicit-recovery-after-timeout",...restoreWebhookTrigger()});

  runDisable();
  try { throw new Error("synthetic-caught-runner-error"); }
  catch { observations.push({case:"caught-error-cleanup",...restoreWebhookTrigger()}); }
  assertWebhookReady(readWebhookState());
} finally {
  restoreWebhookTrigger();
}

mkdirSync(path.dirname(evidencePath),{recursive:true});
appendFileSync(evidencePath,JSON.stringify({recordType:"isolated-webhook-abrupt-stop-regression",projectId:"mirian-ai-local-homolog",database:initial.database,pgNetInstalled:false,syntheticBusinessRowsWritten:0,observations,finalTriggerEnabled:true,cleanupVerified:true,productionWrites:false})+"\n",{encoding:"utf8",mode:0o600});
console.log(JSON.stringify({result:"passed",evidencePath,observations,finalTriggerEnabled:true,syntheticBusinessRowsWritten:0,productionWrites:false}));
