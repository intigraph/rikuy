import test from 'node:test';
import assert from 'node:assert/strict';
import {NS, sha256, utf8} from '../web/deck/value.mjs';
import {readerTransport} from '../web/deck/reader.mjs';
import {isSignedStatus, signedAnswersReader, signedWords} from '../web/today/signed-answers.mjs';
import {statusDecision, latest} from '../web/today/outcome/model.mjs';
import {ask, boundary, who} from './deck-fixture.mjs';
import {answerService, answersGraph, decide, definition} from './signed-answers-fixture.mjs';

const seed = ask.seed, other = boundary.itemPrefix + '2', newer = {...ask, revision: 4, itemRevision: 8};
const one = async (decisions, {revision = 7, ...options} = {}) => (await answerService({[seed]: {revision, decisions}}, options).read([seed])).get(seed);
const row = (d, changes) => ({...d, row: {...d.row, ...changes}});

test('one signed choice at the current revision is the answer; everything else is separate', async () => {
  const yes = await decide(), later = await decide(ask, {operation: 'c', action: 'later', at: 1900000000});
  const answered = await one([yes]);
  assert.deepEqual([answered.state, answered.answer.option, answered.answer.signedRevision, answered.answer.requestRevision], ['answered', 'Yes', 7, 3]);
  assert.ok(isSignedStatus(answered) && !isSignedStatus({...answered}));
  assert.throws(() => signedWords({...answered}), undefined, 'a copy proves nothing');
  assert.equal(signedWords(answered).headline, 'Answered: Yes');
  assert.equal(signedWords(await one([])), null);
  const saved = await one([later]);
  assert.deepEqual([saved.state, signedWords(saved).state], ['unanswered', 'LATER']);
  // An earlier Later gives way to the answer. A later one conflicts with it.
  const both = await one([later, yes]);
  assert.deepEqual([both.state, both.history.map(d => d.action)], ['answered', ['later']]);
  assert.equal((await one([yes, await decide(ask, {operation: 'c', action: 'later', at: 1900000001})])).state, 'unknown');
});

test('a choice for an earlier Ask revision is history, also after closure', async () => {
  const old = await one([await decide()], {revision: 8}), words = signedWords(old);
  assert.deepEqual([old.state, old.answer, old.history.length, words.state], ['unanswered', undefined, 1, 'HISTORY']);
  assert.match(words.detail, /for version 7\. The question is now at version 8, so this answer is history/);
  const again = await one([await decide(), await decide(newer, {operation: 'c', optionLabel: 'No'})], {revision: 8});
  assert.deepEqual([again.answer.option, again.history[0].option, again.history[0].signedRevision], ['No', 'Yes', 7]);
  assert.equal((await one([await decide()], {revision: 6})).state, 'unknown', 'signed above the current revision');
});

test('any failed check makes that Ask unknown, and no other', async () => {
  const d = await decide(), expect = JSON.parse(d.row.expect), manifest = JSON.parse(d.row.manifest);
  const conditions = f => row(d, {expect: JSON.stringify(f(structuredClone(expect)))});
  const at = p => expect.findIndex(e => e.p === p);
  const curated = changes => row(d, {manifest: JSON.stringify({...manifest, ...changes})});
  const cases = {
    unattested: [row(d, {attestation: undefined})], 'bad decision IRI': [row(d, {decision: 'urn:x'})],
    signer: [row(d, {signer: 'b3RoZXI'})], actor: [row(d, {actor: 'other'})], 'ordinary graph': [row(d, {attest_graph: boundary.requestGraph})],
    'no Ask revision': [conditions(e => e.filter((_, i) => i !== at(boundary.revisionPredicate)))],
    'two Ask revisions': [conditions(e => [...e, e[at(boundary.revisionPredicate)]])],
    'another Ask signed': [conditions(e => {e[at(boundary.revisionPredicate)].s = other; return e;})],
    'not open when signed': [conditions(e => {e[at(boundary.statusPredicate)].o.value = 'urn:closed'; return e;})],
    'request revision': [row(d, {request_revision: 7})], 'missing manifest': [row(d, {manifest: undefined})],
    'manifest Ask revision': [curated({itemRevision: 8})], 'manifest seed': [curated({seed: other})], 'manifest id': [curated({id: 'urn:other'})], 'manifest revision': [curated({revision: 9})],
    'action not offered': [row(await decide(ask, {action: 'later'}), {manifest: JSON.stringify({...manifest, actions: ['choose']})})],
    'undeclared option': [row(d, {option: 'Maybe'})], 'undeclared action': [row(d, {action: 'comment'})],
    'two choices': [d, await decide(ask, {operation: 'c', optionLabel: 'No'})], 'same choice twice': [d, await decide(ask, {operation: 'c'})],
    'two attestations': [d, row(d, {attestation: 'urn:quipu:attest:' + 'd'.repeat(64)})], malformed: [row(d, {expect: '{'})]
  };
  // At revision 8 the same decision is history. It has no receipt read behind it.
  await Promise.all(Object.entries(cases).flatMap(([name, decisions]) => (name.endsWith('twice') || name === 'two choices' ? [7] : [7, 8]).map(async revision => {
    const found = await answerService({[seed]: {revision, decisions}, [other]: {revision: 2}}).read([seed, other]);
    assert.deepEqual([found.get(seed).state, found.get(other).state], ['unknown', 'unanswered'], name + ' at ' + revision);
    assert.throws(() => signedWords(found.get(seed)), undefined, name);
  })));
  // Rows for one Ask that contradict each other.
  for (const extra of [{ask: seed, ask_revision: 8}, {...d.row, decision: d.row.decision.replace(/a+$/, 'e'.repeat(64)), attestation: 'urn:quipu:attest:' + 'e'.repeat(64), ask_revision: 9}])
    assert.equal((await one([await decide(ask, {action: 'later'})], {change: (v, path) => path === '/ask' ? {...v, rows: [...v.rows, extra], count: v.count + 1} : v, revision: 8})).state, 'unknown');
  // An Ask that the reply does not cover is unknown, never unanswered.
  assert.equal((await answerService({[seed]: {revision: 7}}).read([seed, other])).get(other).state, 'unknown');
});

test('the query leaves out comments, so a comment row makes its own Ask unknown', async () => {
  const yes = await decide(), comment = await decide(ask, {operation: 'c', action: 'comment', optionLabel: null, comment: 'A note'});
  assert.equal(comment.row.action, 'comment');
  for (const decisions of [[yes, comment], [comment]]) {
    const found = await answerService({[seed]: {revision: 7, decisions}, [other]: {revision: 2}}).read([seed, other]);
    assert.deepEqual([found.get(seed).state, found.get(other).state], ['unknown', 'unanswered']);
  }
  assert.equal((await one([yes])).state, 'answered');
});

test('a current choice or Later needs its own verified receipt', async () => {
  const later = await decide(ask, {operation: 'c', action: 'later'}), yes = await decide(), card = {item: seed, title: 'Synthetic', revision: 7};
  const failures = {unverified: v => ({...v, verified: false}), 'not found': v => ({...v, found: false}), missing: () => undefined, unreadable: () => {throw Error('HTTP 503');},
    actor: v => {v.receipt.challenge.actor = 'other'; return v;}, time: v => {v.receipt.recorded_at++; return v;}};
  for (const [kind, d, swapped] of [['choose', yes, later], ['later', later, yes]]) {
    const read = change => one([d], {change: (value, path) => path === '/attest/receipt' ? change(value) : value});
    assert.match(signedWords(await read(v => v)).headline, kind === 'later' ? /^Saved for later$/ : /^Answered: Yes$/);
    for (const [name, change] of Object.entries({...failures, 'another decision': () => structuredClone(swapped.response)})) {
      const found = await read(change);
      assert.deepEqual(found, {ask: seed, state: 'unknown'}, `${kind}: ${name}`);
      assert.throws(() => signedWords(found), undefined, `${kind}: ${name}`);
      assert.equal(statusDecision(card, found, 1900000002000), null, `${kind}: ${name} is never "Verified signed"`);
    }
  }
  // The row says Later, but its verified receipt signed a choice, a comment, or a Later that names an option.
  const receiptOf = async changes => structuredClone((await decide(ask, {operation: 'c', ...changes})).response), named = await receiptOf({action: 'later'});
  named.receipt.challenge.proposal.datums.push({s: later.row.decision, p: NS + 'optionLabel', o: {kind: 'str', value: 'Yes'}});
  named.receipt.content_hash = 'sha256:' + await sha256(utf8(JSON.stringify(named.receipt.challenge)));
  for (const response of [await receiptOf({}), await receiptOf({action: 'comment', optionLabel: null}), named]) assert.equal((await one([{row: later.row, response}])).state, 'unknown');
});

test('an incomplete reply or an unproven graph makes every Ask unknown', async () => {
  const fail = (path, change) => assert.rejects(one([], {change: (value, at) => at === path ? change(value) : value}), undefined, String(change));
  for (const change of [v => ({...v, query: 'other'}), v => ({...v, sparql: v.sparql + ' '}), v => ({...v, truncated: true}), v => ({...v, truncated: undefined}), v => ({...v, count: 1}),
    v => ({...v, rows: Array(501).fill(v.rows[0]), count: 501}), v => ({...v, error: 'x'}), () => undefined, v => ({...v, rows: [...v.rows, {ask: other, ask_revision: 1}], count: 3}), () => {throw Error('HTTP 503');}]) await fail('/ask', change);
  // A reply over the limit says which kind of failure it is. 500 rows still fit.
  const over = async (change, extra) => assert.rejects(one([], {change: (value, at) => at === '/ask' ? change(value) : value, ...extra}), error => error.code === 'reply-limit', String(change));
  const rows = (v, n) => ({...v, rows: [...Array(n - 1).fill(v.rows[0]), v.rows.at(-1)], count: n});
  await over(v => rows(v, 501)); await over(v => ({...v, truncated: true})); await over(v => ({...v, padding: 'x'.repeat(262144)}));
  await assert.rejects(readerTransport('https://quipu.example.test/', async () => new Response('x'.repeat(2000), {headers: {'content-type': 'application/json'}}))('https://quipu.example.test/ask', {body: {}, signal: new AbortController().signal, cap: 1000}), error => error.code === 'reply-limit');
  assert.equal((await one([], {change: (v, at) => at === '/ask' ? rows(v, 500) : v})).state, 'unknown', 'repeated rows refuse their Ask, not the reply');
  // Quipu answers "no rows" for a graph it does not know, so the graph is checked.
  for (const change of [() => ({count: 0, graphs: []}), v => {v.graphs[0].g = 43; return v;}, v => {v.graphs[0].creation.tx = 8; return v;}, v => {v.graphs[0].class = 'staged'; return v;}]) await fail('/graphs', change);
  await assert.rejects(one([], {deadlineMs: 20, change: () => new Promise(() => {})}), /deadline/);
});

test('the value for an unused slot comes from the supplied definition', async () => {
  const slot = (value, i = 9) => ({...definition, params: definition.params.map((p, at) => at === i ? {...p, default: value} : p)});
  const renamed = {...definition, params: definition.params.map(p => p.default ? {...p, default: 'https://example.test/none'} : p)}, d = await decide();
  assert.equal((await one([d], {definition: renamed})).state, 'answered');
  assert.equal((await one([d], {definition: slot('https://example.test/none')})).state, 'answered', 'each slot has its own');
  // Missing or malformed: no request is sent, and no Ask looks unanswered.
  for (const value of [undefined, null, '', 7, 'none', 'urn:has space', boundary.itemPrefix + '9']) {
    const {read, calls} = answerService({[seed]: {revision: 7}}, {definition: slot(value)});
    await assert.rejects(read([seed]), /Empty slot value UNKNOWN/, String(value));
    assert.deepEqual(calls, []);
  }
});

test('one call covers up to 49 Asks beside the control, and only a current choice or Later adds a receipt read', async () => {
  const asks = Object.fromEntries(Array.from({length: 49}, (_, i) => [boundary.itemPrefix + (i + 1), {revision: 7}]));
  asks[seed].decisions = [await decide()];
  asks[other].decisions = [await decide({...ask, seed: other}, {operation: 'c', action: 'later'})];
  asks[boundary.itemPrefix + '3'] = {revision: 8, decisions: [await decide({...ask, seed: boundary.itemPrefix + '3'}, {operation: 'd'})]};
  const {read, calls} = answerService(asks);
  assert.equal((await read(Object.keys(asks))).size, 49);
  await read([seed]);
  assert.deepEqual(calls.map(c => c.path), ['/graphs', '/ask', '/attest/receipt', '/attest/receipt', '/ask', '/attest/receipt'], 'the graph is checked once');
  assert.deepEqual(Object.keys(calls[4].body.params), ['project', 'requests', 'answers', 'ask1', 'ask2'], 'unused slots are left out');
  for (const bad of [[], [seed, seed], ['urn:other'], [boundary.itemPrefix], [...Object.keys(asks), boundary.itemPrefix + '50']]) await assert.rejects(read(bad));
});

test('a retired operator keeps its history readable, and a bad setup is refused', async () => {
  const retired = {...who, actor: 'retired'}, d = await decide();
  assert.equal((await one([d], {operators: [retired, who]})).state, 'answered');
  await assert.rejects(one([d], {operators: [retired]}), undefined, 'the control needs its own operator');
  const good = {endpoint: 'https://quipu.example.test/', request: async () => {}, definition, boundary, operators: [who], answersGraph};
  for (const bad of [{endpoint: 'http://quipu.example.test/'}, {definition: {...definition, name: 'other'}}, {definition: {...definition, params: definition.params.slice(1)}}, {operators: []}, {operators: [who, who]}, {answersGraph: {g: 42}}, {deadlineMs: 7000}])
    assert.throws(() => signedAnswersReader({...good, ...bad}));
});

test('the last decision takes the shared answer, but never history or a copy', async () => {
  const target = boundary.itemPrefix + 'linked', card = {item: seed, title: 'Synthetic', revision: 7, unblocks: target}, now = 1900000002000;
  const status = await one([await decide({...ask, settlement: {target, targetRevision: 12}})]), found = statusDecision(card, status, now);
  assert.equal(latest([found]), found);
  assert.deepEqual([found.choice, found.target, found.targetRevision], ['Yes', target, 12]);
  assert.equal(statusDecision({...card, unblocks: undefined}, status, now).target, undefined);
  assert.equal(statusDecision(card, {...status}, now), null);
  assert.equal(statusDecision({...card, revision: 8}, await one([await decide()], {revision: 8}), now), null);
});

test('request expiry is exclusive even for history without a receipt lookup', async () => {
  const r = {...ask, expiresAt: 1900000100};
  for (const action of ['choose', 'later']) {
    for (const delta of [-1, 0, 1]) {
      const decision = await decide(r, {action, at: r.expiresAt + delta});
      const result = await one([decision], {revision: 8});
      assert.equal(result.state, delta < 0 ? 'unanswered' : 'unknown');
    }
  }
});

test('verified receipt conditions must bind the query row to this exact question and request', async () => {
  for (const action of ['choose', 'later']) {
    const decision = await decide(ask, {action});
    for (const other of [{...ask, itemRevision: 8}, {...ask, revision: 4}, {...ask, id: ask.id + '-other'}]) {
      const {response} = await decide(other, {action});
      assert.equal((await one([{row: decision.row, response}])).state, 'unknown');
    }
  }
});
