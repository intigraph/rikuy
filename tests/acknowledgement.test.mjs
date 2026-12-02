import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AcknowledgementReader, acknowledgementDefinition, deliveryLabel} from '../web/deck/acknowledgement.mjs';
import {renderReaderQuery} from '../web/deck/reader.mjs';
import {sha256, utf8} from '../web/deck/value.mjs';
export const operation = 'urn:rikuy:operation:' + 'a'.repeat(64);
const graph = 'https://example.test/acknowledgements';
const ack = {operation, notice: 'synthetic-receipt', heardBy: 'urn:example:reader', heardAt: '2030-01-01T12:00:00Z'};
async function fixture() {
  const def = acknowledgementDefinition(graph), registration = {iri: graph, creation: {tx: 1}};
  let rows = [], truncated = false, fail = false, hang = false, time = 1000, calls = 0;
  const reader = new AcknowledgementReader({enabled: true, endpoint: 'https://example.test/', graph, registration,
    queryHash: await sha256(utf8(JSON.stringify(def))), deadlineMs: 50, now: () => time,
    request: async (url, {body}) => {
      calls++;
      if (fail) throw Error('read failed');
      if (hang) return new Promise(() => {});
      if (new URL(url).pathname === '/graphs') return {count: 1, graphs: [{...registration, g: 1, class: 'committed'}]};
      return {query: def.name, sparql: renderReaderQuery(def, body.params), count: rows.length, rows, truncated};
    }});
  return {reader, set: changes => {({rows = rows, truncated = truncated, fail = fail, hang = hang, time = time} = changes);}, calls: () => calls};
}
test('reader is OFF by default and makes no requests', async () => {
  let calls = 0;
  const r = new AcknowledgementReader({request: () => calls++});
  assert.equal((await r.read([operation])).get(operation).state, 'Unknown'); assert.equal(calls, 0);
});
test('verified operation without acknowledgement is Sent; unknown operation is ignored', async () => {
  const f = await fixture(); f.set({rows: [{...ack, operation: 'urn:example:unknown'}]});
  assert.equal((await f.reader.read([operation])).get(operation).state, 'Sent');
});
test('Heard uses earliest delivery instant across duplicate acknowledgements and timezone offsets', async () => {
  const f = await fixture(); f.set({rows: [ack, {...ack, notice: 'redelivery', heardAt: '2030-01-01T12:30:00+01:00'}]});
  assert.deepEqual((await f.reader.read([operation])).get(operation), {state: 'Heard', heardAt: '2030-01-01T12:30:00+01:00'});
});
test('failed read removes Heard and retains the age of the last good read', async () => {
  const f = await fixture(); f.set({rows: [ack]}); await f.reader.read([operation]); f.set({fail: true});
  const state = (await f.reader.read([operation])).get(operation);
  assert.equal(deliveryLabel(state, 61000), 'Unknown · last good read 60s ago');
});
test('timeout is Unknown, never Heard', async () => {
  const f = await fixture(); f.set({hang: true});
  assert.equal((await f.reader.read([operation])).get(operation).state, 'Unknown');
});
test('truncated and saturated replies are Unknown', async () => {
  const f = await fixture(); f.set({rows: [ack], truncated: true});
  assert.equal((await f.reader.read([operation])).get(operation).state, 'Unknown');
  f.set({truncated: false, rows: Array.from({length: 100}, (_, i) => ({...ack, notice: String(i)}))});
  assert.equal((await f.reader.read([operation])).get(operation).state, 'Unknown');
});
test('missing timezone, malformed rows and unadmitted definitions fail closed', async () => {
  const f = await fixture();
  for (const row of [{...ack, heardAt: '2030-01-01T12:00:00'}, {...ack, heardBy: 'invalid'}, {...ack, extra: true}]) {
    f.set({rows: [row]}); assert.equal((await f.reader.read([operation])).get(operation).state, 'Unknown');
  }
  f.reader.queryHash = 'unadmitted';
  const before = f.calls(); assert.equal((await f.reader.read([operation])).get(operation).state, 'Unknown'); assert.equal(f.calls(), before);
});
test('operation population is bounded and cannot inject a query', async () => {
  const f = await fixture();
  for (const ops of [[], Array(21).fill(operation), ['https://example.test/> ?s ?p ?o']]) {
    await f.reader.read(ops); assert.equal(f.calls(), 0);
  }
});

test('query identity, graph identity and response byte bounds are required', async () => {
  for (const response of [{count: 0, graphs: []}, {count: 1, graphs: [{iri: graph, class: 'committed', g: 1, creation: {tx: 999}}]}, {extra: 'x'.repeat(131073)}]) {
    const f = await fixture(); f.reader.request = async () => response;
    assert.equal((await f.reader.read([operation])).get(operation).state, 'Unknown');
  }
  const f = await fixture(), request = f.reader.request;
  f.reader.request = async (url, options) => {const response = await request(url, options); return new URL(url).pathname === '/ask' ? {...response, query: 'wrong-query'} : response;};
  assert.equal((await f.reader.read([operation])).get(operation).state, 'Unknown');
});
test('last successful age belongs to the requested operation, never another card', async () => {
  const f = await fixture(); await f.reader.read([operation]); f.set({fail: true});
  const other = 'urn:example:other';
  assert.equal(deliveryLabel((await f.reader.read([other])).get(other)), 'Unknown · no successful acknowledgement read');
});
