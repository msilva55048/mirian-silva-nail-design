import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {runnerImport} from 'vite';

const path = (file) => fileURLToPath(new URL(`../src/${file}`, import.meta.url));
const {module: {createBackController}} = await runnerImport(path('shared/backNavigation.ts'), {configFile: false, logLevel: 'silent'});
const wait = (time = 0) => new Promise((resolve) => setTimeout(resolve, time));

/** Histórico do navegador em miniatura: avisa que voltou só depois, como o de verdade. */
function browser(entries = [null]) {
  let index = entries.length - 1;
  let listener = () => {};
  const win = {
    left: false,
    addEventListener: (_name, callback) => { listener = callback; }, removeEventListener: () => { listener = () => {}; },
    setTimeout: (callback, time) => setTimeout(callback, time), clearTimeout,
    history: {
      get state() { return entries[index]; },
      pushState(state) { entries.splice(index + 1, Infinity, state); index += 1; },
      go(steps) { setTimeout(() => { if (index + steps < 0) { win.left = true; return; } if (index + steps >= entries.length) return; index += steps; listener({state: entries[index]}); }, 5); },
    },
    position: () => index, size: () => entries.length,
  };
  return win;
}
function app(win, start = 0) {
  let depth = start;
  const controller = createBackController(win);
  const set = (value) => { depth = value; controller.setDepth(depth); };
  controller.setOnBack(() => { const next = depth - 1; setTimeout(() => set(next), 1); });
  set(start);
  return {set, depth: () => depth, back: async () => { win.history.go(-1); await wait(30); }, controller};
}

test('de outra tela volta ao início, e do início sai do site', async () => {
  const win = browser(); const site = app(win);
  site.set(1);
  await site.back(); assert.equal(site.depth(), 0); assert.equal(win.left, false);
  await site.back(); assert.equal(win.left, true);
});

test('fecha primeiro o que está por cima da tela', async () => {
  const win = browser(); const site = app(win);
  site.set(1); site.set(2);
  await site.back(); assert.equal(site.depth(), 1);
  await site.back(); assert.equal(site.depth(), 0);
  await site.back(); assert.equal(win.left, true);
});

test('passar por várias telas não acumula voltas', async () => {
  const win = browser(); const site = app(win);
  for (let turn = 0; turn < 5; turn++) site.set(1);
  assert.equal(win.position(), 1);
  site.set(0); await wait(30);
  assert.equal(win.position(), 0, 'tocar em Início limpa o histórico');
  site.set(1); await wait(30); assert.equal(win.position(), 1);
});

test('fechar e abrir em seguida não se perde', async () => {
  const win = browser(); const site = app(win);
  site.set(2); site.set(1); site.set(2); await wait(40);
  assert.equal(win.position(), 2);
  await site.back(); assert.equal(site.depth(), 1);
});

test('atualizar a página em outra tela não deixa volta sobrando', async () => {
  const win = browser([null, {mirianBackDepth: 1}]); const site = app(win);
  await wait(30); assert.equal(win.position(), 0);
  await site.back(); assert.equal(win.left, true);
});

test('se a tela não puder fechar, ela continua tendo a sua volta', async () => {
  const win = browser(); const site = app(win);
  site.set(1); site.controller.setOnBack(() => {});
  win.history.go(-1); await wait(260);
  assert.equal(win.position(), 1); assert.equal(win.left, false);
});

test('avançar não reabre tela fechada', async () => {
  const win = browser(); const site = app(win);
  site.set(1); await site.back();
  win.history.go(1); await wait(40);
  assert.equal(win.position(), 0); assert.equal(site.depth(), 0);
});

test('painel e área da cliente usam o mesmo controle', () => {
  const read = (file) => readFileSync(path(file), 'utf8');
  assert.match(read('features/admin/hooks/useAdminBack.ts'), /adminView !== "agenda"\) \{\s*openAdminDashboardView\("agenda"\)/);
  assert.match(read('features/public/hooks/useBooking.ts'), /if \(isAwayFromHome\) closeClientAccountModal\(\)/);
});
