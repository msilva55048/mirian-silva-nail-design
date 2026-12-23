import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {test} from 'node:test';

const entry = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
for (const value of [undefined, 'false', 'TRUE', ' true', 'true ', '1', '', 'true']) {
  test(`maintenance bootstrap uses exact flag: ${JSON.stringify(value)}`, () => {
    const loaded = [];
    const source = entry
      .replaceAll('import.meta.env.VITE_MAINTENANCE_MODE', JSON.stringify(value) ?? 'undefined')
      .replace(/import\(([^)]+)\)/g, 'load($1)');
    vm.runInNewContext(source, {load: path => {loaded.push(path); return Promise.resolve();}});
    assert.deepEqual(loaded, value === 'true' ? ['./maintenance.ts'] : ['./bootstrap.tsx', './preloadScreen.ts']);
    assert.doesNotMatch(entry, /^import\s/m, 'no static application import before the decision');
  });
}
