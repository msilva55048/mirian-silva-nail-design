import assert from "node:assert/strict";
import {mkdtemp, rm, writeFile} from "node:fs/promises";
import {spawnSync} from "node:child_process";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import test from "node:test";

const summarizer = fileURLToPath(new URL("../../scripts/summarize-mirian-ai-edge-log.mjs", import.meta.url));

test("edge summary extracts Cloudflare status and code without returning raw details", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mirian-ai-log-summary-"));
  const logFile = join(directory, "edge.log");
  try {
    await writeFile(logFile, [
      '# MIRIAN_AI_PROVIDER_FAILURE {"httpStatus":429,"cloudflareErrorCode":3040,"failureKind":"capacity","body":"DO_NOT_PRINT_PROVIDER_BODY"}',
      '# MIRIAN_AI_REQUEST_FAILURE {"errorName":"Error","httpStatus":503,"cloudflareErrorCode":3040,"failureKind":"capacity","executionLimitCode":null}',
      '# MIRIAN_AI_PROVIDER_FAILURE_RECORD {"persisted":false,"httpStatus":400,"databaseCode":"PGRST202","message":"DO_NOT_PRINT_DATABASE_BODY"}',
      '# MIRIAN_AI_HANDLER_FAILURE {"errorName":"TypeError","httpStatus":500,"failureKind":"request","private":"DO_NOT_PRINT_HANDLER_BODY"}',
      '# MIRIAN_AI_CLEANUP_FAILURE {"stage":"finish_command_rpc","private":"DO_NOT_PRINT_CLEANUP_BODY"}',
      'MIRIAN_AI_HANDLER_START',
      'MIRIAN_AI_ADMIN_AUTHORIZED',
      'MIRIAN_AI_CHAT_START',
      'MIRIAN_AI_CHAT_PREFLIGHT_COMPLETE',
      'MIRIAN_AI_CHAT_DIRECT_READ_START {"tool":"get_schedule"}',
      'MIRIAN_AI_CHAT_DIRECT_READ_FAILURE {"tool":"get_schedule","errorCode":"42703","errorName":"PostgrestError","errorClass":"database-schema","private":"DO_NOT_PRINT_DIRECT_READ_BODY"}',
      'MIRIAN_AI_NEXT_APPOINTMENT_START',
      'MIRIAN_AI_NEXT_APPOINTMENT_QUERY_FAILED {"errorName":"PostgrestError","private":"DO_NOT_PRINT_QUERY_BODY"}',
    ].join("\n"));
    const result = spawnSync(process.execPath, [summarizer, logFile], {encoding: "utf8"});
    assert.equal(result.status, 0, result.stderr);
    const summary = JSON.parse(result.stdout);
    assert.deepEqual(summary.providerFailure, {
      httpStatus: 429,
      cloudflareErrorCode: 3040,
      failureKind: "capacity",
    });
    assert.deepEqual(summary.requestFailure, {
      httpStatus: 503,
      cloudflareErrorCode: 3040,
      failureKind: "capacity",
      errorName: "Error",
    });
    assert.deepEqual(summary.providerFailureLedger, {
      persisted: false,
      httpStatus: 400,
      databaseCode: "PGRST202",
    });
    assert.deepEqual(summary.handlerFailure, {
      httpStatus: 500,
      failureKind: "request",
      errorName: "TypeError",
    });
    assert.deepEqual(summary.cleanupFailure, {stage: "finish_command_rpc"});
    assert.deepEqual(summary.nextAppointment, {started: true, querySucceeded: false, queryFailed: true});
    assert.deepEqual(summary.directReadFailures, [{tool:"get_schedule",errorCode:"42703",errorName:"PostgrestError",errorClass:"database-schema"}]);
    assert.deepEqual(summary.edgeStages, [
      "MIRIAN_AI_HANDLER_START",
      "MIRIAN_AI_ADMIN_AUTHORIZED",
      "MIRIAN_AI_CHAT_START",
      "MIRIAN_AI_CHAT_PREFLIGHT_COMPLETE",
      "MIRIAN_AI_CHAT_DIRECT_READ_START",
      "MIRIAN_AI_CHAT_DIRECT_READ_FAILURE",
      "MIRIAN_AI_NEXT_APPOINTMENT_START",
      "MIRIAN_AI_NEXT_APPOINTMENT_QUERY_FAILED",
    ]);
    assert.doesNotMatch(result.stdout, /DO_NOT_PRINT_PROVIDER_BODY|DO_NOT_PRINT_DATABASE_BODY|DO_NOT_PRINT_HANDLER_BODY|DO_NOT_PRINT_CLEANUP_BODY|DO_NOT_PRINT_QUERY_BODY|DO_NOT_PRINT_DIRECT_READ_BODY/);
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});
