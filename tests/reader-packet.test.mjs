import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildPacket, emptyInput, requiredReaders} from '../scripts/admission/reader-packet.mjs';

const script = fileURLToPath(new URL('../scripts/admission/reader-packet.mjs', import.meta.url));
const fixture = fileURLToPath(new URL('./fixtures/reader-samples-synthetic.json', import.meta.url));
const synthetic = () => JSON.parse(readFileSync(fixture, 'utf8'));
// The numbers stay synthetic; only the label changes, to reach the PASS branch.
const measured = () => ({...synthetic(), kind: 'measured'});
const first = change => {const input = measured(); change(input.readers[0], input); return buildPacket(input);};

test('the required list is exactly the stored queries that Today sends', () => {
  const home = readFileSync(new URL('../web/today/home.mjs', import.meta.url), 'utf8');
  const manifest = path => JSON.parse(readFileSync(new URL(path, new URL('../web/today/', import.meta.url)), 'utf8'));
  // Pinned names, plus every loaded manifest that carries a query template.
  const pinned = [...home.matchAll(/expect\(\w+,'([^']+)'\)/g)].map(m => m[1])
    .filter(name => name !== manifest('./held/work.json').name); // a projection read, not a stored query
  const loaded = [...home.matchAll(/boot\('[^']+',\[([^\]]*)\]/g)]
    .flatMap(m => [...m[1].matchAll(/'([^']+)'/g)].map(p => manifest(p[1])))
    .filter(definition => definition.template).map(definition => definition.name);
  assert.match(home, /watchDefinition\(WATCHES\[0\]\)/);
  // The names written out in home.mjs must be the query the definition sends.
  // Only the older request label may still name the first query.
  const sent = home.split('\n').filter(line => !line.includes('const headers=new Headers')).join('\n');
  assert.deepEqual([...new Set(sent.match(/daily_brief_watch_\w+/g))], ['daily_brief_watch_semweb_v2']);
  const expected = [...new Set([...pinned, ...loaded, 'daily_brief_watch_semweb_v2'])].sort();
  assert.deepEqual(requiredReaders().map(r => r.name), expected);
  assert.ok(expected.includes('daily_brief_priorities_v4'));
});

test('ten complete runs give p50, max, registration and rollback for each reader', () => {
  const packet = buildPacket(measured());
  assert.equal(packet.state, 'PASS');
  assert.equal(packet.readers.length, requiredReaders().length);
  const [reader] = packet.readers;
  assert.deepEqual([reader.runs, reader.p50Seconds, reader.maxSeconds], [10, 0.0155, 0.02]);
  assert.deepEqual(reader.registration, {tag: 'synthetic-registry', sha: '0'.repeat(40)});
  assert.equal(reader.rollback, 'synthetic-registry-rollback');
});

test('synthetic input never passes, and still reports a failure', () => {
  const packet = buildPacket(synthetic());
  assert.deepEqual([packet.checks, packet.state], ['PASS', 'UNKNOWN']);
  const input = synthetic(); input.readers[0].samples[0].status = 408;
  assert.equal(buildPacket(input).state, 'FAIL');
});

test('p50 and max must each be strictly under one second', () => {
  const max = first(r => {r.samples[3].seconds = 1;});
  assert.equal(max.state, 'FAIL');
  assert.deepEqual(max.readers[0].reasons, ['max 1 s is not under 1 s']);
  assert.equal(first(r => {r.samples[3].seconds = 0.999999;}).state, 'PASS');
  const both = first(r => r.samples.forEach(s => {s.seconds = 1;}));
  assert.deepEqual(both.readers[0].reasons, ['p50 1 s is not under 1 s', 'max 1 s is not under 1 s']);
});

test('failed, partial and invalid samples are rejected without a p50 or max', () => {
  for (const change of [{status: 408}, {status: 500}, {status: null}, {status: '200'}, {truncated: true}, {truncated: null},
    {seconds: null}, {seconds: 0}, {seconds: -1}, {seconds: '0.1'}]) {
    const packet = first(r => Object.assign(r.samples[4], change)), [reader] = packet.readers;
    assert.equal(packet.state, 'FAIL', JSON.stringify(change));
    assert.deepEqual([reader.runs, reader.p50Seconds, reader.maxSeconds], [9, null, null]);
  }
});

test('missing runs and a missing reader are UNKNOWN; extra runs fail', () => {
  const nine = first(r => r.samples.pop());
  assert.equal(nine.state, 'UNKNOWN');
  assert.deepEqual([nine.readers[0].p50Seconds, nine.readers[0].reasons], [null, ['9 of 10 runs recorded']]);
  const absent = first((_, input) => input.readers.shift());
  assert.deepEqual([absent.state, absent.readers[0].reasons], ['UNKNOWN', ['no entry for this reader']]);
  assert.equal(first(r => r.samples.push({...r.samples[0]})).state, 'FAIL');
});

test('missing identity, registration or rollback evidence is UNKNOWN', () => {
  for (const change of [{servedRevision: null}, {servedRevision: '8cf2bb5'}, {measuredAt: null}, {measuredAt: 'yesterday'},
    {registration: null}, {registration: {tag: 'x', sha: 'abc'}}, {registration: {tag: ' ', sha: '0'.repeat(40)}}, {rollback: null}, {rollback: ' '}])
    assert.equal(first(r => Object.assign(r, change)).state, 'UNKNOWN', JSON.stringify(change));
});

test('a placeholder rollback is UNKNOWN; a named undo control passes', () => {
  for (const rollback of ['x', 'yes', 'n/a', 'TBD', 'none', 'rollback', 'synthetic rollback', 'see the runbook for details', 'TODO: remove this entry and reapply later'])
    assert.deepEqual([first(r => {r.rollback = rollback;})].map(p => [p.state, p.readers[0].state, p.readers[0].reasons]),
      [['UNKNOWN', 'UNKNOWN', ['rollback names no way to undo the registration']]], rollback);
  for (const rollback of ['example-query-registry-rollback',
    'Use example-query-registry-rollback after consumer rollback. Removes the entire set.',
    'Remove this entry only and reapply example-query-registry. Retain prior query: item_v3 stays',
    'Revert source entries only. Leave stored queries registered. No dedicated rollback tag.'])
    assert.equal(first(r => {r.rollback = rollback;}).state, 'PASS', rollback);
});

test('timings for a retired name, changed template or duplicate are refused', () => {
  assert.throws(() => first(r => {r.name = 'daily_brief_priorities_v3';}), /not a current Today query name/);
  assert.throws(() => first((r, input) => input.readers.push(r)), /appears twice/);
  assert.equal(first(r => {r.templateSha256 = 'f'.repeat(64);}).state, 'FAIL');
  assert.throws(() => first(r => {r.note = 'x';}), /expected exactly/);
  assert.throws(() => buildPacket({...measured(), kind: 'simulated'}), /kind must be/);
});

test('the empty template lists every reader as UNKNOWN', () => {
  const packet = buildPacket(emptyInput());
  assert.equal(packet.state, 'UNKNOWN');
  assert.ok(packet.readers.every(r => r.state === 'UNKNOWN' && r.runs === 0));
});

test('the command returns distinct exit codes and repeatable output', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reader-packet-'));
  const run = arg => spawnSync(process.execPath, [script, ...(arg ? [arg] : [])], {encoding: 'utf8'});
  const save = (name, value) => {const path = join(dir, name); writeFileSync(path, value); return path;};
  try {
    const failed = measured(); failed.readers[0].samples[0].status = 408;
    assert.equal(run(save('pass.json', JSON.stringify(measured()))).status, 0);
    assert.equal(run(save('fail.json', JSON.stringify(failed))).status, 1);
    assert.equal(run(fixture).status, 2);
    assert.equal(run(fixture).stdout, run(fixture).stdout);
    for (const bad of [save('bad.json', '{'), join(dir, 'absent.json'), null]) {
      const result = run(bad);
      assert.deepEqual([result.status, result.stdout], [2, '']);
      assert.match(result.stderr, /^UNKNOWN: /);
    }
    const template = run('--template');
    assert.equal(template.status, 0);
    assert.deepEqual(JSON.parse(template.stdout), emptyInput());
  } finally {rmSync(dir, {recursive: true, force: true});}
});
