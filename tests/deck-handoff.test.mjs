import test from 'node:test';
import assert from 'node:assert/strict';
import {boundary, who, ask} from './deck-fixture.mjs';
import {requestPublication, revisionIri} from '../web/deck/model.mjs';
import {handoffUrl, readSelection, checkSelection, cardRequest} from '../web/deck/handoff.mjs';
import {makeAskDecisionAdapter} from '../web/today/ask-decision-adapter.mjs';
const request = {...ask, settlement: {target: boundary.itemPrefix + '2', targetRevision: 4}};
const requestRow = {graph: boundary.requestGraph, requestId: request.id, currentRevision: request.revision, revisionIri: revisionIri(request), manifest: requestPublication(request, boundary).datums[1].o.value, complete: true};
const card = {kind: 'ask', item: request.seed, revision: request.itemRevision, unblocks: request.settlement.target, expires: new Date(request.expiresAt * 1000).toISOString()};
test('foreign origin hands off exact admitted request without opening a signer or store', async () => {
  const adapter = makeAskDecisionAdapter({identity: who, environment: {secure: true, origin: 'https://today.example.test'}, boundary, readRequest: async () => ({requestRow}), openStore: () => {throw Error('must not open');}});
  const result = await adapter(card);
  assert.deepEqual(result, {handoff: {url: handoffUrl(who.origin, request)}});
  assert.equal(new URL(result.handoff.url).origin, who.origin);
  assert.equal(checkSelection(readSelection(result.handoff.url), request), request);
  await assert.rejects(adapter({...card, revision: 99}), /refused/);
  await assert.rejects(adapter({...card, unblocks: boundary.itemPrefix + '3'}), /refused/);
});
test('selection rejects tampering, duplicates, missing fields, and expiry', () => {
  const url = handoffUrl(who.origin, request);
  for (const key of ['request', 'seed', 'target', 'revision', 'itemRevision', 'targetRevision', 'expiresAt']) {
    const changed = new URL(url); changed.searchParams.set(key, ['request', 'seed', 'target'].includes(key) ? 'https://other.example.test/' : '99');
    assert.throws(() => checkSelection(readSelection(changed), request), /refused/);
    const duplicate = new URL(url); duplicate.searchParams.append(key, duplicate.searchParams.get(key));
    assert.throws(() => readSelection(duplicate), /refused/);
    const missing = new URL(url); missing.searchParams.delete(key);
    assert.throws(() => readSelection(missing), /refused/);
  }
  assert.throws(() => checkSelection(readSelection(url), request, request.expiresAt), /refused/);
  assert.throws(() => handoffUrl('http://sign.example.test', request), /refused/);
});
test('handoff carries an optional plain-text availability note without admitting signing', async () => {
  const deployment = {identity: who, environment: {secure: true, origin: 'https://today.example.test'}, boundary, readRequest: async () => ({requestRow}), openStore: () => {throw Error('must not open');}};
  for (const availabilityNote of ['Signing opens when a window is announced', '<img src=x onerror=alert(1)>', '', null, 42]) {
    const result = await makeAskDecisionAdapter({...deployment, availabilityNote})(card);
    assert.deepEqual(result.handoff, {url: handoffUrl(who.origin, request), ...(typeof availabilityNote === 'string' && availabilityNote ? {availabilityNote} : {})});
  }
});
test('enabled Deck without selection prompts without reading; preview and malformed selection retain their behavior', async () => {
  const {mountDeck} = await import('../web/deck/selected.mjs');
  const root = {ownerDocument: {createElement: tag => ({tag, setAttribute() {}})}, replaceChildren(...children) {this.children = children;}};
  let reads = 0;
  const config = {enabled: true, read: async () => {reads++; throw Error('no request');}};
  for (const url of ['https://sign.example.test/deck/', 'https://sign.example.test/deck/#section']) {
    await mountDeck(root, config, url);
    assert.match(root.children[0].textContent, /^No decision selected/);
    assert.doesNotMatch(root.children[0].textContent, /UNKNOWN/);
  }
  await mountDeck(root, {...config, enabled: false}, 'https://sign.example.test/deck/');
  assert.equal(root.children[0].textContent, 'Preview only — open a decision from the brief to sign it.');
  await mountDeck(root, config, 'https://sign.example.test/deck/?request=invalid');
  assert.match(root.children[0].textContent, /incomplete or damaged/);
  assert.equal(reads, 0);
});

test('every refusal has a typed reason; only unverified evidence is UNKNOWN', async () => {
  const {mountDeck} = await import('../web/deck/selected.mjs');
  const {reasonCases, reasonFixture} = await import('./deck-reasons-fixture.mjs');
  const element = tag => ({tag, attrs: {}, children: [], setAttribute(k, v) {this.attrs[k] = v;}, append(...nodes) {this.children.push(...nodes);}});
  for (const [code, sentence] of Object.entries(reasonCases)) {
    const root = {ownerDocument: {createElement: element}, replaceChildren(...children) {this.children = children;}};
    const f = reasonFixture(code);
    await mountDeck(root, f.config, f.url);
    const status = root.children[0];
    assert.equal(status.attrs['data-reason'], code);
    assert.ok(status.textContent.includes(sentence), status.textContent);
    assert.equal(status.textContent.includes('UNKNOWN'), code === 'unverified');
    assert.equal(f.reads(), ['none', 'malformed', 'foreign'].includes(code) ? 0 : 1);
    if (code === 'superseded') assert.equal(status.children[0].href, handoffUrl(new URL(f.url).origin, f.admitted));
  }
});

test('selection precedence uses admitted revision and expiry, never URL expiry', () => {
  const selection = readSelection(handoffUrl(who.origin, request));
  assert.throws(() => checkSelection(selection, null), e => e.code === 'missing');
  assert.throws(() => checkSelection(selection, {...request, revision: request.revision + 1}, request.expiresAt), e => e.code === 'superseded');
  assert.throws(() => checkSelection({...selection, targetRevision: 99}, request, request.expiresAt), e => e.code === 'expired');
  assert.throws(() => checkSelection({...selection, expiresAt: 1}, request, request.expiresAt - 1), e => e.code === 'changed');
});

test('retired sentences are deployment-owned plain text; incomplete reads stay unverified', async () => {
  const {mountDeck} = await import('../web/deck/selected.mjs');
  const {reasonFixture} = await import('./deck-reasons-fixture.mjs');
  const root = {ownerDocument: {createElement: () => ({attrs: {}, setAttribute(k, v) {this.attrs[k] = v;}})}, replaceChildren(...children) {this.children = children;}};
  const f = reasonFixture('foreign');
  f.config.retired = {'urn:other:decision': '<b>Retired test decision. Open the brief.</b>'};
  await mountDeck(root, f.config, f.url);
  assert.equal(root.children[0].textContent, f.config.retired['urn:other:decision']);
  assert.equal(f.reads(), 0);
  const valid = reasonFixture('missing');
  for (const bundle of [undefined, {requestRow: null, rows: []}, {complete: true, requestRow: undefined, rows: []}]) {
    await mountDeck(root, {...valid.config, read: async () => bundle}, valid.url);
    assert.equal(root.children[0].attrs['data-reason'], 'unverified');
  }
});

// A curated request without settlement (the curator publishes only these) records a
// decision without settling the card's linked work, so the link carries five keys.
const plain = {...ask};
delete plain.settlement;
const plainRow = {graph: boundary.requestGraph, requestId: plain.id, currentRevision: plain.revision, revisionIri: revisionIri(plain), manifest: requestPublication(plain, boundary).datums[1].o.value, complete: true};
const plainCard = {...card, item: plain.seed, revision: plain.itemRevision, expires: new Date(plain.expiresAt * 1000).toISOString()};
test('a request without settlement hands off for a card with linked work', async () => {
  const adapter = makeAskDecisionAdapter({identity: who, environment: {secure: true, origin: 'https://today.example.test'}, boundary, readRequest: async () => ({requestRow: plainRow}), openStore: () => {throw Error('must not open');}});
  const result = await adapter(plainCard);
  const url = new URL(result.handoff.url);
  assert.deepEqual([...url.searchParams.keys()].sort(), ['expiresAt', 'itemRevision', 'request', 'revision', 'seed']);
  assert.equal(checkSelection(readSelection(url), plain), plain);
  await assert.rejects(adapter({...plainCard, revision: 99}), /refused/);
});
test('selection without settlement rejects tampering, partial settlement keys and a settled request', () => {
  const url = handoffUrl(who.origin, plain);
  for (const key of ['request', 'seed', 'revision', 'itemRevision', 'expiresAt']) {
    const changed = new URL(url); changed.searchParams.set(key, ['request', 'seed'].includes(key) ? 'https://other.example.test/' : '99');
    assert.throws(() => checkSelection(readSelection(changed), plain), /refused/);
    const missing = new URL(url); missing.searchParams.delete(key);
    assert.throws(() => readSelection(missing), /refused/);
  }
  for (const extra of [['target', request.settlement.target], ['targetRevision', '4']]) {
    const partial = new URL(url); partial.searchParams.set(...extra);
    assert.throws(() => readSelection(partial), /refused/);
  }
  // A settled request is never matched by a selection that omits its settlement.
  assert.throws(() => checkSelection(readSelection(url), {...plain, settlement: request.settlement}), /refused/);
  const settled = new URL(handoffUrl(who.origin, request));
  settled.searchParams.delete('target'); settled.searchParams.delete('targetRevision');
  assert.throws(() => checkSelection(readSelection(settled), request), /refused/);
});

test('signed expiry is authoritative for cards; mismatches explain both sides', () => {
  const differing = {...card, expires: '2000-01-01T00:00:00Z'};
  assert.equal(readSelection(handoffUrl(who.origin, cardRequest(requestRow, boundary, differing))).expiresAt, request.expiresAt);
  for (const [patch, values] of [
    [{revision: 99}, ['7', '99']],
    [{item: boundary.itemPrefix + 'other'}, [request.seed, boundary.itemPrefix + 'other']],
    [{unblocks: boundary.itemPrefix + 'other'}, [request.settlement.target, boundary.itemPrefix + 'other']]
  ]) {
    assert.throws(() => cardRequest(requestRow, boundary, {...card, ...patch}), error =>
      error.code === 'changed' && values.every(value => error.reason?.includes(value)));
  }
  const expired = {...request, expiresAt: 1};
  const expiredRow = {...requestRow, manifest: requestPublication(expired, boundary).datums[1].o.value};
  assert.throws(() => cardRequest(expiredRow, boundary, card), error => error.code === 'expired');
});
