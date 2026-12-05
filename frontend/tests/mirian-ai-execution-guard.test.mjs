import assert from "node:assert/strict";
import test from "node:test";
import {
  canonicalToolCallKey,
  isRetryableProviderError,
  MIRIAN_AI_EXECUTION_LIMITS,
  MirianAiExecutionGuard,
  MirianAiExecutionLimitError,
  invokeWithTransientRetry,
  parseToolArguments,
  assertModelContextSize,
} from "../supabase/functions/_shared/executionGuard.ts";

const guard = (extra = {}) => new MirianAiExecutionGuard({ commandId: "test-command", ...extra });

test("close invokes the injected timer cleanup with the global receiver", () => {
  let receiver;
  const execution = guard({
    clearTimer: function () { receiver = this; },
  });
  execution.close();
  assert.equal(receiver, globalThis);
});

test("server-side limits are fixed and independent of model output", () => {
  assert.deepEqual(MIRIAN_AI_EXECUTION_LIMITS, {
    dailyNeurons: 7000,
    commandNeurons: 250,
    llmCalls: 5,
    toolExecutions: 10,
    ragQueries: 2,
    embeddingCalls: 12,
    retries: 1,
    timeoutMs: 45000,
    maxContextCharacters: 12000,
    maxOutputTokens: 250,
  });
});

test("repeating the same tool forever fails closed before its second execution", () => {
  const execution = guard();
  try {
    execution.reserveTool("get_services", { include_inactive: false });
    assert.throws(
      () => execution.reserveTool("get_services", { include_inactive: false }),
      (error) => error instanceof MirianAiExecutionLimitError && error.code === "repeated-tool-call",
    );
    assert.equal(execution.snapshot.toolExecutions, 1);
  } finally { execution.close(); }
});

test("canonical tool arguments catch order, whitespace and case variants", () => {
  assert.equal(
    canonicalToolCallKey("search_clients", { query: " ANA ", include: ["A", "B"] }),
    canonicalToolCallKey("search_clients", { include: ["a", "b"], query: "ana" }),
  );
});

test("alternating tool cycles stop when a prior semantic call repeats", () => {
  const execution = guard();
  try {
    execution.reserveTool("search_clients", { query: "ana" });
    execution.reserveTool("get_services", {});
    assert.throws(() => execution.reserveTool("search_clients", { query: " ANA " }), /Detectei uma ferramenta repetida/);
    assert.equal(execution.snapshot.toolExecutions, 2);
  } finally { execution.close(); }
});

test("malformed tool JSON, arrays, primitives and oversized payloads are rejected", () => {
  for (const input of ["{", "[]", "null", "\"x\"", "x".repeat(8001)]) {
    assert.throws(() => parseToolArguments(input), (error) => error.code === "malformed-tool-arguments");
  }
});

test("LLM, tool, RAG, embedding, retry and command neuron limits stop deterministically", () => {
  const execution = guard();
  try {
    for (let i = 0; i < 5; i += 1) execution.reserveChatCall(1);
    assert.throws(() => execution.reserveChatCall(1), (error) => error.code === "llm-call-limit");
  } finally { execution.close(); }

  const tools = guard();
  try {
    for (let i = 0; i < 10; i += 1) tools.reserveTool(`tool_${i}`, {});
    assert.throws(() => tools.reserveTool("tool_10", {}), (error) => error.code === "tool-execution-limit");
  } finally { tools.close(); }

  const rag = guard();
  try {
    rag.reserveRagQuery(); rag.reserveRagQuery();
    assert.throws(() => rag.reserveRagQuery(), (error) => error.code === "rag-query-limit");
  } finally { rag.close(); }

  const budget = guard();
  try {
    budget.reserveEmbeddingCall(125);
    budget.reserveChatCall(125);
    assert.throws(() => budget.reserveChatCall(1), (error) => error.code === "command-neuron-budget-exhausted");
    assert.equal(budget.snapshot.reservedNeurons, 250);
  } finally { budget.close(); }

  const retry = guard();
  try {
    retry.reserveChatCall(1, true);
    assert.throws(() => retry.reserveChatCall(1, true), (error) => error.code === "retry-limit");
  } finally { retry.close(); }
});

test("global deadline and user cancellation abort the execution context", () => {
  let now = 0;
  let timeoutCallback;
  const execution = guard({ now: () => now, setTimer: (callback) => { timeoutCallback = callback; return 1; }, clearTimer: () => {} });
  try {
    now = 45000;
    assert.throws(() => execution.assertActive(), (error) => error.code === "command-timeout");
    assert.equal(execution.signal.aborted, true);
  } finally { execution.close(); }

  const controller = new AbortController();
  const cancelled = guard({ signal: controller.signal });
  try {
    controller.abort("user-cancelled");
    assert.throws(() => cancelled.reserveTool("create_appointment", {}), (error) => error.code === "command-cancelled");
  } finally { cancelled.close(); }
  assert.equal(typeof timeoutCallback, "function");
});

test("only transient transport/server failures can be retried; 429, auth and permanent errors cannot", () => {
  assert.equal(isRetryableProviderError({ code: "ECONNRESET" }), true);
  assert.equal(isRetryableProviderError({ status: 503 }), true);
  assert.equal(isRetryableProviderError({ status: 429, message: "rate limit" }), false);
  assert.equal(isRetryableProviderError({ status: 429, cloudflareErrorCode: 3040, cloudflareFailureKind: "capacity" }), true);
  assert.equal(isRetryableProviderError({ status: 429, cloudflareErrorCode: 3036, cloudflareFailureKind: "daily_quota" }), false);
  assert.equal(isRetryableProviderError({ cloudflareFailureKind: "communication" }), true);
  assert.equal(isRetryableProviderError({ status: 401 }), false);
  assert.equal(isRetryableProviderError({ status: 400 }), false);
  assert.equal(isRetryableProviderError({ name: "AbortError" }), false);
  assert.equal(isRetryableProviderError({ message: "quota exhausted" }), false);
});

test("retry mock retries one transient failure only after reserving each attempt", async () => {
  const execution = guard();
  const reservations = [];
  let calls = 0;
  try {
    const result = await invokeWithTransientRetry({
      guard: execution,
      reserve: async (retry) => { reservations.push(retry); execution.reserveChatCall(2, retry); },
      invoke: async () => {
        calls += 1;
        if (calls === 1) throw { status: 503 };
        return "ok";
      },
    });
    assert.equal(result, "ok");
    assert.deepEqual(reservations, [false, true]);
    assert.equal(calls, 2);
  } finally { execution.close(); }
});

test("Cloudflare capacity error code 3040 retries once after reserving the retry", async () => {
  const execution = guard();
  const reservations = [];
  let calls = 0;
  try {
    const result = await invokeWithTransientRetry({
      guard: execution,
      reserve: async (retry) => {
        reservations.push(retry);
        execution.reserveChatCall(2, retry);
      },
      invoke: async () => {
        calls += 1;
        if (calls === 1) {
          throw {status: 429, cloudflareErrorCode: 3040, cloudflareFailureKind: "capacity"};
        }
        return "recovered";
      },
    });
    assert.equal(result, "recovered");
    assert.deepEqual(reservations, [false, true]);
    assert.equal(calls, 2);
    assert.equal(execution.snapshot.retries, 1);
  } finally { execution.close(); }
});

test("unavailable persistent circuit ledger prevents retrying a transient error", async () => {
  const execution = guard();
  let calls = 0;
  try {
    await assert.rejects(invokeWithTransientRetry({
      guard: execution,
      reserve: async (retry) => execution.reserveChatCall(1, retry),
      invoke: async () => { calls += 1; throw { status: 503 }; },
      onFailure: async () => false,
    }));
    assert.equal(calls, 1);
    assert.equal(execution.snapshot.retries, 0);
  } finally { execution.close(); }
});

test("429, exhausted quota, permanent error, cancellation and timeout never retry", async () => {
  for (const failure of [
    { status: 429, message: "free allocation exhausted" },
    { status: 401 },
    { status: 400 },
    { name: "AbortError" },
  ]) {
    const execution = guard();
    let calls = 0;
    try {
      await assert.rejects(invokeWithTransientRetry({
        guard: execution,
        reserve: async (retry) => execution.reserveChatCall(1, retry),
        invoke: async () => { calls += 1; throw failure; },
      }));
      assert.equal(calls, 1);
      assert.equal(execution.snapshot.retries, 0);
    } finally { execution.close(); }
  }
});

test("oversized model context fails before any provider invocation", () => {
  assert.throws(() => assertModelContextSize(12001), (error) => error.code === "model-context-too-large");
  assert.doesNotThrow(() => assertModelContextSize(12000));
});
