import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {appendFileSync,readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {assessCtx026Evidence} from "./mirian-ai-ctx026-oracle.mjs";

const projectId="mirian-ai-functional-homologation";
const apiUrl=process.env.SUPABASE_URL;
const dbUrl=process.env.SUPABASE_DB_URL;
const key=process.env.SUPABASE_PUBLISHABLE_KEY;
const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
const adminEmail=process.env.MIRIAN_AI_TEST_ADMIN_EMAIL;
const adminPassword=process.env.MIRIAN_AI_TEST_ADMIN_PASSWORD;
const clientEmail=process.env.MIRIAN_AI_TEST_CLIENT_EMAIL;
const evidencePath=process.env.MIRIAN_AI_EVIDENCE_PATH;
const edgeLogPath=process.env.MIRIAN_AI_EDGE_LOG_PATH;
const runId=process.env.GITHUB_RUN_ID;
const commit=process.env.GITHUB_SHA;
assert.equal(process.env.GITHUB_ACTIONS,"true","CTX-026 write E2E is restricted to a fresh hosted CI database.");
assert.equal(new URL(apiUrl).origin,"http://127.0.0.1:54321");
assert.equal(new URL(dbUrl).hostname,"127.0.0.1");
assert.equal(new URL(dbUrl).port,"54322");
assert.ok(key&&serviceKey&&adminEmail?.endsWith("@homolog.invalid")&&adminPassword&&clientEmail?.endsWith("@homolog.invalid")&&evidencePath&&edgeLogPath&&runId&&/^[a-f0-9]{40}$/i.test(commit??""));

const fingerprintSource=readFileSync("frontend/supabase/functions/sourceFingerprint.ts","utf8");
const sourceSha256=fingerprintSource.match(/MIRIAN_AI_SOURCE_FINGERPRINT_SHA256 = "([a-f0-9]{64})"/)?.[1];
assert.match(sourceSha256??"",/^[a-f0-9]{64}$/i);
const dbContainer=`supabase_db_${projectId}`;
const inspect=spawnSync("docker",["inspect",dbContainer],{encoding:"utf8",timeout:15_000});
assert.equal(inspect.status,0,"Disposable CTX-026 DB container is not available.");
const container=JSON.parse(inspect.stdout)[0];
assert.equal(container.Config.Labels?.["com.docker.compose.project"],projectId,"Database is not the ephemeral homologation project.");
assert.equal(container.State.Status,"running");
const dataMounts=(container.Mounts??[]).filter((mount)=>mount.Destination==="/var/lib/postgresql/data");
assert.equal(dataMounts.length,1,"Disposable PostgreSQL data volume could not be identified.");
assert.equal(dataMounts[0].Type,"volume","CI DB data must live in a project-scoped Docker volume.");
assert.ok(dataMounts[0].Name.includes(projectId),"CI database volume is not scoped to the disposable project.");

const sql=(statement)=>{
  const result=spawnSync("psql",[dbUrl,"--no-psqlrc","--tuples-only","--no-align","--set","ON_ERROR_STOP=1","--command",statement],{encoding:"utf8",timeout:20_000,maxBuffer:2*1024*1024});
  assert.equal(result.status,0,"Disposable CTX-026 SQL oracle failed; database output withheld.");
  return result.stdout.trim();
};
const quote=(value)=>`'${String(value).replaceAll("'","''")}'`;
const readSafeFailureDiagnostics=()=>{
  try{
    return readFileSync(edgeLogPath,"utf8").split(/\r?\n/)
      .filter((line)=>line.includes("MIRIAN_AI_CONFIRMATION_FAILURE ")||line.includes("MIRIAN_AI_UPDATE_APPOINTMENT_FAILURE "))
      .slice(-12).map((line)=>{
        const marker=line.includes("MIRIAN_AI_CONFIRMATION_FAILURE ")?"MIRIAN_AI_CONFIRMATION_FAILURE ":"MIRIAN_AI_UPDATE_APPOINTMENT_FAILURE ";
        const value=JSON.parse(line.slice(line.indexOf(marker)+marker.length));
        return {
          source:marker.trim(),
          stage:["appointment-read","slot-validation","appointment-write"].includes(value.stage)?value.stage:null,
          tool:value.tool==="update_appointment"?value.tool:null,
          failureCategory:typeof value.failureCategory==="string"&&/^[a-z-]{1,64}$/.test(value.failureCategory)?value.failureCategory:null,
          errorName:typeof value.errorName==="string"&&/^[A-Za-z0-9_]{1,64}$/.test(value.errorName)?value.errorName:null,
          databaseCode:typeof value.databaseCode==="string"&&/^[A-Z0-9]{5}$/.test(value.databaseCode)?value.databaseCode:null,
          databaseColumn:typeof value.databaseColumn==="string"&&/^[a-z_][a-z0-9_]{0,62}$/.test(value.databaseColumn)?value.databaseColumn:null,
          dependencyStatus:Number.isInteger(value.dependencyStatus)?value.dependencyStatus:null,
        };
      });
  }catch{return [];}
};
const request=async(path,body,token)=>fetch(`${apiUrl}${path}`,{method:"POST",headers:{apikey:key,authorization:`Bearer ${token}`,"content-type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(30_000)});
const baseline=JSON.parse(sql("select json_build_object('auth',(select count(*) from auth.users),'profiles',(select count(*) from public.client_profiles),'appointments',(select count(*) from public.appointments),'pending_actions',(select count(*) from public.mirian_ai_pending_actions),'open_reservations',(select count(*) from public.mirian_ai_neuron_reservations where settled_at is null))::text"));
assert.equal(baseline.pending_actions,0,"Fresh CI DB unexpectedly contains a pending/indeterminate action; refusing CTX-026 write test.");
assert.equal(baseline.open_reservations,0,"Fresh CI DB has an open provider reservation.");
const identities=JSON.parse(sql(`select json_build_object('client_id',p.id::text,'client_name',p.full_name,'client_phone',p.phone,'client_email',p.email,'service_name',s.name,'duration',s.duration_minutes,'price_cents',s.price_cents)::text from public.client_profiles p cross join lateral (select name,duration_minutes,price_cents from public.services where is_active order by display_order,id limit 1) s where p.email=${quote(clientEmail)} limit 1`));
assert.match(identities.client_id,/^[0-9a-f-]{36}$/i);
assert.ok(identities.service_name&&Number(identities.duration)>0);
const login=await fetch(`${apiUrl}/auth/v1/token?grant_type=password`,{method:"POST",headers:{apikey:key,"content-type":"application/json"},body:JSON.stringify({email:adminEmail,password:adminPassword}),signal:AbortSignal.timeout(15_000)});
assert.equal(login.status,200,"Disposable synthetic admin login failed.");
const session=await login.json();
assert.ok(session.user?.id&&session.user.email?.endsWith("@homolog.invalid"));
assert.equal(session.user.id,process.env.MIRIAN_AI_TEST_ADMIN_ID,"Synthetic admin identity does not match the disposable CI seed.");
const adminToken=session.access_token;

const sourceTrigger=JSON.parse(sql("select coalesce(json_agg(json_build_object('name',tgname,'enabled',tgenabled)),'[]'::json)::text from pg_trigger where tgrelid='public.appointment_push_events'::regclass and not tgisinternal and tgname='admin-web-push'"));
let triggerDisabled=false;
let appointmentId=null;
const actionIds=[];
let record={recordType:"ctx026-independent-correction-e2e",scenarioId:"CTX-026",runId,projectId,apiOrigin:new URL(apiUrl).origin,databasePort:"54322",commit,originalActionTouched:false,providerCalls:0,neurons:0,productionWrites:false};
let caught=null;
try{
  if(sourceTrigger.length===1&&sourceTrigger[0].enabled!=="D"){
    sql('alter table public.appointment_push_events disable trigger "admin-web-push"');
    triggerDisabled=true;
  }
  const today=sql("select timezone('America/Sao_Paulo',now())::date::text");
  const baseDay=new Date(`${today}T12:00:00-03:00`);
  let selected=null;
  for(let offset=1;offset<=21&&!selected;offset+=1){
    const date=new Date(baseDay.getTime()+offset*86_400_000).toISOString().slice(0,10);
    const response=await request("/rest/v1/rpc/list_admin_available_starts",{p_date:date,p_service_name:identities.service_name,p_service_duration:Number(identities.duration),p_excluded_appointment_id:null},adminToken);
    if(response.status!==200)continue;
    const rows=await response.json();
    const slots=Array.isArray(rows)?rows.map((row)=>String(row.start_time).slice(0,5)).filter((time)=>/^\d{2}:\d{2}$/.test(time)):[];
    const requestedTime="10:00";
    const initialTime=slots.find((time)=>time!==requestedTime);
    if(initialTime&&slots.includes(requestedTime))selected={date,first:initialTime,requestedTime};
  }
  assert.ok(selected,"Independent availability oracle did not find a date with two free starts.");
  appointmentId=randomUUID();
  sql(`insert into public.appointments(id,client_name,client_phone,client_email,service_name,appointment_date,start_time,duration_minutes,status,client_id,price_cents,original_price_cents,is_paid) values (${quote(appointmentId)}::uuid,${quote(identities.client_name)},${quote(identities.client_phone)},${quote(identities.client_email)},${quote(identities.service_name)},${quote(selected.date)}::date,${quote(selected.first)}::time,${Number(identities.duration)},'pending',${quote(identities.client_id)}::uuid,${Number(identities.price_cents)},${Number(identities.price_cents)},false)`);
  const initialState=JSON.parse(sql(`select json_build_object('date',appointment_date::text,'time',to_char(start_time,'HH24:MI'),'status',status,'synthetic',client_email=${quote(identities.client_email)} and client_id=${quote(identities.client_id)}::uuid)::text from public.appointments where id=${quote(appointmentId)}::uuid`));
  assert.deepEqual(initialState,{date:selected.date,time:selected.first,status:"pending",synthetic:true});
  const availability=await request("/rest/v1/rpc/list_admin_available_starts",{p_date:selected.date,p_service_name:identities.service_name,p_service_duration:Number(identities.duration),p_excluded_appointment_id:appointmentId},adminToken);
  assert.equal(availability.status,200);
  const availableRows=await availability.json();
  const availableTimes=(Array.isArray(availableRows)?availableRows:[]).map((row)=>String(row.start_time).slice(0,5));
  const validTime=selected.requestedTime;
  assert.ok(validTime!==initialState.time&&availableTimes.includes(validTime),"The scenario's confirmed 10:00 time is not independently available.");
  const startedAt=new Date().toISOString();
  const createAction=async(time,date)=>{
    const idempotency=createHash("sha256").update(`${runId}:CTX-026:${time}:${randomUUID()}`).digest("hex");
    const response=await request("/rest/v1/rpc/create_mirian_ai_pending_action",{p_payload:{name:"update_appointment",args:{appointment_id:appointmentId,date,time,service_name:null,client_name:null,client_phone:null,client_email:null,musical_taste:null}},p_idempotency_key:idempotency},adminToken);
    assert.equal(response.status,200,"Synthetic pending action could not be created.");
    const created=await response.json();assert.match(created.id??"",/^[0-9a-f-]{36}$/i);actionIds.push(created.id);return created.id;
  };
  const invalidActionId=await createAction("11:00:00",null);
  assert.notEqual(invalidActionId,"269b5580-58fa-44b1-9e1b-5443c11022e3");
  const invalidBefore=JSON.parse(sql(`select json_build_object('status',status)::text from public.mirian_ai_pending_actions where id=${quote(invalidActionId)}::uuid and owner_user_id=${quote(session.user.id)}::uuid`));
  assert.deepEqual(invalidBefore,{status:"pending"});
  const invalidResponse=await request("/functions/v1/mirian-ai",{mode:"confirm",pending_action_id:invalidActionId},adminToken);
  const invalidBody=await invalidResponse.json();
  const invalidStateAfter=JSON.parse(sql(`select json_build_object('status',(select status from public.mirian_ai_pending_actions where id=${quote(invalidActionId)}::uuid),'appointment_date',(select appointment_date::text from public.appointments where id=${quote(appointmentId)}::uuid),'start_time',(select to_char(start_time,'HH24:MI') from public.appointments where id=${quote(appointmentId)}::uuid),'failed_audit',(select count(*) from public.mirian_ai_operation_logs where actor_user_id=${quote(session.user.id)}::uuid and event_type='action' and tool_name='update_appointment' and outcome='failed' and created_at>=${quote(startedAt)}::timestamptz))::text`));
  const validActionId=await createAction(validTime,selected.date);
  const validBefore=JSON.parse(sql(`select json_build_object('status',status)::text from public.mirian_ai_pending_actions where id=${quote(validActionId)}::uuid and owner_user_id=${quote(session.user.id)}::uuid`));
  const confirmation=await request("/functions/v1/mirian-ai",{mode:"confirm",pending_action_id:validActionId},adminToken);
  const confirmationBody=await confirmation.json();
  const confirmationSourceSha256=confirmationBody.mirian_ai_source_sha256??confirmation.headers.get("x-mirian-ai-source-sha256");
  const validStateAfter=JSON.parse(sql(`select json_build_object('action_status',(select status from public.mirian_ai_pending_actions where id=${quote(validActionId)}::uuid),'appointment_date',(select appointment_date::text from public.appointments where id=${quote(appointmentId)}::uuid),'start_time',(select to_char(start_time,'HH24:MI') from public.appointments where id=${quote(appointmentId)}::uuid),'audit_count',(select count(*) from public.mirian_ai_operation_logs where actor_user_id=${quote(session.user.id)}::uuid and entity_id=${quote(appointmentId)}::uuid and tool_name='update_appointment' and outcome='succeeded' and created_at>=${quote(startedAt)}::timestamptz),'invalid_action_status',(select status from public.mirian_ai_pending_actions where id=${quote(invalidActionId)}::uuid))::text`));
  const replay=await request("/functions/v1/mirian-ai",{mode:"confirm",pending_action_id:validActionId},adminToken);
  const replayStateAfter=JSON.parse(sql(`select json_build_object('action_status',(select status from public.mirian_ai_pending_actions where id=${quote(validActionId)}::uuid),'appointments',(select count(*) from public.appointments where id=${quote(appointmentId)}::uuid and appointment_date=${quote(selected.date)}::date and start_time=${quote(validTime)}::time),'success_audits',(select count(*) from public.mirian_ai_operation_logs where actor_user_id=${quote(session.user.id)}::uuid and entity_id=${quote(appointmentId)}::uuid and tool_name='update_appointment' and outcome='succeeded' and created_at>=${quote(startedAt)}::timestamptz),'invalid_action_status',(select status from public.mirian_ai_pending_actions where id=${quote(invalidActionId)}::uuid))::text`));
  const provider=JSON.parse(sql(`select json_build_object('llm',coalesce(sum(llm_calls),0),'embeddings',coalesce(sum(embedding_calls),0),'rag',coalesce(sum(rag_queries),0))::text from public.mirian_ai_command_runs where owner_user_id=${quote(session.user.id)}::uuid and started_at>=${quote(startedAt)}::timestamptz`));
  record={...record,syntheticAppointmentId:appointmentId,invalidActionId,validActionId,initialState,validBefore,validTime,
    invalidHttpStatus:invalidResponse.status,invalidErrorSanitized:typeof invalidBody.error==="string",invalidStateAfter,
    validConfirmationHttpStatus:confirmation.status,confirmationSourceSha256,validStateAfter,
    replayHttpStatus:replay.status,replayStateAfter,providerCalls:Number(provider.llm),embeddingCalls:Number(provider.embeddings),ragExecutions:Number(provider.rag),neurons:0};
}catch(error){caught=error;record.safeFailure=error instanceof Error?error.name:"UnknownError";}
finally{
  try{
    if(actionIds.length)sql(`delete from public.mirian_ai_pending_actions where owner_user_id=${quote(process.env.MIRIAN_AI_TEST_ADMIN_ID)}::uuid and id in (${actionIds.map((id)=>`${quote(id)}::uuid`).join(",")})`);
    if(appointmentId)sql(`delete from public.appointments where id=${quote(appointmentId)}::uuid and client_email=${quote(identities.client_email)} and client_id=${quote(identities.client_id)}::uuid`);
    if(triggerDisabled)sql('alter table public.appointment_push_events enable trigger "admin-web-push"');
    const remaining=JSON.parse(sql(`select json_build_object('pending_actions',(select count(*) from public.mirian_ai_pending_actions where id in (${actionIds.length?actionIds.map((id)=>`${quote(id)}::uuid`).join(","):"NULL::uuid"})),'appointments',(select count(*) from public.appointments where id=${quote(appointmentId??randomUUID())}::uuid),'reservations',(select count(*) from public.mirian_ai_neuron_reservations where owner_user_id=${quote(process.env.MIRIAN_AI_TEST_ADMIN_ID)}::uuid and settled_at is null),'command_runs',(select count(*) from public.mirian_ai_command_runs where owner_user_id=${quote(process.env.MIRIAN_AI_TEST_ADMIN_ID)}::uuid and started_at>=${quote(new Date(Date.now()-30*60_000).toISOString())}::timestamptz and (llm_calls+embedding_calls+rag_queries)>0),'trigger_enabled',coalesce((select tgenabled<>'D' from pg_trigger where tgrelid='public.appointment_push_events'::regclass and tgname='admin-web-push'),true))::text`));
    assert.deepEqual(remaining,{pending_actions:0,appointments:0,reservations:0,command_runs:0,trigger_enabled:true});
    record.cleanupVerified=true;record.cleanup=remaining;
  }catch(error){record.cleanupVerified=false;record.cleanupFailure=error instanceof Error?error.name:"UnknownError";caught??=error;}
}

const assessment=assessCtx026Evidence(record,record.cleanup,sourceSha256);
record.safeFailureDiagnostics=readSafeFailureDiagnostics();
record.evaluation={status:assessment.passed?"approved":"failed",comparison:assessment.comparison,checks:assessment.checks,failedChecks:assessment.failedChecks};
const expected="Invalid input has no write effect; valid explicit confirmation is audited once and replay is idempotent.";
const obtained=assessment.passed?expected:`Independent CTX-026 oracle mismatch: ${assessment.failedChecks.join(", ")||"E2E incomplete"}.`;
appendFileSync(evidencePath,`${JSON.stringify({scenarioId:"CTX-026",testType:"isolated-write-e2e-required",httpStatus:record.validConfirmationHttpStatus??null,
  comparison:assessment.comparison,expected,obtained,evidence:`GitHub Actions run ${runId}:CTX-026`,independentReference:"Disposable GitHub Supabase PostgreSQL + authenticated Edge; independent before/after SQL, audit, replay and scoped cleanup.",
  functionVersion:`worktree-a8fea356-${sourceSha256}`,commit,providerCalls:record.providerCalls??0,embeddingCalls:record.embeddingCalls??0,ragExecutions:record.ragExecutions??0,neuronConsumption:0,ctx026Evidence:record})}\n`);
if(caught||!assessment.passed)throw new Error(`CTX-026 disposable E2E did not satisfy the independent oracle (${assessment.failedChecks.join(",")||record.safeFailure||"unknown"}); scoped cleanup was ${record.cleanupVerified===true?"verified":"not verified"}; safe failure diagnostics=${JSON.stringify(record.safeFailureDiagnostics)}.`);
console.log(JSON.stringify({scenarioId:"CTX-026",status:"approved",comparison:"match",sourceSha256,cleanupVerified:true,protectedDatabaseAccess:false,projectId}));
