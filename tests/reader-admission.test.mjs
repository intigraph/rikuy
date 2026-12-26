// Offline admission regressions. Every transport here is a fake that records calls,
// and every number is invented: nothing below is evidence about a real query.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {buildPacket} from '../scripts/admission/reader-packet.mjs';
import {WATCHES, WATCH_GRAPH, watchDefinition, watchParams, expandedWatch} from '../web/today/knowledge/watches.mjs';
import {semwebReader, REGISTRATION_SHA, SPEED_OFF} from '../web/today/watches/model.mjs';
import {KnowledgeClient} from '../web/knowledge/client.mjs';
import {GRAPH} from '../web/knowledge/model.mjs';
import {readCostPacket} from './read-cost-fixture.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const now = Date.parse('2026-10-25T03:00:00Z');
const definition = watchDefinition(WATCHES[0]), params = watchParams(now);
const samples = () => ({...JSON.parse(read('./fixtures/reader-samples-synthetic.json')), kind: 'measured'});
const packet = (change = () => {}) => {
  const input = samples();
  change(input.readers.find(r => r.name === definition.name), input);
  return buildPacket(input);
};
const row = (receipt, name = definition.name) => receipt.readers.find(r => r.name === name);
const edited = (receipt, change) => {const copy = structuredClone(receipt); Object.assign(row(copy), change); return copy;};

const slow = packet(entry => entry.samples.forEach(s => {s.seconds = 1.4;}));
const badReceipts = () => ({
  'arbitrary text': 'any text', 'the word FAIL': 'FAIL', 'the word PASS': 'PASS', 'a pointer to an approval': 'see the approval record',
  'an empty object': {}, 'true': true, 'a list': [packet()],
  'a failed measurement': slow,
  'a synthetic packet': buildPacket({...samples(), kind: 'synthetic'}),
  'nine runs': packet(entry => entry.samples.pop()),
  'no row for this query': (receipt => ({...receipt, readers: receipt.readers.filter(r => r.name !== definition.name)}))(packet()),
  'two rows for this query': (receipt => ({...receipt, readers: [...receipt.readers, row(receipt)]}))(packet()),
  'another schema': {...packet(), schema: 'other/v1'},
  'PASS over a slow p50': edited(slow, {state: 'PASS'}),
  'PASS without timings': edited(packet(), {p50Seconds: null, maxSeconds: null}),
  'PASS with text timings': edited(packet(), {p50Seconds: '0.1', maxSeconds: '0.2'}),
  'PASS with p50 above max': edited(packet(), {p50Seconds: 0.5, maxSeconds: 0.4}),
  'PASS over nine runs': edited(packet(), {runs: 9}),
});

function watch({reader = semwebReader, definition: def = definition, receipt = packet(), ...change} = {}) {
  const calls = [];
  const admission = {enabled: true, scope: 'default ROOT', windowDays: 30, capBytes: 262144, deadlineMs: 6000,
    registrationSHA: REGISTRATION_SHA, readCostReceipt: receipt, ...change};
  const send = reader({request: async (...args) => {calls.push(args); return 'synthetic answer';},
    endpoint: 'https://brief.example', definition: def, admission, now: () => now});
  return {calls, read: () => send({name: def.name, params})};
}

// The shipped web modules, copied with an edit to the query source. The recorded
// registration SHA is left alone, as in a real drifting edit.
async function withEditedSource(from, to, use) {
  const dir = mkdtempSync(join(tmpdir(), 'reader-drift-'));
  try {
    cpSync(fileURLToPath(new URL('../web', import.meta.url)), dir, {recursive: true, filter: path => statSync(path).isDirectory() || path.endsWith('.mjs')});
    for (const path of ['today/knowledge/watches.mjs', 'knowledge/watches.mjs']) {
      const source = readFileSync(join(dir, path), 'utf8');
      assert.ok(source.includes(from));
      writeFileSync(join(dir, path), source.replace(from, to));
    }
    const load = path => import(pathToFileURL(join(dir, path)).href);
    const {semwebReader: reader, REGISTRATION_SHA: sha} = await load('today/watches/model.mjs');
    const watches = await load('today/knowledge/watches.mjs');
    const {KnowledgeClient: Client} = await load('knowledge/client.mjs');
    assert.equal(sha, REGISTRATION_SHA);
    await use({reader, definition: watches.watchDefinition(watches.WATCHES[0])}, Client);
  } finally {rmSync(dir, {recursive: true, force: true});}
}

test('an unedited query and a passing measured packet send exactly one request', async () => {
  const h = watch();
  assert.equal(await h.read(), 'synthetic answer');
  assert.deepEqual(h.calls.map(([url, options]) => [url, options.body]), [['https://brief.example/ask', {name: definition.name, params}]]);
  // The same unedited sources still pass when loaded through the drift harness.
  await withEditedSource('LIMIT 101', 'LIMIT 101', async source => {
    const copy = watch(source);
    await copy.read();
    assert.equal(copy.calls.length, 1);
  });
});

test('an edited query under the old registration SHA sends nothing', async () => {
  for (const [from, to] of [['LIMIT 101', 'LIMIT 100'], ['ORDER BY DESC(?checked)', 'ORDER BY ?checked'], ['LIMIT 101`', 'LIMIT 101 `'],
    ["{name:'end',type:'text',required:true}", "{name:'end',type:'text',required:false}"]])
    await withEditedSource(from, to, async source => {
      const h = watch(source);
      await assert.rejects(h.read(), /does not match its registration/, to);
      assert.equal(h.calls.length, 0, to);
    });
});

test('invalid read-cost evidence sends nothing from the Today watch', async () => {
  for (const [what, receipt] of Object.entries(badReceipts())) {
    const h = watch({receipt});
    const message = what === 'a failed measurement' ? SPEED_OFF.slow : SPEED_OFF.unproven;
    await assert.rejects(h.read(), {message}, what);
    assert.equal(h.calls.length, 0, what);
  }
});

test('only a proven speed failure reads as too slow; other failures give their own cause', async () => {
  const first = change => packet(entry => Object.assign(entry.samples[0], change));
  const everySecond = entry => entry.samples.forEach(s => {s.seconds = 1.4;});
  const cases = {
    slow: [slow, first({seconds: 1}), packet(entry => {everySecond(entry); entry.measuredAt = entry.rollback = null;}),
      edited(slow, {reasons: undefined})],
    answer: [first({status: 500}), first({status: 408}), first({status: null}),
      packet(entry => {everySecond(entry); entry.samples[0].status = 500;})],
    incomplete: [first({truncated: true})],
    duration: [first({seconds: 0})],
    runs: [packet(entry => entry.samples.push({...entry.samples[0]}))],
    changed: [packet(entry => {entry.templateSha256 = 'f'.repeat(64);}),
      packet(entry => {everySecond(entry); entry.templateSha256 = 'f'.repeat(64);})],
    unknown: [edited(packet(), {state: 'FAIL'}), edited(packet(), {state: 'FAIL', reasons: ['raw <b>error</b>']}),
      edited(slow, {reasons: ['raw <b>error</b>']}), edited(slow, {reasons: 'raw'}), edited(slow, {reasons: [null]}),
      edited(slow, {runs: 9}), edited(slow, {maxSeconds: null}), edited(slow, {p50Seconds: 1.5})],
  };
  assert.deepEqual(Object.keys(cases).concat('unproven').sort(), Object.keys(SPEED_OFF).sort());
  for (const [cause, receipts] of Object.entries(cases)) for (const [i, receipt] of receipts.entries()) {
    assert.equal(row(receipt).state, 'FAIL', `${cause} ${i}`);
    const h = watch({receipt});
    await assert.rejects(h.read(), {message: SPEED_OFF[cause]}, `${cause} ${i}`);
    assert.equal(h.calls.length, 0, `${cause} ${i}`);
    if (cause !== 'slow') assert.doesNotMatch(SPEED_OFF[cause], /slow|faster/);
  }
  assert.match(SPEED_OFF.unknown, /its last check failed$/);
});

test('a failing sibling does not cancel the evidence for a passing query', async () => {
  const receipt = packet((_, input) => {input.readers.find(r => r.name !== definition.name).samples[0].status = 408;});
  assert.equal(receipt.state, 'FAIL');
  const h = watch({receipt});
  await h.read();
  assert.equal(h.calls.length, 1);
});

const definitions = JSON.parse(read('../web/knowledge/query-definitions.json'));
// The packet script lists Today's queries only, so these rows come from the fixture.
const knowledgePacket = (change = () => {}) => {
  const receipt = readCostPacket(...Object.values(definitions).map(d => d.name));
  change(receipt);
  return receipt;
};
function knowledge(config = {}, Client = KnowledgeClient) {
  const calls = [], views = [];
  const creation = {actor: 'fixture', timestamp: '2026-10-19T00:00:00Z'};
  const request = async (url, {body} = {}) => {
    calls.push(body?.name ?? new URL(url).pathname);
    if (!body) return {graphs: [{iri: GRAPH, g: 7, class: 'committed', creation}]};
    if (body.name === definition.name) {
      const ns = 'http://aegis.gastown.local/ontology/';
      const rows = [{run: ns + 'fixture-run', episode: ns + 'episode_fixture', checked: '2026-10-25T02:00:00Z', runDate: '2026-10-25'}];
      return {query: body.name, sparql: expandedWatch(definition, body.params), rows, count: 1, truncated: false};
    }
    const [panel, def] = Object.entries(definitions).find(([, d]) => d.name === body.name);
    const rows = panel === 'coverage' ? [{item: 'https://example.test/item/demo-one', revision: 3}] : [];
    const sparql = Object.entries(body.params).reduce((text, [k, v]) => text.replaceAll(`{${k}}`, v), def.template);
    return {query: def.name, sparql, rows, count: rows.length, truncated: false};
  };
  const client = new Client({definitions, request, render: v => views.push(v), status: () => {}, now: () => now,
    schedule: () => null, cancel: () => {},
    config: {enabled: true, endpoint: 'https://quipu.example', sourceVersion: 'fixture', registration: {iri: GRAPH, creation}, readCostReceipt: knowledgePacket(), ...config}});
  return {client, calls, views};
}

test('Knowledge needs a passing row for every query before its first request', async () => {
  const good = knowledge();
  await good.client.start();
  good.client.pause();
  assert.deepEqual([...good.calls].sort(), ['/graphs', ...Object.values(definitions).map(d => d.name)].sort());
  const first = Object.values(definitions)[0].name;
  for (const receipt of ['any text', 'FAIL', {}, knowledgePacket(r => {r.kind = 'synthetic';}), knowledgePacket(r => {r.readers.shift();}),
    knowledgePacket(r => {row(r, first).state = 'FAIL';})]) {
    const h = knowledge({readCostReceipt: receipt});
    assert.throws(() => h.client.start(), /read-cost/i, JSON.stringify(receipt).slice(0, 80));
    assert.equal(h.calls.length, 0);
  }
});

test('Knowledge sends the watch query only with its own passing evidence', async () => {
  const watches = {enabled: true, graph: WATCH_GRAPH, registrationReceipt: 'FIXTURE', readCostReceipt: packet()};
  const good = knowledge({watches});
  await good.client.start();
  good.client.pause();
  assert.equal(good.calls.filter(name => name === definition.name).length, 1);
  assert.equal(good.views[0].watches.semweb.state, 'observed');
  for (const [what, receipt] of Object.entries(badReceipts())) {
    const h = knowledge({watches: {...watches, readCostReceipt: receipt}});
    await h.client.start();
    h.client.pause();
    assert.equal(h.calls.filter(name => name === definition.name).length, 0, what);
    assert.equal(h.views[0].watches.semweb.state, 'UNKNOWN', what);
  }
});

test('Knowledge sends no watch query after an edit under the old registration SHA', async () => {
  const watches = {enabled: true, graph: WATCH_GRAPH, registrationReceipt: 'FIXTURE', readCostReceipt: packet()};
  await withEditedSource('LIMIT 101', 'LIMIT 100', async (_, Client) => {
    const h = knowledge({watches}, Client);
    await h.client.start();
    h.client.pause();
    assert.equal(h.calls.filter(name => name === definition.name).length, 0);
    assert.equal(h.views[0].watches.semweb.state, 'UNKNOWN');
  });
});
