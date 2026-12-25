import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('o atalho não esconde os botões de navegação do celular', () => {
  // "fullscreen" some com os botões do Android até a pessoa puxar a tela.
  assert.equal(JSON.parse(read('public/manifest.webmanifest')).display, 'standalone');
});

test('os estilos do atalho valem para standalone e o endereço do manifest não muda', () => {
  assert.match(read('src/features/public/publicStartup.ts'), /display-mode: standalone/);
  assert.match(read('src/features/public/styles/publicMobileStyles.ts'), /display-mode: standalone/);
  // Trocar o endereço pode impedir o Chrome de atualizar os atalhos já instalados.
  assert.match(read('index.html'), /href="\/manifest\.webmanifest\?v=3"/);
});
