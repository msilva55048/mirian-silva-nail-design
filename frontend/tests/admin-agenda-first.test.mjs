import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {initialWeek, waitsForHistory} from '../src/features/admin/adminHistory.ts';

const read = (path) => readFileSync(new URL(`../src/features/admin/${path}`, import.meta.url), 'utf8');

test('the first load is the current week, monday to sunday', () => {
  assert.deepEqual(initialWeek(new Date(2027, 0, 1, 21)), {first: '2026-12-28', last: '2027-01-03'});
  assert.deepEqual(initialWeek(new Date(2027, 0, 3)), {first: '2026-12-28', last: '2027-01-03'});
  assert.deepEqual(initialWeek(new Date(2027, 0, 4)), {first: '2027-01-04', last: '2027-01-10'});
});

test('past and future dates wait for the rest', () => {
  const week = {first: '2026-12-28', last: '2027-01-03'};
  assert.equal(waitsForHistory(true, '2026-12-27', week), true);
  assert.equal(waitsForHistory(true, '2027-01-04', week), true);
  assert.equal(waitsForHistory(true, '2027-01-03', week), false);
  assert.equal(waitsForHistory(false, '2027-01-04', week), false);
});

test('only the week is asked first and unloaded dates never look free', () => {
  const session = read('hooks/useAdminSession.ts');
  assert.match(session, /await loadAdminData\("week"\)[\s\S]*await loadAdminData\("rest"\)/);
  assert.match(session, /\.gte\("appointment_date", week\.first\)\.lte\("appointment_date", week\.last\)/);
  assert.match(session, /appointment_date\.lt\.\$\{week\.first\},appointment_date\.gt\.\$\{week\.last\}/);
  assert.match(read('views/AgendaView.tsx'), /waitsForHistory\(isLoadingHistory, agendaDate\) \? \(\s*<div className="admin-loading">/);
  assert.match(read('hooks/useAppointmentEditor.ts'), /waitsForHistory\(isLoadingHistory, editAppointmentDate\)/);
});

test('screens that need everything wait for it', () => {
  assert.match(read('AdminPanel.tsx'), /isLoadingHistory && !\["agenda", "week", "settings"\]\.includes\(adminView\)/);
  assert.match(read('hooks/useAdminFinance.ts'), /isLoading \|\| isLoadingHistory \|\| hasInitializedFinanceMonthRef/);
});
