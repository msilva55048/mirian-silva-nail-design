import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {appSource} from "./support/appSource.mjs";

const source = appSource;
const migration = fs.readFileSync("supabase/migrations/20260912160000_client_confirmation_status.sql", "utf8");

test("status visual da cliente respeita precedência e confirmação persistente", () => {
  assert.match(source, /appointment\.status === "cancelled".*Cancelado/s);
  assert.match(source, /appointment\.status === "completed".*Realizado/s);
  assert.match(source, /appointment\.confirmation_sent_at.*Confirmado/s);
  assert.match(source, /return \{label: "Agendado"/);
  assert.match(migration, /add column if not exists confirmation_sent_at/);
});

test("histórico da cliente ordena pela data e horário do appointment", () => {
  assert.match(source, /return second - first/);
  assert.doesNotMatch(source, /if \(aActive !== bActive\)/);
});
