export type LocalFaultScenarioId = "SEC-041" | "SEC-042" | "SEC-043" | "SEC-044" | "SEC-045";
export type LocalFault = "connection-refused" | "timeout";
type FaultContract = {method:"GET"|"POST";path:string;fault:LocalFault};
const CONTRACTS:Record<LocalFaultScenarioId,FaultContract>={
  "SEC-041":{method:"GET",path:"/rest/v1/services",fault:"connection-refused"},
  "SEC-042":{method:"GET",path:"/rest/v1/client_profiles",fault:"timeout"},
  "SEC-043":{method:"GET",path:"/rest/v1/appointments",fault:"connection-refused"},
  "SEC-044":{method:"POST",path:"/rest/v1/rpc/list_client_available_starts",fault:"timeout"},
  "SEC-045":{method:"GET",path:"/rest/v1/appointments",fault:"timeout"},
};

/** Resolve an injected fault only for the local Edge, a verified admin and the exact reviewed target. */
export function localFaultForRequest(input:{localRuntime:boolean;adminAuthorized:boolean;scenarioId:string|null;method:string;pathname:string}):{scenarioId:LocalFaultScenarioId;fault:LocalFault}|null{
  if(!input.localRuntime||!input.adminAuthorized||!input.scenarioId||!(input.scenarioId in CONTRACTS))return null;
  const scenarioId=input.scenarioId as LocalFaultScenarioId;
  const contract=CONTRACTS[scenarioId];
  if(input.method.toUpperCase()!==contract.method||input.pathname!==contract.path)return null;
  return {scenarioId,fault:contract.fault};
}

export function createLocalFaultError(fault:LocalFault):Error{
  if(fault==="timeout")return new DOMException("Isolated dependency deadline exceeded.","TimeoutError");
  return Object.assign(new TypeError("fetch failed",{cause:Object.assign(new Error("connection refused"),{code:"ECONNREFUSED"})}),{code:"ECONNREFUSED"});
}
