// What a deployment must supply, because no reply can prove it: one known signed
// choice that every reply must show, and the operator's two proofs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeAskDecisionAdapter} from '../web/today/ask-decision-adapter.mjs';
import {ask, boundary, who} from './deck-fixture.mjs';
import {answerService, control, controlled, decide, proofs, requestRow} from './signed-answers-fixture.mjs';

const seed = ask.seed, open = boundary.itemPrefix + 'open';
const many = n => Array.from({length: n}, (_, i) => boundary.itemPrefix + 'many-' + i);
const places = call => Object.entries(call.body.params).filter(([name]) => /^ask\d+$/.test(name)).map(([, ask]) => ask);
const asked = calls => calls.filter(call => call.path === '/ask').map(places);
// Changes only the rows of the control Ask in the reply.
const rewrite = change => (value, path) => {
  if (path !== '/ask') return value;
  const rows = [...value.rows.filter(row => row.ask !== control.ask), ...change(value.rows.find(row => row.ask === control.ask))];
  return {...value, rows, count: rows.length};
};
const read = async (options, asks = [seed, open]) => answerService({[seed]: {revision: 7, decisions: [await decide()]}, [open]: {revision: 2}}, options).read(asks);

test('without the control or both operator proofs, no request is sent', async () => {
  const without = (value, name) => Object.fromEntries(Object.entries(value).filter(([key]) => key !== name));
  const settings = [{control: undefined}, {control: null}, {evidence: undefined}, {evidence: null}, {evidence: {}}, {evidence: 'yes'}, {evidence: {...proofs, extra: 'x'}}];
  for (const name of Object.keys(proofs)) for (const evidence of [without(proofs, name), ...['', ' ', null, true, 5].map(value => ({...proofs, [name]: value}))]) settings.push({evidence});
  for (const name of Object.keys(control)) for (const value of [without(control, name), {...control, [name]: ''}, {...control, [name]: null}]) settings.push({control: value});
  for (const changed of [{ask: boundary.itemPrefix}, {ask: 'https://elsewhere.test/item/1'}, {signed_revision: '7'}, {signed_revision: 0}, {signed_revision: 7.5}, {attestation: 'a'.repeat(64)}, {attestation: control.attestation.toUpperCase()}])
    settings.push({control: {...control, ...changed}});
  for (const setting of settings) {
    const {read, calls} = answerService({[seed]: {revision: 7}}, setting);
    await assert.rejects(read([seed]), /Control or operator evidence UNKNOWN/, JSON.stringify(setting));
    assert.deepEqual(calls, [], JSON.stringify(setting));
  }
});

test('a reply that does not show the control makes every Ask unknown, also an answered one', async () => {
  const other = await decide({...ask, id: ask.id + '-control', seed: control.ask}, {operation: 'e'}), {row} = controlled;
  const later = await decide({...ask, id: ask.id + '-control', seed: control.ask}, {operation: 'f', action: 'later'});
  const at8 = d => ({ask_revision: 8, ...d.row});
  const cases = {
    'no row': () => [], 'no decision, as for a graph that this reader may not see': () => [{ask: control.ask, ask_revision: 8}],
    'another option': r => [{...r, option: 'No'}], 'another attestation': r => [{...r, attestation: 'urn:quipu:attest:' + 'd'.repeat(64)}],
    'another decision only': () => [at8(other)], 'a Later': () => [at8(later)],
    'without its type': ({decision_type, ...r}) => [r], 'another signer': r => [{...r, signer: 'b3RoZXI'}], 'an ordinary graph': r => [{...r, attest_graph: boundary.requestGraph}],
    'malformed conditions': r => [{...r, expect: '{'}], 'a repeated key': r => [{...r, expect: r.expect.replace('"value":7', '"value":8,"value":7')}],
    'two attestations': r => [r, {...r, attestation: other.row.attestation}], 'beside a record that fails': r => [r, {ask: control.ask, ask_revision: 8, decision: other.row.decision}],
    'a null column': r => [{...r, option: null}], 'an older revision of the Ask': r => [{...r, ask_revision: 6}]
  };
  assert.equal(row.ask, control.ask);
  for (const [name, change] of Object.entries(cases)) {
    await assert.rejects(read({change: rewrite(change)}), /control choice is not in this read/, name);
    await assert.rejects(read({change: rewrite(change)}, [control.ask, seed]), /control choice is not in this read/, name + ', asked for itself');
  }
  // The reply is right here, and the configured choice is another one.
  for (const changed of [{option: 'No'}, {signed_revision: 8}, {attestation: other.row.attestation}, {ask: open}])
    await assert.rejects(read({control: {...control, ...changed}}), /control choice is not in this read/, JSON.stringify(changed));
});

test('the control counts as the answer or as history, and is no result of its own', async () => {
  for (const [revision, decisions] of [[7, [controlled]], [8, [controlled]], [9, [controlled, await decide({...ask, id: ask.id + '-control', seed: control.ask, revision: 4, itemRevision: 9}, {operation: 'e', optionLabel: 'No'})]]]) {
    const {read, calls} = answerService({[control.ask]: {revision, decisions}, [seed]: {revision: 7}});
    const found = await read([seed]);
    assert.deepEqual([...found].map(([ask, {state}]) => [ask, state]), [[seed, 'unanswered']], 'at ' + revision);
    assert.deepEqual(asked(calls), [[seed, control.ask]]);
    assert.ok(!calls.some(call => call.path === '/attest/receipt'), 'the control adds no receipt read');
  }
});

test('the control can be asked for itself, in one place', async () => {
  for (const [revision, state, receipts] of [[7, 'answered', 1], [8, 'unanswered', 0]]) {
    const {read, calls} = answerService({[control.ask]: {revision, decisions: [controlled]}, [seed]: {revision: 7}});
    const found = await read([control.ask, seed]), own = found.get(control.ask);
    assert.deepEqual([own.state, (own.answer ?? own.history[0]).option, found.get(seed).state], [state, 'Yes', 'unanswered']);
    assert.deepEqual(asked(calls), [[control.ask, seed]]);
    assert.equal(calls.filter(call => call.path === '/attest/receipt').length, receipts);
  }
  // Asking for it does not replace the check: a changed choice refuses this call too.
  await assert.rejects(answerService({}, {change: rewrite(row => [{...row, option: 'No'}])}).read([control.ask]), /control choice is not in this read/);
  // Its own receipt is a check of its own card. The choice is still in the reply.
  const found = await answerService({[control.ask]: {revision: 7, decisions: [controlled]}, [seed]: {revision: 7}}, {change: (value, path) => path === '/attest/receipt' ? {...value, verified: false} : value}).read([control.ask, seed]);
  assert.deepEqual([found.get(control.ask).state, found.get(seed).state], ['unknown', 'unanswered']);
});

test('the control takes one of the 50 places, and nothing is cut off', async () => {
  const service = n => answerService(Object.fromEntries(many(n).map(ask => [ask, {revision: 7}])));
  const full = service(49);
  assert.equal((await full.read(many(49))).size, 49);
  assert.equal((await full.read([...many(49), control.ask])).size, 50);
  assert.deepEqual(asked(full.calls), [[...many(49), control.ask], [...many(49), control.ask]]);
  const over = service(51);
  for (const asks of [many(50), [...many(50), control.ask], many(51)]) await assert.rejects(over.read(asks), /Too many Asks/);
  assert.deepEqual(over.calls, []);
});

test('50 cards drawn together are split over two calls, and each gets its own result', async () => {
  const requests = new Map(many(50).map(item => [item, {...ask, id: item.replace('/item/', '/request/'), seed: item}]));
  const draw = options => {
    const {read, calls} = answerService(Object.fromEntries(many(50).map(item => [item, {revision: 7}])), options);
    const adapter = makeAskDecisionAdapter({identity: who, boundary, readAnswers: read, environment: {secure: true, origin: 'https://today.example.test'},
      readRequest: async row => ({requestRow: requestRow(requests.get(row.item))})});
    return Promise.allSettled(many(50).map(item => adapter({kind: 'ask', item, title: ask.title, options: ask.options.join(' | '), revision: 7, status: 'open'}))).then(cards => ({cards, calls}));
  };
  const {cards, calls} = await draw();
  assert.deepEqual(cards.filter(card => !card.value?.handoff), []);
  assert.deepEqual(asked(calls), [[...many(49), control.ask], [many(50).at(-1), control.ask]]);
  // Without the control no card offers a link, because an answer may be hidden.
  const hidden = await draw({change: rewrite(() => [{ask: control.ask, ask_revision: 8}])});
  assert.deepEqual([...new Set(hidden.cards.map(card => card.reason?.code))], ['answer-unknown']);
});
