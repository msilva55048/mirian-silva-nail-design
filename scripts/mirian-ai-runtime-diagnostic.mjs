import assert from "node:assert/strict";
import {appendFileSync, closeSync, mkdirSync, openSync, readFileSync, writeFileSync} from "node:fs";
import path from "node:path";
import {spawn, spawnSync} from "node:child_process";

const runnerTemp = path.resolve(process.env.RUNNER_TEMP ?? "");
const stackRoot = path.resolve(process.argv[2] ?? "");
const envFile = path.resolve(process.argv[3] ?? "");
assert(runnerTemp && stackRoot.startsWith(`${runnerTemp}${path.sep}`), "Diagnostic stack must stay in RUNNER_TEMP.");
assert(envFile.startsWith(`${runnerTemp}${path.sep}`), "Diagnostic environment must stay in RUNNER_TEMP.");
assert.equal(path.basename(stackRoot), "mirian-ai-supabase");
const repoRoot = process.cwd();
const runtimeLog = path.join(runnerTemp, "mirian-ai-runtime-diagnostic.log");
const dockerLog = path.join(runnerTemp, "mirian-ai-docker-runtime.log");
writeFileSync(runtimeLog, "", {mode: 0o600, flag: "w"});
writeFileSync(dockerLog, "", {mode: 0o600, flag: "w"});

const version = (command, args) => {
  const result = spawnSync(command, args, {encoding: "utf8", timeout: 15_000});
  if (result.status !== 0) throw new Error(`${command} version probe failed.`);
  return result.stdout.trim().split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 3);
};
const versions = {supabase: version("supabase", ["--version"]), deno: version("deno", ["--version"])};

function collectRuntimeLogs() {
  const listed = spawnSync("docker", ["ps", "-a", "--format", "{{.Names}} {{.Image}}"], {encoding: "utf8", timeout: 15_000});
  if (listed.status !== 0) {
    appendFileSync(dockerLog, "docker_container_list_failed\n");
    return [];
  }
  const containers = listed.stdout.split(/\r?\n/).filter(Boolean).map((line) => {
    const separator = line.indexOf(" ");
    return {name: line.slice(0, separator), image: line.slice(separator + 1)};
  }).filter(({name, image}) => /mirian-ai-functional-homologation/i.test(name) && /edge|gateway/i.test(`${name} ${image}`));
  for (const {name} of containers) {
    const result = spawnSync("docker", ["logs", "--tail", "3000", name], {encoding: "utf8", timeout: 15_000, maxBuffer: 8 * 1024 * 1024});
    appendFileSync(dockerLog, `\n# container=${name}\n${result.stdout ?? ""}\n${result.stderr ?? ""}`);
  }
  return containers.map(({name, image}) => ({name, image}));
}

const processes = new Set();
function stop(child) {
  if (!child || child.exitCode !== null) return Promise.resolve();
  child.kill("SIGTERM");
  return Promise.race([
    new Promise((resolve) => child.once("exit", resolve)),
    new Promise((resolve) => setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 3_000)),
  ]);
}
function serve(logPath) {
  appendFileSync(logPath, "\n# serving=all-functions\n");
  const logFd = openSync(logPath, "a", 0o600);
  const child = spawn("supabase", ["functions", "serve", "--no-verify-jwt", "--env-file", envFile, "--debug"], {
    cwd: stackRoot,
    stdio: ["ignore", logFd, logFd],
    windowsHide: true,
  });
  child.on("error", (error) => {
    const code = error && typeof error === "object" && "code" in error && typeof error.code === "string"
      ? error.code.replace(/[^A-Z0-9_-]/gi, "").slice(0, 40)
      : "SPAWN_FAILED";
    appendFileSync(logPath, `# supabase_cli_spawn_error=${code}\n`);
  });
  closeSync(logFd);
  processes.add(child);
  return child;
}

async function waitForProbe(url, expectedStatus, method = "GET", child) {
  let lastStatus = 0;
  for (let attempt = 0; attempt < 45; attempt += 1) {
    if (child && (child.exitCode !== null || child.signalCode !== null)) break;
    try {
      const response = await fetch(url, {method, signal: AbortSignal.timeout(2_000)});
      lastStatus = response.status;
      if (lastStatus === expectedStatus) return response;
    } catch { /* Retry while the isolated edge runtime starts. */ }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  const error = new Error(`Isolated runtime readiness expected HTTP ${expectedStatus}; last status ${lastStatus}.`);
  error.expectedStatus = expectedStatus;
  error.lastStatus = lastStatus;
  throw error;
}

async function diagnostic() {
  const apiUrl = process.env.SUPABASE_URL;
  assert.equal(new URL(apiUrl).origin, "http://127.0.0.1:54321");
  const probeDir = path.join(stackRoot, "supabase", "functions", "boot-probe");
  mkdirSync(probeDir, {recursive: true});
  writeFileSync(path.join(probeDir, "index.ts"), 'Deno.serve(() => Response.json({ok: true, runtime: "supabase-edge-runtime"}));\n', {mode: 0o600, flag: "wx"});

  let miniStatus = "failed";
  let functionStatus = "not-run";
  let anonymousStatus = 0;
  let independentAdminCheck = null;
  let integrationFailure = null;
  let containers = [];
  let failureClass = null;
  let readiness = null;
  let safeRuntimeSamples = [];
  const restartResults = [];
  try {
    let activeChild = serve(runtimeLog);
    const miniResponse = await waitForProbe(`${apiUrl}/functions/v1/boot-probe`, 200, "GET", activeChild);
    const miniBody = await miniResponse.json();
    assert.deepEqual(miniBody, {ok: true, runtime: "supabase-edge-runtime"});
    miniStatus = "passed";
    await waitForProbe(`${apiUrl}/functions/v1/mirian-ai`, 200, "OPTIONS", activeChild);
    const anonymous = await fetch(`${apiUrl}/functions/v1/mirian-ai`, {
      method: "POST",
      headers: {"content-type": "application/json"},
      body: JSON.stringify({mode: "chat"}),
      signal: AbortSignal.timeout(10_000),
    });
    anonymousStatus = anonymous.status;
    assert.equal(anonymousStatus, 401, "Unauthenticated request must remain rejected.");
    const login = await fetch(`${apiUrl}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {apikey: process.env.SUPABASE_PUBLISHABLE_KEY, "content-type": "application/json; charset=utf-8"},
      body: JSON.stringify({email: process.env.MIRIAN_AI_TEST_ADMIN_EMAIL, password: process.env.MIRIAN_AI_TEST_ADMIN_PASSWORD}),
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(login.status, 200, "Fictitious administrator login failed.");
    const {access_token: adminToken} = await login.json();
    const adminCheck = await fetch(`${apiUrl}/rest/v1/rpc/is_admin`, {
      method: "POST",
      headers: {apikey: process.env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${adminToken}`, "content-type": "application/json"},
      body: "{}",
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(adminCheck.status, 200, "Independent admin permission query failed.");
    independentAdminCheck = await adminCheck.json();
    const integration = spawnSync(process.execPath, [path.join(repoRoot, "scripts/mirian-ai-next-appointment-e2e.mjs")], {
      cwd: repoRoot,
      env: process.env,
      encoding: "utf8",
      timeout: 35_000,
      maxBuffer: 2 * 1024 * 1024,
    });
    appendFileSync(runtimeLog, `\n# authenticated_e2e_exit=${integration.status ?? integration.error?.code ?? "unknown"}\n${integration.stdout ?? ""}\n${integration.stderr ?? ""}`);
    functionStatus = integration.status === 0 ? "passed" : "failed";
    if (integration.status !== 0) {
      const assertion = `${integration.stdout ?? ""}\n${integration.stderr ?? ""}`.split(/\r?\n/).find((line) => line.includes("AssertionError [ERR_ASSERTION]")) ?? "";
      const details = assertion.match(/falhou:\s*(\{.*\})/)?.[1];
      try { integrationFailure = details ? JSON.parse(details) : {assertionPresent: Boolean(assertion)}; } catch { integrationFailure = {assertionPresent: Boolean(assertion)}; }
    }
    if (functionStatus !== "passed") failureClass = integration.status === null ? "e2e_process_error" : "authenticated_function_request_failed";
    if (functionStatus === "passed") {
      for (let cycle = 2; cycle <= 3; cycle += 1) {
        await stop(activeChild);
        processes.delete(activeChild);
        activeChild = serve(runtimeLog);
        await waitForProbe(`${apiUrl}/functions/v1/mirian-ai`, 200, "OPTIONS", activeChild);
        const repeated = spawnSync(process.execPath, [path.join(repoRoot, "scripts/mirian-ai-next-appointment-e2e.mjs")], {
          cwd: repoRoot, env: process.env, encoding: "utf8", timeout: 120_000, maxBuffer: 2 * 1024 * 1024,
        });
        appendFileSync(runtimeLog, `\\n# restarted_edge_cycle=${cycle} exit=${repeated.status ?? repeated.error?.code ?? "unknown"}\\n${repeated.stdout ?? ""}\\n${repeated.stderr ?? ""}`);
        const passed = repeated.status === 0;
        restartResults.push({initialization: cycle, passed});
        if (!passed) { functionStatus = "failed"; break; }
      }
    }
    containers = collectRuntimeLogs();
  } catch (error) {
    failureClass ??= error instanceof Error && /HTTP 200/.test(error.message) ? "runtime_readiness" : "diagnostic_error";
    if (error && typeof error === "object" && "expectedStatus" in error) {
      readiness = {expected: error.expectedStatus, last: error.lastStatus};
    }
    appendFileSync(runtimeLog, `\n# diagnostic_failure_class=${failureClass}\n`);
    containers = collectRuntimeLogs();
  } finally {
    for (const child of processes) await stop(child);
    processes.clear();
  }
  const combined = path.join(runnerTemp, "mirian-ai-runtime-combined.log");
  const combinedText = [readFileSync(runtimeLog, "utf8"), readFileSync(dockerLog, "utf8")].join("\n");
  writeFileSync(combined, combinedText, {mode: 0o600, flag: "w"});
  const secrets = ["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY", "MIRIAN_AI_TEST_ADMIN_PASSWORD", "MIRIAN_AI_TEST_ADMIN_EMAIL", "SUPABASE_URL", "SUPABASE_DB_URL"]
    .map((key) => process.env[key])
    .filter((value) => typeof value === "string" && value.length >= 6);
  safeRuntimeSamples = [...new Set(combinedText.split(/\r?\n/)
    .filter((line) => /BOOT_ERROR|worker.*(error|boot)|Uncaught|AssertionError|MIRIAN_AI_(?:HANDLER|ADMIN|CHAT|NEXT)|failed to bootstrap/i.test(line))
    .map((line) => {
      let safe = line.replace(/\u001b\[[0-9;]*m/g, "").replace(/^\S+\s+/, "").trim();
      for (const secret of secrets) safe = safe.replaceAll(secret, "[credential]");
      return safe
        .replace(/Bearer\s+[^\s,"'}]+/gi, "Bearer [credential]")
        .replace(/https?:\/\/[^\s,"'}]+/gi, "[url]")
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
        .replace(/\b\d{8,}\b/g, "[number]")
        .replace(/Cliente\s+[\p{L} .'-]{2,60}/giu, "[client]")
        .replace(/\s+/g, " ")
        .slice(0, 240);
    })
    .filter((line) => line.length > 0)
    .slice(-12))];
  const summaryScript = path.join(repoRoot, "scripts/summarize-mirian-ai-edge-log.mjs");
  const summary = spawnSync(process.execPath, [summaryScript, combined], {encoding: "utf8", timeout: 10_000});
  if (summary.status !== 0) throw new Error("Runtime diagnostic summarizer failed.");
  console.log(JSON.stringify({
    diagnosticOnly: true,
    versions,
    minimalRuntime: miniStatus,
    authenticatedFunction: functionStatus,
    anonymousRequestStatus: anonymousStatus,
    independentAdminCheck,
    integrationFailure,
    failureClass,
    readiness,
    runtimeContainers: containers,
    edgeInitializations: restartResults.length + 1,
    restartResults,
    safeRuntimeSamples,
    safeRuntimeSummary: JSON.parse(summary.stdout),
    rawLogsWrittenUnderRunnerTemp: true,
    inferenceAttempted: false,
  }));
  if (miniStatus !== "passed" || functionStatus !== "passed" || anonymousStatus !== 401 || restartResults.length !== 2 || restartResults.some((item) => !item.passed)) process.exitCode = 1;
}

await diagnostic();
