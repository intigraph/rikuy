import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

// Quipu's portable snapshot is now called a "pendant" ("quipu pendant").
// The retired name may remain only as a compatibility identifier. Every
// remaining hit is listed here with its reason, so a new crew-facing use
// fails this test instead of quietly reintroducing the old name.
const retired = new RegExp(['q', 'pack'].join(''), 'i');
const root = fileURLToPath(new URL('..', import.meta.url));

const released = 'released Quipu engine bundle, vendored byte-for-byte; its legacy loader alias, '
  + 'on-disk pack directory name and doc comments are owned upstream';
const kept = {
  'web/legacy/pkg/quipu_wasm_explorer.js': [5, released],
  'web/legacy/pkg/quipu_wasm_explorer_bg.wasm': [4, released + ' (exported symbols)'],
  'web/today/replica-pkg/quipu_wasm_explorer.d.ts': [5, released + ' (generated declarations)'],
  'web/today/replica-pkg/quipu_wasm_explorer.js': [5, released + '; digest-pinned by the replica manifest'],
  'web/today/replica-pkg/quipu_wasm_explorer_bg.wasm': [2, released + ' (exported symbols); digest-pinned'],
  'web/legacy/worker.js': [1, 'API fallback: loads engines released before the loader was renamed'],
  'web/offline/explorer-worker.mjs': [1, 'API fallback: loads engines released before the loader was renamed'],
};

test('the retired snapshot name appears only as a justified compatibility identifier', () => {
  const files = execFileSync('git', ['ls-files', '-z'], {cwd: root, encoding: 'utf8'}).split('\0').filter(Boolean);
  const found = {};
  for (const file of files) {
    let text;
    try { text = readFileSync(root + file, 'latin1'); } catch { continue; }
    const lines = text.split('\n').filter(line => retired.test(line)).length;
    if (lines) found[file] = lines;
  }
  const expected = Object.fromEntries(Object.entries(kept).map(([file, [lines]]) => [file, lines]));
  assert.deepEqual(found, expected, 'use "pendant" / "quipu pendant"; list any new compatibility hit with its reason');
  assert.equal(Object.values(expected).reduce((a, b) => a + b, 0), 23);
  for (const [, [, reason]] of Object.entries(kept)) assert.ok(reason.length > 10);
});
