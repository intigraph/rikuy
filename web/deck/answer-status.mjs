import {Unknown, exact, integer, iri} from './value.mjs';
import {scope, request, readRequest} from './model.mjs';
import {identity, readAnswer, disposition} from './evidence.mjs';

// The one meaning of "answered". It needs the verified Decision in the answer
// graph, this exact Ask, and the revision the Ask has now. It does not need a
// second target, a settlement or a closed item, and it never proves any of them.
//
// WAITING   no decision for this request
// ANSWERED  a verified choice for the revision the Ask has now
// LATER     a verified Later for the revision the Ask has now
// HISTORY   a verified decision for an earlier revision; the Ask changed since
//
// The request's own revision is a different number and never stands in for the
// Ask's. A closed Ask has moved past the revision that was signed, so its answer
// is HISTORY. Partial, stale, foreign or conflicting evidence throws Unknown.
export function answerStatus(answers, ask, boundary, item) {
  const b = scope(boundary), r = request(ask, b), view = disposition(answers, r, b);
  exact(item, ['graph', 'seed', 'revision', 'status']);
  integer(item.revision); iri(item.status);
  if (item.graph !== b.itemGraph || item.seed !== r.seed) throw new Unknown('Item read is for another Ask');
  if (item.revision < r.itemRevision) throw new Unknown('Item read is older than the request');
  // The Ask revision must agree in the curated manifest and the signed condition.
  if (view.answer) {
    const bound = view.answer.proposal.expect.filter(e => e.graph === b.itemGraph && e.s === r.seed && e.p === b.revisionPredicate);
    if (bound.length !== 1 || bound[0].o?.kind !== 'int' || bound[0].o.value !== r.itemRevision) throw new Unknown('Signed Ask revision is unproven');
  }
  const current = item.revision === r.itemRevision;
  if (view.state === 'WAITING' && (!current || item.status !== b.openStatus)) throw new Unknown('Changed or closed item without a verified decision');
  return Object.freeze({state: current ? view.state : 'HISTORY', answer: view.answer, comments: view.comments, answers, ask: r, item: Object.freeze({...item})});
}

// Verify one bounded reader bundle from its receipts. A field that says
// "answered" or "verified" in the bundle itself is never read.
export async function readStatus(bundle, boundary, operator) {
  const b = scope(boundary), who = identity(operator);
  if (bundle?.complete !== true || !Array.isArray(bundle.rows) || bundle.rows.length > 100) throw new Unknown('Incomplete request/answer read');
  const r = readRequest(bundle.requestRow, b);
  const answers = await Promise.all(bundle.rows.map(({row, receipt}) => readAnswer(row, receipt, r, b, who)));
  return answerStatus(answers, r, b, bundle.freshItem);
}

const localTime = seconds => new Date(seconds * 1000).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'});
const LIMIT = 'This records the answer only. It does not show that the task is closed or that the work is done.';

// Plain words for a decision, shared by the Deck and the Brief card. No signer,
// receipt or signed content is shown.
export function decisionWords({state, action, option, recordedAt, signedRevision, revision, by = ''}) {
  const choice = action === 'later' ? 'Later' : option, signed = `Signed ${by && `by ${by} `}on ${localTime(recordedAt)} for version ${signedRevision}.`;
  if (state === 'HISTORY') return {headline: `Earlier answer: ${choice}`, detail: `${signed} The question is now at version ${revision}, so this answer is history and does not count for that version.`, limit: LIMIT};
  if (state === 'LATER') return {headline: 'Saved for later', detail: `${signed} The question stays open.`, limit: ''};
  return {headline: `Answered: ${choice}`, detail: signed, limit: LIMIT};
}
export function answerWords({state, answer, ask, item}) {
  if (!answer) throw new Unknown('No verified decision to describe');
  return decisionWords({state, action: answer.action, option: answer.optionLabel, recordedAt: answer.recordedAt, signedRevision: ask.itemRevision, revision: item.revision, by: answer.actor});
}
