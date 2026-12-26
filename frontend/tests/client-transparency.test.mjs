import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../src/styles/app/38-cliente-rose.css', import.meta.url), 'utf8');

test('cartões da cliente usam a mesma transparência do próximo horário', () => {
  const block = css.slice(css.indexOf('/* Uma transparência só'));
  for (const card of ['client-logged-header', 'service-card', 'client-account-nav', 'client-account-page-card', 'client-profile-dashboard__summary']) {
    assert.ok(block.includes(card), card);
  }
  assert.match(block, /rgba\(255, 255, 255, \.72\) !important/);
});

test('sino tem o mesmo rosa da data na unha', () => {
  assert.match(css, /button\.client-push-bell \{[^}]*linear-gradient\(105deg, var\(--rose-soft\)/);
});
