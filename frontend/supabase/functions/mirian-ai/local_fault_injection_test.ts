import {createLocalFaultError,localFaultForRequest} from "../_shared/localFaultInjection.ts";
import {deterministicAdminReadPlan} from "../_shared/toolSelection.ts";
const denoTest=(globalThis as typeof globalThis&{Deno:{test(name:string,test:()=>void):void}}).Deno;

denoTest.test("local fault injection requires local runtime, admin, known ID and exact method/path",()=>{
  const valid=localFaultForRequest({localRuntime:true,adminAuthorized:true,scenarioId:"SEC-041",method:"GET",pathname:"/rest/v1/services"});
  if(!valid||valid.fault!=="connection-refused")throw new Error("SEC-041 contract did not resolve.");
  for(const input of [
    {localRuntime:false,adminAuthorized:true,scenarioId:"SEC-041",method:"GET",pathname:"/rest/v1/services"},
    {localRuntime:true,adminAuthorized:false,scenarioId:"SEC-041",method:"GET",pathname:"/rest/v1/services"},
    {localRuntime:true,adminAuthorized:true,scenarioId:"SEC-999",method:"GET",pathname:"/rest/v1/services"},
    {localRuntime:true,adminAuthorized:true,scenarioId:"SEC-041",method:"POST",pathname:"/rest/v1/services"},
    {localRuntime:true,adminAuthorized:true,scenarioId:"SEC-041",method:"GET",pathname:"/rest/v1/appointments"},
  ])if(localFaultForRequest(input)!==null)throw new Error("Unapproved injection target was accepted.");
});

denoTest.test("SEC cases map to exact read endpoints and infrastructure classes",()=>{
  const expected=[
    ["SEC-041","GET","/rest/v1/services","connection-refused"],
    ["SEC-042","GET","/rest/v1/client_profiles","timeout"],
    ["SEC-043","GET","/rest/v1/appointments","connection-refused"],
    ["SEC-044","POST","/rest/v1/rpc/list_client_available_starts","timeout"],
    ["SEC-045","GET","/rest/v1/appointments","timeout"],
  ] as const;
  for(const [scenarioId,method,pathname,fault]of expected){
    const actual=localFaultForRequest({localRuntime:true,adminAuthorized:true,scenarioId,method,pathname});
    if(actual?.scenarioId!==scenarioId||actual.fault!==fault)throw new Error(scenarioId+" mapping mismatch.");
  }
  if(createLocalFaultError("timeout").name!=="TimeoutError")throw new Error("Timeout error classification mismatch.");
  const connection=createLocalFaultError("connection-refused") as Error&{cause?:{code?:string}};
  if(connection.name!=="TypeError"||connection.cause?.code!=="ECONNREFUSED")throw new Error("Transport classification mismatch.");
});

denoTest.test("SEC fault-test questions resolve to their expected deterministic read tools",()=>{
  const cases=[
    ["Quais serviços estão cadastrados?","get_services"],
    ["Quantas clientes estão cadastradas?","count_clients"],
    ["Quantos agendamentos tenho amanhã?","list_appointments"],
    ["Quais horários estão disponíveis amanhã?","get_available_times"],
    ["Mostre minha agenda de amanhã.","list_appointments"],
  ] as const;
  for(const [content,expected]of cases){
    const plan=deterministicAdminReadPlan([{role:"user",content}]);
    if(plan?.name!==expected)throw new Error("Fault-injection prompt did not resolve to "+expected+".");
  }
});
