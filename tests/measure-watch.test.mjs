// The measurement script against a fake transport. No request leaves the process.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EARLIER, measure} from '../scripts/admission/measure-watch.mjs';
import {buildPacket} from '../scripts/admission/reader-packet.mjs';
import {readCostPasses} from '../web/today/read-cost.mjs';
import {expandedWatch} from '../web/today/knowledge/watches.mjs';
import {DEFINITION, SHIPPED, NOW} from './fixtures/watch-window.mjs';

const NAME = 'daily_brief_watch_semweb_v2';
const rows = ['one', 'two'].map(id => ({
  run: 'http://aegis.gastown.local/ontology/run-' + id,
  episode: 'http://aegis.gastown.local/ontology/episode-' + id,
  checked: new Date(NOW).toISOString(), runDate: '2026-10-20',
}));
async function run(answer = () => ({})) {
  const sent = []; let time = 0;
  const fetcher = async (url, {body}) => {
    const ask = JSON.parse(body); sent.push({url, ...ask});
    const def = ask.name === EARLIER ? DEFINITION : SHIPPED;
    time += def === DEFINITION ? 1400 : 40;
    const {status = 200, ...change} = answer(sent.length);
    return Response.json({query: ask.name, sparql: expandedWatch(def, ask.params), rows, count: 2, truncated: false, ...change}, {status});
  };
  return {sent, ...await measure({origin: 'https://brief.example', fetcher, now: () => NOW + time, clock: () => time, pause: async () => {}})};
}

test('ten timed pairs each share a window and only v2 enters the admission file', async () => {
  const {sent, comparison, pairs, input} = await run();
  assert.deepEqual(sent.map(s => s.name), Array(10).fill([EARLIER, NAME]).flat());
  assert.ok(sent.every(s => s.url === 'https://brief.example/ask'));
  assert.notEqual(sent[0].params.end, sent[2].params.end);
  assert.equal(comparison, 'same');
  assert.equal(pairs.length, 10);
  for (const [i, pair] of pairs.entries()) {
    assert.deepEqual(sent[i * 2].params, sent[i * 2 + 1].params);
    assert.deepEqual(pair.counts, [2, 2]);
    assert.equal(pair.v1.seconds, 1.4);
    assert.deepEqual(pair.v2, {status: 200, seconds: 0.04, truncated: false});
  }
  assert.doesNotMatch(JSON.stringify({pairs, input}), /run-one|SELECT/);
  assert.deepEqual(input.readers.map(r => r.name), [NAME]);
  assert.deepEqual(input.readers[0].samples, pairs.map(p => p.v2));
  assert.equal(readCostPasses(buildPacket(input), NAME), false);
  Object.assign(input.readers[0], {servedRevision: '0'.repeat(40), registration: {tag: 'example-registry', sha: '0'.repeat(40)}, rollback: 'example-registry-rollback'});
  assert.equal(readCostPasses(buildPacket(input), NAME), true);
});

test('one invalid response on either side prevents agreement and admission without retries', async () => {
  for (const index of [1, 10, 19, 20]) {
    for (const change of [{status: 408}, {truncated: true}, {truncated: undefined}, {query: 'other'}, {count: 3},
      {sparql: undefined}, {sparql: 'other'}, {rows: [], count: 0}, {rows: [{}, {}]}, {rows: Array(101).fill(rows[0]), count: 101}]) {
      const {sent, input, comparison} = await run(n => n === index ? change : {});
      assert.equal(sent.length, 20);
      assert.equal(comparison, 'UNKNOWN');
      assert.equal(buildPacket(input).readers.find(r => r.name === NAME).state, 'FAIL');
    }
  }
  assert.equal((await run(() => ({rows: [], count: 0}))).comparison, 'UNKNOWN');
});

test('a single changed value, row count or ordering anywhere defeats agreement', async () => {
  for (const changed of [rows.toReversed(), [rows[0]], [rows[0], {...rows[1], archive: 'file'}]]) {
    const {comparison, input} = await run(n => n === 7 ? {rows: changed, count: changed.length} : {});
    assert.equal(comparison, 'DIFFERENT');
    assert.equal(buildPacket(input).readers.find(r => r.name === NAME).state, 'FAIL');
  }
});
