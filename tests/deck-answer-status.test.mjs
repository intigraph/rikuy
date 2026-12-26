import test from 'node:test';
import assert from 'node:assert/strict';
import {answerStatus, answerWords, readStatus} from '../web/deck/answer-status.mjs';
import {requestPublication} from '../web/deck/model.mjs';
import {handoffUrl} from '../web/deck/handoff.mjs';
import {makeAskDecisionAdapter, NOT_ADMITTED} from '../web/today/ask-decision-adapter.mjs';
import {mountAskDecision} from '../web/today/ask-decisions.mjs';
import {handoffOnly, refusalText} from '../web/today/controlled-asks.mjs';
import {signedDecision, execution} from '../web/today/outcome/model.mjs';
import {signedWords} from '../web/today/signed-answers.mjs';
import {answerService, decide, requestRow} from './signed-answers-fixture.mjs';
import {ask, action, boundary, evidence, freshItem, make, who} from './deck-fixture.mjs';

const bound = {...ask, settlement: {target: boundary.itemPrefix + 'linked', targetRevision: 12}};
const freshTarget = {graph: boundary.itemGraph, seed: bound.settlement.target, revision: 12};
const signed = async (r = ask, changes = {}) => {
  const {row, response} = await evidence(make({ask: r, ...(r.settlement ? {freshTarget} : {}), action: {...action, ...changes}}));
  return {row, receipt: response};
};
const bundle = async ({r = ask, rows, item = {}} = {}) => ({complete: true, requestRow: requestRow(r), rows: rows ?? [await signed(r)], freshItem: {...freshItem, ...item}});
const status = async options => readStatus(await bundle(options), boundary, who);
const later = {action: 'later', optionLabel: null, comment: ''}, comment = {action: 'comment', optionLabel: null};

test('answered needs only the verified Decision for the Ask at its current revision', async () => {
  for (const r of [ask, bound]) {
    const view = await status({r});
    assert.deepEqual([view.state, view.answer.optionLabel, view.ask.seed], ['ANSWERED', 'Yes', ask.seed]);
  }
  // The lifecycle status is separate: neither open nor closed changes the answer.
  assert.equal((await status({item: {status: 'urn:closed'}})).state, 'ANSWERED');
  assert.equal((await status({rows: [await signed(ask, later)]})).state, 'LATER');
  assert.equal((await status({rows: []})).state, 'WAITING');
  assert.equal((await status({rows: [await signed(ask, comment)]})).state, 'WAITING');
});

test('a decision for an earlier revision is history, never the current answer', async () => {
  for (const [changes, item] of [[{}, {}], [later, {}], [{}, {status: 'urn:closed'}]]) {
    const view = await status({rows: [await signed(ask, changes)], item: {revision: ask.itemRevision + 1, ...item}});
    assert.equal(view.state, 'HISTORY');
    assert.match(answerWords(view).detail, /for version 7\. The question is now at version 8, so this answer is history/);
  }
});

test('partial, stale, foreign, forged and conflicting evidence is UNKNOWN', async () => {
  const good = await bundle(), [entry] = good.rows, second = await signed(ask, {operationId: 'c'.repeat(64), optionLabel: 'No'});
  const receipt = changes => [{row: entry.row, receipt: {...entry.receipt, ...changes}}];
  const cases = {
    partial: {...good, complete: false}, 'no rows': {...good, rows: undefined}, 'no item': {...good, freshItem: undefined},
    'stale item': {...good, freshItem: {...freshItem, revision: ask.itemRevision - 1}},
    'other item': {...good, freshItem: {...freshItem, seed: boundary.itemPrefix + 'other'}},
    'other graph': {...good, freshItem: {...freshItem, graph: 'https://example.test/other'}},
    unverified: {...good, rows: receipt({verified: false})}, missing: {...good, rows: receipt({found: false})},
    'foreign receipt': {...good, rows: receipt({receipt_iri: 'urn:quipu:attest:' + 'd'.repeat(64)})},
    'ordinary graph': {...good, rows: [{...entry, row: {...entry.row, graph: 'https://example.test/other'}}]},
    'another request': {...good, requestRow: requestRow({...ask, id: 'https://example.test/request/2'})},
    'another Ask': {...good, requestRow: requestRow({...ask, seed: boundary.itemPrefix + '2'})},
    'undeclared option': {...good, requestRow: requestRow({...ask, options: ['No', 'Maybe']})},
    conflicting: {...good, rows: [entry, second]}, duplicate: {...good, rows: [entry, entry]},
    'changed, unanswered': {...good, rows: [], freshItem: {...freshItem, revision: ask.itemRevision + 1}}
  };
  for (const [name, value] of Object.entries(cases)) await assert.rejects(() => readStatus(value, boundary, who), undefined, name);
  await assert.rejects(() => readStatus(good, boundary, {...who, signer: 'b3RoZXI'}), undefined, 'wrong signer');
  // A copied answer object has no admission, whatever it says about itself.
  const view = await readStatus(good, boundary, who);
  assert.throws(() => answerStatus([{...view.answer}], ask, boundary, freshItem));
});

test('the request revision never stands in for the Ask revision', async () => {
  // Request revision 3, Ask revision 7: an item at 3 is stale, not current.
  await assert.rejects(() => status({item: {revision: ask.revision}}), /older than the request/);
  const moved = await status({r: {...ask, revision: 7, itemRevision: 3}, rows: [], item: {revision: 3}});
  assert.equal(moved.state, 'WAITING');
  const view = await status();
  view.answer.proposal.expect.find(e => e.p === boundary.revisionPredicate).o.value = 8;
  assert.throws(() => answerStatus(view.answers, ask, boundary, {...freshItem, revision: 8}));
});

test('the words never claim closure or finished work', async () => {
  const words = answerWords(await status());
  assert.equal(words.headline, 'Answered: Yes');
  assert.match(words.detail, /for version 7\.$/);
  assert.doesNotMatch(Object.values(words).join(' '), /urn:quipu|sha256|dGVzdA/, 'no raw attestation material');
  assert.match(words.limit, /does not show that the task is closed or that the work is done/);
  assert.throws(() => answerWords({state: 'WAITING', answer: null}));
});

const card = {kind: 'ask', item: ask.seed, revision: ask.itemRevision, unblocks: bound.settlement.target}, open = {...card, status: 'open'};
const renewed = {...ask, revision: 4, itemRevision: 8};
const waits = error => error.code === 'preparing' && /^Being prepared · version \d+ of this question has no signing request yet$/.test(error.reason);
const unknown = error => error.code === 'answer-unknown' && error.reason === NOT_ADMITTED.answer;
// r: the curated request, or null for none. decisions: what the answer read returns.
const today = ({r = ask, revision = 7, decisions = [], answers = true, change, readAnswers} = {}) => makeAskDecisionAdapter({identity: who, boundary,
  environment: {secure: true, origin: 'https://today.example.test'}, openStore: () => {throw Error('must not open');},
  readAnswers: readAnswers ?? (answers ? answerService({[ask.seed]: {revision, decisions}}, {change}).read : undefined),
  readRequest: async () => r ? {requestRow: requestRow(r)} : {complete: true, requestRow: null, rows: []}});
const state = result => [result.signed && signedWords(result.signed).state, !!result.handoff, result.preparing];

test('a Brief card shows a verified answer, links only when unanswered, and refuses an unknown', async () => {
  const link = {handoff: {url: handoffUrl(who.origin, ask)}}, yes = await decide();
  assert.deepEqual(state(await today({decisions: [yes]})(open)), ['ANSWERED', false, false]);
  assert.deepEqual(await today()(card), link);
  assert.deepEqual(await today({answers: false})(card), link);
  // No linked work is needed, and later changes to it do not change the answer.
  for (const unblocks of [undefined, boundary.itemPrefix + 'other']) assert.deepEqual(state(await today({r: bound, decisions: [await decide(bound)]})({...card, unblocks})), ['ANSWERED', false, false]);
  // Later uses up its request. A newer request can be answered.
  const later = await decide(ask, {action: 'later'});
  assert.deepEqual(state(await today({decisions: [later]})(open)), ['LATER', false, false]);
  assert.deepEqual(state(await today({decisions: [later], r: {...ask, revision: 4}})(open)), ['LATER', true, false]);
  // A Later without a verified receipt is UNKNOWN, never saved and never a used request.
  for (const change of [v => ({...v, verified: false}), () => undefined, () => {throw Error('timeout');}])
    await assert.rejects(today({decisions: [later], change: (v, path) => path === '/attest/receipt' ? change(v) : v})(open), unknown);
  // An answer for the version before stays visible beside the new request.
  assert.deepEqual(state(await today({decisions: [yes], revision: 8, r: renewed})({...open, revision: 8})), ['HISTORY', true, false]);
  for (const options of [{change: () => {throw Error('timeout');}}, {revision: 8}, {decisions: [{...yes, row: {...yes.row, signer: 'b3RoZXI'}}]},
    {readAnswers: async () => new Map()}, {readAnswers: async () => new Map([[ask.seed, {ask: ask.seed, state: 'unanswered', revision: 7, history: []}]])}]) await assert.rejects(today(options)(card), unknown);
});

test('a reply over the read limit says so on each card, and gives no link', async () => {
  const limited = {change: v => ({...v, truncated: true})}, said = /Answer UNKNOWN · .*over the limit of 500 rows or 256 KB$/;
  await assert.rejects(today(limited)(card), error => error.code === 'answer-limit' && said.test(error.reason));
  await assert.rejects(today({...limited, r: null})(open), error => error.code === 'preparing' && /^Being prepared/.test(error.reason) && said.test(error.reason));
  await assert.rejects(handoffOnly(today(limited))(card), error => /^Held · answer UNKNOWN: .*500 rows or 256 KB$/.test(refusalText(error)));
});

test('cards drawn together share one answer read', async () => {
  const requests = ['1', '2', '3'].map(n => ({...ask, id: 'https://example.test/request/' + n, seed: boundary.itemPrefix + n}));
  const {read, calls} = answerService(Object.fromEntries(requests.map(r => [r.seed, {revision: 7}])));
  const adapter = makeAskDecisionAdapter({identity: who, boundary, readAnswers: read, environment: {secure: true, origin: 'https://today.example.test'},
    readRequest: async row => ({requestRow: requestRow(requests.find(r => r.seed === row.item))})});
  const draw = () => Promise.all(requests.map(r => adapter({...card, item: r.seed}))), reads = () => calls.filter(c => c.path === '/ask').length;
  assert.ok((await draw()).every(result => result.handoff));
  assert.equal(reads(), 1);
  await draw();
  assert.equal(reads(), 2, 'a later draw reads again, once');
});

test('an open Ask without a current request is being prepared, apart from any answer', async t => {
  const batch = rows => ({requests: async () => ({graph: boundary.requestGraph, rows})}), yes = await decide();
  await assert.rejects(today({r: null})(open), waits, 'missing, point read');
  await assert.rejects(today({r: null})(open, batch([])), waits, 'missing, batch');
  await assert.rejects(today({revision: 8})({...open, revision: 8}), waits, 'request for an earlier version');
  // An answer read that fails is still said to be UNKNOWN.
  await assert.rejects(today({r: null, readAnswers: async () => new Map()})(open), error => error.code === 'preparing' && error.reason.endsWith(NOT_ADMITTED.answer));
  // The earlier answer stays visible beside it. A current answer waits for nothing.
  assert.deepEqual(state(await today({r: null, revision: 8, decisions: [yes]})({...open, revision: 8})), ['HISTORY', false, true]);
  assert.deepEqual(state(await today({r: null, decisions: [yes]})(open)), ['ANSWERED', false, false]);
  assert.match(await handoffOnly(today({r: null}))(open).catch(refusalText), /^Being prepared/);
  // Unreadable, ambiguous or newer evidence and an Ask that is not open are not "being prepared".
  const value = {requestId: 'urn:aegis:deck:ask:1', manifest: 'not JSON'};
  for (const attempt of [() => today({r: null})(open, {requests: async () => {throw Error('timeout');}}), () => today({r: null})(open, batch([value])), () => today({r: null})({...open, status: 'closed'}, batch([])),
    () => today({revision: 6})({...open, revision: 6}), () => today({r: bound})({...open, unblocks: boundary.itemPrefix + 'other'})])
    await assert.rejects(attempt, error => error.code !== 'preparing');
  t.mock.timers.enable({apis: ['Date'], now: ask.expiresAt * 1000});
  await assert.rejects(today({answers: false})(open), waits, 'expired request');
});

test('an expired request takes no new answer but keeps the one it has', async t => {
  const yes = await decide(), answers = await answerService({[ask.seed]: {revision: 7, decisions: [yes]}}).read([ask.seed]), none = await answerService({[ask.seed]: {revision: 7}}).read([ask.seed]);
  t.mock.timers.enable({apis: ['Date'], now: ask.expiresAt * 1000});
  const draw = found => {const result = today({readAnswers: async () => found})(card); setImmediate(() => t.mock.timers.tick(20)); return result;};
  assert.deepEqual(state(await draw(answers)), ['ANSWERED', false, false]);
  await assert.rejects(draw(none), error => error.code === 'expired');
});

test('a private card reports a signed answer without its text', async () => {
  const yes = await decide();
  for (const [options, revision, text] of [[{}, 7, /^Decision recorded/], [{revision: 8}, 8, /earlier version.*being prepared/]])
    await assert.rejects(handoffOnly(today({decisions: [yes], ...options}))({...open, revision}), error => text.test(refusalText(error)) && !refusalText(error).includes('Yes'));
  assert.deepEqual(Object.keys(await handoffOnly(today({decisions: [yes], revision: 8, r: renewed}))({...open, revision: 8})), ['handoff']);
  await assert.rejects(handoffOnly(today({change: () => {throw Error('Yes');}}))(card), error => refusalText(error) === 'Held · an earlier answer could not be ruled out');
});

test('a card on the signing origin refuses an answer read at another revision', async () => {
  const b = {...boundary, itemPrefix: 'https://seeds.local/item/', itemGraph: 'https://seeds.local/project/aegis'}, r = {...ask, seed: 'https://seeds.local/item/example'};
  const item = {...freshItem, graph: b.itemGraph, seed: r.seed}, {row, response} = await evidence(make({boundary: b, ask: r, freshItem: item}));
  const mounted = (cardRevision, revision) => mountAskDecision({}, {kind: 'ask', item: r.seed, revision: cardRevision}, async () => ({enabled: true, boundary: b, identity: who,
    read: async () => ({complete: true, rows: [{row, receipt: response}], freshItem: {...item, revision},
      requestRow: {...requestRow(ask), manifest: requestPublication(r, b).datums[1].o.value}})}));
  // The read is newer than the card, or older. Neither is the answer to this card.
  for (const [shown, read] of [[7, 8], [8, 7]])
    await assert.rejects(mounted(shown, read), error => error.code === 'answer-unknown' && error.reason === `Answer UNKNOWN · this card shows version ${shown}, but the answer read found version ${read}`);
  // At one revision the check passes, and only the missing page stops the card.
  for (const revision of [7, 8]) await assert.rejects(mounted(revision, revision), TypeError);
});

test('a changed second target keeps the answer and drops the link to work', async () => {
  const {answers} = await status({r: bound}), at = 1900000002000, row = {item: ask.seed, title: 'Synthetic', revision: 7, unblocks: bound.settlement.target};
  assert.equal(signedDecision(row, answers, bound, boundary, at).target, bound.settlement.target);
  const moved = signedDecision({...row, unblocks: boundary.itemPrefix + 'other'}, answers, bound, boundary, at);
  assert.deepEqual([moved.choice, moved.target, moved.targetRevision], ['Yes', undefined, undefined]);
  assert.equal(execution(moved, () => ({state: 'succeeded'}), at), null);
});

test('a verified answer on a published task is shown and removes its link', async () => {
  const task = {...open, kind: 'task'}, yes = await decide();
  assert.deepEqual(state(await today()(task)), [undefined, true, undefined]);
  assert.deepEqual(state(await today({decisions: [yes]})(task)), ['ANSWERED', false, false]);
  await assert.rejects(today({change: () => {throw Error('failed read');}})(task), unknown);
  // Without a published request there is no answer to look for.
  let reads = 0;
  assert.deepEqual(await today({r: null, readAnswers: async () => {reads++; return new Map();}})(task), {enabled: false, reason: NOT_ADMITTED.ask});
  assert.equal(reads, 0);
});

test('a verified comment leaves the Deck WAITING and cannot extend signing past expiry', async () => {
  const {mountDeck} = await import('../web/deck/selected.mjs');
  const data = await bundle({rows: [await signed(ask, comment)]});
  for (const now of [ask.expiresAt, ask.expiresAt + 1]) {
    const element = () => ({setAttribute() {}, replaceChildren() {}});
    const root = {ownerDocument: {createElement: element}, replaceChildren(status) {this.status = status;}};
    await mountDeck(root, {enabled: true, identity: who, boundary, writer: {identity: who}, now: () => now, read: async () => data},
      handoffUrl(who.origin, ask, now - 2));
    assert.match(root.status.textContent, /expired at/);
  }
});
