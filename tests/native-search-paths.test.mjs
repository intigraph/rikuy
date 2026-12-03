import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeSearchPaths} from '../scripts/admission/native-libraries.mjs';

test('Cargo JSONL includes transitive dependencies and build-script native paths', () => {
  // Recorded Cargo message shapes, with local producer paths replaced.
  const inventory = [
    {reason: 'compiler-artifact', profile: {test: false}, filenames: ['/candidate/debug/libquipu.rlib']},
    {reason: 'compiler-artifact', profile: {test: false}, filenames: ['/candidate/debug/deps/libserde-a.rlib', '/candidate/debug/deps/libserde-a.rmeta']},
    {reason: 'compiler-artifact', profile: {test: false}, filenames: ['/candidate/debug/build/cfg-if/hash/out/libcfg_if-hash.rlib']},
    {reason: 'compiler-artifact', profile: {test: true}, filenames: ['/other/test.rlib']},
    {reason: 'build-script-executed', linked_paths: ['native=/candidate/debug/build/sqlite/hash/out', '/candidate/native']},
    {reason: 'build-script-executed', linked_paths: ['native=/candidate/native']},
    {reason: 'build-finished', success: true},
  ].map(JSON.stringify).join('\n');
  assert.deepEqual(nativeSearchPaths(inventory + '\nnot JSON'), [
    '-L', 'dependency=/candidate/debug', '-L', 'dependency=/candidate/debug/deps',
    '-L', 'dependency=/candidate/debug/build/cfg-if/hash/out',
    '-L', 'native=/candidate/debug/build/sqlite/hash/out', '-L', 'native=/candidate/native',
  ]);
});
