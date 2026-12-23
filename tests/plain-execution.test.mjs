import test from 'node:test';
import assert from 'node:assert/strict';
import {readAnswer} from '../web/deck/evidence.mjs';
import {action, ask, boundary, evidence, make, who} from './deck-fixture.mjs';
import {projectPlainExecution} from './fixtures/plain-execution.mjs';

async function admit(request = ask, changes = {}) {
  const {row, response} = await evidence(make({ask: request, ...changes}));
  return readAnswer(row, response, request, boundary, who);
}
const answer = await admit();
const session = {authenticated: true, operator: who.actor, origin: who.origin};
const now = 1900000100000;
const iso = ms => new Date(ms).toISOString().replace('.000Z', 'Z');
const record = {
  subject: 'https://example.test/ontology/decision-execution-' + answer.nonce,
  type: 'https://example.test/ontology/DecisionExecution', decisionReceipt: answer.receiptIri,
  decisionItem: ask.seed, decisionItemRevision: 7, targetPredicate: 'https://schema.org/keywords',
  executionOutcome: 'succeeded', resultItemRevision: 8, executedAt: iso(now - 2000)
};
const tx = {id: 10, graph: 'https://example.test/executions', principal: 'urn:example:executor',
  authenticated: true, complete: true, definiteRefusal: false, records: [record]};
const snapshot = {origin: who.origin, receipt: answer.receiptIri, checkedAt: iso(now - 1000),
  validUntil: iso(now + 60000), complete: true, stale: false, transactions: [tx]};
function project({fact = {}, transaction = {}, read = {}, user = {}, time = now, answers = [answer], request = ask} = {}) {
  return projectPlainExecution(request, answers, {...session, ...user},
    {...snapshot, transactions: [{...tx, records: [{...record, ...fact}], ...transaction}], ...read}, time);
}
const unknown = changes => assert.deepEqual(project(changes), {state: 'UNKNOWN'});

test('signed plain choice targets the seed and replays without changing the result', () => {
  for (const [state, revision] of [['succeeded', 8], ['refused-stale-revision', 8],
    ['refused-stale-revision', 12], ['failed', 7]]) {
    const input = {fact: {executionOutcome: state, resultItemRevision: revision},
      transaction: {definiteRefusal: state === 'failed'}};
    const result = project(input);
    assert.deepEqual(result, {receipt: answer.receiptIri, item: ask.seed, itemRevision: 7,
      target: ask.seed, targetPredicate: record.targetPredicate, state, revision, at: record.executedAt});
    assert.deepEqual(project(input), result);
    assert.ok(Object.isFrozen(result));
  }
});

test('missing, unadmitted, competing, deferred and settlement choices cannot prove execution', async () => {
  for (const answers of [[], [{...answer}], [answer, answer],
    [await admit(ask, {action: {...action, action: 'later', optionLabel: null}})]]) unknown({answers});
  const competing = await admit(ask, {action: {...action, operationId: 'c'.repeat(64), optionLabel: 'No'}});
  unknown({answers: [answer, competing]});
  unknown({request: {...ask, itemRevision: 8}});
  const request = {...ask, settlement: {target: boundary.itemPrefix + 'work', targetRevision: 12}};
  const freshTarget = {graph: boundary.itemGraph, seed: request.settlement.target, revision: 12};
  unknown({request, answers: [await admit(request, {freshTarget})]});
  unknown({read: {transactions: []}});
});

test('reject foreign, ambiguous, incomplete or unauthenticated provenance', () => {
  for (const user of [{authenticated: false}, {operator: 'someone'}, {origin: 'https://other.test'}]) unknown({user});
  for (const transaction of [{id: null}, {id: answer.tx}, {authenticated: false, actor: tx.principal},
    {principal: who.signer}, {graph: boundary.answerGraph}, {complete: false}, {records: []},
    {records: [record, record]}, {records: [record, {...record, executedAt: iso(now - 1000)}]}]) unknown({transaction});
  for (const read of [{origin: 'https://other.test'}, {receipt: 'other'}, {complete: false}, {stale: true},
    {transactions: [tx, {...tx, id: 11}]}, {checkedAt: iso(now + 1000)}, {validUntil: iso(now)},
    {checkedAt: 'invalid'}, {validUntil: null}]) unknown({read});
  unknown({time: now + 60000});
  unknown({time: now + 300000, read: {validUntil: iso(now + 600000)}});
});

test('require the canonical subject, exact typed facts, chronology and outcome-specific revisions', () => {
  for (const field of Object.keys(record)) unknown({fact: {[field]: undefined}});
  for (const fact of [{subject: record.subject.replace(answer.nonce, 'c'.repeat(64))}, {type: 'Receipt'}, {decisionReceipt: 'other'},
    {decisionItem: boundary.itemPrefix + 'work'}, {decisionItemRevision: ask.revision}, {target: 'other'},
    {targetPredicate: boundary.statusPredicate}, {executionOutcome: 'pending'}, {executionOutcome: 'closed'},
    {executedAt: iso(now)}, {executedAt: iso(now - 100000)}, {executedAt: '2030-02-30T00:00:00Z'},
    {resultItemRevision: '8'}, {resultItemRevision: 7}, {resultItemRevision: 9},
    {executionOutcome: 'refused-stale-revision', resultItemRevision: 7},
    {executionOutcome: 'failed', resultItemRevision: 7}]) unknown({fact});
  unknown({fact: {executionOutcome: 'failed', resultItemRevision: 7}, transaction: {definiteRefusal: undefined}});
  unknown({transaction: {definiteRefusal: true}});
  unknown({fact: {executionOutcome: 'failed'}, transaction: {definiteRefusal: true}});
});
