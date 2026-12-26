import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {recommendation, grantQuery, signingTerms, readTerms, termsWords, recommendationWords, passkeyWords, zonedTime} from '../web/deck/signing-terms.mjs';
import {DeckReader, readerDefinitions, renderReaderQuery, NATIVE_PROVENANCE_NS, ITEM_TEXT} from '../web/deck/reader.mjs';
import {Unknown, sha256, utf8} from '../web/deck/value.mjs';
import {requestPublication, revisionIri} from '../web/deck/model.mjs';
import {boundary as base, who} from './deck-fixture.mjs';

const item = JSON.parse(await readFile(new URL('../web/today/asks/item.json', import.meta.url), 'utf8'));
const boundary = {...base, itemGraph: item.graph, itemPrefix: 'https://example.test/item/'};
const at = value => Date.parse(value) / 1000;
const REQUEST_END = at('2027-01-01T16:00:00Z'), GRANT_END = at('2026-12-28T17:51:38Z'), NOW = at('2026-12-25T20:00:00Z');
// A task at revision 7 with request revision 1, and B recommended.
const task = {id: 'https://example.test/request/task', revision: 1, seed: boundary.itemPrefix + 'task', itemRevision: 7, title: 'Which part should we buy?',
  options: ['Repair it', 'Buy a spare', 'Buy neither'], actions: ['choose', 'later', 'comment'], expiresAt: REQUEST_END};
const words = {graph: boundary.itemGraph, seed: task.seed, revision: 7, options: ' A) Repair it B) Buy a spare C) Buy neither\nREC: B because it is quick', rec: ' B because it is quick'};
const query = await grantQuery(task, boundary, who);
const grant = (changes = {}) => ({...query, validFrom: NOW - 60, validUntil: GRANT_END, revoked: false, ...changes});

test('the recommendation comes only from item text bound to this request', () => {
  const read = (changes, ask = task) => recommendation(changes === undefined ? undefined : {...words, ...changes}, ask, boundary);
  assert.deepEqual(read({}), {state: 'recommended', option: 'Buy a spare'});
  assert.deepEqual(read({options: 'A) Repair it B) Buy a spare C) Buy neither', rec: ''}), {state: 'none'});
  for (const changes of [undefined, {revision: 6}, {revision: 8}, {revision: '7'}, {seed: boundary.itemPrefix + 'other'}, {graph: base.itemGraph}, {options: undefined}, {rec: 5}, {extra: true},
    {options: 'A) Repair it B) Buy two spares C) Buy neither'}, {options: 'A) Buy a spare B) Repair it C) Buy neither'}, {options: ''}]) assert.equal(read(changes).state, 'unavailable', JSON.stringify(changes));
  assert.equal(read({}, {...task, options: ['Repair it', 'Buy a spare']}).state, 'unavailable');
});

test('sign-by is the earlier of the request end and the matching grant end', () => {
  assert.deepEqual(signingTerms(grant(), query, task, NOW), {state: 'bound', blocked: false, signBy: GRANT_END, until: GRANT_END});
  const later = grant({validUntil: REQUEST_END + 86400});
  assert.equal(signingTerms(later, query, task, NOW).signBy, REQUEST_END);
  assert.equal(signingTerms(grant({validUntil: REQUEST_END}), query, task, NOW).signBy, REQUEST_END);
  assert.equal(signingTerms(grant(), query, task, GRANT_END - 1).state, 'bound');
  assert.deepEqual(signingTerms(grant(), query, task, GRANT_END), {state: 'ended', blocked: true, at: GRANT_END});
  assert.equal(signingTerms(grant({validFrom: NOW + 1}), query, task, NOW).state, 'early');
  assert.equal(signingTerms(grant({revoked: true}), query, task, NOW).state, 'revoked');
  assert.equal(signingTerms(null, query, task, NOW).state, 'none');
});

test('a missing grant gives no time and assumes no lifetime; a mismatched one blocks signing', () => {
  const missing = signingTerms(undefined, query, task, NOW);
  assert.equal(missing.state, 'unavailable'); assert.equal('signBy' in missing, false);
  assert.match(termsWords(missing, task).join(''), /^Sign-by time unavailable\. .*can close sooner/);
  const other = {requestGraph: 'urn:x', requestId: 'urn:x', requestRevision: 2, manifestSha256: 'a'.repeat(64), answerGraph: 'urn:x', audience: 'other', signer: 'other'};
  for (const [key, value] of Object.entries(other)) assert.equal(signingTerms(grant({[key]: value}), query, task, NOW).state, 'mismatch', key);
  for (const changes of [{validUntil: String(GRANT_END)}, {validUntil: undefined}, {validUntil: NOW - 60}, {revoked: undefined}, {revoked: 0}, {extra: 1}]) assert.equal(signingTerms(grant(changes), query, task, NOW).state, 'mismatch', JSON.stringify(changes));
  for (const value of ['', 0, false, []]) assert.equal(signingTerms(value, query, task, NOW).state, 'mismatch');
});

test('the grant query binds the exact manifest, and a failed read is never a grant', async () => {
  assert.equal(query.manifestSha256, await sha256(utf8(JSON.stringify(task))));
  let asked;
  const terms = run => readTerms(run, task, boundary, who, () => NOW);
  assert.equal((await terms(async q => {asked = q; return grant();})).signBy, GRANT_END);
  assert.deepEqual(asked, query);
  assert.equal((await terms(undefined)).state, 'unavailable');
  for (const run of [async () => undefined, () => {}]) {
    const empty = await terms(run);
    assert.deepEqual(empty, {state: 'mismatch', blocked: true}, 'a reader that returns nothing is malformed, not absent');
    assert.match(termsWords(empty, task).join(''), /^UNKNOWN — do not sign/);
  }
  assert.equal((await terms(async () => {throw new TypeError('offline');})).state, 'unavailable');
  assert.equal((await terms(async () => {throw new Unknown('slow', 'transport');})).state, 'unavailable');
  assert.equal((await terms(async () => {throw new Unknown('changed query');})).state, 'mismatch');
  assert.equal((await terms(() => new Promise(() => {}))).state, 'unavailable', 'a silent read is bounded');
});

test('the time names its zone and the passkey line names only real actions', () => {
  assert.match(zonedTime(GRANT_END), /\d\s(?:[AP]M\s)?(?:[A-Z]{2,5}|GMT[+-].+)$/);
  assert.match(passkeyWords(task.actions), /^Tapping a choice, Later or Add comment starts signing with your existing passkey\./);
  assert.match(passkeyWords(['choose']), /^Tapping a choice starts signing/);
});

async function reader({rows, itemText = item, reply = value => value, change = value => value, callMs = 0} = {}) {
  const definitions = readerDefinitions(boundary, NATIVE_PROVENANCE_NS), calls = [];
  const queryHashes = Object.fromEntries(await Promise.all(Object.entries(definitions).map(async ([k, v]) => [k, await sha256(utf8(JSON.stringify(v)))])));
  const registrations = [boundary.requestGraph, boundary.answerGraph, boundary.itemGraph].map((iri, i) => ({iri, creation: {actor: 'fixture'}, g: i + 1}));
  const request = async (address, {body}) => {
    const url = new URL(address);
    if (callMs && body?.name !== ITEM_TEXT) await new Promise(resolve => setTimeout(resolve, callMs));
    if (url.pathname === '/graphs') return {count: 1, graphs: [{...registrations.find(r => r.iri === url.searchParams.get('graph')), class: 'committed'}]};
    calls.push(body.name);
    if (body.name === ITEM_TEXT) {
      const found = rows ?? [{item: task.seed, revision: 7, options: words.options, rec: words.rec}];
      return reply({query: ITEM_TEXT, sparql: item.template.replaceAll('{seed}', body.params.seed), rows: found, count: found.length, truncated: false});
    }
    const [role, def] = Object.entries(definitions).find(([, d]) => d.name === body.name);
    const found = {request: [{revision: 1, revisionIri: revisionIri(task), manifest: requestPublication(task, boundary).datums[1].o.value}], item: [{revision: 7, status: boundary.openStatus}], answers: []}[role];
    return change({query: def.name, sparql: renderReaderQuery(def, body.params), rows: found, count: found.length, truncated: false}, role, calls);
  };
  return {calls, reader: new DeckReader({endpoint: 'https://reader.example.test/', boundary, operator: who, provenanceNamespace: NATIVE_PROVENANCE_NS, queryHashes, registrations, request, itemText})};
}
test('the reader adds item text only when a deployment supplies the admitted query', async () => {
  const on = await reader(), bundle = await on.reader.read(task.id);
  assert.deepEqual(bundle.itemText, words);
  assert.equal(recommendation(bundle.itemText, task, boundary).option, 'Buy a spare');
  assert.equal(on.calls.filter(name => name === ITEM_TEXT).length, 1);
  const off = await reader({itemText: null}).catch(error => error);
  assert.match(off.message, /Unadmitted item text/);
  const none = await reader({itemText: undefined});
  // An omitted option takes the default in this fixture, so build one without it.
  none.reader.itemText = null; none.calls.length = 0;
  assert.equal('itemText' in await none.reader.read(task.id), false);
  assert.equal(none.calls.includes(ITEM_TEXT), false);
  for (const change of [{name: 'other'}, {graph: 'https://example.test/other'}, {template: 'SELECT'}, {params: []}]) await assert.rejects(reader({itemText: {...item, ...change}}), /Unadmitted item text/);
});
test('unusable item text never fails the decision read', async () => {
  const good = {item: task.seed, revision: 7, options: words.options, rec: words.rec};
  for (const options of [{rows: []}, {rows: [{...good, revision: 6}]}, {rows: [{...good, item: boundary.itemPrefix + 'x'}]}, {rows: [good, {...good, rec: 'A'}]}, {rows: [{...good, options: undefined}]},
    {reply: v => ({...v, sparql: 'SELECT'})}, {reply: v => ({...v, truncated: true})}, {reply: () => {throw Error('offline');}}, {reply: () => new Promise(() => {})}]) {
    const bundle = await (await reader(options)).reader.read(task.id);
    assert.equal(bundle.complete, true); assert.equal('itemText' in bundle, false);
  }
  // No options recorded is a real reading: rec may be empty.
  const bundle = await (await reader({rows: [{...good, rec: ''}]})).reader.read(task.id);
  assert.equal(bundle.itemText?.rec, '');
});
test('a slow decision read keeps its whole deadline when the item text hangs', async () => {
  // Eight decision reads of 650 ms take 5.2 of the 6 seconds.
  const slow = await reader({callMs: 650, reply: () => new Promise(() => {})}), started = performance.now();
  const bundle = await slow.reader.read(task.id);
  assert.equal(bundle.complete, true); assert.equal('itemText' in bundle, false);
  assert.match(recommendationWords(recommendation(bundle.itemText, task, boundary)), /^Recommendation unavailable/);
  assert.ok(performance.now() - started < 6500, 'the text read does not extend the cycle');
  assert.equal(slow.reader.busy, false);
});
test('item text is requested only after every decision read has succeeded', async () => {
  const on = await reader(), off = await reader();
  off.reader.itemText = null;
  await on.reader.read(task.id); await off.reader.read(task.id);
  assert.deepEqual(on.calls, [...off.calls, ITEM_TEXT]);
  // The closing item read finds a change: the read is refused and no text is asked for.
  const changed = await reader({change: (value, role, calls) => role === 'item' && calls.filter(name => name === value.query).length === 2 ? {...value, rows: [{...value.rows[0], revision: 8}]} : value});
  await assert.rejects(changed.reader.read(task.id), /Item changed during read/);
  assert.equal(changed.calls.includes(ITEM_TEXT), false);
});
