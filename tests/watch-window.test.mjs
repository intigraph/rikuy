import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateWatch} from '../web/today/knowledge/watches.mjs';
import {run} from './fixtures/sparql-subset.mjs';
import {CANDIDATES, CASES, COUNTEREXAMPLES, DEFINITION, NOW, PARAMS, expand, plainPairs} from './fixtures/watch-window.mjs';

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

for (const [name, {quads, rows, count, accepted, tied}] of Object.entries(CASES)) {
  test(`watch window, ${name}: the current query returns the expected rows`, () => {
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

test('a rewrite needs its own registration: the reader refuses an answer to other query text', () => {
  const rows = answer(CANDIDATES.windowFirst, CASES.order.quads);
  assert.throws(() => validateWatch({query: DEFINITION.name, sparql: expand(CANDIDATES.windowFirst), truncated: false, count: rows.length, rows}, DEFINITION, PARAMS, NOW), /identity/);
});
