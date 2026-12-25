import test from 'node:test';
import assert from 'node:assert/strict';
import {answerStatus, answerWords, readStatus} from '../web/deck/answer-status.mjs';
import {requestPublication, revisionIri} from '../web/deck/model.mjs';
import {handoffUrl} from '../web/deck/handoff.mjs';
import {makeAskDecisionAdapter, NOT_ADMITTED} from '../web/today/ask-decision-adapter.mjs';
import {handoffOnly, refusalText} from '../web/today/controlled-asks.mjs';
import {signedDecision, execution} from '../web/today/outcome/model.mjs';
import {ask, action, boundary, evidence, freshItem, make, who} from './deck-fixture.mjs';

const bound = {...ask, settlement: {target: boundary.itemPrefix + 'linked', targetRevision: 12}};
const freshTarget = {graph: boundary.itemGraph, seed: bound.settlement.target, revision: 12};
const requestRow = r => ({graph: boundary.requestGraph, requestId: r.id, currentRevision: r.revision, revisionIri: revisionIri(r), manifest: requestPublication(r, boundary).datums[1].o.value, complete: true});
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

const card = {kind: 'ask', item: ask.seed, revision: ask.itemRevision, unblocks: bound.settlement.target};
const only = read => read && (async ids => new Map([[ids[0], await read(ids[0])]]));
const today = (read, r = ask, readAnswers = only(read)) => makeAskDecisionAdapter({identity: who, boundary, readAnswers, environment: {secure: true, origin: 'https://today.example.test'},
  readRequest: async () => ({requestRow: requestRow(r)}), openStore: () => {throw Error('must not open');}});

test('a Brief card shows a verified answer, links only when unanswered, and refuses an unknown', async () => {
  const seen = [], answered = await today(async id => {seen.push(id); return bundle();})(card);
  assert.deepEqual([answered.signed.state, 'handoff' in answered, seen], ['ANSWERED', false, [ask.id]]);
  assert.deepEqual(await today(() => bundle({rows: []}))(card), {handoff: {url: handoffUrl(who.origin, ask)}});
  assert.deepEqual(await today(undefined)(card), {handoff: {url: handoffUrl(who.origin, ask)}});
  assert.equal((await today(() => bundle({item: {revision: 8}}))({...card, revision: 8})).signed.state, 'HISTORY');
  // The answer names the Ask. The card's linked work may have changed since.
  assert.equal((await today(() => bundle({r: bound}), bound)({...card, unblocks: undefined})).signed.state, 'ANSWERED');
  await assert.rejects(today(null, ask, async () => new Map())(card), error => error.code === 'answer-unknown', 'a missing entry is not "unanswered"');
  const unknown = error => error.code === 'answer-unknown' && error.reason === NOT_ADMITTED.answer;
  for (const read of [async () => {throw Error('timeout');}, async () => undefined, async () => ({...await bundle(), complete: false}),
    async () => bundle({r: {...ask, revision: 4}}), async () => bundle({item: {revision: 8}})]) await assert.rejects(today(read)(card), unknown);
});

test('cards drawn together share one answer read', async () => {
  const calls = [], requests = ['1', '2', '3'].map(n => ({...ask, id: 'https://example.test/request/' + n, seed: boundary.itemPrefix + n}));
  const adapter = makeAskDecisionAdapter({identity: who, boundary, environment: {secure: true, origin: 'https://today.example.test'},
    readRequest: async row => ({requestRow: requestRow(requests.find(r => r.seed === row.item))}),
    readAnswers: async ids => {calls.push(ids); return new Map(ids.map(id => {const r = requests.find(q => q.id === id); return [id, {complete: true, requestRow: requestRow(r), rows: [], freshItem: {...freshItem, seed: r.seed}}];}));}});
  const draw = () => Promise.all(requests.map(r => adapter({...card, item: r.seed})));
  assert.ok((await draw()).every(result => result.handoff));
  assert.deepEqual(calls, [requests.map(r => r.id)]);
  await draw();
  assert.equal(calls.length, 2, 'a later draw reads again, once');
});

test('an expired request takes no new answer but keeps the one it has', async t => {
  t.mock.timers.enable({apis: ['Date'], now: ask.expiresAt * 1000});
  assert.equal((await today(() => bundle())(card)).signed.state, 'ANSWERED');
  await assert.rejects(today(() => bundle({rows: []}))(card), error => error.code === 'expired');
});

test('a private card reports a signed answer without its text', async () => {
  for (const [item, revision, text] of [[{}, 7, /^Decision recorded/], [{revision: 8}, 8, /earlier version/]])
    await assert.rejects(handoffOnly(today(() => bundle({item})))({...card, revision}), error => text.test(refusalText(error)) && !refusalText(error).includes('Yes'));
  await assert.rejects(handoffOnly(today(async () => {throw Error('Yes');}))(card), error => refusalText(error) === 'Held · an earlier answer could not be ruled out');
});

test('a changed second target keeps the answer and drops the link to work', async () => {
  const {answers} = await status({r: bound}), at = 1900000002000, row = {item: ask.seed, title: 'Synthetic', revision: 7, unblocks: bound.settlement.target};
  assert.equal(signedDecision(row, answers, bound, boundary, at).target, bound.settlement.target);
  const moved = signedDecision({...row, unblocks: boundary.itemPrefix + 'other'}, answers, bound, boundary, at);
  assert.deepEqual([moved.choice, moved.target, moved.targetRevision], ['Yes', undefined, undefined]);
  assert.equal(execution(moved, () => ({state: 'succeeded'}), at), null);
});
