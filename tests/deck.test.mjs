import test from 'node:test';
import assert from 'node:assert/strict';
import {NS, RDF_TYPE, base64url, unbase64url} from '../web/deck/value.mjs';
import {request, requestPublication, readRequest, buildProposal, canonicalProposal, decodeProposal, revisionIri} from '../web/deck/model.mjs';
import {admittedChallenge, readAnswer, disposition, receiptProof, readbackProof} from '../web/deck/evidence.mjs';
import {PendingWrite} from '../web/deck/pending.mjs';
import {webauthnSigner} from '../web/deck/sign.mjs';
import {boundary, who, ask, freshItem, action, make, issued, evidence, memory} from './deck-fixture.mjs';
const copy = value => structuredClone(value);
test('curated request manifests bind the complete declared card to one current graph and revision', () => {
  const publication = requestPublication(ask, boundary);
  const row = {graph: publication.graph, requestId: ask.id, currentRevision: ask.revision, revisionIri: revisionIri(ask), manifest: publication.datums[1].o.value, complete: true};
  assert.deepEqual(readRequest(row, boundary), request(ask, boundary));
  for (const patch of [{graph: boundary.answerGraph}, {currentRevision: 4}, {revisionIri: ask.id + '#revision-2'}, {complete: false}, {manifest: row.manifest.replace('"revision":3', '"revision":2,"revision":3')}]) assert.throws(() => readRequest({...row, ...patch}, boundary));
});
test('online proposals retain all five slots across three graphs with exact native value kinds', () => {
  const p = make();
  assert.equal(p.expect.length, 5);
  assert.equal(new Set(p.expect.map(e => e.graph)).size, 3);
  assert.equal(p.expect[0].o.kind, 'int');
  assert.equal(p.expect[1].o, null);
  assert.equal(p.expect[3].o.kind, 'iri');
  assert.deepEqual(decodeProposal(canonicalProposal(p)), p);
  assert.ok(p.datums.some(d => d.p === NS + 'decided' && d.s === revisionIri(ask)));
  assert.equal(p.datums.find(d => d.p === NS + 'comment').o.value, action.comment);
});
test('changed or closed item, foreign graph, stale revision, expiry and undeclared choices refuse', () => {
  for (const changed of [{revision: 8}, {status: 'https://schema.org/CompletedActionStatus'}, {graph: boundary.answerGraph}, {seed: 'https://example.test/item/2'}]) assert.throws(() => make({freshItem: {...freshItem, ...changed}}));
  assert.throws(() => make({now: ask.expiresAt}));
  for (const changed of [{optionLabel: 'Maybe'}, {action: 'unknown'}, {operationId: 'bad'}, {comment: 'x'.repeat(4097)}]) assert.throws(() => make({action: {...action, ...changed}}));
  assert.throws(() => request({...ask, seed: 'https://other.test/item/1'}, boundary));
  assert.throws(() => request({...ask, options: ['Yes', 'Yes']}, boundary));
  assert.throws(() => make({boundary: {...boundary, answerGraph: boundary.requestGraph}}));
});
test('canonical manifest rejects duplicate JSON fields, extra data fields, inexact and untyped values', () => {
  const raw = canonicalProposal(make());
  for (const bad of [raw.replace('"signer":', '"signer":"wrong","signer":'), ' ' + raw, raw.replace('"kind":"int","value":3', '"kind":"str","value":3')]) assert.throws(() => decodeProposal(bad));
  for (const mutate of [p => p.expect.push(p.expect[0]), p => p.datums.push(p.datums[0]), p => p.datums[0].o.extra = true, p => p.expect[0].o.value = 9007199254740992]) {const p = make(); mutate(p); assert.throws(() => canonicalProposal(p));}
});
test('bounded Unicode and multiline manifests round-trip without changing bytes, labels or typed slots', () => {
  const samples = ['Yes', 'quoted "choice"', 'back\\slash', 'café', '東京', '🙂', 'A\u2028B', 'e\u0301'];
  for (const label of samples) for (const note of ['', ...samples, 'line 1\nline 2\tindented']) {
    const p = make({ask: {...ask, options: [label]}, action: {...action, optionLabel: label, comment: note}});
    const bytes = canonicalProposal(p), decoded = decodeProposal(bytes);
    assert.equal(canonicalProposal(decoded), bytes);
    assert.deepEqual(decoded, p);
    assert.equal(decoded.datums.find(d => d.p === NS + 'optionLabel').o.value, label);
    assert.equal(decoded.datums.find(d => d.p === NS + 'comment')?.o.value ?? '', note);
  }
  assert.throws(() => make({action: {...action, comment: '\ud800'}}));
  assert.throws(() => make({action: {...action, comment: '🙂'.repeat(1025)}}));
});
test('choose, Later and comment fold from verified point receipts; comments do not decide', async () => {
  for (const kind of ['choose', 'later', 'comment']) {
    const p = make({action: {...action, action: kind, optionLabel: kind === 'choose' ? 'Yes' : null}}), e = await evidence(p);
    const admitted = await readAnswer(e.row, e.response, ask, boundary, who);
    assert.equal(disposition([admitted], ask, boundary).state, {choose: 'ANSWERED', later: 'LATER', comment: 'WAITING'}[kind]);
    assert.equal(disposition([admitted], ask, boundary).comments[0].text, action.comment);
    assert.equal(disposition([admitted], ask, boundary).comments[0].actor, who.actor);
    assert.equal(p.datums.some(d => d.p === NS + 'decided'), kind !== 'comment');
  }
  assert.throws(() => make({action: {...action, action: 'comment', optionLabel: null, comment: ' \n '}}));
  assert.throws(() => disposition(Array(101).fill({}), ask, boundary));
  assert.throws(() => disposition([{action: 'choose'}], ask, boundary));
});
for (const slot of [0, 1, 2, 3, 4]) test(`reader refuses a receipt manifest missing required precondition ${slot}`, async () => {
  const p = make(); p.expect.splice(slot, 1);
  const e = await evidence(p);
  await assert.rejects(readAnswer(e.row, e.response, ask, boundary, who));
});
test('ordinary graph, wrong revision, forged provenance, foreign receipt and extra facts never count', async () => {
  const positive = await evidence();
  await readAnswer(positive.row, positive.response, ask, boundary, who);
  const cases = [e => e.row.graph = boundary.requestGraph, e => e.row.receiptIri = 'urn:quipu:attest:' + 'c'.repeat(64), e => e.response.verified = false, e => e.response.found = false, e => e.response.tx = 0, e => e.response.receipt.challenge.actor = 'browser-asserted-human', e => e.response.receipt.content_hash = 'sha256:' + '0'.repeat(64)];
  for (const mutate of cases) {const e = copy(positive); mutate(e); await assert.rejects(readAnswer(e.row, e.response, ask, boundary, who));}
  await assert.rejects(readAnswer(positive.row, positive.response, {...ask, revision: 4}, boundary, who));
  for (const mutate of [p => p.expect[0].graph = boundary.answerGraph, p => p.datums.push({s: ask.seed, p: NS + 'unrelated', o: {kind: 'str', value: 'extra'}})]) {
    const p = make(); mutate(p);
    const e = await evidence(p); await assert.rejects(readAnswer(e.row, e.response, ask, boundary, who));
  }
  const malformed = make(); malformed.expect[2].o.kind = 'str';
  await assert.rejects(evidence(malformed));
});
test('returned challenge bytes, domain, derived WebAuthn challenge, scope and deadline are bound', async () => {
  const p = make(), positive = await issued(p);
  assert.equal((await admittedChallenge(positive, p, who, 1900000000)).challenge.nonce, 'b'.repeat(64));
  for (const changes of [{domain: 'quipu-decision-deck-v1'}, {audience: 'foreign-store'}, {expires_at: 1900000301}, {expires_at: 1900000000}, {origin: 'https://other.test'}]) await assert.rejects(admittedChallenge(await issued(p, changes), p, who, 1900000000));
  await assert.rejects(admittedChallenge({...positive, message: base64url(new Uint8Array([1, 2]))}, p, who, 1900000000));
  await assert.rejects(admittedChallenge({...positive, webauthn_challenge: 'a'.repeat(43)}, p, who, 1900000000));
  await assert.rejects(admittedChallenge(positive, make({action: {...action, optionLabel: 'No'}}), who, 1900000000));
});
test('receipt acceptance requires complete fact and provenance read-back', async () => {
  const p = make(), e = await evidence(p), proof = await receiptProof(e.response, p, who, 'b'.repeat(64));
  assert.equal(readbackProof(e.readback, proof), proof);
  for (const mutate of [r => r.complete = false, r => r.datums.pop(), r => r.attestedBy.pop(), r => r.attestedBy[0].receiptIri = 'urn:wrong', r => r.graph = boundary.requestGraph]) {const r = copy(e.readback); mutate(r); assert.throws(() => readbackProof(r, proof));}
});
test('lost commit response is reconciled once by nonce without retry or resign; read-back gates clearing', async () => {
  const p = make(), e = await evidence(p), store = memory(); let commits = 0, signs = 0, visible = false;
  const transport = {challenge: () => issued(p), commit: async () => {commits++; throw Error('lost response');}, receipt: async () => e.response, readback: async () => ({...e.readback, complete: visible})};
  const writer = new PendingWrite({identity: who, store, transport, sign: async () => {signs++; return {client_data_json: 'a', authenticator_data: 'b', signature: 'c'};}, now: () => 1900000000});
  assert.equal((await writer.submit(p, ask.expiresAt)).state, 'UNKNOWN');
  await assert.rejects(writer.acknowledge());
  await assert.rejects(writer.submit(p, ask.expiresAt));
  visible = true;
  assert.equal((await writer.reconcile()).state, 'ACCEPTED');
  assert.deepEqual([commits, signs], [1, 1]);
  await writer.acknowledge(); assert.equal(await store.get(), null);
});
test('absent, timed out and mismatched receipts retain stable custody and never permit commit retry', async () => {
  const p = make(), store = memory(); let commits = 0;
  const transport = {challenge: () => issued(p), commit: async () => {commits++;}, receipt: async () => ({found: false, verified: false, receipt: null, tx: null})};
  const writer = new PendingWrite({identity: who, store, transport, sign: async () => ({client_data_json: 'a', authenticator_data: 'b', signature: 'c'}), now: () => 1900000000});
  await writer.submit(p, ask.expiresAt);
  const before = await store.get();
  for (let i = 0; i < 3; i++) assert.equal((await writer.reconcile()).state, 'UNKNOWN');
  assert.deepEqual((await store.get()).proposal, before.proposal); assert.equal(commits, 1);
  const e = await evidence(make({action: {...action, optionLabel: 'No'}})); transport.receipt = async () => e.response;
  assert.equal((await writer.reconcile()).state, 'UNKNOWN');
});
test('store custody precedes signing and commit, cancellation and two-tab CAS do not submit', async () => {
  const p = make(), store = memory(); let commits = 0, signs = 0;
  const transport = {challenge: () => issued(p), commit: async () => {commits++;}};
  const writer = new PendingWrite({identity: who, store, transport, sign: async () => {signs++; assert.ok(await store.get()); throw Error('cancel');}, now: () => 1900000000});
  assert.equal((await writer.submit(p, ask.expiresAt)).state, 'PENDING'); assert.deepEqual([signs, commits], [1, 0]);
  const peer = new PendingWrite({identity: who, store, transport, sign: async () => {signs++;}, now: () => 1900000000});
  await assert.rejects(peer.submit(p, ask.expiresAt)); assert.deepEqual([signs, commits], [1, 0]);
});
test('real WebAuthn caller uses only enrolled credential and exact server-derived challenge', async () => {
  const p = make(), admitted = await admittedChallenge(await issued(p), p, who, 1900000000); let calls = 0;
  const environment = {secure: true, origin: who.origin, credentials: {get: async options => {
    calls++; assert.equal(base64url(options.publicKey.challenge), admitted.webauthnChallenge); assert.equal(options.publicKey.userVerification, 'required');
    assert.equal(base64url(options.publicKey.allowCredentials[0].id), who.signer);
    return {type: 'public-key', rawId: unbase64url(who.signer).buffer, response: {authenticatorData: new Uint8Array([1]).buffer, clientDataJSON: new Uint8Array([2]).buffer, signature: new Uint8Array([3]).buffer}};
  }}};
  assert.deepEqual(await webauthnSigner(who, environment)(admitted), {authenticator_data: 'AQ', client_data_json: 'Ag', signature: 'Aw'});
  await assert.rejects(webauthnSigner(who, {...environment, origin: 'https://wrong.test'})(admitted)); assert.equal(calls, 1);
});

test('a server deadline beyond the request refuses before signing or retaining a submission', async () => {
 const p = make(), store = memory(); let signs = 0;
 const writer = new PendingWrite({identity: who, store, transport: {challenge: () => issued(p)}, sign: async () => {signs++;}, now: () => 1900000000});
 await assert.rejects(writer.submit(p, 1900000100));
 assert.equal(signs, 0); assert.equal(await store.get(), null);
 const e = await evidence(); await assert.rejects(readAnswer(e.row, e.response, {...ask, expiresAt: 1900000100}, boundary, who));
});

const assertion = async () => ({client_data_json: 'a', authenticator_data: 'b', signature: 'c'});
const nonce = 'b'.repeat(64);
const expired = {status: 410, code: 'challenge_expired', nonce};
const limited = {status: 429, retryAfter: 17};
const date = seconds => new Headers({Date: new Date(seconds * 1000).toUTCString()});
const empty = () => ({complete: true, rows: [], freshItem, requestRow: {
  graph: boundary.requestGraph, requestId: ask.id, currentRevision: ask.revision,
  revisionIri: revisionIri(ask), manifest: requestPublication(ask, boundary).datums[1].o.value, complete: true
}});
function attempt(reply, read = empty) {
  const store = memory(), calls = [], p = make();
  const transport = {challenge: () => issued(p), commit: async input => {calls.push(input.nonce); throw reply;},
    receipt: async () => ({found: false, verified: false, receipt: null, tx: null})};
  const writer = new PendingWrite({identity: who, store, transport, sign: async () => {
    calls.push('sign'); return assertion();
  }, now: () => 1900000000}).forRequest(ask, {boundary, read});
  return {store, calls, transport, writer, submit: () => writer.submit(p, ask.expiresAt)};
}
for (const reply of [limited, expired]) test('recover forwarded commit after ' + reply.status, async () => {
  const e = await evidence();
  const a = attempt(reply, () => ({...empty(), rows: [{row: e.row, receipt: e.response}]}));
  a.transport.readback = () => e.readback;
  if (reply === limited) {
    const pending = await a.submit();
    assert.equal(pending.state, 'UNKNOWN');
    assert.equal(pending.delay, 17);
    await assert.rejects(a.submit());
  }
  a.transport.receipt = () => e.response;
  assert.equal((await (reply === limited ? a.writer.reconcile() : a.submit())).state, 'ACCEPTED');
  assert.deepEqual(a.calls, ['sign', nonce]);
});
test('revision read can recover the exact receipt but cannot release over another answer', async () => {
  const e = await evidence();
  const read = () => ({...empty(), rows: [{row: e.row, receipt: e.response}]});
  const a = attempt(expired, read);
  a.transport.readback = () => e.readback;
  assert.equal((await a.submit()).state, 'ACCEPTED');
  const other = 'c'.repeat(64);
  const b = attempt({...expired, nonce: other}, read);
  b.transport.challenge = p => issued(p, {nonce: other});
  assert.equal((await b.submit()).state, 'UNKNOWN');
  await assert.rejects(b.submit());
});
test('only a complete empty read after nonce expiry releases custody', async () => {
  const a = attempt(expired);
  assert.equal((await a.submit()).state, 'REFUSED');
  assert.equal(await a.store.get(), null);
  for (const read of [() => {throw Error('missing graph');}, () => ({...empty(), complete: false}),
    () => ({...empty(), requestRow: null}), () => ({...empty(), rows: [{}]})]) {
    const b = attempt(expired, read);
    assert.equal((await b.submit()).state, 'UNKNOWN');
    await assert.rejects(b.submit());
  }
  for (const reply of [{...expired, nonce: undefined}, {...expired, nonce: 'c'.repeat(64)}, limited]) {
    assert.equal((await attempt(reply).submit()).state, 'UNKNOWN');
  }
});
for (const skew of [-600, 600]) test('expiry uses server time despite clock skew ' + skew, async () => {
  const a = attempt({...limited, headers: date(1900000000)});
  await a.submit();
  a.writer.now = () => 1900000300 + skew;
  a.transport.receipt = () => ({found: false, headers: date(1900000300)});
  assert.equal((await a.writer.reconcile()).state, 'UNKNOWN');
  a.transport.receipt = () => ({found: false, headers: date(1900000310)});
  assert.equal((await a.writer.reconcile()).state, 'REFUSED');
  assert.equal(await a.store.get(), null);
});
test('ended grant is distinct and does not establish challenge expiry', async () => {
  const a = attempt({status: 403, error: 'grant expired', nonce});
  assert.equal((await a.submit()).state, 'UNKNOWN');
  a.transport.receipt = () => ({found: false, headers: date(1900000310)});
  assert.equal((await a.writer.reconcile()).state, 'GRANT_ENDED');
});
test('challenge limits return only the bounded delay without signing', async () => {
  for (const failure of [Error('Too many challenges, try again in 17 seconds'), new Response(null, {status: 429, headers: {'Retry-After': '17'}})]) {
    const store = memory(), transport = {challenge: async () => {throw failure;}};
    const writer = new PendingWrite({identity: who, store, transport, sign: assert.fail});
    assert.deepEqual(await writer.submit(make(), ask.expiresAt), {state: 'LIMITED', seconds: 17});
    assert.equal(await store.get(), null);
  }
});

// Quipu's refusal when a grant has no free place: the sentence its reference
// documents, and the same sentence as its HTTP error field carries it.
const fullSentence = seconds => `too many open challenges for this grant; retry in ${seconds} seconds`;
const fullWire = seconds => 'policy denied: attested write: ' + fullSentence(seconds);
// One submission against a challenge reply that is thrown or returned.
async function challenged(reply, thrown = true) {
  const store = memory(), calls = [];
  const transport = {challenge: async () => {calls.push('challenge'); if (thrown) throw reply; return reply;},
    commit: async () => {calls.push('commit');}};
  const writer = new PendingWrite({identity: who, store, transport, sign: async () => {calls.push('sign');}, now: () => 1900000000});
  const result = await writer.submit(make(), ask.expiresAt).catch(() => 'UNKNOWN');
  // No refusal at challenge time may sign, commit or leave an intent behind.
  assert.deepEqual(calls, ['challenge']);
  assert.equal(await store.get(), null);
  return result;
}
for (const seconds of [1, 17, 300]) test(`a full grant shows its wait of ${seconds} seconds without signing`, async () => {
  for (const text of [fullSentence(seconds), fullWire(seconds)]) {
    for (const reply of [{status: 403, error: text}, Object.assign(Error(text), {status: 403})]) for (const thrown of [true, false]) {
      assert.deepEqual(await challenged(reply, thrown), {state: 'LIMITED', seconds});
    }
  }
});
test('after the wait of a full grant the same proposal is asked again and signed once', async () => {
  const p = make(), e = await evidence(p), store = memory(), asked = [], calls = [];
  const transport = {
    challenge: async value => {
      asked.push(canonicalProposal(value));
      if (asked.length < 3) throw {status: 403, error: fullWire(300 - asked.length)};
      return issued(p);
    },
    commit: async () => {calls.push('commit');}, receipt: async () => e.response, readback: async () => e.readback
  };
  const writer = new PendingWrite({identity: who, store, transport, sign: async () => {calls.push('sign'); return assertion();}, now: () => 1900000000});
  for (const seconds of [299, 298]) {
    assert.deepEqual(await writer.submit(p, ask.expiresAt), {state: 'LIMITED', seconds});
    assert.deepEqual(calls, []); assert.equal(await store.get(), null);
  }
  assert.equal((await writer.submit(p, ask.expiresAt)).state, 'ACCEPTED');
  assert.deepEqual(asked, Array(3).fill(canonicalProposal(p)));
  assert.deepEqual(calls, ['sign', 'commit']);
});
// Control: these were UNKNOWN before the refusal was recognized and stay so.
const notFull = {
  ...Object.fromEntries([undefined, null, 200, 400, 401, 404, 409, 422, 500, 503, '403', [403]].map(status =>
    ['status ' + JSON.stringify(status), {status, error: fullWire(17)}])),
  ...Object.fromEntries(['', '-1', '+17', '0', '00', '017', '301', '999', '1000', '999999', '9'.repeat(400), '1.5', '17.0', '1e2', '0x1', ' 17', '17 ', '1 7', '1,7', '١٧', 'NaN', 'Infinity', '{wait}'].map(value =>
    ['number ' + JSON.stringify(value.slice(0, 12)), {status: 403, error: fullWire(value)}])),
  ...Object.fromEntries([
    fullWire(17) + '.', fullWire(17) + '\n', ' ' + fullWire(17), fullWire(17) + ' ' + fullWire(17), fullWire(17) + '; grant revoked',
    'proxy: ' + fullWire(17), 'attested write: ' + fullSentence(17), 'policy denied: ' + fullSentence(17), 'cannot verify: attested write: ' + fullSentence(17),
    fullWire(17).toUpperCase(), fullWire(17).replace('too many', 'many'), fullWire(17).replace('grant', 'signer'), fullWire(17).replace('open ', ''),
    fullWire(17).replace('seconds', 'minutes'), fullWire(17).replace('seconds', 'second'), fullWire(17).replace('; ', ', '), fullWire(17).replace(' seconds', ''),
    'policy denied: attested write: too many open challenges for this grant', 'policy denied: attested write: this grant was already signed', 'policy denied: scoped writer denied', ''
  ].map(error => ['text ' + JSON.stringify(error), {status: 403, error}])),
  'array text': {status: 403, error: [fullWire(17)]},
  'object text': {status: 403, error: {message: fullWire(17)}},
  'text object with its own toString': {status: 403, error: {length: 1, toString: () => fullWire(17)}},
  'array in place of text beside a valid message': {status: 403, error: [fullWire(17)], message: fullWire(17)},
  'number in place of text': {status: 403, error: 17},
  'no text': {status: 403},
  'text in another field': {status: 403, reason: fullWire(17)},
  'array reply': [403, fullWire(17)],
  'text alone': fullWire(17)
};
for (const [name, reply] of Object.entries(notFull)) test('control: not a full grant, stays UNKNOWN: ' + name, async () => {
  for (const thrown of [true, false]) assert.equal(await challenged(reply, thrown), 'UNKNOWN');
});
test('control: the earlier limits and the ended grant keep their answers', async () => {
  const limited = seconds => ({state: 'LIMITED', seconds});
  for (const [reply, expected] of [
    [{status: 429, error: fullWire(17)}, limited(undefined)],
    [{status: 429, retryAfter: 40, error: fullWire(17)}, limited(40)],
    [{status: 403, error: 'Too many challenges, try again in 17 seconds'}, limited(17)],
    [Error('try again in 999999 seconds.'), limited(999999)],
    [{status: 403, error: 'grant expired'}, {state: 'GRANT_ENDED'}],
    [{status: 403, code: 'grant_expired', error: fullWire(17)}, {state: 'GRANT_ENDED'}]
  ]) for (const thrown of [true, false]) assert.deepEqual(await challenged(reply, thrown), expected);
});
test('control: the same words after a commit never release or delay the retained nonce', async () => {
  const a = attempt({status: 403, error: fullWire(17), nonce});
  const pending = await a.submit();
  assert.deepEqual([pending.state, pending.delay, pending.nonce], ['UNKNOWN', undefined, nonce]);
  await assert.rejects(a.submit());
  assert.deepEqual(a.calls, ['sign', nonce]);
});

test('ambiguous or foreign refusals retain the original nonce through recovery', async () => {
  for (const reply of [{status: 504}, {status: 408}, {status: 403, error: 'grant expired', nonce: 'e'.repeat(64)}, Error('challenge expired')]) {
    const store = memory(), reads = [], p = make();
    const transport = {challenge: () => issued(p), commit: async () => {throw reply;},
      receipt: async ({nonce}) => {reads.push(nonce); return {found: false};}};
    const writer = new PendingWrite({identity: who, store, transport, sign: assertion, now: () => 1900000000});
    assert.equal((await writer.submit(p, ask.expiresAt)).state, 'UNKNOWN');
    writer.now = () => 1900000601;
    assert.equal((await writer.reconcile()).state, 'UNKNOWN');
    await assert.rejects(writer.submit(p, ask.expiresAt));
    assert.deepEqual(reads, ['b'.repeat(64), 'b'.repeat(64)]);
  }
});
