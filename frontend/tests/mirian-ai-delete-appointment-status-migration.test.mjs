import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261212140000_admin_delete_appointment_expected_status.sql", import.meta.url),
  "utf8",
);

test("appointment deletion locks and compares the confirmed status before deleting", () => {
  assert.match(migration, /select\s+a\.status[\s\S]*?for update;/i);
  assert.match(migration, /p_expected_status\s+is not null[\s\S]*?v_current_status\s+is distinct from p_expected_status/i);
  assert.match(migration, /using errcode = '40001'/i);
  assert.match(migration, /delete from public\.appointments as a\s+where a\.id = p_appointment_id\s+and a\.status = v_current_status/i);
});
