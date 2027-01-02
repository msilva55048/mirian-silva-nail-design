import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {historyCutoff, waitsForHistory} from '../src/features/admin/adminHistory.ts';

const read = (path) => readFileSync(new URL(`../src/features/admin/${path}`, import.meta.url), 'utf8');

test('the first load covers whole months, reaching at least seven days back', () => {
  assert.equal(historyCutoff(new Date(2027, 0, 1, 21)), '2026-12-01');
  assert.equal(historyCutoff(new Date(2027, 0, 20)), '2027-01-01');
});

test('only dates older than the cutoff wait for the history', () => {
  assert.equal(waitsForHistory(true, '2026-12-01', '2026-12-25'), true);
  assert.equal(waitsForHistory(true, '2026-12-25', '2026-12-25'), false);
  assert.equal(waitsForHistory(false, '2026-12-01', '2026-12-25'), false);
});

test('agenda shows after the recent rows; finance and clients wait for everything', () => {
  const session = read('hooks/useAdminSession.ts');
  assert.match(session, /await loadAdminData\("recent"\)[\s\S]*await loadAdminData\("older"\)/);
  assert.match(session, /\.gte\("appointment_date", cutoff\)/);
  assert.match(session, /\.lt\("appointment_date", cutoff\)/);
  assert.match(read('AdminPanel.tsx'), /isLoadingHistory && \(adminView === "finance" \|\| adminView === "clients"\)/);
  assert.match(read('hooks/useAdminFinance.ts'), /isLoading \|\| isLoadingHistory \|\| hasInitializedFinanceMonthRef/);
});
