import test from 'node:test';
import assert from 'node:assert/strict';
import {makeAskDecisionAdapter, NOT_ADMITTED} from '../web/today/ask-decision-adapter.mjs';
import {boundary, who, memory} from './deck-fixture.mjs';

const row = Object.freeze({kind: 'ask', item: boundary.itemPrefix + '1'});
const environment = {secure: true, origin: who.origin, credentials: {get: async () => {throw Error('no signing in this test');}}};
const transport = {challenge: async () => {}, commit: async () => {}, receipt: async () => {}, readback: async () => {}};
const readRequest = async () => ({complete: true});
const admitted = {identity: who, environment, boundary, readRequest, transport, openStore: async () => memory()};

test('the public build (no deployment) refuses with a stated reason', async () => {
  for (const deployment of [undefined, null, {}]) {
    const deps = await makeAskDecisionAdapter(deployment)(row);
    assert.deepEqual(deps, {enabled: false, reason: NOT_ADMITTED.signer});
    assert.match(deps.reason, /^Signing is off here/);
  }
});

test('each missing admission refuses with its own reason and never opens a store', async () => {
  const cases = [
    [{identity: {...who, origin: 'http://sign.example.test'}}, 'signer'],
    [{identity: undefined}, 'signer'],
    [{environment: {...environment, secure: false}}, 'origin'],
    [{environment: {secure: true, origin: who.origin}}, 'origin'],
    [{readRequest: undefined}, 'curator'],
    [{transport: {challenge: transport.challenge}}, 'transport'],
    [{boundary: {...boundary, answerGraph: boundary.requestGraph}}, 'boundary']
  ];
  for (const [change, key] of cases) {
    let opened = 0;
    const deps = await makeAskDecisionAdapter({...admitted, ...change, openStore: async () => {opened++; return memory();}})(row);
    assert.deepEqual(deps, {enabled: false, reason: NOT_ADMITTED[key]}, key);
    assert.equal(opened, 0);
  }
});

test('an unavailable durable store and an unpublished non-Ask row refuse; there is no memory fallback', async () => {
  assert.deepEqual(await makeAskDecisionAdapter({...admitted, openStore: async () => {throw Error('blocked');}})(row), {enabled: false, reason: NOT_ADMITTED.store});
  assert.deepEqual(await makeAskDecisionAdapter({...admitted, readRequest: async () => ({complete: true, requestRow: null, rows: []})})({...row, kind: 'human-gate'}), {enabled: false, reason: NOT_ADMITTED.ask});
});

test('an admitted deployment composes the Deck PendingWrite once and binds the read to the card', async () => {
  let opened = 0, seen;
  const adapter = makeAskDecisionAdapter({...admitted, readRequest: async card => {seen = card; return {complete: true};}, openStore: async () => {opened++; return memory();}});
  const a = await adapter(row), b = await adapter({...row, item: boundary.itemPrefix + '2'});
  assert.equal(a.enabled, true);
  assert.equal(opened, 1);
  assert.equal(a.writer, b.writer);
  assert.deepEqual(a.writer.identity, who);
  for (const name of ['submit', 'reconcile', 'acknowledge', 'cancelUnsigned']) assert.equal(typeof a.writer[name], 'function');
  assert.equal('nativeSettlement' in a, false, 'signing has no settlement precondition');
  await b.read();
  assert.equal(seen.item, boundary.itemPrefix + '2');
  assert.ok(Object.isFrozen(seen));
});

test('Today request batches preserve request and card binding without point reads',async()=>{
  const {requestPublication,revisionIri}=await import('../web/deck/model.mjs');
  const ask={id:'urn:aegis:deck:ask:1',revision:1,seed:boundary.itemPrefix+'1',itemRevision:2,title:'Synthetic choice',options:['Yes','No'],actions:['choose'],expiresAt:2000000000};
  const value={requestId:ask.id,revision:1,revisionIri:revisionIri(ask),manifest:requestPublication(ask,boundary).datums[1].o.value};
  const card={kind:'ask',item:ask.seed,revision:2,expires:new Date(ask.expiresAt*1000).toISOString()};
  let points=0;
  const adapter=makeAskDecisionAdapter({...admitted,environment:{secure:true,origin:'https://today.example.test'},readRequest:async()=>{points++;throw Error('point read');}});
  const batch=rows=>({requests:async()=>({graph:boundary.requestGraph,rows})});
  assert.ok((await adapter(card,batch([value]))).handoff.url.startsWith(who.origin+'/deck/'));
  for(const rows of [[],[value,value],[{...value,revision:2}],[{...value,manifest:'invalid'}],[{...value,extra:'foreign'}]])await assert.rejects(adapter(card,batch(rows)));
  await assert.rejects(adapter({...card,revision:3},batch([value])));
  await assert.rejects(adapter(card,{requests:async()=>({graph:'https://example.test/foreign',rows:[value]})}));
  const probe={requestId:'urn:aegis:deck:probe:sample',manifest:'not JSON'};
  const scratchAsk={...ask,id:'urn:aegis:deck:scratch:sample',seed:boundary.itemPrefix+'scratch'};
  const scratch={requestId:scratchAsk.id,revision:1,revisionIri:revisionIri(scratchAsk),manifest:requestPublication(scratchAsk,boundary).datums[1].o.value};
  assert.ok((await adapter(card,batch([value,probe,scratch]))).handoff);
  const badOther={...value,requestId:'urn:aegis:deck:ask:other',manifest:'not JSON'};
  assert.ok((await adapter(card,batch([badOther,value,probe,scratch]))).handoff);
  await assert.rejects(adapter(card,batch([{...value,manifest:'not JSON'},probe,scratch])));
  assert.equal(points,0);
});

// A curator can publish a request for any item. The request decides, not the type.
for (const kind of ['ask', 'task', 'bug', 'gate', undefined]) test(`a published request links a card of kind ${kind} to its exact Deck page`, async () => {
  const {requestPublication, revisionIri} = await import('../web/deck/model.mjs');
  const {readSelection} = await import('../web/deck/handoff.mjs');
  const {mountAskDecision} = await import('../web/today/ask-decisions.mjs');
  const now = Math.floor(Date.now() / 1000), row = {...(kind && {kind}), item: boundary.itemPrefix + '1', status: 'open', revision: 7};
  const publish = (changes = {}) => {
    const r = {id: 'urn:aegis:deck:ask:1', revision: 1, seed: row.item, itemRevision: 7, title: 'Synthetic choice', options: ['A', 'B'], actions: ['choose'], expiresAt: now + 9999, ...changes};
    return {requestId: r.id, revision: r.revision, revisionIri: revisionIri(r), manifest: requestPublication(r, boundary).datums[1].o.value};
  };
  const adapter = makeAskDecisionAdapter({...admitted, environment: {secure: true, origin: 'https://today.example.test'}, readRequest: async () => {throw Error('batch only');}, openStore: async () => {throw Error('must not open');}});
  const draw = rows => adapter(row, {requests: async () => ({graph: boundary.requestGraph, rows})});
  const {handoff} = await draw([publish()]);
  assert.deepEqual({...readSelection(handoff.url)}, {request: 'urn:aegis:deck:ask:1', revision: 1, seed: row.item, itemRevision: 7, expiresAt: now + 9999});
  // The card itself accepts the same link and draws nothing else.
  const document = {createElement: tag => ({tag})}, root = {ownerDocument: document, replaceChildren(...nodes) {this.nodes = nodes;}};
  await mountAskDecision(root, row, async () => ({handoff}));
  assert.deepEqual(root.nodes.map(n => [n.tag, n.href, n.textContent]), [['a', handoff.url, 'Sign on the Deck']]);
  // Stale, expired, foreign, ambiguous and unreadable requests give no link.
  for (const rows of [[publish({itemRevision: 6})], [publish({itemRevision: 8})], [publish({expiresAt: now - 1})], [publish({seed: boundary.itemPrefix + '2'})],
    [publish({settlement: {target: boundary.itemPrefix + '9', targetRevision: 2}})], [publish(), publish()], [{...publish(), manifest: 'not JSON'}]]) await assert.rejects(draw(rows));
  if (kind === 'ask') await assert.rejects(draw([]), {code: 'preparing'});
  else {
    assert.deepEqual(await draw([]), {enabled: false, reason: NOT_ADMITTED.ask});
    // Nobody renews these, so an old request never reads as "Being prepared".
    for (const changes of [{itemRevision: 6}, {expiresAt: now - 1}]) await assert.rejects(draw([publish(changes)]), error => error.code !== 'preparing');
  }
});
test('on the signing origin a published task mounts the signed controls', async () => {
  const {requestRow} = await import('./signed-answers-fixture.mjs'), {ask} = await import('./deck-fixture.mjs');
  const readGrant = async () => null, deps = await makeAskDecisionAdapter({...admitted, readGrant, readRequest: async () => ({complete: true, requestRow: requestRow(ask), rows: []})})({kind: 'task', item: ask.seed, revision: 7});
  assert.equal(deps.enabled, true);
  assert.equal(deps.readGrant, readGrant);
});
