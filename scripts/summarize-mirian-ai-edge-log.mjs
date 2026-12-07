import {readFile} from "node:fs/promises";

const file = process.argv[2];
let raw = "";
try { raw = await readFile(file, "utf8"); } catch {
  console.log(JSON.stringify({edgeLogPresent: false}));
  process.exit(0);
}
const lines = raw.split(/\r?\n/);
const errorLines = lines.filter((line) => /error|exception|failed|failure|panic/i.test(line));
const recent = errorLines.slice(-80).join("\n").toLowerCase();
const safeProviderDiagnostics = lines
  .filter((line) => line.includes("MIRIAN_AI_PROVIDER_FAILURE "))
  .map((line) => {
    const marker = line.indexOf("MIRIAN_AI_PROVIDER_FAILURE ") + "MIRIAN_AI_PROVIDER_FAILURE ".length;
    try {
      const parsed = JSON.parse(line.slice(marker));
      const safe = {};
      if (["handler_start", "supabase_user_authentication", "admin_authorization", "execution_ledger_reservation", "provider_initialization", "chat_pipeline"].includes(parsed.stage)) safe.stage = parsed.stage;
      if (Number.isInteger(parsed.httpStatus)) safe.httpStatus = parsed.httpStatus;
      if (Number.isInteger(parsed.cloudflareErrorCode)) safe.cloudflareErrorCode = parsed.cloudflareErrorCode;
      if (["daily_quota", "capacity", "rate_limit", "authentication", "upstream", "request", "communication"].includes(parsed.failureKind)) safe.failureKind = parsed.failureKind;
      if (["TypeError", "Error", "DOMException"].includes(parsed.errorName)) safe.errorName = parsed.errorName;
      if (["ECONNRESET", "ECONNREFUSED", "EPIPE", "ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT"].includes(parsed.networkCode)) safe.networkCode = parsed.networkCode;
      return safe;
    } catch {
      return null;
    }
  }).filter((item) => item && Object.keys(item).length > 0);
const safeRequestFailure = lines
  .filter((line) => line.includes("MIRIAN_AI_REQUEST_FAILURE "))
  .map((line) => {
    const marker = line.indexOf("MIRIAN_AI_REQUEST_FAILURE ") + "MIRIAN_AI_REQUEST_FAILURE ".length;
    try {
      const parsed = JSON.parse(line.slice(marker));
      const safe = {};
      if (Number.isInteger(parsed.httpStatus)) safe.httpStatus = parsed.httpStatus;
      if (Number.isInteger(parsed.cloudflareErrorCode)) safe.cloudflareErrorCode = parsed.cloudflareErrorCode;
      if (["daily_quota", "capacity", "rate_limit", "authentication", "upstream", "request", "communication"].includes(parsed.failureKind)) safe.failureKind = parsed.failureKind;
      if (["Error", "TypeError", "ReferenceError", "SyntaxError", "RangeError", "DOMException", "AbortError", "TimeoutError", "NonError", "UnknownError", "AggregateError", "MirianAiExecutionLimitError"].includes(parsed.errorName)) safe.errorName = parsed.errorName;
      if (typeof parsed.executionLimitCode === "string" && /^[a-z0-9_-]{1,48}$/i.test(parsed.executionLimitCode)) safe.executionLimitCode = parsed.executionLimitCode;
      return safe;
    } catch {
      return null;
    }
  }).filter((item) => item && Object.keys(item).length > 0);
const safeHandlerFailure = lines
  .filter((line) => line.includes("MIRIAN_AI_HANDLER_FAILURE "))
  .map((line) => {
    const marker = line.indexOf("MIRIAN_AI_HANDLER_FAILURE ") + "MIRIAN_AI_HANDLER_FAILURE ".length;
    try {
      const parsed = JSON.parse(line.slice(marker));
      const safe = {};
      if (Number.isInteger(parsed.httpStatus)) safe.httpStatus = parsed.httpStatus;
      if (Number.isInteger(parsed.cloudflareErrorCode)) safe.cloudflareErrorCode = parsed.cloudflareErrorCode;
      if (["daily_quota", "capacity", "rate_limit", "authentication", "upstream", "request", "communication"].includes(parsed.failureKind)) safe.failureKind = parsed.failureKind;
      if (["Error", "TypeError", "ReferenceError", "SyntaxError", "RangeError", "DOMException", "AbortError", "TimeoutError", "NonError"].includes(parsed.errorName)) safe.errorName = parsed.errorName;
      return safe;
    } catch {
      return null;
    }
  }).filter((item) => item && Object.keys(item).length > 0);
const safeCleanupFailure = lines
  .filter((line) => line.includes("MIRIAN_AI_CLEANUP_FAILURE "))
  .map((line) => {
    const marker = line.indexOf("MIRIAN_AI_CLEANUP_FAILURE ") + "MIRIAN_AI_CLEANUP_FAILURE ".length;
    try {
      const parsed = JSON.parse(line.slice(marker));
      return ["execution_guard_close", "finish_command_rpc"].includes(parsed.stage)
        ? {stage: parsed.stage}
        : null;
    } catch {
      return null;
    }
  }).filter(Boolean);
const safeLedgerFailures = lines
  .filter((line) => line.includes("MIRIAN_AI_PROVIDER_FAILURE_RECORD "))
  .map((line) => {
    const marker = line.indexOf("MIRIAN_AI_PROVIDER_FAILURE_RECORD ") + "MIRIAN_AI_PROVIDER_FAILURE_RECORD ".length;
    try {
      const parsed = JSON.parse(line.slice(marker));
      const safe = {persisted: parsed.persisted === true};
      if (Number.isInteger(parsed.httpStatus)) safe.httpStatus = parsed.httpStatus;
      if (typeof parsed.databaseCode === "string" && /^[A-Z0-9_]{1,24}$/i.test(parsed.databaseCode)) safe.databaseCode = parsed.databaseCode;
      return safe;
    } catch {
      return null;
    }
  }).filter((item) => item && Object.keys(item).length > 0);
const exceptionLine = errorLines.find((line) => /uncaught|exception|panic|worker boot error/i.test(line)) ?? "";
const errorName = exceptionLine.match(/\b(TypeError|ReferenceError|SyntaxError|RangeError|DOMException|Error):/i)?.[1] ?? null;
const frame = exceptionLine.match(/(?:index|aiProvider|toolSelection|executionGuard)\.ts:(\d+):(\d+)/);
const classify = {
  denoException: Boolean(exceptionLine),
  errorName,
  sourceFrame: frame ? {line: Number(frame[1]), column: Number(frame[2])} : null,
  functionLoadFailure: /failed to load|module.*(error|not found)|compile.*(error|failed)/.test(recent),
  providerUnauthorized: /workers ai.*(401|403)|invalid.*(api )?token|unauthorized|forbidden/.test(recent),
  providerModelUnavailable: /model.*(not found|unavailable|unsupported)/.test(recent),
  providerRateLimited: /429|rate limit|too many requests/.test(recent),
  providerUpstreamFailure: /workers ai.*(5[0-9][0-9])|upstream|fetch failed|connection reset/.test(recent),
  providerNetworkFailure: /enotfound|dns|name resolution|network is unreachable/.test(recent),
  databaseFailure: /postgrest|database|postgres|connection refused/.test(recent),
  jwtFailure: /jwt|invalid.*session|auth.*failed/.test(recent),
  requestAborted: /request.*aborted|signal.*abort/.test(recent),
  timeout: /timed out|timeout|deadline/.test(recent),
  malformedInput: /invalid json|unexpected end|json parse/.test(recent),
};
const errorCategories = {
  moduleResolution: (recent.match(/module not found|failed to resolve|could not resolve|cannot find module|unknown scheme/gi) ?? []).length,
  typescriptCompilation: (recent.match(/syntaxerror|type error|cannot find name|not assignable|expected .*token/gi) ?? []).length,
  runtimeTypeError: (recent.match(/typeerror|referenceerror|rangeerror|domexception/gi) ?? []).length,
  missingEnvironment: (recent.match(/environment variable.{0,40}(missing|not set)|missing.{0,40}environment|supabase_[a-z_]+.{0,30}(undefined|missing)/gi) ?? []).length,
  permission: (recent.match(/permission denied|operation not permitted|unauthorized|forbidden/gi) ?? []).length,
  unsupportedApi: (recent.match(/not implemented|unsupported.{0,30}(api|method)|is not a function/gi) ?? []).length,
  workerLifecycle: (recent.match(/worker.{0,30}(boot|failed|terminated|crashed)|boot_error/gi) ?? []).length,
  portOrNetwork: (recent.match(/address already in use|port.{0,20}already in use|listen.{0,20}failed|econnrefused|enotfound/gi) ?? []).length,
};
const safeEdgeStages = [
  "MIRIAN_AI_HANDLER_START",
  "MIRIAN_AI_ADMIN_AUTHORIZED",
  "MIRIAN_AI_ADMIN_NOT_AUTHORIZED",
  "MIRIAN_AI_CHAT_START",
  "MIRIAN_AI_CHAT_PREFLIGHT_COMPLETE",
  "MIRIAN_AI_CHAT_DIRECT_READ_START",
  "MIRIAN_AI_CHAT_DIRECT_READ_FAILURE",
  "MIRIAN_AI_CHAT_DIRECT_READ_SUCCEEDED",
  "MIRIAN_AI_NEXT_APPOINTMENT_START",
  "MIRIAN_AI_NEXT_APPOINTMENT_QUERY_SUCCEEDED",
  "MIRIAN_AI_NEXT_APPOINTMENT_QUERY_FAILED",
];
const safeDirectReadFailures = lines.flatMap((line) => {
  const marker = "MIRIAN_AI_CHAT_DIRECT_READ_FAILURE ";
  const markerIndex = line.indexOf(marker);
  if (markerIndex < 0) return [];
  try {
    const value = JSON.parse(line.slice(markerIndex + marker.length));
    const code = typeof value.errorCode === "string" && /^[0-9A-Z]{5}$/.test(value.errorCode)
      ? value.errorCode
      : null;
    return [{
      tool: typeof value.tool === "string" && /^[a-z_]{1,64}$/.test(value.tool) ? value.tool : "unknown",
      errorCode: code,
      errorName: ["Error", "TypeError", "PostgrestError", "UnknownError"].includes(value.errorName) ? value.errorName : "UnknownError",
      errorClass: ["database-schema", "read-tool-failure"].includes(value.errorClass) ? value.errorClass : "read-tool-failure",
    }];
  } catch {
    return [];
  }
}).slice(0, 12);
console.log(JSON.stringify({
  edgeLogPresent: true,
  edgeStages: safeEdgeStages.filter((stage) => lines.some((line) => line.includes(stage))),
  errorCategories,
  nextAppointment: {
    started: lines.some((line) => line.includes("MIRIAN_AI_NEXT_APPOINTMENT_START")),
    querySucceeded: lines.some((line) => line.includes("MIRIAN_AI_NEXT_APPOINTMENT_QUERY_SUCCEEDED")),
    queryFailed: lines.some((line) => line.includes("MIRIAN_AI_NEXT_APPOINTMENT_QUERY_FAILED ")),
  },
  directReadFailures: safeDirectReadFailures,
  errorLineCount: errorLines.length,
  signals: classify,
  providerFailure: safeProviderDiagnostics.at(-1) ?? null,
  requestFailure: safeRequestFailure.at(-1) ?? null,
  handlerFailure: safeHandlerFailure.at(-1) ?? null,
  providerFailureLedger: safeLedgerFailures.at(-1) ?? null,
  cleanupFailure: safeCleanupFailure.at(-1) ?? null,
}));
