import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../src/features/admin/${path}`, import.meta.url), 'utf8');

test('todo bloqueio pode ser editado e removido no card da agenda', () => {
  const cards = read('views/useAgendaCards.tsx');
  assert.doesNotMatch(cards, /\{isPersonalCommitment && \(\s*<div className="admin-booking-card__footer"/);
  assert.doesNotMatch(read('hooks/useScheduleBlocks.ts'), /!block\.is_personal_commitment\) return/);
});

test('bloqueio comum é salvo sem virar compromisso pessoal', () => {
  assert.match(read('hooks/useScheduleBlocks.ts'), /from\("schedule_blocks"\)\s*\.update\(\{block_date/);
});

test('etiqueta do bloqueio é vermelha', () => {
  assert.match(readFileSync(new URL('../src/styles/app/19-painel-agenda.css', import.meta.url), 'utf8'), /block-card__badge \{[^}]*#9b3646/);
});

test('tela de bloqueios: botão novo em cima do calendário e sem título repetido', () => {
  const view = read('views/BlocksView.tsx');
  assert.ok(view.indexOf('admin-block-new-action') < view.indexOf('admin-block-calendar-card'));
  assert.doesNotMatch(view, /<h2>Bloqueios do dia<\/h2>/);
});
