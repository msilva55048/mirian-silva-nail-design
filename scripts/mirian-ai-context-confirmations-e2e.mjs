import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {appendFileSync,readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";

const api="http://127.0.0.1:54321",db="supabase_db_mirian-ai-local-homolog",project="mirian-ai-local-homolog",dockerContext="desktop-linux";
const adminId="bc5260a7-dace-4fd2-b6b8-441f96278e5a",clientId="439c220e-a446-4047-b533-c5160fcb3dd1";
const email="mirian-ai-admin-8c8670ae2f25407ba4ddd9c84931443d@homolog.invalid",password="TmpHomolog!2026";
const key=process.env.MIRIAN_AI_LOCAL_PUBLISHABLE_KEY,evidence=".codex-checkpoints/mirian-ai-context-confirmations-20261209.ndjson";
const appointmentIds=[1,2,3,4].map(n=>`21000000-0000-4000-8000-${String(n).padStart(12,"0")}`);
const appointmentSqlIds=appointmentIds.map(id=>`'${id}'::uuid`).join(",");
const dayOffsets=[2,3,5,6];
function sql(query){const r=spawnSync("docker",["--context",dockerContext,"exec","-i",db,"psql","-U","postgres","-d","postgres","-qAt","-v","ON_ERROR_STOP=1"],{encoding:"utf8",input:query});assert.equal(r.status,0,`Isolated SQL operation failed: ${(r.stderr??"").split(/\r?\n/).filter(Boolean).slice(-2).join(" ").slice(0,400)}`);return r.stdout.trim();}
const info=JSON.parse(spawnSync("docker",["--context",dockerContext,"inspect",db],{encoding:"utf8"}).stdout)[0];assert.equal(info.Config.Labels["com.docker.compose.project"],project);assert.equal(info.State.Health.Status,"healthy");assert.equal(new URL(api).origin,"http://127.0.0.1:54321");
const health=await fetch(`${api}/auth/v1/health`);assert.equal(health.status,200);
const loaded=await fetch(`${api}/functions/v1/mirian-ai`,{headers:{apikey:key}});assert.equal(loaded.status,405);const identity=await loaded.json();const sourceSha=identity.mirian_ai_source_sha256;assert.match(sourceSha,/^[a-f0-9]{64}$/);assert.equal(identity.mirian_ai_version,`worktree-a8fea356-${sourceSha}`);
const baseline=JSON.parse(sql(`select json_build_object('auth',(select count(*) from auth.users),'admin',(select count(*) from public.admin_users where user_id='${adminId}'),'profile',(select count(*) from public.client_profiles where id='${clientId}' and email like '%@homolog.invalid'),'service',(select count(*) from public.services where id=990001 and description like 'Mirian AI fixture %'),'push_admin',(select admin_user_id::text from public.push_admin_config where singleton),'collisions',(select count(*) from public.appointments where id in (${appointmentIds.map(x=>`'${x}'`).join(",")})))::text`));assert.equal(baseline.auth,5);assert.equal(baseline.admin,1);assert.equal(baseline.profile,1);assert.equal(baseline.service,1);assert.equal(baseline.push_admin,adminId);assert.equal(baseline.collisions,0);
const headers={apikey:key,"content-type":"application/json"},adminHeaders={...headers,authorization:""};
const login=await fetch(`${api}/auth/v1/token?grant_type=password`,{method:"POST",headers,body:JSON.stringify({email,password})});assert.equal(login.status,200);const session=await login.json();assert.equal(session.user.id,adminId);assert.equal(session.user.user_metadata.homologation_fixture,true);adminHeaders.authorization=`Bearer ${session.access_token}`;
const insert=`begin;
do $$ begin if (select count(*) from auth.users where id in ('${adminId}','${clientId}') and raw_user_meta_data->>'homologation_fixture'='true')<>2 then raise exception 'synthetic identity ownership precondition failed'; end if; if (select count(*) from public.push_admin_config where singleton and admin_user_id='${adminId}')<>1 then raise exception 'push admin changed'; end if; end $$;
update public.push_admin_config set admin_user_id='${clientId}' where singleton and admin_user_id='${adminId}';
insert into public.appointments(id,client_name,client_phone,client_email,service_name,appointment_date,start_time,duration_minutes,status,client_id,price_cents,original_price_cents,is_paid)
select x.id,'Cliente Fictícia Aurora','00000000001','mirian-ai-aurora-8c8670ae2f25407ba4ddd9c84931443d@homolog.invalid','Serviço Fictício de Homologação',timezone('America/Sao_Paulo',now())::date+x.n,'09:00',60,'pending','${clientId}',7000,7000,false from (values ${appointmentIds.map((id,i)=>`('${id}'::uuid,${dayOffsets[i]})`).join(",")}) x(id,n);
update public.push_admin_config set admin_user_id='${adminId}' where singleton and admin_user_id='${clientId}';
commit;`;
sql(insert);
const results=[];const createdActionIds=[];
try{
 for(let i=0;i<4;i++){
  const date=sql(`select (timezone('America/Sao_Paulo',now())::date + ${dayOffsets[i]})::text`);const idempotency=createHash("sha256").update(`mirian-context-confirm-${i}-${Date.now()}`).digest("hex");
  const proposal=await fetch(`${api}/rest/v1/rpc/create_mirian_ai_pending_action`,{method:"POST",headers:adminHeaders,body:JSON.stringify({p_payload:{name:"update_appointment",args:{appointment_id:appointmentIds[i],date,time:"10:00",service_name:null,client_name:null,client_phone:null,client_email:null,musical_taste:null}},p_idempotency_key:idempotency})});assert.equal(proposal.status,200,`pending action creation failed for CTX-${String(27+i).padStart(3,"0")}`);const p=await proposal.json();createdActionIds.push(p.id);
  const pre=JSON.parse(sql(`select json_build_object('status',status,'owner',owner_user_id::text,'time_chars',length(payload#>>'{args,time}')) from public.mirian_ai_pending_actions where id='${p.id}'`));assert.deepEqual(pre,{status:"pending",owner:adminId,time_chars:5});
  const response=await fetch(`${api}/functions/v1/mirian-ai`,{method:"POST",headers:adminHeaders,body:JSON.stringify({mode:"confirm",pending_action_id:p.id})});const body=await response.json();
  const after=JSON.parse(sql(`select json_build_object('action_status',(select status from public.mirian_ai_pending_actions where id='${p.id}'),'action_owner',(select owner_user_id::text from public.mirian_ai_pending_actions where id='${p.id}'),'appointment_date',(select appointment_date::text from public.appointments where id='${appointmentIds[i]}'),'appointment_time',(select start_time::text from public.appointments where id='${appointmentIds[i]}'),'appointment_status',(select status from public.appointments where id='${appointmentIds[i]}'),'synthetic',(select client_email like '%@homolog.invalid' from public.appointments where id='${appointmentIds[i]}'))`));
  const record={recordType:"context-confirmation-e2e",scenarioId:`CTX-${String(27+i).padStart(3,"0")}`,fixtureAppointmentId:appointmentIds[i],actionId:p.id,httpStatus:response.status,reply:body.reply,expectedTime:"10:00:00",observed:after,providerCalls:0,embeddingCalls:0,ragExecutions:0,neurons:0,sourceSha256:sourceSha};appendFileSync(evidence,JSON.stringify(record)+"\n");
  assert.equal(response.status,200,`confirmation failed ${record.scenarioId}`);assert.equal(after.action_status,"succeeded");assert.equal(after.action_owner,adminId);assert.equal(after.appointment_time,"10:00:00");assert.equal(after.appointment_status,"pending");assert.equal(after.synthetic,true);results.push(record);
 }
}finally{
 if(createdActionIds.length){
  const list=createdActionIds.map(id=>`'${id}'::uuid`).join(",");
  const clean=sql(`begin;
   do $$ begin
    if (select count(*) from public.mirian_ai_pending_actions where id in (${list}) and owner_user_id='${adminId}')<>${createdActionIds.length} then raise exception 'pending action ownership changed'; end if;
    if (select count(*) from public.appointments where id in (${appointmentSqlIds}) and client_email like '%@homolog.invalid' and client_id='${clientId}')<>4 then raise exception 'fixture appointment ownership changed'; end if;
   end $$;
   delete from public.mirian_ai_pending_actions where id in (${list}) and owner_user_id='${adminId}';
   delete from public.appointments where id in (${appointmentSqlIds}) and client_email like '%@homolog.invalid' and client_id='${clientId}';
   commit;
   select json_build_object('actions',(select count(*) from public.mirian_ai_pending_actions where id in (${list})),'appointments',(select count(*) from public.appointments where id in (${appointmentSqlIds})),'push_admin',(select admin_user_id::text from public.push_admin_config where singleton))::text;`);
  const verified=JSON.parse(clean);assert.deepEqual(verified,{actions:0,appointments:0,push_admin:adminId});
  appendFileSync(evidence,JSON.stringify({recordType:"fixture-cleanup",scenarioIds:["CTX-027","CTX-028","CTX-029","CTX-030"],actionIds:createdActionIds,appointmentIds,verified,ownershipVerified:true,productionWrites:false})+"\n");
 }
}
console.log(JSON.stringify({total:results.length,approved:results.length,sourceSha256:sourceSha,evidence}));
