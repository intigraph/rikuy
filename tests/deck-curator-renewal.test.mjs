// Synthetic store behind the actual HTTP adapters, custody job and planner.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, chmod, rm, readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {curatorAdapters, renewalDefinitions} from '../scripts/deck-curator-http.mjs';
import {CuratorRenewal} from '../scripts/deck-curator-renewal.mjs';
import {renderReaderQuery} from '../web/deck/reader.mjs';
import {buildProposal, canonicalProposal, operationIri, readRequest, requestPublication, revisionIri} from '../web/deck/model.mjs';
import {cardRequest, handoffUrl} from '../web/deck/handoff.mjs';
import {NS, sha256, utf8} from '../web/deck/value.mjs';
import {hasCuratedRequest} from '../web/today/ask-choice-adapter.mjs';
import {ASK_REQUEST_PREFIX} from '../web/today/request-batch.mjs';

const boundary = {requestGraph: 'https://seeds.local/decision-requests/aegis', answerGraph: 'https://example.test/answers', itemGraph: 'https://seeds.local/project/aegis', itemPrefix: 'https://seeds.local/item/',
  revisionPredicate: 'https://schema.org/version', statusPredicate: 'https://schema.org/actionStatus', openStatus: 'https://schema.org/PotentialActionStatus'};
const T0 = 1900000000, DAY = 86400, storeId = 'urn:fixture:store';
const IRI = id => boundary.itemPrefix + id, REQ = id => ASK_REQUEST_PREFIX + id;
const iso = seconds => new Date(seconds * 1000).toISOString().replace('.000Z', 'Z');
const registration = {iri: boundary.requestGraph, creation: {actor: 'synthetic', timestamp: '2026-11-08T00:00:00Z'}};
const defs = renewalDefinitions(boundary);
const hashes = Object.fromEntries(await Promise.all(Object.entries(defs).map(async ([role, def]) => [role, await sha256(utf8(JSON.stringify(def)))])));
const askItem = (id, extra = {}) => [id, {revision: 5, status: 'open', kind: 'ask', title: 'Which color? ' + id, options: ' A. Blue\nB. Green', rec: 'A', ...extra}];

class Store {
  constructor(items) {this.items = new Map(items); this.heads = new Map(); this.manifests = new Map(); this.answers = []; this.calls = []; this.tx = 0; this.hook = {};}
  updates() {return this.calls.filter(call => call === '/update').length;}
  row(id) {
    const {options, rec, decided, decision, extraGates, ...item} = this.items.get(id);
    return {item: IRI(id), id, priority: 1, modified: '2026-10-21T01:00:00Z', created: '2026-10-20T01:00:00Z', ...item};
  }
  rows(name, params) {
    const active = [...this.items].filter(([, item]) => !['closed', 'tombstone'].includes(item.status)).map(([id]) => id);
    if (name === defs.asks.name) return this.hook.asks?.(active) ?? active.flatMap(id => ['ask-type', ...(this.items.get(id).extraGates ?? [])].map(gate => ({...this.row(id), gate})));
    if (name === defs.items.name) return active.map(id => {const {options, rec, decided, decision} = this.items.get(id), {kind, unblocks, expires, linkedResource, ...row} = this.row(id); return {...row, options, rec, ...(decided && {decided, decision})};});
    if (name === defs.requests.name) return [...this.heads].map(([requestId, revision]) => ({requestId, revision, revisionIri: `${requestId}#revision-${revision}`, manifest: this.manifests.get(`${requestId}#revision-${revision}`)}));
    if (name === defs.item.name) {const item = this.items.get(params.seed.slice(boundary.itemPrefix.length)); return item ? [{revision: item.revision, status: item.status === 'open' ? boundary.openStatus : 'https://schema.org/CompletedActionStatus'}] : [];}
    if (name === defs.answers.name) return this.answers.filter(a => a.request === params.requestId && a.revision === params.revision).map(a => a.row);
    const revision = this.heads.get(params.requestId);
    return revision ? [{revision, revisionIri: `${params.requestId}#revision-${revision}`, manifest: this.manifests.get(`${params.requestId}#revision-${revision}`)}] : [];
  }
  // Honors every condition that the generated update states about this store.
  update(query) {
    const [write, where] = query.split('\nWHERE {'), current = NS + 'currentRevision', insert = write.slice(write.indexOf('INSERT {'));
    const fact = p => new RegExp(`<([^<>]+)> <${p.replace(/[.?#/]/g, '\\$&')}> ("(?:[^"\\\\]|\\\\.)*")`);
    const [, id, revision] = insert.match(fact(current)), [, revised, manifest] = insert.match(fact(NS + 'requestManifest'));
    const old = where.match(fact(current));
    const itemsHold = [...where.matchAll(new RegExp(`(?:^|\\n)\\s*<(${boundary.itemPrefix}[^<>]+)> <${boundary.revisionPredicate}> "(\\d+)"`, 'g'))].every(m => this.items.get(m[1].slice(boundary.itemPrefix.length))?.revision === Number(m[2]));
    const seed = where.match(new RegExp(`<(${boundary.itemPrefix}[^<>]+)> <${boundary.statusPredicate}> <([^<>]+)>`));
    const open = this.items.get(seed[1].slice(boundary.itemPrefix.length))?.status === 'open';
    const vacant = [...where.matchAll(/<([^<>]+)> \?occupiedPredicate/g)].every(m => !this.manifests.has(m[1]));
    const guard = where.match(new RegExp(`<([^<>]+)> <${NS}decided>`));
    const undecided = !guard || !this.answers.some(a => a.decided === guard[1]);
    const head = old ? this.heads.get(id) === Number(JSON.parse(old[2])) : !this.heads.has(id);
    if (!(itemsHold && open && vacant && undecided && head)) return {tx: null, asserted: 0, retracted: 0, graphs: []};
    this.heads.set(id, Number(JSON.parse(revision))); this.manifests.set(revised, JSON.parse(manifest));
    const change = {tx: ++this.tx, asserted: 2, retracted: old ? 1 : 0};
    return {...change, graphs: [{graph: boundary.requestGraph, ...change}]};
  }
  fetcher = async (url, options) => {
    const path = new URL(url).pathname, reply = value => new Response(JSON.stringify(value), {headers: {'content-type': 'application/json'}});
    this.calls.push(path);
    if (path !== '/update') assert.equal(options.headers.Authorization, undefined);
    if (path === '/watermark') return reply({store_id: storeId});
    if (path === '/graphs') return reply({count: 1, graphs: [{...registration, g: 1, class: 'committed'}]});
    if (path === '/update') {await this.hook.beforeUpdate?.(); const report = this.update(options.body); if (this.hook.loseReply) throw Error('Synthetic lost reply'); return reply(report);}
    const {name, params} = JSON.parse(options.body), def = Object.values(defs).find(d => d.name === name);
    if (this.hook.failRead?.(name, params)) return new Response('{}', {status: 503});
    const rows = this.rows(name, params), sparql = def ? Object.keys(params).length ? renderReaderQuery(def, params) : def.template : renderReaderQuery(requestDef, params);
    return reply({query: name, sparql, count: rows.length, truncated: false, rows, ...this.hook.envelope?.(name)});
  };
  // The bytes a signed answer to the current request would leave behind.
  answer(id, action, label = null) {
    const head = this.head(id), operationId = String(this.answers.length + 1).padStart(64, 'a');
    const p = buildProposal({boundary, ask: head, signer: 'dGVzdA', now: head.expiresAt - 1, action: {operationId, action, optionLabel: label, comment: action === 'comment' ? 'A note' : ''},
      freshItem: {graph: boundary.itemGraph, seed: head.seed, revision: head.itemRevision, status: boundary.openStatus},
      ...(head.settlement && {freshTarget: {graph: boundary.itemGraph, seed: head.settlement.target, revision: head.settlement.targetRevision}})});
    this.answers.push({request: head.id, revision: head.revision, ...(action !== 'comment' && {decided: revisionIri(head)}), row: {subject: operationIri(operationId), receiptIri: 'urn:quipu:attest:' + 'b'.repeat(64), manifest: canonicalProposal(p)}});
  }
  head(id) {
    const requestId = REQ(id), currentRevision = this.heads.get(requestId), at = `${requestId}#revision-${currentRevision}`;
    return currentRevision ? readRequest({graph: boundary.requestGraph, requestId, currentRevision, revisionIri: at, manifest: this.manifests.get(at), complete: true}, boundary) : null;
  }
  seed(request) {this.heads.set(request.id, request.revision); this.manifests.set(revisionIri(request), requestPublication(request, boundary).datums[1].o.value);}
}
const {readerDefinitions, NATIVE_PROVENANCE_NS} = await import('../web/deck/reader.mjs');
const requestDef = readerDefinitions(boundary, NATIVE_PROVENANCE_NS).request;
const definitionHash = await sha256(utf8(JSON.stringify(requestDef)));

async function setup(t, items, change = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'rikuy-renewal-')); await chmod(directory, 0o700);
  t.after(() => rm(directory, {recursive: true, force: true}));
  const store = new Store(items), time = {now: T0};
  const make = async (extra = {}) => {
    const {bearer = 'synthetic-test-only', renewalHashes = hashes, ...rest} = {...change, ...extra};
    const {inspect, send, readBack, population, item, answers} = await curatorAdapters({endpoint: 'https://synthetic.example.test/', storeId, generation: 1, registration, boundary, definitionHash, renewalHashes, bearer, fetcher: store.fetcher});
    return new CuratorRenewal({directory, storeId, registration, inspect, send, readBack, population, item, answers, boundary, settlement: false, lifetime: 7 * DAY, clock: () => time.now,
      authorize: async () => ({requestGraph: boundary.requestGraph, operation: 'update', validUntil: time.now + DAY}), ...rest});
  };
  // A new instance each time: every run is a restart over the same custody.
  const run = async extra => {const report = await (await make(extra)).run(); return {...report, by: Object.fromEntries(report.results.map(r => [r.item?.slice(boundary.itemPrefix.length) ?? 'unattributed', r]))};};
  return {store, time, make, run, directory};
}
const states = report => Object.fromEntries(Object.entries(report.by).map(([id, r]) => [id, r.reason ? `${r.state}:${r.reason}` : r.state]));

test('every open typed Ask gets one request with its own options and revision; an unchanged run sends nothing', async t => {
  const {store, run} = await setup(t, [askItem('one', {extraGates: ['desk']}), askItem('two', {revision: 9, options: ' Ship | Hold | Decline'}), askItem('three', {options: '', title: 'Merge it? (yes / no / split)'}), askItem('task', {kind: 'task'}), askItem('shut', {status: 'closed'})]);
  const first = await run();
  assert.deepEqual(states(first), {one: 'PUBLISHED', two: 'PUBLISHED', three: 'PUBLISHED'}); assert.equal(first.complete, true);
  assert.deepEqual(store.head('one'), {id: REQ('one'), revision: 1, seed: IRI('one'), itemRevision: 5, title: 'Which color? one', options: ['Blue', 'Green'], actions: ['choose', 'later', 'comment'], expiresAt: T0 + 7 * DAY});
  assert.deepEqual(store.head('two').options, ['Ship', 'Hold', 'Decline']); assert.equal(store.head('two').itemRevision, 9);
  assert.deepEqual(store.head('three').options, ['yes', 'no', 'split']);
  assert.equal(store.heads.size, 3);
  for (let i = 0; i < 3; i++) assert.deepEqual(states(await run()), {one: 'UNCHANGED', two: 'UNCHANGED', three: 'UNCHANGED'});
  assert.equal(store.updates(), 3);
});

test('a published request opens the existing signing handoff for its card', async t => {
  const {store, run, time} = await setup(t, [askItem('one', {unblocks: IRI('work'), expires: iso(4000000000)}), askItem('work', {kind: 'task', revision: 3})], {settlement: true});
  await run(); time.now += 1;
  const [requestRow] = store.rows(defs.requests.name).map(({requestId, revision, revisionIri, manifest}) => ({graph: boundary.requestGraph, requestId, currentRevision: revision, revisionIri, manifest, complete: true}));
  const request = cardRequest(requestRow, boundary, {item: IRI('one'), revision: 5, unblocks: IRI('work')});
  assert.equal(new URL(handoffUrl('https://sign.example.test', request)).searchParams.get('targetRevision'), '3');
  assert.equal(hasCuratedRequest({rows: store.rows(defs.requests.name)}, {item: IRI('one')}), true);
});

test('an edit renews to the current revision and options, once', async t => {
  const {store, run} = await setup(t, [askItem('one'), askItem('two')]);
  await run();
  Object.assign(store.items.get('one'), {revision: 6, options: ' A. Red\nB. Green\nC. Blue'});
  assert.deepEqual(states(await run()), {one: 'PUBLISHED', two: 'UNCHANGED'});
  assert.equal(store.head('one').revision, 2); assert.equal(store.head('one').itemRevision, 6); assert.deepEqual(store.head('one').options, ['Red', 'Green', 'Blue']);
  assert(store.manifests.has(REQ('one') + '#revision-1'));
  await run(); assert.equal(store.updates(), 3);
});

test('an expiring request renews before a challenge could outlive it, and a passed reply-by gets a new window', async t => {
  const {store, run, time} = await setup(t, [askItem('one'), askItem('two', {expires: iso(T0 + 2 * DAY)})]);
  await run();
  assert.equal(store.head('two').expiresAt, T0 + 2 * DAY);
  time.now = T0 + 2 * DAY - 901; assert.deepEqual(states(await run()), {one: 'UNCHANGED', two: 'UNCHANGED'});
  time.now++; assert.deepEqual(states(await run()), {one: 'UNCHANGED', two: 'PUBLISHED'});
  assert.equal(store.head('two').expiresAt, time.now + 7 * DAY); assert.equal(store.head('two').itemRevision, 5);
  assert.deepEqual(states(await run()), {one: 'UNCHANGED', two: 'UNCHANGED'});
  time.now = T0 + 30 * DAY; assert.deepEqual(states(await run()), {one: 'PUBLISHED', two: 'PUBLISHED'});
  assert.equal(store.head('one').revision, 2); assert.equal(store.head('two').revision, 3); assert.equal(store.updates(), 5);
});

test('a hand-published request is taken over at its own revision', async t => {
  const {store, run, time} = await setup(t, [askItem('one'), askItem('two')]);
  const made = id => ({id: REQ(id), revision: 4, seed: IRI(id), itemRevision: 5, title: 'Which color? ' + id, options: ['Blue', 'Green'], actions: ['choose', 'later', 'comment'], expiresAt: T0 + DAY});
  store.seed(made('one')); store.seed({...made('two'), options: ['Yes', 'No']});
  assert.deepEqual(states(await run()), {one: 'UNCHANGED', two: 'PUBLISHED'});
  assert.equal(store.head('two').revision, 5); assert.deepEqual(store.head('two').options, ['Blue', 'Green']);
  time.now += DAY; await run(); assert.equal(store.head('one').revision, 5);
});

test('answered, deferred, recorded, held and closed Asks are not offered again; a comment alone is', async t => {
  const {store, run} = await setup(t, ['chosen', 'later', 'noted', 'held'].map(id => askItem(id)));
  await run();
  store.answer('chosen', 'choose', 'Blue'); store.answer('later', 'later'); store.answer('noted', 'comment');
  for (const item of store.items.values()) item.revision = 6;
  store.items.set(...askItem('recorded', {decided: 1, decision: 'DECISION unreadable'}));
  assert.deepEqual(states(await run({held: [IRI('held')]})), {chosen: 'SKIPPED:ANSWERED', later: 'SKIPPED:LATER', noted: 'PUBLISHED', held: 'SKIPPED:HELD', recorded: 'SKIPPED:ANSWERED'});
  assert.equal(store.head('chosen').revision, 1); assert.equal(store.updates(), 5);
  store.items.get('noted').status = 'closed'; store.items.get('noted').revision = 7;
  assert.equal((await run()).by.noted, undefined);
});

test('a signature that lands between the answer read and the write is never superseded', async t => {
  const {store, run} = await setup(t, [askItem('one')]);
  await run(); store.items.get('one').revision = 6;
  store.hook.beforeUpdate = () => {store.hook = {}; store.answer('one', 'choose', 'Blue');};
  assert.deepEqual(states(await run()), {one: 'DEFERRED:CONDITIONS_CHANGED'});
  assert.equal(store.head('one').revision, 1);
  assert.deepEqual(states(await run()), {one: 'SKIPPED:ANSWERED'}); assert.equal(store.updates(), 2);
});

test('an unreadable answer or answer read is UNKNOWN, never permission to ask again', async t => {
  const {store, run} = await setup(t, [askItem('one'), askItem('two')]);
  await run(); for (const item of store.items.values()) item.revision = 6;
  store.answers.push({request: REQ('one'), revision: 1, row: {subject: 'urn:x', receiptIri: 'urn:y', manifest: '{}'}});
  store.hook.failRead = (name, params) => name === defs.answers.name && params.requestId === REQ('two');
  const report = await run();
  assert.deepEqual(states(report), {one: 'UNKNOWN:UNREADABLE_ANSWER', two: 'UNKNOWN:READ_UNAVAILABLE'}); assert.equal(report.complete, false); assert.equal(store.updates(), 2);
});

test('malformed Asks, options and requests cost only their own Ask', async t => {
  const long = ' A. ' + 'x'.repeat(290);
  const {store, run} = await setup(t, [askItem('good'), askItem('bare', {options: '', rec: '', title: 'Approve?'}), askItem('clipped', {options: [...long].slice(0, 280).join('')}), askItem('twice', {options: ' Blue | blue'}), askItem('single', {options: ' A. Blue'}),
    askItem('link', {unblocks: 'https://other.test/item/1'}), askItem('self', {unblocks: IRI('self')}), askItem('time', {expires: 'tomorrow'}), askItem('rev', {revision: 0}), askItem('blank', {title: ' '}), askItem('control', {title: 'Which\u0001?'}), askItem('head'), askItem('foreign'), askItem('later-good')]);
  store.heads.set(REQ('head'), 1); store.manifests.set(REQ('head') + '#revision-1', '{broken');
  store.seed({id: REQ('foreign'), revision: 1, seed: IRI('other'), itemRevision: 1, title: 'x', options: [], actions: ['later'], expiresAt: T0 + DAY});
  store.hook.asks = active => [{item: 'https://other.test/x', kind: 'ask', gate: 'ask-type'}, {kind: 'ask'}, ...active.map(id => ({...store.row(id), gate: 'ask-type'})), {...store.row('later-good'), gate: 'desk', title: 'Conflicting'}];
  const report = await run();
  assert.deepEqual(states(report), {unattributed: 'REFUSED:MALFORMED_ASK', good: 'PUBLISHED', bare: 'REFUSED:NO_OPTIONS', clipped: 'REFUSED:INVALID_OPTIONS', twice: 'REFUSED:INVALID_OPTIONS', single: 'REFUSED:INVALID_OPTIONS',
    link: 'REFUSED:MALFORMED_ASK', self: 'REFUSED:MALFORMED_ASK', time: 'REFUSED:MALFORMED_ASK', rev: 'REFUSED:MALFORMED_ASK', blank: 'REFUSED:MALFORMED_ASK', control: 'REFUSED:INVALID_REQUEST', head: 'REFUSED:UNREADABLE_REQUEST', foreign: 'REFUSED:UNREADABLE_REQUEST', 'later-good': 'REFUSED:MALFORMED_ASK'});
  assert.equal(report.results.filter(r => r.item === null).length, 2);
  assert.equal(report.complete, false); assert.equal(store.updates(), 1);
});

test('an Ask that changes or closes during the run waits without using a revision', async t => {
  const {store, run} = await setup(t, [askItem('edited'), askItem('started'), askItem('split')]);
  const real = store.rows.bind(store);
  store.rows = (name, params) => {
    if (name === defs.requests.name) {store.items.get('edited').revision = 6; store.items.get('started').status = 'in_progress';}
    return real(name, params).map(row => name === defs.items.name && row.id === 'split' ? {...row, revision: 4} : row);
  };
  assert.deepEqual(states(await run()), {edited: 'DEFERRED:CHANGED_DURING_READ', started: 'REFUSED:NOT_OPEN', split: 'DEFERRED:CHANGED_DURING_READ'});
  assert.equal(store.updates(), 0); store.rows = real;
  assert.deepEqual(states(await run()), {edited: 'PUBLISHED', started: 'REFUSED:NOT_OPEN', split: 'PUBLISHED'});
});

test('an edit that races the write is refused by the store, and the next run steps over that revision', async t => {
  const {store, run, directory} = await setup(t, [askItem('one'), askItem('two')]);
  const race = () => {store.hook = {}; store.items.get('one').revision++;};
  store.hook.beforeUpdate = race;
  assert.deepEqual(states(await run()), {one: 'DEFERRED:CONDITIONS_CHANGED', two: 'PUBLISHED'});
  assert.equal((await readdir(directory)).filter(name => name.endsWith('.refused.json')).length, 1);
  assert.deepEqual(states(await run()), {one: 'PUBLISHED', two: 'UNCHANGED'});
  assert.equal(store.head('one').revision, 2); assert.equal(store.head('one').itemRevision, 6);
  store.items.get('one').revision++; store.hook.beforeUpdate = race;
  await run(); assert.deepEqual(states(await run()), {one: 'PUBLISHED', two: 'UNCHANGED'});
  assert.equal(store.head('one').revision, 4); assert.equal(store.head('one').itemRevision, 8);
  store.items.get('one').revision++; store.hook.beforeUpdate = race; await run(); store.hook.beforeUpdate = race; await run();
  const sent = store.updates();
  assert.deepEqual(states(await run()), {one: 'BLOCKED:REFUSED_REVISIONS', two: 'UNCHANGED'}); assert.equal(store.updates(), sent);
});

test('missing, foreign or lapsed authority refuses before any read or write', async t => {
  const {store, run, make} = await setup(t, [askItem('one')]);
  const good = {requestGraph: boundary.requestGraph, operation: 'update', validUntil: T0 + DAY};
  for (const grant of [null, {}, {...good, requestGraph: boundary.answerGraph}, {...good, operation: 'mint'}, {...good, validUntil: T0}, {...good, validUntil: T0 + 60}, {...good, extra: true}])
    await assert.rejects(() => run({authorize: async () => grant}), /authority|missing field/);
  await assert.rejects(() => run({authorize: async () => {throw Error('secret detail');}}), error => !/secret/.test(error.message));
  for (const change of [{authorize: undefined}, {bearer: ''}, {settlement: undefined}, {lifetime: 900}, {lifetime: undefined}, {margin: 299}, {held: ['other']}, {renewalHashes: {...hashes, asks: '0'.repeat(64)}}, {renewalHashes: {request: definitionHash}}, {population: undefined}])
    await assert.rejects(() => make(change));
  assert.equal(store.calls.length, 0);
});

test('authority that lapses during a run stops publishing without using a revision', async t => {
  const {store, run, time, directory} = await setup(t, [askItem('one'), askItem('two'), askItem('three')]);
  let checks = 0;
  const authorize = async () => ({requestGraph: boundary.requestGraph, operation: 'update', validUntil: ++checks < 3 ? time.now + DAY : time.now});
  assert.deepEqual(states(await run({authorize})), {one: 'PUBLISHED', two: 'UNKNOWN:PUBLICATION_REFUSED', three: 'DEFERRED:EARLIER_SEND_UNCONFIRMED'});
  assert.equal((await readdir(directory)).length, 1);
  assert.deepEqual(states(await run()), {one: 'UNCHANGED', two: 'PUBLISHED', three: 'PUBLISHED'});
});

test('a lost reply stops the run, is only read back, and never sent again', async t => {
  const {store, run} = await setup(t, [askItem('one'), askItem('two')]);
  store.hook = {loseReply: true};
  assert.deepEqual(states(await run()), {one: 'UNKNOWN:SEND_UNCONFIRMED', two: 'DEFERRED:EARLIER_SEND_UNCONFIRMED'}); assert.equal(store.updates(), 1);
  store.hook = {};
  assert.deepEqual(states(await run()), {one: 'UNCHANGED', two: 'PUBLISHED'}); assert.equal(store.updates(), 2);
  // The send never reached the store: absence is not permission to send again.
  store.items.get('one').revision = 6; const update = store.update; store.update = () => {throw Error('Synthetic outage');};
  await run(); store.update = update; const sent = store.updates();
  for (let i = 0; i < 2; i++) assert.deepEqual(states(await run()), {one: 'UNKNOWN:RETAINED_INTENT', two: 'UNCHANGED'});
  assert.equal(store.updates(), sent);
});

test('simultaneous runs over one custody directory send each request once', async t => {
  const {store, run} = await setup(t, [askItem('one'), askItem('two'), askItem('three')]);
  await Promise.all(Array.from({length: 4}, () => run()));
  await run(); assert.deepEqual(states(await run()), {one: 'UNCHANGED', two: 'UNCHANGED', three: 'UNCHANGED'});
  assert.equal(store.updates(), 3); assert.deepEqual([...store.heads.values()], [1, 1, 1]);
});

test('an incomplete, changed or replaced population publishes nothing', async t => {
  const {store, run} = await setup(t, [askItem('one')]);
  for (const hook of [{envelope: () => ({truncated: true})}, {envelope: () => ({count: 9})}, {envelope: name => name === defs.asks.name ? {sparql: 'SELECT ?forged WHERE {}'} : {}},
    {failRead: name => name === defs.requests.name}, {asks: () => Array.from({length: 400}, (_, i) => ({...store.row('one'), item: IRI('n' + i), gate: 'ask-type'}))}]) {
    store.hook = hook; await assert.rejects(() => run());
  }
  store.hook = {};
  await assert.rejects(() => run({registration: {...registration, iri: boundary.answerGraph}}));
  assert.equal(store.updates(), 0);
});

test('plan reports the exact next publications and writes nothing', async t => {
  const {store, make, directory} = await setup(t, [askItem('one'), askItem('two', {options: '', rec: ''})]);
  const {results, complete} = await (await make({authorize: async () => {throw Error('not used');}})).plan();
  assert.equal(complete, false);
  assert.deepEqual(results.map(r => r.state), ['DUE', 'REFUSED']);
  assert.equal(results[0].input.previous, null); assert.deepEqual(results[0].input.next.options, ['Blue', 'Green']);
  assert.equal(store.updates(), 0); assert.deepEqual(await readdir(directory), []);
});

test('settlement binds the unblocked work, follows its revision and is never dropped', async t => {
  const linked = {unblocks: IRI('work')};
  const {store, run} = await setup(t, [askItem('one', linked), askItem('two'), askItem('work', {kind: 'task', revision: 3})]);
  await run({settlement: true});
  assert.deepEqual(store.head('one').settlement, {target: IRI('work'), targetRevision: 3}); assert.equal(store.head('two').settlement, undefined);
  store.items.get('work').revision = 4;
  assert.deepEqual(states(await run()), {one: 'PUBLISHED', two: 'UNCHANGED'});
  assert.deepEqual(store.head('one').settlement, {target: IRI('work'), targetRevision: 4});
  assert.deepEqual(states(await run()), {one: 'UNCHANGED', two: 'UNCHANGED'});
  Object.assign(store.items.get('one'), {unblocks: undefined, revision: 6});
  assert.deepEqual(states(await run()), {one: 'REFUSED:SETTLEMENT_LINK_MISSING', two: 'UNCHANGED'}); assert.equal(store.updates(), 3);
});

for (const action of ['choose', 'later']) test(action + ' only retires the same question', async t => {
  const {store, run} = await setup(t, ['title', 'options', 'comment'].map(id => askItem(id)));
  await run();
  for (const [id, item] of store.items) {
    store.answer(id, action, action === 'choose' ? 'Blue' : null);
    item.revision++;
  }
  store.items.get('title').title = 'Which color for the door?';
  store.items.get('options').options = ' A. Red\nB. Green';
  assert.deepEqual(states(await run()), {title: 'PUBLISHED', options: 'PUBLISHED', comment: action === 'choose' ? 'SKIPPED:ANSWERED' : 'SKIPPED:LATER'});
  for (const id of ['title', 'options']) {
    assert.equal(store.head(id).itemRevision, 6);
    assert.equal(store.head(id).revision, 2);
    assert.equal(store.rows(defs.answers.name, {requestId: REQ(id), revision: 2}).length, 0);
  }
  assert.equal(store.head('comment').revision, 1);
});
