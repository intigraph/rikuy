// What a row and its receipt must prove before a decision counts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {NS, RDF_TYPE} from '../web/deck/value.mjs';
import {readerTransport} from '../web/deck/reader.mjs';
import {ask, boundary, who} from './deck-fixture.mjs';
import {answerService, control, decide, definition, resigned} from './signed-answers-fixture.mjs';

const seed = ask.seed, other = boundary.itemPrefix + '2', elsewhere = boundary.itemPrefix + '3';
const retired = {...who, signer: 'cmV0aXJlZA'};
const without = (row, ...names) => Object.fromEntries(Object.entries(row).filter(([name]) => !names.includes(name)));
// Reads one Ask from exactly these rows. At revision 7 the decision is current
// and its receipt is read. At 8 it is history, and only the row speaks for it.
async function read(d, rows, {at = 7, response = d.response} = {}) {
  const found = await answerService({[seed]: {revision: at, decisions: [d]}, [other]: {revision: 2}}, {operators: [who, retired], change: (value, path) => {
    if (path === '/attest/receipt') return structuredClone(response);
    if (path !== '/ask') return value;
    const all = [...rows.map(row => ({ask_revision: at, ...row})), {ask: other, ask_revision: 2}, ...value.rows.filter(row => row.ask === control.ask)];
    return {...value, rows: all, count: all.length};
  }}).read([seed, other]);
  assert.equal(found.get(other).state, 'unanswered', 'another Ask keeps its own result');
  const {state, history} = found.get(seed);
  return state === 'unanswered' && history.length ? 'history' : state;
}
const both = async (d, rows) => [await read(d, rows), await read(d, rows, {at: 8})];
const UNKNOWN = ['unknown', 'unknown'], VALID = ['answered', 'history'];

test('the published query text works: its first slot is required and has no default', async () => {
  assert.deepEqual([definition.params[3].default, definition.params[4].default], [undefined, 'https://schema.org/version']);
  const d = await decide();
  assert.deepEqual(await both(d, [d.row]), VALID);
});

test('a reply of the earlier form, without the three type columns, is unknown', async () => {
  for (const action of ['choose', 'later']) {
    const d = await decide(ask, {action});
    assert.deepEqual(await both(d, [without(d.row, 'decision_type', 'seed', 'attestation_type')]), UNKNOWN, action);
  }
});

// Each fact that the query reads: missing, twice, of the wrong type, and with a
// value from elsewhere. The rows are what the query returns for each change.
test('every changed fact reads unknown, except the lines that are named here and the manifest fields below', async () => {
  const d = await decide(), {row} = d, bare = {ask: seed};
  const o = await decide({...ask, id: ask.id + '-other', seed: elsewhere}, {operation: 'c'});
  const attested = ['attestation', 'attestation_type', 'signer', 'actor', 'attest_graph', 'recorded_at', 'expect'];
  const values = {decision_type: NS + 'Comment', request: o.row.request, request_revision: 4, action: 'later', option: 'No',
    attestation_type: NS + 'Decision', signer: retired.signer, actor: 'other', attest_graph: boundary.requestGraph, recorded_at: 1900000060, attestation: o.row.attestation, expect: o.row.expect, manifest: o.row.manifest};
  // The query follows these to further facts, so their columns go with them.
  const led = {request: ['request', 'manifest'], request_revision: ['request_revision', 'manifest'], attestation: attested};
  const lines = {
    'ask_revision missing': [[]], 'ask_revision twice': [[row, {...row, ask_revision: 9}]], 'ask_revision wrong type': [[{...row, ask_revision: '7'}]],
    // The query finds records by this fact only, so a lost one leaves no trace.
    'seed missing': [[bare], ['unanswered', 'unanswered']], 'seed wrong type': [[bare], ['unanswered', 'unanswered']], 'seed from elsewhere': [[bare], ['unanswered', 'unanswered']],
    'seed twice': [[row, {...row, seed: elsewhere}]], 'seed column of another Ask': [[{...row, seed: elsewhere}]], 'seed column missing': [[without(row, 'seed')]]
  };
  for (const [name, value] of Object.entries(values)) {
    const columns = led[name] ?? [name], rest = without(row, ...columns);
    const moved = {...row, ...(led[name] && Object.fromEntries(columns.map(column => [column, o.row[column]]))), [name]: value};
    lines[name + ' missing'] = [[rest]];
    lines[name + ' twice'] = [[row, moved]];
    lines[name + ' wrong type'] = [[{...rest, [name]: typeof value === 'number' ? String(row[name]) : 5}]];
    lines[name + ' from elsewhere'] = [[moved]];
  }
  // A row cannot show these. The receipt of a current answer holds the signed
  // fact and refuses them. History has no receipt read: it rests on the graph.
  for (const name of ['option', 'signer', 'recorded_at']) lines[name + ' from elsewhere'].push(['unknown', 'history']);
  // Quipu writes an IRI and a text with the same characters alike in its JSON, so
  // the row for each of these is the unchanged row.
  for (const name of ['decision_type', 'request', 'attestation_type', 'actor', 'attest_graph']) lines[name + ' as IRI or text'] = [[row], VALID];
  for (const [name, [rows, expected = UNKNOWN]] of Object.entries(lines)) assert.deepEqual(await both(d, rows), expected, name);
});

// The signature names the request revision, not the text of its manifest. So the
// reader sees a changed manifest only when it no longer fits the signed answer.
const linked = {target: other, targetRevision: 2};
const edited = (d, change) => [{...d.row, manifest: JSON.stringify({...JSON.parse(d.row.manifest), ...change})}];
const unseen = {
  title: [{title: 'Approve another change?'}],
  options: [{options: ['Yes', 'Maybe']}, {options: ['Yes']}],
  expiresAt: [{expiresAt: ask.expiresAt + 1}, {expiresAt: 1900000002}],
  actions: [{actions: ['choose']}]
};
for (const [field, changes] of Object.entries(unseen)) test(`a manifest with its ${field} changed after signing still reads as answered`, async () => {
  const d = await decide();
  for (const change of changes) assert.deepEqual(await both(d, edited(d, change)), VALID, JSON.stringify(change));
});

// The signed conditions name the linked work, so a choice shows these changes.
const moved = {
  'its target changed': [linked, {...linked, target: elsewhere}],
  'its revision changed': [linked, {...linked, targetRevision: 3}],
  'linked work added': [undefined, linked],
  'linked work removed': [linked, undefined]
};
for (const [name, [settlement, after]] of Object.entries(moved)) test(`a choice whose manifest has ${name} after signing is unknown`, async () => {
  const d = await decide({...ask, ...(settlement && {settlement})});
  assert.deepEqual(await both(d, [d.row]), VALID, 'the unchanged manifest still counts');
  assert.deepEqual(await both(d, edited(d, {settlement: after})), UNKNOWN);
});

test('the signed condition on the linked work is there once, as a revision of that work', async () => {
  const d = await decide({...ask, settlement: linked}), expect = JSON.parse(d.row.expect), rest = expect.slice(0, 5), own = expect[5];
  assert.deepEqual(own, {graph: boundary.itemGraph, s: other, p: boundary.revisionPredicate, o: {kind: 'int', value: 2}});
  const signed = (...more) => [{...d.row, expect: JSON.stringify([...rest, ...more])}];
  assert.deepEqual(await both(d, signed(own)), VALID);
  for (const more of [[own, own], [own, {...own, s: elsewhere}], [{...own, o: null}], [{...own, o: {kind: 'str', value: '2'}}], [{...own, o: {kind: 'int', value: 2, extra: 1}}],
    [{...own, graph: boundary.requestGraph}], [{...own, p: boundary.statusPredicate}]]) assert.deepEqual(await both(d, signed(...more)), UNKNOWN, JSON.stringify(more));
});

test('the receipt of a choice must name the linked work of the manifest, in its facts and its condition', async () => {
  const d = await decide({...ask, settlement: linked}), plain = await decide(), fact = (p, name) => p.datums.find(x => x.p === NS + name);
  const at = (from, change) => resigned(from.response, change).then(response => read(from, [from.row], {response}));
  for (const from of [d, plain]) assert.equal(await at(from, () => {}), 'answered', 'an unchanged receipt still counts');
  const drop = name => p => {p.datums = p.datums.filter(x => x.p !== NS + name);};
  const cases = {'target fact': p => {fact(p, 'settlementTarget').o.value = elsewhere;}, 'revision fact': p => {fact(p, 'settlementTargetRevision').o.value = 3;},
    'no target fact': drop('settlementTarget'), 'no revision fact': drop('settlementTargetRevision'), 'condition target': p => {p.expect[5].s = elsewhere;},
    'condition revision': p => {p.expect[5].o.value = 3;}, 'no condition': p => {p.expect.pop();}};
  for (const [name, change] of Object.entries(cases)) assert.equal(await at(d, change), 'unknown', name);
  for (const i of [6, 7]) assert.equal(await at(plain, p => {p.datums.push({...d.response.receipt.challenge.proposal.datums[i], s: d.row.decision});}), 'unknown', 'a fact that the manifest lacks');
  assert.equal(await at(plain, p => {p.expect.push(d.response.receipt.challenge.proposal.expect[5]);}), 'unknown', 'a condition that the manifest lacks');
});

// A Later signs its linked work too, but no card shows it, so it is not compared.
const LATER = ['unanswered', 'history'];
test('a Later reads the same with any linked work', async () => {
  for (const [settlement, after] of Object.values(moved)) {
    const d = await decide({...ask, ...(settlement && {settlement})}, {action: 'later'});
    assert.deepEqual([await both(d, [d.row]), await both(d, edited(d, {settlement: after}))], [LATER, LATER]);
  }
});

test('a manifest without the signed option is unknown', async () => {
  const d = await decide();
  for (const options of [['No'], ['yes', 'No']]) assert.deepEqual(await both(d, edited(d, {options})), UNKNOWN, options.join());
});

test('a manifest without the signed action, or expired when the answer was recorded, is unknown', async () => {
  const d = await decide();
  for (const change of [{actions: ['later', 'comment']}, {expiresAt: d.row.recorded_at}]) assert.deepEqual(await both(d, edited(d, change)), UNKNOWN, JSON.stringify(change));
});

test('the documented table names exactly the manifest fields that are tested here', async () => {
  const page = await readFile(new URL('../docs/deck/settlement.md', import.meta.url), 'utf8');
  const lines = [...page.matchAll(/^\| `manifest`: `(\w+)` \| [^|]+ \| (.+) \| (.+) \|$/gm)].map(([, ...cells]) => cells);
  assert.deepEqual(lines, [...Object.keys(unseen).map(field => [field, 'Answered', 'Shown']), ['settlement', 'Saved for later', 'Shown']]);
});

test('a decision needs its own type, also beside a good one or as a Later', async () => {
  for (const action of ['choose', 'later']) {
    const d = await decide(ask, {action}), second = await decide(ask, {operation: 'c', action, at: 1900000002});
    for (const column of ['decision_type', 'attestation_type']) {
      for (const bad of [row => without(row, column), row => ({...row, [column]: NS + 'Note'}), row => ({...row, [column]: row[column] + ' '})])
        assert.deepEqual(await both(d, [bad(d.row)]), UNKNOWN, action + ' ' + column);
      assert.equal(await read(d, [d.row, without(second.row, column)], {at: 8}), 'unknown', 'second ' + column);
    }
  }
});

test('a column of another type is malformed evidence', async () => {
  const d = await decide(), {row} = d;
  // Quipu returns a text with a language or a datatype as an object.
  for (const change of [{option: {value: 'Yes', lang: 'en'}}, {signer: {value: who.signer, datatype: 'urn:x'}}, {request_revision: {value: 3, datatype: 'urn:x'}},
    {decision: [row.decision]}, {attestation: [row.attestation]}, {option: null}, {option: ['Yes']}, {recorded_at: true}, {request_revision: 3.5}, {ask_revision: true}, {extra: 5}])
    assert.deepEqual(await both(d, [{...row, ...change}]), UNKNOWN, JSON.stringify(change));
  // Without a decision there is nothing else to report about the Ask.
  for (const rest of [without(row, 'decision'), {ask: seed, attestation: row.attestation}, {ask: seed, decision_type: NS + 'Decision'}])
    assert.deepEqual(await both(d, [rest]), UNKNOWN, Object.keys(rest).join());
});

test('the signed conditions name this decision and this request revision, each once and as absent', async () => {
  const d = await decide(), expect = JSON.parse(d.row.expect);
  const foreign = JSON.parse((await decide({...ask, id: ask.id + '-other', seed: elsewhere, revision: 4, itemRevision: 9}, {operation: 'c'})).row.expect);
  const signed = value => [{...d.row, expect: JSON.stringify(value)}];
  assert.equal(expect.length, 5);
  for (const [i, condition] of expect.entries()) {
    const put = (...changed) => signed([...expect.slice(0, i), ...changed, ...expect.slice(i + 1)]);
    const changed = {...condition, o: condition.o ? null : {kind: 'int', value: 9}};
    const cases = {missing: put(), twice: put(condition, changed), 'twice reversed': put(changed, condition), 'the same twice': put(condition, condition), 'not a condition': put(5), null: put(null),
      'from elsewhere': put(foreign[i]), 'other value': put(changed), 'text value': put({...condition, o: {kind: 'str', value: 'x'}}), 'IRI value': put({...condition, o: {kind: 'iri', value: 'urn:x'}})};
    for (const key of Object.keys(condition)) {
      cases[key + ' missing'] = put(without(condition, key)); cases[key + ' wrong type'] = put({...condition, [key]: 5});
      if (key !== 'o') cases[key + ' from elsewhere'] = put({...condition, [key]: 'urn:other'});
    }
    for (const [name, rows] of Object.entries(cases)) assert.deepEqual(await both(d, rows), UNKNOWN, condition.p + ' ' + name);
  }
  // Other conditions may stand beside them, in any order and layout. One on the
  // revision of another item is linked work, which the manifest must name.
  const extra = {graph: boundary.itemGraph, s: other, p: boundary.statusPredicate, o: {kind: 'iri', value: boundary.openStatus}};
  assert.equal(await read(d, [{...d.row, expect: JSON.stringify([extra, ...expect].reverse(), null, 1)}]), 'answered');
});

test('signed JSON with a repeated key or an inexact number is malformed at any depth', async () => {
  const d = await decide(), raw = d.row.expect, n = raw.length;
  const swap = (from, to) => {assert.ok(raw.includes(from), from); return raw.replace(from, to);};
  const cases = [swap('"value":7', '"value":8,"value":7'), swap('"value":7', '"value":7,"value":7'), swap('"value":7', '"v\\u0061lue":8,"value":7'), swap('"kind":"int"', '"kind":"str","kind":"int"'),
    swap('"o":null', '"o":{"kind":"int","value":9},"o":null'), swap('{"graph"', '{"s":"urn:other","graph"'), swap('"value":7', '"value" : 8 , "value"\n:\t7'),
    swap('"value":7', '"value":7.0'), swap('"value":7', '"value":7e0'), swap('"value":7', '"value":70E-1'),
    `${raw.slice(0, n - 1)},{"graph":"urn:g","s":"urn:s","p":"urn:p","o":{"kind":"int","value":1,"value":1}}]`, `${raw.slice(0, n - 1)},{"graph":"urn:g","s":"urn:s","p":"urn:p","o":{"kind":"int","value":2.0}}]`];
  for (const text of cases) assert.deepEqual(await both(d, [{...d.row, expect: text}]), UNKNOWN, text);
  for (const text of ['', '{', '[]', '{}', 'null', '5', raw + ' x', '['.repeat(20000), raw.replace('7', 'NaN')]) assert.deepEqual(await both(d, [{...d.row, expect: text}]), UNKNOWN, text.slice(0, 20));
  // The manifest is compared with its own canonical text, which refuses the same.
  for (const [from, to] of [['"itemRevision":7', '"itemRevision":8,"itemRevision":7'], ['"itemRevision":7', '"itemRevision":7.0'], ['"revision":3', '"revision":3,"revision":3']])
    assert.deepEqual(await both(d, [{...d.row, manifest: d.row.manifest.replace(from, to)}]), UNKNOWN, to);
  // Text that only looks like a key or a number is still text.
  const odd = '{"graph":"urn:g","s":"urn:s","p":"urn:p","o":{"kind":"str","value":"{\\"a\\":1.5,\\"a\\":2e3} \\\\"}}';
  assert.deepEqual(await both(d, [{...d.row, expect: `${raw.slice(0, n - 1)},${odd}]`}]), VALID);
});

test('the receipt must hold the signed type of the decision', async () => {
  for (const action of ['choose', 'later']) {
    const d = await decide(ask, {action}), type = p => p.datums.find(x => x.p === RDF_TYPE), expected = action === 'choose' ? 'answered' : 'unanswered';
    const at = change => resigned(d.response, change).then(response => read(d, [d.row], {response}));
    assert.equal(await at(() => {}), expected, 'an unchanged receipt still counts');
    const cases = {missing: p => {p.datums = p.datums.filter(x => x.p !== RDF_TYPE);}, comment: p => {type(p).o.value = NS + 'Comment';}, text: p => {type(p).o.kind = 'str';},
      second: p => {p.datums.push({...type(p), o: {kind: 'iri', value: NS + 'Comment'}});}, 'of another subject': p => {type(p).s = 'urn:rikuy:operation:' + 'e'.repeat(64);},
      'type condition missing': p => {p.expect = p.expect.filter(e => e.p !== RDF_TYPE);}, 'decided condition missing': p => {p.expect = p.expect.filter(e => e.p !== NS + 'decided');},
      'decided before': p => {p.expect.find(e => e.p === NS + 'decided').o = {kind: 'iri', value: 'urn:x'};}};
    for (const [name, change] of Object.entries(cases)) assert.equal(await at(change), 'unknown', action + ': ' + name);
  }
});

test('an HTTP body with a repeated key or an inexact number is refused, whoever reads it', async () => {
  const address = 'https://quipu.example.test/', signal = new AbortController().signal;
  const transport = body => readerTransport(address, async () => new Response(body, {headers: {'content-type': 'application/json'}}));
  for (const body of ['{"count":0,"count":1}', '{"count":1,"count":1}', '{"rows":[{"a":{"b":1,"\\u0062":2}}]}', '{"count":1.0}', '{"count":1e0}', '[-1E+2]']) {
    await assert.rejects(transport(body)(address + 'ask', {body: {}, signal, cap: 1000}), error => error.kind === 'integrity', body);
    await assert.rejects(transport(body)(address + 'graphs?graph=x', {signal, cap: 1000}), error => error.kind === 'integrity', body);
    await assert.rejects(transport(body)(address + 'attest/receipt', {body: {}, signal, cap: 1000}), error => error.kind === 'integrity', body);
  }
  const good = {count: 1, rows: [{a: 'x: 1.5', b: '{"a":1,"a":2}', c: '\\"'}, {a: -2, b: [true, false, null, {}]}]};
  assert.deepEqual(await transport(JSON.stringify(good, null, 2))(address + 'ask', {body: {}, signal, cap: 1000}), good);
});
