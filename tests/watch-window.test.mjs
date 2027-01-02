import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {expandedWatch, validateWatch} from '../web/today/knowledge/watches.mjs';
import {REGISTRATION, REGISTRATION_SHA, matchesRegistration} from '../web/today/watches/model.mjs';
import {run} from './fixtures/sparql-subset.mjs';
import {CANDIDATES, CASES, COUNTEREXAMPLES, DEFINITION, HOSTILE, NOW, PARAMS, SHIPPED, expand, fill, plainPairs} from './fixtures/watch-window.mjs';

const answer = (template, quads) => run(expand(template), quads);
// What the panel would show or refuse if `template` were the registered query.
const panel = (template, rows) => {
  const definition = {...DEFINITION, template};
  try { return {rows: validateWatch({query: definition.name, sparql: expand(template), truncated: false, count: rows.length, rows}, definition, PARAMS, NOW)}; }
  catch (error) { return {refused: error.message}; }
};
const sorted = rows => rows.map(row => JSON.stringify(Object.entries(row).sort())).sort();

test('both copies of the watch reader are the same file', () => {
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  assert.equal(read('../web/today/knowledge/watches.mjs'), read('../web/knowledge/watches.mjs'));
});

const payload = ({name, description, template, params}) => JSON.stringify({action: 'load', name, description, template, params}, null, 2) + '\n';
const sha256 = data => createHash('sha256').update(data).digest('hex');

test('the shipped query is the registry file, byte for byte, under the recorded SHA', async () => {
  // A copy of the file the registry loads. Its own pin is this same SHA-256.
  const file = readFileSync(new URL(`../${REGISTRATION.file}`, import.meta.url));
  assert.equal(file.toString('utf8'), payload(SHIPPED));
  assert.equal(sha256(file), REGISTRATION_SHA);
  assert.equal(await matchesRegistration(SHIPPED), true);
});

test('the shipped query is windowFirst under a new name, and the baseline is the first registration', async () => {
  assert.equal(SHIPPED.name, 'daily_brief_watch_semweb_v2');
  assert.equal(SHIPPED.template, CANDIDATES.windowFirst);
  assert.equal(sha256(payload(DEFINITION)), 'b47c636df47dad8a2896fd753f6d486a90ef651dc0ffe06dcea77c6ad6334084');
  assert.equal(await matchesRegistration(DEFINITION), false);
  assert.deepEqual({...SHIPPED, name: '', template: ''}, {...DEFINITION, name: '', template: ''});
});

for (const [name, {quads, rows, count, accepted, tied}] of Object.entries(CASES)) {
  test(`watch window, ${name}: the baseline returns the expected rows`, () => {
    const now = answer(DEFINITION.template, quads);
    if (rows) assert.deepEqual(plainPairs(now), rows); else assert.equal(now.length, count);
    assert.equal('rows' in panel(DEFINITION.template, now), accepted);
  });
  for (const [candidate, template] of Object.entries(CANDIDATES)) test(`watch window, ${name}: ${candidate} keeps the answer`, () => {
    const before = answer(DEFINITION.template, quads), after = answer(template, quads);
    // Rows that tie on every ORDER BY key have no defined order, so compare them as a bag.
    if (tied === 'at the cap') assert.equal(after.length, before.length); // either tied row may be the one cut
    else if (tied) assert.deepEqual(sorted(after), sorted(before));
    else assert.deepEqual(after, before);
    assert.deepEqual(panel(template, after), panel(DEFINITION.template, before));
  });
}

for (const [name, {template, shownBy, why, engineOnly}] of Object.entries(COUNTEREXAMPLES)) if (!engineOnly) {
  test(`watch window counterexample ${name}: ${why}`, () => {
    const {quads} = CASES[shownBy];
    assert.notDeepEqual(answer(template, quads), answer(DEFINITION.template, quads));
  });
}

test('a value with a quote stays one value in the shipped query, and ordinary values fill in as before', () => {
  for (const template of [SHIPPED.template, ...Object.values(CANDIDATES)]) {
    const places = template.match(/.\{\w+\}./g);
    assert.ok(places.length >= 2);
    assert.ok(places.every(place => /^'\{(start|end)\}'$/.test(place)), places.join(' '));
    assert.equal(fill(template, PARAMS), expand(template));
  }
  const {quads} = CASES['duplicate facts'], old = CASES['nothing in the window'].quads, both = [...quads, ...old];
  assert.deepEqual(answer(SHIPPED.template, both), answer(DEFINITION.template, quads));
  // The first registration lets this value out of its string, and a run from before the window returns.
  const escaped = run(fill(DEFINITION.template, HOSTILE['a double quote']), both);
  assert.ok(plainPairs(escaped).some(([name]) => name === 'r'));
  for (const [name, params] of Object.entries(HOSTILE)) {
    assert.deepEqual(run(fill(SHIPPED.template, params), both), [], name);
    assert.throws(() => expandedWatch(SHIPPED, params), /Invalid watch window/, name);
  }
});

test('the reader refuses an answer to the earlier query, by name or by text', () => {
  const rows = answer(CANDIDATES.windowFirst, CASES.order.quads);
  const good = {query: SHIPPED.name, sparql: expandedWatch(SHIPPED, PARAMS), truncated: false, count: rows.length, rows};
  assert.equal(validateWatch(good, SHIPPED, PARAMS, NOW).length, rows.length);
  for (const change of [{query: DEFINITION.name}, {sparql: expand(DEFINITION.template)}])
    assert.throws(() => validateWatch({...good, ...change}, SHIPPED, PARAMS, NOW), /identity/);
});
