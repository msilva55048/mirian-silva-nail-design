import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';

const root = new URL('..', import.meta.url).pathname;
const files = ['index.html', 'public/manifest.webmanifest', 'public/push-sw.js',
  ...readdirSync(join(root, 'src'), {recursive: true}).filter((file) => file.endsWith('.tsx') || file.endsWith('.ts')).map((file) => join('src', file))];

test('the business name is written "Nail Designer" across the site', () => {
  const wrong = files.filter((file) => /Nail Design(?!er)|<span>Nail Design</.test(readFileSync(join(root, file), 'utf8')));
  assert.deepEqual(wrong, []);
});
