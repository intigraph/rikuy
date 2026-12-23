import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {askChoices} from './ask-choices.mjs';
import {choiceEvidence} from './asks/model.mjs';
import {askExcerpts, headingAsk, headingLabels} from '../../tests/ask-excerpts.mjs';

const {cases: shared} = JSON.parse(readFileSync(new URL('../../tests/fixtures/ask-choice-cases.json', import.meta.url), 'utf8'));
const labels = r => r.choices.filter(c => c.action === 'choose').map(c => c.label);
const rec = r => r.choices.filter(c => c.recommended).map(c => c.label);

test('numbered OPTIONS with a numbered REC mark exactly one choice', () => {
  const r = askChoices({title: 'ASK Stiwi: which store?', options: ' (1) Keep the current store (2) Move to the shared applier (3) Defer a week\nREC: (2) because it removes a second copy', rec: '(2) because it removes a second copy'});
  assert.equal(r.source, 'options');
  assert.deepEqual(labels(r), ['Keep the current store', 'Move to the shared applier', 'Defer a week']);
  assert.deepEqual(rec(r), ['Move to the shared applier']);
  assert.equal(r.recommended, 'choose-2-move-to-the-shared-applier');
  assert.deepEqual(r.why, ['Recommended: because it removes a second copy']);
});

test('lettered OPTIONS on one line with a "option B" REC', () => {
  const r = askChoices({options: 'A) Ship behind the flag B) Ship on by default C) Hold', rec: 'option B — the flag is already tested'});
  assert.deepEqual(labels(r), ['Ship behind the flag', 'Ship on by default', 'Hold']);
  assert.deepEqual(rec(r), ['Ship on by default']);
});

test('colon-lettered OPTIONS stop at an inline REC', () => {
  const r = askChoices({options: 'A: rotate now; B: rotate at the window REC: A', rec: 'A'});
  assert.deepEqual(labels(r), ['rotate now', 'rotate at the window']);
  assert.deepEqual(rec(r), ['rotate now']);
});

test('pipe-separated OPTIONS with a label REC', () => {
  const r = askChoices({options: 'Blue | Green', rec: 'Blue'});
  assert.deepEqual(labels(r), ['Blue', 'Green']);
  assert.deepEqual(rec(r), ['Blue']);
});

test('title "(a / b / c)" form when no OPTIONS were recorded', () => {
  const r = askChoices({title: 'ASK Stiwi: merge the readers (yes / no / split)', rec: 'split'});
  assert.equal(r.source, 'title');
  assert.deepEqual(labels(r), ['yes', 'no', 'split']);
  assert.deepEqual(rec(r), ['split']);
});

test('fallback Yes / No with Later and Comment always present', () => {
  const r = askChoices({title: 'ASK Stiwi: approve the rollout?'});
  assert.equal(r.source, 'fallback');
  assert.deepEqual(r.choices.map(c => c.id), ['choose-1-yes', 'choose-2-no', 'later', 'comment']);
  assert.equal(r.recommended, null);
  assert.deepEqual(r.why, []);
});

test('fallback REC "yes" marks Yes; default becomes the second why line', () => {
  const r = askChoices({title: 'Approve?', rec: 'Yes, it is reversible', default: 'Keep the current setting'});
  assert.deepEqual(rec(r), ['Yes']);
  assert.deepEqual(r.why, ['Recommended: Yes, it is reversible', 'If unanswered: Keep the current setting']);
});

test('compact, comma, marked and bulleted choices keep their labels and identifiers', () => {
  for (const options of ['Yes/No/Request changes', 'Yes / No/Request changes', 'Yes, No, Request changes', 'A) Yes B) No C) Request changes', '\n- Yes\n- No\n- Request changes']) {
    const parsed = askChoices({options});
    assert.deepEqual(labels(parsed), ['Yes', 'No', 'Request changes']);
    assert.deepEqual(parsed.choices.map(c => c.id), ['choose-1-yes', 'choose-2-no', 'choose-3-request-changes', 'later', 'comment']);
  }
  assert.deepEqual(labels(askChoices({options:'Approve/Reject/Request changes'})), ['Approve', 'Reject', 'Request changes']);
  assert.deepEqual(labels(askChoices({title:'Approve? (Yes/No/Request changes)'})), ['Yes', 'No', 'Request changes']);
});

test('ambiguous evidence never falls through to a title list or a partial choice', () => {
  for (const options of ['(1) only one choice', '(2) starts late (3) then this', 'A) Yes B) No D) Skip',
    'See the notes for details (none recorded)', 42, '   ', 'Yes | | No', 'Yes | No | no', 'Yes | Later',
    'Yes / No | Review', 'Yes / No /', 'x'.repeat(121) + ' | Short', ' Yes | No'.padEnd(280),
    Array.from({length: 9}, (_, i) => 'opt' + i).join(' | ')]) {
    const parsed = askChoices({options, title:'Approve? (Yes / No)'});
    assert.equal(parsed.source, 'unknown', String(options));
    assert.deepEqual(parsed.choices, []);
  }
});

test('an ambiguous or unmatched REC marks nothing', () => {
  assert.deepEqual(rec(askChoices({options: 'Blue | Green', rec: 'Blue or Green, either works'})), []);
  assert.deepEqual(rec(askChoices({options: 'Blue | Green', rec: 'Red'})), []);
  assert.deepEqual(rec(askChoices({options: '(1) a (2) b', rec: '(5)'})), []);
});

test('REC maps to at most one choice and ids are deterministic', () => {
  const input = {options: 'Yes | Yes, later | No', rec: 'Yes, later is safer'};
  const r = askChoices(input);
  assert.equal(r.choices.filter(c => c.recommended).length, 1);
  assert.deepEqual(rec(r), ['Yes, later']);
  assert.deepEqual(askChoices(input), r);
  assert.equal(new Set(r.choices.map(c => c.id)).size, r.choices.length);
});

test('dashes inside separated labels do not start a marked list', () => {
  assert.deepEqual(labels(askChoices({options: 'Plan A — go | Plan B — stop'})), ['Plan A — go', 'Plan B — stop']);
  assert.deepEqual(labels(askChoices({options: 'Plan B — go, Plan C — stop'})), ['Plan B — go', 'Plan C — stop']);
});

test('two RECs that name different choices mark nothing', () => {
  assert.deepEqual(rec(askChoices({options: 'A — Ship B — Hold\nREC: B', rec: 'A'})), []);
  assert.deepEqual(rec(askChoices({options: 'A — Ship B — Hold\nREC: B', rec: 'B'})), ['Hold']);
});

test('unspaced slashes in a title parenthetical are not choices', () => {
  for (const title of ['ASK Stiwi: fix the import (web/today/home.mjs)', 'Open (web/today/home)', 'ASK Stiwi: keep the rule (and/or)', 'ASK Stiwi: split the cards (3/3/2)']) {
    const r = askChoices({title});
    assert.equal(r.source, 'fallback', title);
    assert.deepEqual(labels(r), ['Yes', 'No'], title);
  }
});

for (const file of ['items', 'item']) {
  const {template} = JSON.parse(readFileSync(new URL(`./asks/${file}.json`, import.meta.url), 'utf8'));
  const card = (desc, notes) => askChoices({title: 'Approve?', ...choiceEvidence(askExcerpts(template, {desc, notes}))});

  test(`${file} query: every shared case yields its recorded excerpts and choices`, () => {
    for (const {name, title = 'Approve?', text, excerpts, expected} of shared) {
      for (const source of [{desc: text}, {notes: text}]) {
        const found = askExcerpts(template, source);
        if (source.desc) assert.deepEqual(found, excerpts, name);
        const parsed = askChoices({title, ...choiceEvidence(found)});
        assert.equal(parsed.source, expected.source, name);
        assert.deepEqual(labels(parsed), expected.choices, name);
        assert.deepEqual(rec(parsed), expected.recommended === null ? [] : [expected.recommended], name);
        assert.equal(parsed.choices.length, expected.choices.length && expected.choices.length + 2, name);
        if (expected.why) assert.deepEqual(parsed.why, expected.why, name);
        // A writer may pass the raw excerpts without the reader's trimming.
        assert.deepEqual(askChoices({title, ...found}), parsed, name);
      }
    }
  });

  test(`${file} query: a bare OPTIONS heading keeps every recorded choice`, () => {
    for (const parsed of [card(headingAsk), card(undefined, headingAsk), card(headingAsk.slice(headingAsk.indexOf('OPTIONS'))),
      card('Which options: see below.\n' + headingAsk), card(headingAsk.replace('OPTIONS\n', 'OPTIONS:\n'))]) {
      assert.equal(parsed.source, 'options');
      assert.deepEqual(labels(parsed), headingLabels);
      assert.deepEqual(rec(parsed), headingLabels.slice(0, 1));
      assert.deepEqual(parsed.choices.map(c => c.id), ['choose-1-merge-the-sample-change-after-it', 'choose-2-don-t-merge-the-sample-tests-the', 'choose-3-ask-for-changes', 'later', 'comment']);
    }
    assert.deepEqual(labels(card('OPTIONS: Yes | No | Request changes\nREC: No')), ['Yes', 'No', 'Request changes']);
  });

  test(`${file} query: only an Ask without an options field falls back to Yes / No`, () => {
    assert.equal(card('Approve the sample? It is optional.').source, 'fallback');
    assert.equal(card().source, 'fallback');
    for (const text of ['OPTIONS', 'OPTIONS\n\nREC: A', 'Options (pick one)\nA. x\nB. y', 'OPTIONS\r\nA. x\r\nB. y', '## Options\nA. x\nB. y',
      '**OPTIONS**\nA. x\nB. y', 'OPTIONS: Yes | No\nOPTIONS\nA. x\nB. y', 'OPTIONS\nA. x\nC. y', 'OPTIONS\nA. ' + 'x'.repeat(90) + '\nB. ' + 'y'.repeat(90) + '\nC. ' + 'z'.repeat(90)])
      assert.equal(card(text).source, 'unknown', text);
  });
}
