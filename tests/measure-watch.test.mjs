// The measurement script against a fake transport. No request leaves the process.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EARLIER, measure} from '../scripts/admission/measure-watch.mjs';
import {buildPacket} from '../scripts/admission/reader-packet.mjs';
import {readCostPasses} from '../web/today/read-cost.mjs';

const NAME = 'daily_brief_watch_semweb_v2', now = () => Date.parse('2026-10-20T04:30:00Z');
async function run(answer = () => ({})) {
  const sent = []; let time = 0;
  const fetcher = async (url, {body}) => {
    const ask = JSON.parse(body); sent.push({url, ...ask}); time += 40;
    const {status = 200, ...change} = answer(ask.name, sent.length);
    return new Response(JSON.stringify({query: ask.name, rows: [{run: 'one'}, {run: 'two'}], count: 2, truncated: false, ...change}), {status});
  };
  return {sent, ...await measure({origin: 'https://brief.example', fetcher, now, clock: () => time, pause: async () => {}})};
}

test('ten runs of the new query, then one read of each in the same window', async () => {
  const {sent, comparison, input} = await run();
  assert.deepEqual(sent.map(s => s.name), [...Array(10).fill(NAME), EARLIER, NAME]);
  assert.ok(sent.every(s => s.url === 'https://brief.example/ask'));
  assert.deepEqual(sent[10].params, sent[11].params);
  assert.equal(comparison, 'same');
  assert.deepEqual(input.readers[0].samples[0], {status: 200, seconds: 0.04, truncated: false});
});

test('the output passes the read-cost gate only after the deployment evidence is filled in', async () => {
  const {input} = await run();
  assert.equal(readCostPasses(buildPacket(input), NAME), false);
  Object.assign(input.readers[0], {servedRevision: '0'.repeat(40), registration: {tag: 'example-registry', sha: '0'.repeat(40)}, rollback: 'example-registry-rollback'});
  assert.equal(readCostPasses(buildPacket(input), NAME), true);
});

test('a failed run is recorded, never retried, and fails the packet', async () => {
  const {sent, input} = await run((_, n) => n === 3 ? {status: 408} : {});
  assert.equal(sent.length, 12);
  assert.deepEqual(input.readers[0].samples[2], {status: 408, seconds: 0.04, truncated: null});
  assert.equal(buildPacket(input).readers.find(r => r.name === NAME).state, 'FAIL');
});

test('different rows or another order are DIFFERENT; an incomplete answer is UNKNOWN', async () => {
  for (const rows of [[{run: 'two'}, {run: 'one'}], [{run: 'one'}]])
    assert.equal((await run(name => name === EARLIER ? {rows, count: rows.length} : {})).comparison, 'DIFFERENT');
  for (const change of [{status: 408}, {truncated: true}, {truncated: undefined}, {query: 'other'}, {count: 3}])
    assert.equal((await run(name => name === EARLIER ? change : {})).comparison, 'UNKNOWN');
});
