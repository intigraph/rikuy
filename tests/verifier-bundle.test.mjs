import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, posix} from 'node:path';
import {fileURLToPath} from 'node:url';
import {VERIFIER_BUNDLE} from '../scripts/admission/verifier-bundle.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)), source = name => readFileSync(join(root, name), 'utf8');
// Every relative module that the entry point can load, through any import form.
function loaded(read = source) {
  const found = new Set([VERIFIER_BUNDLE[0]]);
  for (const name of found) for (const [, , target] of read(name).matchAll(/\b(from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) found.add(posix.join(posix.dirname(name), target));
  return [...found].sort();
}

test('the pinned verifier bundle lists exactly the modules that the verifier loads', () => {
  assert.deepEqual(loaded(), [...VERIFIER_BUNDLE].sort());
  // One more import in the reader, in any form, is noticed.
  for (const line of ["import {x} from './extra.mjs';", "import './extra.mjs';", "export * from './extra.mjs';", "await import('./extra.mjs');"]) {
    const changed = loaded(name => name === 'web/deck/extra.mjs' ? '' : source(name) + (name === 'web/deck/reader.mjs' ? '\n' + line : ''));
    assert.deepEqual(changed.filter(name => !VERIFIER_BUNDLE.includes(name)), ['web/deck/extra.mjs'], line);
  }
});

test('an install of only the listed files starts, and refuses empty input', () => {
  const start = files => {
    const dir = mkdtempSync(join(tmpdir(), 'rikuy-verifier-'));
    try {
      for (const name of files) {mkdirSync(dirname(join(dir, name)), {recursive: true}); copyFileSync(join(root, name), join(dir, name));}
      return spawnSync(process.execPath, [join(dir, VERIFIER_BUNDLE[0])], {input: '', encoding: 'utf8', timeout: 9000});
    } finally {rmSync(dir, {recursive: true, force: true});}
  };
  const complete = start(VERIFIER_BUNDLE);
  assert.deepEqual([complete.status, complete.stdout, complete.stderr], [1, '', 'Native answer verification refused; no writer was invoked.\n']);
  assert.match(start(VERIFIER_BUNDLE.filter(name => name !== 'web/deck/answer-status.mjs')).stderr, /ERR_MODULE_NOT_FOUND/);
});
