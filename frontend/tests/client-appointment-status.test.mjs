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

test("ação de confirmação registra o acionamento no banco", () => {
  assert.match(source, /mark_appointment_confirmation_sent/);
  assert.match(source, /if \(!await markConfirmationSent\(appointment\)\) return;\s*window\.open\(getWhatsAppUrl/);
  assert.doesNotMatch(source, /\.from\("appointments"\)\.update\(\{confirmation_sent_at/);
});

test("pendência só sai da lista depois que o banco registra o envio", () => {
  assert.match(source, /filter\(\(notification\) => !notification\.appointment\.confirmation_sent_at\)/);
  assert.match(source, /if \(error \|\| typeof data !== "string"\)[\s\S]{0,160}return false;/);
});
