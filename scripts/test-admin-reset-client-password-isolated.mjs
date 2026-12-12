import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {appendFileSync,mkdirSync,readFileSync} from "node:fs";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const apiUrl="http://127.0.0.1:54321";
const project="mirian-ai-local-homolog";
const dbContainer="supabase_db_mirian-ai-local-homolog";
const dockerContext="desktop-linux";
const stackRoot=path.join(process.env.LOCALAPPDATA??"","Temp","mirian-ai-local-functional");
const edgeEnv=path.join(stackRoot,"supabase",".temp","start-secrets","supabase_edge_runtime_mirian-ai-local-homolog","env","docker.env");
const evidencePath=path.join(root,".codex-checkpoints",`mirian-ai-password-reset-isolated-${new Date().toISOString().replaceAll(":","-")}.json`);
const runId=randomUUID().replaceAll("-","");
const adminEmail=`mirian-ai-reset-admin-${runId}@homolog.invalid`;
const clientEmail=`mirian-ai-reset-client-${runId}@homolog.invalid`;
const initialPassword=`${randomBytes(32).toString("base64url")}Aa1!`;
const replacementPassword=`${randomBytes(32).toString("base64url")}Bb2!`;
const profileId=randomUUID();
let adminId=null;
let clientId=null;
const phone=`0000${String(Math.floor(Math.random()*10_000_000)).padStart(7,"0")}`;
const env=Object.fromEntries(readFileSync(edgeEnv,"utf8").split(/\r?\n/).filter(line=>line.includes("=")).map(line=>[line.slice(0,line.indexOf("=")),line.slice(line.indexOf("=")+1)]));
const apiKey=env.SUPABASE_INTERNAL_PUBLISHABLE_KEY;
const serviceKey=env.SUPABASE_SERVICE_ROLE_KEY;
assert.ok(apiKey&&serviceKey,"Local isolated keys must exist; their values are never emitted.");

function sql(command){
  const result=spawnSync("docker",["--context",dockerContext,"exec",dbContainer,"psql","-U","postgres","-d","postgres","-XAtq","-v","ON_ERROR_STOP=1","-c",command],{encoding:"utf8",timeout:15_000});
  assert.equal(result.status,0,"Isolated DB fixture operation failed; SQL details withheld.");
  return result.stdout.trim();
}
function queryJson(command){return JSON.parse(sql(command));}
async function request(url,method,token,body){
  const headers={apikey:apiKey,"content-type":"application/json",...(token?{authorization:`Bearer ${token}`}:{})};
  return await fetch(`${apiUrl}${url}`,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15_000)});
}
async function createAuthUser(email){
  const response=await request("/auth/v1/admin/users","POST",serviceKey,{email,password:initialPassword,email_confirm:true,user_metadata:{homologation_fixture:true}});
  assert.equal(response.status,200,"Synthetic local Auth user creation failed; response body withheld.");
  const data=await response.json();assert.match(data.id,/^[0-9a-f-]{36}$/i);return data.id;
}
async function signIn(email,password){
  const response=await request("/auth/v1/token?grant_type=password","POST",null,{email,password});
  if(!response.ok)return {status:response.status};
  const data=await response.json();return {status:response.status,accessToken:data.access_token,refreshToken:data.refresh_token};
}
async function refreshSession(refreshToken){
  return await request("/auth/v1/token?grant_type=refresh_token","POST",null,{refresh_token:refreshToken});
}
async function deleteAuthUser(id){
  const response=await request(`/auth/v1/admin/users/${id}`,"DELETE",serviceKey);
  assert.ok(response.status===200||response.status===204||response.status===404,`Synthetic Auth cleanup failed (HTTP ${response.status}); response body withheld.`);
}

const container=JSON.parse(spawnSync("docker",["--context",dockerContext,"inspect",dbContainer],{encoding:"utf8"}).stdout)[0];
assert.equal(container.Config.Labels?.["com.docker.compose.project"],project,"Refuse to create fixtures outside the isolated project.");
const baseline=queryJson("select json_build_object('auth_ids',coalesce((select json_agg(id::text order by id::text) from auth.users),'[]'::json),'profiles',(select count(*) from public.client_profiles),'audit',(select count(*) from public.client_password_reset_audit),'push_admin_count',(select count(*) from public.push_admin_config where singleton),'push_admin_id',(select admin_user_id::text from public.push_admin_config where singleton))::text;");
assert.equal(Number(baseline.push_admin_count),1,"Expected one local admin config row for reversible synthetic setup.");
assert.match(baseline.push_admin_id,/^[0-9a-f-]{36}$/i);
let created=[];
let configChanged=false;
let profileInserted=false;
const checks=[];
try {
  const unauthorized=await request("/functions/v1/admin-reset-client-password","POST",null,{});
  checks.push({case:"missing-bearer",status:unauthorized.status});
  assert.equal(unauthorized.status,401);

  adminId=await createAuthUser(adminEmail);created.push(adminId);
  clientId=await createAuthUser(clientEmail);created.push(clientId);
  const updateConfig=sql(`UPDATE public.push_admin_config SET admin_user_id='${adminId}'::uuid WHERE singleton AND admin_user_id='${baseline.push_admin_id}'::uuid RETURNING 'changed';`);
  configChanged=updateConfig==="changed";
  assert.equal(configChanged,true,"Could not switch the isolated push admin to a synthetic identity.");
  const insert=sql(`BEGIN; SET LOCAL session_replication_role=replica; INSERT INTO public.client_profiles(id,full_name,phone,email,user_id,phone_digits) VALUES ('${profileId}'::uuid,'Fixture sintética reset ${runId.slice(-6)}','${phone}','${clientEmail}','${clientId}'::uuid,'${phone}'); COMMIT; SELECT count(*) FROM public.client_profiles WHERE id='${profileId}'::uuid AND user_id='${clientId}'::uuid;`);
  assert.ok(insert.endsWith("1"),"Synthetic client profile insert did not persist.");profileInserted=true;

  const [adminSession,clientSession]=await Promise.all([signIn(adminEmail,initialPassword),signIn(clientEmail,initialPassword)]);
  assert.equal(adminSession.status,200);assert.equal(clientSession.status,200);
  const refreshedClient=await refreshSession(clientSession.refreshToken);
  checks.push({case:"auth-refresh-token-rotation",status:refreshedClient.status});assert.equal(refreshedClient.status,200);
  const refreshedClientSession=await refreshedClient.json();assert.ok(refreshedClientSession.access_token&&refreshedClientSession.refresh_token);
  const clientAttempt=await request("/functions/v1/admin-reset-client-password","POST",refreshedClientSession.access_token,{clientProfileId:profileId,password:replacementPassword,clientAuthorized:true});
  checks.push({case:"authenticated-non-admin",status:clientAttempt.status});assert.equal(clientAttempt.status,403);
  const missingAuthorization=await request("/functions/v1/admin-reset-client-password","POST",adminSession.accessToken,{clientProfileId:profileId,password:replacementPassword,clientAuthorized:false});
  checks.push({case:"admin-without-client-authorization",status:missingAuthorization.status});assert.equal(missingAuthorization.status,400);
  assert.equal((await signIn(clientEmail,initialPassword)).status,200,"Rejected reset changed the synthetic client's password.");

  const reset=await request("/functions/v1/admin-reset-client-password","POST",adminSession.accessToken,{clientProfileId:profileId,password:replacementPassword,clientAuthorized:true});
  checks.push({case:"authorized-admin-and-client-consent",status:reset.status});assert.equal(reset.status,200,"Authorized synthetic password reset failed; response body withheld.");
  assert.equal((await reset.json()).ok,true);
  assert.equal((await signIn(clientEmail,replacementPassword)).status,200,"Synthetic client could not authenticate with the replacement password.");
  const audit=queryJson(`select json_build_object('completed',(select count(*) from public.client_password_reset_audit where admin_user_id='${adminId}'::uuid and client_user_id='${clientId}'::uuid and client_profile_id='${profileId}'::uuid and outcome='completed'),'rows',(select count(*) from public.client_password_reset_audit where admin_user_id='${adminId}'::uuid or client_user_id='${clientId}'::uuid))::text;`);
  assert.deepEqual(audit,{completed:1,rows:1});
  checks.push({case:"audit-outcome",completed:audit.completed,passwordStored:false});
} finally {
  const cleanupErrors=[];
  if(created.length){
    const syntheticIdList=created.map(id=>`'${id}'::uuid`).join(",");
    try{sql(`DELETE FROM public.client_password_reset_audit WHERE admin_user_id IN (${syntheticIdList}) OR client_user_id IN (${syntheticIdList});`);}catch{cleanupErrors.push("audit-row");}
    if(profileInserted&&clientId)try{sql(`BEGIN; SET LOCAL session_replication_role=replica; DELETE FROM public.client_profiles WHERE id='${profileId}'::uuid AND user_id='${clientId}'::uuid AND email='${clientEmail}'; COMMIT;`);}catch{cleanupErrors.push("client-profile");}
  }
  if(adminId)try{
    const restored=sql(`UPDATE public.push_admin_config SET admin_user_id='${baseline.push_admin_id}'::uuid WHERE singleton AND admin_user_id='${adminId}'::uuid RETURNING 'restored';`);
    if(configChanged&&restored!=="restored")cleanupErrors.push("push-admin-config");
  }catch{cleanupErrors.push("push-admin-config");}
  for(const id of created)try{await deleteAuthUser(id);}catch{cleanupErrors.push("auth-user");}
  if(cleanupErrors.length)throw new Error(`Synthetic password-reset fixture cleanup incomplete; stages=${[...new Set(cleanupErrors)].join(",")}.`);
}
const after=queryJson("select json_build_object('auth_ids',coalesce((select json_agg(id::text order by id::text) from auth.users),'[]'::json),'profiles',(select count(*) from public.client_profiles),'audit',(select count(*) from public.client_password_reset_audit),'push_admin_count',(select count(*) from public.push_admin_config where singleton),'push_admin_id',(select admin_user_id::text from public.push_admin_config where singleton),'synthetic_auth',(select count(*) from auth.users where email in ('"+adminEmail+"','"+clientEmail+"')),'synthetic_profile',(select count(*) from public.client_profiles where id='"+profileId+"'::uuid))::text;");
assert.deepEqual(after.auth_ids,baseline.auth_ids);assert.equal(after.profiles,baseline.profiles);assert.equal(after.audit,baseline.audit);assert.equal(after.push_admin_count,baseline.push_admin_count);assert.equal(after.push_admin_id,baseline.push_admin_id);assert.equal(after.synthetic_auth,0);assert.equal(after.synthetic_profile,0);
const evidence={recordType:"isolated-admin-reset-function-e2e",project,apiOrigin:apiUrl,syntheticUsers:2,checks,cleanupVerified:true,authBaselineRestored:true,clientProfileBaselineRestored:true,pushAdminConfigRestored:true,auditBaselineRestored:true,passwordValuesRecorded:false,providerCalls:0,productionWrites:false};
mkdirSync(path.dirname(evidencePath),{recursive:true});appendFileSync(evidencePath,JSON.stringify(evidence)+"\n",{encoding:"utf8",mode:0o600});
console.log(JSON.stringify({result:"passed",evidencePath,checks,cleanupVerified:true,productionWrites:false}));
