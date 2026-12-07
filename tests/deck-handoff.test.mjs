import test from 'node:test';
import assert from 'node:assert/strict';
import {boundary, who, ask} from './deck-fixture.mjs';
import {requestPublication, revisionIri} from '../web/deck/model.mjs';
import {handoffUrl, readSelection, checkSelection} from '../web/deck/handoff.mjs';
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
  assert.equal(root.children[0].textContent, 'Preview · signing is not configured.');
  await mountDeck(root, config, 'https://sign.example.test/deck/?request=invalid');
  assert.match(root.textContent, /handoff refused/);
  assert.equal(reads, 0);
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
