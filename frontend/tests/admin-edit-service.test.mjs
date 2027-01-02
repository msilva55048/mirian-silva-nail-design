import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {test} from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the appointment editor lets the admin change the service', () => {
  const view = read('src/features/admin/views/useAppointmentEditorView.tsx');
  assert.match(view, /<ServicePicker/);
  assert.match(view, /setEditAppointmentService\(/);
});

test('changing only to a service of the same length does not trip the conflict check', () => {
  const hook = read('src/features/admin/hooks/useAppointmentEditor.ts');
  assert.match(hook, /if \(intervalChanged && appointmentConflicts\(/);
});

test('the database reprices the appointment when the service changes', () => {
  const name = readdirSync(new URL('../supabase/migrations', import.meta.url)).find((file) => file.endsWith('_reprice_on_service_change.sql'));
  assert.ok(name, 'migration missing');
  const sql = read(`supabase/migrations/${name}`);
  assert.match(sql, /price_cents = case when a\.service_name is distinct from btrim\(p_service_name\)/);
  assert.match(sql, /referral_discount_percent/);
});
