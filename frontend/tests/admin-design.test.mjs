import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('menu da ADM fica no card do topo, com oito botões curtos e Mirian IA', () => {
  const header = read('features/admin/views/AdminHeader.tsx');
  for (const label of ['Agenda', 'Novo', 'Clientes', 'Financeiro', 'Horários', 'Bloqueios', 'Espera', 'Serviços']) {
    assert.ok(header.includes(`label: "${label}"`), label);
  }
  assert.match(header, /mirian-ai-launcher/);
});

test('visual da ADM: estilo carregado, sem afetar a tela de entrada', () => {
  assert.match(read('App.css'), /39-adm-rose\.css/);
  const css = read('styles/app/39-adm-rose.css');
  assert.match(css, /\.admin-available-times-panel/);
  assert.doesNotMatch(css, /admin-login/);
});
