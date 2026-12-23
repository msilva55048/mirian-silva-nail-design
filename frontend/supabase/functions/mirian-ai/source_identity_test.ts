import {
  canonicalizeSourceBytes,
  computeMirianAiSourceDigest,
  digestMirianAiSourceRows,
  resolveSourceFunctionsRoot,
  runtimeVersionFromSource,
  sourceReadFailureCode,
  sourceDigestFromVersionMarker,
} from "../_shared/sourceIdentity.ts";
import {
  MIRIAN_AI_SOURCE_FINGERPRINT_SHA256,
  MIRIAN_AI_SOURCE_MANIFEST,
} from "../sourceFingerprint.ts";

function assertEquals(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(`Expected ${String(expected)}, received ${String(actual)}.`);
  }
}

Deno.test("source digest is stable and changes when a source entry changes", async () => {
  const firstRows = [
    `mirian-ai/index.ts|${"a".repeat(64)}`,
    `_shared/provider.ts|${"b".repeat(64)}`,
    `deno.json|${"c".repeat(64)}`,
    `deno.lock|${"d".repeat(64)}`,
  ];
  const first = await digestMirianAiSourceRows(firstRows);
  const repeated = await digestMirianAiSourceRows([...firstRows]);
  assertEquals(first, repeated);
  assertEquals(first.length, 64);

  const changed = await digestMirianAiSourceRows([
    ...firstRows.slice(0, 1),
    `_shared/provider.ts|${"e".repeat(64)}`,
    ...firstRows.slice(2),
  ]);
  assertEquals(changed === first, false);
});

Deno.test("source file identity canonicalizes Windows and Unix line endings", () => {
  const windows = canonicalizeSourceBytes(new TextEncoder().encode("first\r\nsecond\r\n"));
  const unix = canonicalizeSourceBytes(new TextEncoder().encode("first\nsecond\n"));
  assertEquals(new TextDecoder().decode(windows), "first\nsecond\n");
  assertEquals(windows.length, unix.length);
  assertEquals(windows.every((byte, index) => byte === unix[index]), true);
});

Deno.test("source manifest matches the current worktree files", async () => {
  const rows = MIRIAN_AI_SOURCE_MANIFEST.split("\n");
  assertEquals(rows.length > 1, true);
  assertEquals(
    await digestMirianAiSourceRows(rows),
    MIRIAN_AI_SOURCE_FINGERPRINT_SHA256,
  );
  assertEquals(
    await computeMirianAiSourceDigest(new URL("../", import.meta.url)),
    MIRIAN_AI_SOURCE_FINGERPRINT_SHA256,
  );
});

Deno.test("source digest fallback accepts only the authorized worktree marker", () => {
  const digest = "a".repeat(64);
  assertEquals(sourceDigestFromVersionMarker(`worktree-a8fea356-${digest}`), digest);
  assertEquals(
    sourceDigestFromVersionMarker(`worktree-a8fea356-${digest.toUpperCase()}`),
    digest,
  );
  assertEquals(sourceDigestFromVersionMarker(`worktree-deadbeef-${digest}`), null);
  assertEquals(sourceDigestFromVersionMarker(`worktree-a8fea356-${digest}-extra`), null);
  assertEquals(sourceDigestFromVersionMarker("local-source"), null);
});

Deno.test("local runtime version follows the loaded source digest even when its container marker is stale", () => {
  const digest = "b".repeat(64);
  assertEquals(
    runtimeVersionFromSource(`worktree-a8fea356-${"a".repeat(64)}`, digest, true),
    `worktree-a8fea356-${digest}`,
  );
  assertEquals(
    runtimeVersionFromSource("release-commit-123", digest, false),
    "release-commit-123",
  );
  assertEquals(runtimeVersionFromSource("", null, true), "local-source-unverified");
});

Deno.test("source identity can hash the explicitly mounted functions root from a bundled main service", () => {
  assertEquals(
    resolveSourceFunctionsRoot(
      "/Users/Notebook/AppData/Local/Temp/mirian-ai-local-functional/supabase/functions",
      "file:///root/index.ts",
    ).href,
    "file:///Users/Notebook/AppData/Local/Temp/mirian-ai-local-functional/supabase/functions/",
  );
  assertEquals(
    resolveSourceFunctionsRoot(undefined, "file:///root/mirian-ai/index.ts").href,
    "file:///root/",
  );
  assertEquals(
    resolveSourceFunctionsRoot(
      undefined,
      "file:///root/index.ts",
      "/Users/Notebook/AppData/Local/Temp/mirian-ai-local-functional",
    ).href,
    "file:///Users/Notebook/AppData/Local/Temp/mirian-ai-local-functional/supabase/functions/",
  );
});

Deno.test("source read diagnostics expose only sanitized exception type and code", () => {
  const error = Object.assign(new Error("sensitive path and details"), {
    name: "NotCapable",
    code: "ERR_NOT_CAPABLE",
  });
  assertEquals(sourceReadFailureCode(error), "NotCapable:ERR_NOT_CAPABLE");
  assertEquals(sourceReadFailureCode(new Error("secret path")), "Error:unknown");
  assertEquals(sourceReadFailureCode("secret string"), "unknown:unknown");
});
