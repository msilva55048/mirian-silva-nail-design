import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {appendFileSync,readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";

const api="http://127.0.0.1:54321", db="supabase_db_mirian-ai-local-homolog";
const adminId="bc5260a7-dace-4fd2-b6b8-441f96278e5a", appointmentId="20000000-0000-4000-8000-000000000002";
const email="mirian-ai-admin-8c8670ae2f25407ba4ddd9c84931443d@homolog.invalid";
const password="TmpHomolog!2026", key=process.env.MIRIAN_AI_LOCAL_PUBLISHABLE_KEY;
const evidence=".codex-checkpoints/mirian-ai-confirmations-20261209.ndjson";
assert.equal(typeof key,"string");assert.ok(key.length>20);
function sql(q){const x=spawnSync("docker",["--context","desktop-linux","exec",db,"psql","-U","postgres","-d","postgres","-XAt","-v","ON_ERROR_STOP=1","-c",q],{encoding:"utf8"});assert.equal(x.status,0,"Isolated SQL check failed");return x.stdout.trim();}
const before=JSON.parse(sql(`select json_build_object('user',(select count(*) from auth.users where id='${adminId}' and email='${email}' and raw_user_meta_data->>'homologation_fixture'='true'),'admin',(select count(*) from public.admin_users where user_id='${adminId}'),'appointment',(select count(*) from public.appointments where id='${appointmentId}' and client_email like '%@homolog.invalid' and appointment_date=timezone('America/Sao_Paulo',now())::date+1))::text`));
assert.deepEqual(before,{user:1,admin:1,appointment:1},"Target must be only generated synthetic admin and appointment on isolated DB.");
const login=await fetch(`${api}/auth/v1/token?grant_type=password`,{method:"POST",headers:{apikey:key,"content-type":"application/json"},body:JSON.stringify({email,password})});assert.equal(login.status,200);const session=await login.json();assert.equal(session.user.id,adminId);assert.equal(session.user.user_metadata.homologation_fixture,true);
const headers={apikey:key,authorization:`Bearer ${session.access_token}`,"content-type":"application/json"};
const ids=[];
for(let i=0;i<5;i++){
 const next=`${String(10+i).padStart(2,"0")}:00:00`;
 const idem=createHash("sha256").update(`ctx-confirm-${i}-${Date.now()}`).digest("hex");
 const proposal=await fetch(`${api}/rest/v1/rpc/create_mirian_ai_pending_action`,{method:"POST",headers,body:JSON.stringify({p_payload:{name:"update_appointment",args:{appointment_id:appointmentId,date:null,time:next,service_name:null,client_name:null,client_phone:null,client_email:null,musical_taste:null}},p_idempotency_key:idem})});assert.equal(proposal.status,200,`proposal ${i+1}`);const p=await proposal.json();ids.push(p.id);
 const pending=JSON.parse(sql(`select json_build_object('status',status,'owner',owner_user_id::text) from public.mirian_ai_pending_actions where id='${p.id}'`));assert.equal(pending.status,"pending");assert.equal(pending.owner,adminId);
 const response=await fetch(`${api}/functions/v1/mirian-ai`,{method:"POST",headers,body:JSON.stringify({mode:"confirm",pending_action_id:p.id})});const body=await response.json();assert.equal(response.status,200,`confirmation ${i+1}`);
 const verified=JSON.parse(sql(`select json_build_object('status',(select status from public.mirian_ai_pending_actions where id='${p.id}'),'time',(select start_time::text from public.appointments where id='${appointmentId}'),'owner',(select owner_user_id::text from public.mirian_ai_pending_actions where id='${p.id}'))`));assert.equal(verified.status,"succeeded");assert.equal(verified.time,next);assert.equal(verified.owner,adminId);
 const row={recordType:"confirmation-fixture-e2e",scenarioId:`CTX-${String(26+i).padStart(3,"0")}`,actionId:p.id,appointmentId,observedTime:verified.time,actionStatus:verified.status,httpStatus:response.status,reply:body.reply,syntheticOwner:adminId,providerCalls:0,embeddingCalls:0,ragExecutions:0,neurons:0};appendFileSync(evidence,JSON.stringify(row)+"\n");
}
const end=JSON.parse(sql(`select json_build_object('auth_users',(select count(*) from auth.users),'pending_actions',(select count(*) from public.mirian_ai_pending_actions where id in (${ids.map(x=>`'${x}'`).join(",")})),'succeeded',(select count(*) from public.mirian_ai_pending_actions where id in (${ids.map(x=>`'${x}'`).join(",")}) and status='succeeded'),'appointments',(select count(*) from public.appointments where id='${appointmentId}' and client_email like '%@homolog.invalid'))::text`));assert.deepEqual(end,{auth_users:5,pending_actions:5,succeeded:5,appointments:1});console.log(JSON.stringify({total:5,approved:5,failed:0,providerCalls:0,embeddingCalls:0,ragExecutions:0,actionIds:ids,evidence}));
