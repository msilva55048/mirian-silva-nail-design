import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {afterEach, test} from 'node:test';
import {canStartPull, installPullToRefresh} from '../src/shared/pullToRefresh.ts';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const node = (parentElement, {scrollTop = 0, lock = false, ignored = false} = {}) => ({parentElement, scrollTop, lock, closest: () => ignored ? {} : null});
globalThis.getComputedStyle = (element) => ({overscrollBehaviorY: element.lock ? 'none' : 'auto'});
class FakeElement {}
globalThis.Element = FakeElement;
afterEach(() => { delete globalThis.document; });

test('só começa do topo de uma área travada, na cliente ou no ADM', () => {
  const html = node(null, {lock: true});
  assert.equal(canStartPull(node(html)), true, 'cliente');
  assert.equal(canStartPull(node(node(node(null), {lock: true}))), true, 'ADM: a trava fica no conteúdo');
  assert.equal(canStartPull(node(node(null))), false, 'página comum usa o gesto do navegador');
  assert.equal(canStartPull(node(node(html, {scrollTop: 40}))), false, 'página rolada');
  assert.equal(canStartPull(node(html, {ignored: true})), false, 'campo ou Mirian IA');
  assert.equal(canStartPull(null), false);
});

function setup() {
  const listeners = {};
  let reloads = 0;
  globalThis.document = {
    addEventListener: (name, listener) => { listeners[name] = listener; },
    createElement: () => ({style: {}, classList: {toggle() {}, add() {}}, setAttribute() {}, remove() {}}),
    body: {append() {}},
  };
  installPullToRefresh(() => { reloads += 1; });
  const target = Object.assign(new FakeElement(), node(node(null, {lock: true})));
  const drag = (x, y, fingers = 1) => {
    const touches = (clientX, clientY) => Array.from({length: fingers}, () => ({clientX, clientY}));
    listeners.touchstart({touches: touches(100, 100), target});
    for (let step = 1; step <= 10; step++) listeners.touchmove({touches: touches(100 + x * step / 10, 100 + y * step / 10)});
    listeners.touchend({});
    return reloads;
  };
  return drag;
}

test('recarrega só com um puxão longo para baixo, e uma vez', () => {
  assert.equal(setup()(0, 60), 0, 'curto');
  assert.equal(setup()(200, 40), 0, 'de lado');
  assert.equal(setup()(0, -200), 0, 'para cima');
  assert.equal(setup()(0, 250, 2), 0, 'dois dedos');
  const drag = setup();
  assert.equal(drag(5, 250), 1);
  assert.equal(drag(5, 250), 1, 'não repete enquanto recarrega');
});

test('o gesto está ligado no site e a foto de fundo continua travada', () => {
  assert.match(read('bootstrap.tsx'), /installPullToRefresh\(\)/);
  for (const file of ['33-cliente-fundo-com-imagem', '35-adm-fundo-com-imagem']) assert.match(read(`styles/app/${file}.css`), /overscroll-behavior: none/);
});
