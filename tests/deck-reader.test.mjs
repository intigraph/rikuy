import test from 'node:test';
import assert from 'node:assert/strict';
import {DeckReader, readerDefinitions, renderReaderQuery, readerTransport, NATIVE_PROVENANCE_NS} from '../web/deck/reader.mjs';
import {requestPublication, revisionIri} from '../web/deck/model.mjs';
import {sha256, utf8} from '../web/deck/value.mjs';
import {ask, boundary, who, evidence, make} from './deck-fixture.mjs';

const provenance = NATIVE_PROVENANCE_NS;
async function fixture({change = value => value, deadlineMs = 6000, requestValue = ask} = {}) {
  const definitions = readerDefinitions(boundary, provenance), ev = await evidence(requestValue.settlement ? make({ask: requestValue, freshTarget: {graph: boundary.itemGraph, seed: requestValue.settlement.target, revision: requestValue.settlement.targetRevision}}) : make());
  const queryHashes = Object.fromEntries(await Promise.all(Object.entries(definitions).map(async ([k, v]) => [k, await sha256(utf8(JSON.stringify(v)))])));
  const registrations = [boundary.requestGraph, boundary.answerGraph, boundary.itemGraph].map((iri, i) => ({iri, creation: {actor: 'fixture-curator', timestamp: '2026-10-25T00:00:00Z'}, g: i + 1}));
  let active = 0, peak = 0;
  const calls = [];
  const request = async (address, options) => {
    const url = new URL(address); calls.push({path: url.pathname, body: options.body}); active++; peak = Math.max(active, peak);
    try {
      await new Promise(resolve => setImmediate(resolve));
      let role, result;
      if (url.pathname === '/graphs') { const registration = registrations.find(r => r.iri === url.searchParams.get('graph')); result = {count: 1, graphs: [{...registration, class: 'committed'}]}; }
      else if (url.pathname === '/attest/receipt') result = structuredClone(ev.response);
      else {
        assert.equal(url.pathname, '/ask');
        role = Object.keys(definitions).find(k => definitions[k].name === options.body.name);
        const rows = {
          request: [{revision: requestValue.revision, revisionIri: revisionIri(requestValue), manifest: requestPublication(requestValue, boundary).datums[1].o.value}],
          item: [{revision: requestValue.settlement && options.body.params.seed === requestValue.settlement.target ? requestValue.settlement.targetRevision : requestValue.itemRevision, status: boundary.openStatus}],
          answers: [{subject: ev.row.subject, receiptIri: ev.row.receiptIri, manifest: ev.row.manifest}],
          facts: ev.readback.datums.map(d => ({s: d.s, p: d.p, kind: d.o.kind, value: String(d.o.value)})),
          links: ev.readback.attestedBy.map(({s}) => ({s}))
        }[role];
        result = {query: definitions[role].name, sparql: renderReaderQuery(definitions[role], options.body.params), rows, count: rows.length, truncated: false};
      }
      return await change(result, {role, path: url.pathname, options, calls});
    } finally {active--;}
  };
  const options = {endpoint: 'https://reader.example.test/', boundary, operator: who, provenanceNamespace: provenance, queryHashes, registrations, request, deadlineMs};
  return {reader: new DeckReader(options), options, calls, peak: () => peak, ev};
}

test('bounded source adapter reads exact requests, native receipts and complete typed facts', async () => {
  const f = await fixture(), result = await f.reader.read(ask.id);
  assert.equal(result.complete, true); assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].receipt.receipt_iri, f.ev.row.receiptIri);
  assert.equal(result.requestRow.currentRevision, ask.revision);
  assert.equal(f.peak(), 2);
  assert.equal(f.calls.filter(c => c.path === '/attest/receipt').length, 1);
  assert(f.calls.every(c => ['/graphs', '/ask', '/attest/receipt'].includes(c.path)));
});

test('empty answer population needs positive request/item controls and graph bindings', async () => {
  const f = await fixture({change: (v, {role}) => role === 'answers' ? {...v, rows: [], count: 0} : v});
  assert.deepEqual((await f.reader.read(ask.id)).rows, []);
  for (const role of ['item']) {
    const bad = await fixture({change: (v, ctx) => ctx.role === role ? {...v, rows: [], count: 0} : v});
    await assert.rejects(() => bad.reader.read(ask.id));
  }
});

test('changed query, truncation, count mismatch, duplicate and overflow refuse', async () => {
  for (const mutate of [v => ({...v, query: 'another_query'}), v => ({...v, sparql: v.sparql + ' '}), v => ({...v, truncated: true}), v => ({...v, truncated: undefined}), v => ({...v, count: 99}), v => ({...v, rows: [v.rows[0], v.rows[0]], count: 2}), v => ({...v, rows: Array.from({length: 21}, (_, i) => ({...v.rows[0], subject: `urn:overflow:${i}`})), count: 21})]) {
    const f = await fixture({change: (v, {role}) => role === 'answers' ? mutate(v) : v});
    await assert.rejects(() => f.reader.read(ask.id));
  }
});

test('graph creation/class and pinned definition hashes must match', async () => {
  for (const mutate of [g => ({...g, iri: boundary.itemGraph}), g => ({...g, class: 'overlay'}), g => ({...g, g: 0}), g => ({...g, creation: null})]) {
    const f = await fixture({change: (v, {path}) => path === '/graphs' ? {...v, graphs: [mutate(v.graphs[0])]} : v});
    await assert.rejects(() => f.reader.read(ask.id));
    assert.equal(f.calls.some(c => c.path === '/ask'), false);
  }
  const f = await fixture(); f.reader.queryHashes.answers = '0'.repeat(64);
  await assert.rejects(() => f.reader.read(ask.id)); assert.equal(f.calls.length, 0);
});

test('missing/foreign/unverified receipt and incomplete facts or links refuse', async () => {
  const mutations = [
    (v, c) => c.path === '/attest/receipt' ? {...v, found: false} : v,
    (v, c) => c.path === '/attest/receipt' ? {...v, verified: false} : v,
    (v, c) => c.path === '/attest/receipt' ? {...v, receipt: {...v.receipt, challenge: {...v.receipt.challenge, audience: 'wrong-store'}}} : v,
    (v, c) => c.role === 'facts' || c.role === 'links' ? {...v, rows: v.rows.slice(1), count: v.rows.length - 1} : v,
    (v, c) => c.role === 'facts' ? {...v, rows: v.rows.map(r => r.kind === 'int' ? {...r, kind: 'str'} : r)} : v,
    (v, c) => c.role === 'facts' ? {...v, rows: v.rows.map(r => r.kind === 'int' ? {...r, value: '9007199254740992'} : r)} : v
  ];
  for (const change of mutations) {const f = await fixture({change}); await assert.rejects(() => f.reader.read(ask.id));}
});

test('ambiguous item refuses before receipt calls; a changed or closed item needs a verified decision', async () => {
  const item = row => (v, {role}) => role === 'item' ? {...v, rows: [row]} : v;
  const ambiguous = await fixture({change: item({revision: String(ask.itemRevision), status: boundary.openStatus})});
  await assert.rejects(() => ambiguous.reader.read(ask.id));
  assert.equal(ambiguous.calls.some(c => c.path === '/attest/receipt'), false);
  for (const row of [{revision: ask.itemRevision + 1, status: boundary.openStatus}, {revision: ask.itemRevision, status: 'urn:closed'}]) {
    const answered = await fixture({change: item(row)}), result = await answered.reader.read(ask.id);
    assert.deepEqual([result.rows.length, result.freshItem.revision, result.freshItem.status], [1, row.revision, row.status]);
    const empty = await fixture({change: (v, c) => c.role === 'answers' ? {...v, rows: [], count: 0} : item(row)(v, c)});
    await assert.rejects(() => empty.reader.read(ask.id), /without a verified decision/);
  }
  // An item read older than the request is stale, with or without an answer.
  const stale = await fixture({change: item({revision: ask.itemRevision - 1, status: boundary.openStatus})});
  await assert.rejects(() => stale.reader.read(ask.id), /older than the request/);
});

test('request bookend refuses a changed revision even after valid answer read-back', async () => {
  let count = 0;
  const f = await fixture({change: (v, {role}) => role === 'request' && ++count === 2 ? {...v, rows: [] , count: 0} : v});
  await assert.rejects(() => f.reader.read(ask.id));
  assert.equal(f.calls.filter(c => c.body?.name === 'rikuy_deck_request_v1').length, 2);
});

test('item bookend refuses closure during an otherwise valid answer read', async () => {
  let count = 0;
  const f = await fixture({change: (v, {role}) => role === 'item' && ++count === 2 ? {...v, rows: [{revision: ask.itemRevision, status: 'urn:closed'}]} : v});
  await assert.rejects(() => f.reader.read(ask.id), /Item changed during read/);
  assert.equal(f.calls.filter(c => c.body?.name === f.reader.definitions.item.name).length, 2);
});

test('one overall deadline bounds even a transport that fails to settle', async () => {
  const f = await fixture({deadlineMs: 20, change: () => new Promise(() => {})});
  await assert.rejects(() => f.reader.read(ask.id), /deadline/);
  assert.equal(f.reader.busy, false);
});

test('overlapping cycles refuse and no default or insecure endpoint is selected', async () => {
  const f = await fixture(); const running = f.reader.read(ask.id);
  await assert.rejects(() => f.reader.read(ask.id), /already active/); await running;
  for (const endpoint of ['http://reader.example.test/', 'https://reader.example.test/path', 'https://name:secret@reader.example.test/']) assert.throws(() => new DeckReader({...f.options, endpoint}));
  assert.throws(() => renderReaderQuery(readerDefinitions(boundary, provenance).request, {requestId: 'https://example.test/> SELECT'}));
  assert.throws(() => readerDefinitions(boundary, 'https://example.test/lookalike/'), /vocabulary/);
});

test('streaming transport caps bytes and restricts origin, methods, redirects and credentials', async () => {
  const calls = [], ctl = new AbortController();
  const transport = readerTransport('https://reader.example.test/', async (url, options) => {calls.push({url, options}); return new Response('{"ok":true}', {headers: {'content-type': 'application/json'}});});
  assert.deepEqual(await transport('https://reader.example.test/ask', {body: {name: 'fixture'}, signal: ctl.signal, cap: 100}), {ok: true});
  assert.equal(calls[0].options.method, 'POST'); assert.equal(calls[0].options.credentials, 'omit'); assert.equal(calls[0].options.redirect, 'error');
  await assert.rejects(() => transport('https://reader.example.test/ask', {body: {}, signal: ctl.signal, cap: 2}), /byte bound/);
  for (const url of ['https://other.example.test/ask', 'https://reader.example.test/episode', 'https://reader.example.test/attest/commit', 'https://reader.example.test/ask?raw=query']) await assert.rejects(() => transport(url, {body: {}, signal: ctl.signal, cap: 100}));
  for (const response of [new Response('denied', {status: 403}), new Response('{}', {headers: {'content-type': 'text/html'}}), new Response(new Uint8Array([255]), {headers: {'content-type': 'application/json'}})]) {
    await assert.rejects(() => readerTransport('https://reader.example.test/', async () => response)('https://reader.example.test/ask', {body: {}, signal: ctl.signal, cap: 100}));
  }
});

test('a second target is bracketed only while unanswered; a signed answer never reads it', async () => {
  const r = {...ask, settlement: {target: boundary.itemPrefix + 'linked', targetRevision: 12}};
  const unanswered = (v, c) => c.role === 'answers' ? {...v, rows: [], count: 0} : v;
  const signed = await fixture({requestValue: r}), result = await signed.reader.read(r.id);
  assert.equal(result.rows.length, 1); assert.equal('freshTarget' in result, false);
  assert.equal(signed.calls.filter(c => c.body?.params?.seed === r.settlement.target).length, 0);
  const f = await fixture({requestValue: r, change: unanswered});
  assert.deepEqual((await f.reader.read(r.id)).freshTarget, {graph: boundary.itemGraph, seed: r.settlement.target, revision: 12});
  assert.equal(f.calls.filter(c => c.body?.params?.seed === r.settlement.target).length, 2);
  const closed = await fixture({requestValue: r, change: (v, c) => c.role === 'item' ? {...v, rows: [{revision: c.options.body.params.seed === r.seed ? 8 : 13, status: 'urn:closed'}]} : v});
  const observed = await closed.reader.read(r.id);
  assert.equal(observed.freshItem.revision, 8);
  assert.equal(observed.rows.length, 1, 'historical receipt readable, not settlement proof');
  const noChoice = await fixture({requestValue: r, change: (v, c) => c.role === 'answers' ? {...v, rows: [], count: 0} : c.role === 'item' ? {...v, rows: [{revision: 99, status: boundary.openStatus}]} : v});
  await assert.rejects(() => noChoice.reader.read(r.id));
  let count = 0;
  const race = await fixture({requestValue: r, change: (v, c) => c.role === 'item' && c.options.body.params.seed === r.settlement.target && ++count === 2 ? {...v, rows: [{revision: 13, status: boundary.openStatus}]} : unanswered(v, c)});
  await assert.rejects(() => race.reader.read(r.id), /Linked item changed/);
  assert.equal(count, 2);
});

test('only verified zero request rows establish missing; integrity failures stay unverified', async () => {
  const f = await fixture({change: (v, {role}) => role === 'request' ? {...v, rows: [], count: 0} : v});
  assert.deepEqual(await f.reader.read(ask.id), {complete: true, requestRow: null, rows: []});
  assert.equal(f.calls.some(c => c.body?.name === f.reader.definitions.answers.name), false);
  for (const change of [v => ({...v, query: 'wrong'}), v => ({...v, truncated: true}), v => ({...v, count: 1})]) {
    const bad = await fixture({change: (v, {role}) => role === 'request' ? change({...v, rows: [], count: 0}) : v});
    await assert.rejects(() => bad.reader.read(ask.id), e => e.kind === 'integrity');
  }
});

test('fetch failures, HTTP errors and deadlines are transport; content and bounds remain integrity', async () => {
  const ctl = new AbortController(), options = {body: {}, signal: ctl.signal, cap: 100};
  for (const fetcher of [async () => {throw new TypeError('blocked');}, async () => new Response('{}', {status: 503}), async () => new Response('{}', {status: 201})]) {
    await assert.rejects(() => readerTransport('https://reader.example.test/', fetcher)('https://reader.example.test/ask', options), e => e.kind === 'transport');
  }
  for (const response of [new Response('{}', {headers: {'content-type': 'text/html'}}), new Response('x'.repeat(101), {headers: {'content-type': 'application/json'}})]) {
    await assert.rejects(() => readerTransport('https://reader.example.test/', async () => response)('https://reader.example.test/ask', options), e => e.kind === 'integrity');
  }
  const f = await fixture({deadlineMs: 10, change: () => new Promise(() => {})});
  await assert.rejects(() => f.reader.read(ask.id), e => e.kind === 'transport');
});

test('a deadline that expires before the first request is a transport failure, not an unhandled rejection', async () => {
  const f = await fixture({deadlineMs: 1}), unhandled = [];
  const record = reason => unhandled.push(reason);
  process.on('unhandledRejection', record);
  try {
    const read = assert.rejects(f.reader.read(ask.id), e => e.kind === 'transport');
    // Hold the thread so the timer is due while the definitions are still being hashed.
    for (const until = performance.now() + 20; performance.now() < until;);
    await read;
    await new Promise(resolve => setImmediate(resolve));
  } finally {process.off('unhandledRejection', record);}
  assert.deepEqual(unhandled, []);
  assert.equal(f.calls.length, 0);
});

test('invalid UTF-8 and malformed JSON stay integrity failures through the real adapter', async () => {
  for (const bytes of [new Uint8Array([255]), '{']) {
    const f = await fixture();
    f.reader.request = readerTransport(f.options.endpoint, async () => new Response(bytes, {headers: {'content-type': 'application/json'}}));
    await assert.rejects(() => f.reader.read(ask.id), e => e.kind === 'integrity');
  }
});
