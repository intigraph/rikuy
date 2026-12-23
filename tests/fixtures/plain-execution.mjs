// Offline only. The caller supplies simulated operator and transaction provenance
// separately from the projected facts. No field in a fact authenticates its writer.
import {disposition} from '../../web/deck/evidence.mjs';
import {exact, integer} from '../../web/deck/value.mjs';
import {boundary, who} from '../deck-fixture.mjs';

const ontology = 'https://example.test/ontology/';
const graph = 'https://example.test/executions';
const unknown = Object.freeze({state: 'UNKNOWN'});

function utc(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value) ||
      new Date(value).toISOString() !== value.replace('Z', '.000Z')) return NaN;
  return Date.parse(value);
}

function consistent(outcome, signed, result, refusal) {
  switch (outcome) {
    case 'succeeded': return result === signed + 1 && refusal === false;
    case 'failed': return result === signed && refusal === true;
    case 'refused-stale-revision': return result > signed && refusal === false;
    default: return false;
  }
}

// One receipt-scoped snapshot. Replaying the same snapshot is harmless.
// Multiple records, even at different times, cannot establish uniqueness.
export function projectPlainExecution(request, answers, session, snapshot, now) {
  try {
    if (session.authenticated !== true || session.operator !== who.actor || session.origin !== who.origin ||
        request.settlement !== undefined) return unknown;
    const {answer} = disposition(answers, request, boundary);
    if (answer?.action !== 'choose' || answer.actor !== session.operator ||
        answer.proposal.signer !== who.signer || request.itemRevision >= Number.MAX_SAFE_INTEGER ||
        !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,255}$/.test(answer.seed.slice(boundary.itemPrefix.length))) return unknown;

    const {origin, receipt, checkedAt, validUntil, complete, stale, transactions} = snapshot;
    const checked = utc(checkedAt), expires = utc(validUntil);
    if (origin !== session.origin || receipt !== answer.receiptIri || complete !== true || stale !== false ||
        !Number.isSafeInteger(now) || !(checked <= now && now < expires && now - checked < 300000) ||
        !Array.isArray(transactions) || transactions.length !== 1) return unknown;

    const [tx] = transactions;
    if (tx.authenticated !== true || tx.principal !== 'urn:example:executor' || tx.graph !== graph ||
        tx.complete !== true || integer(tx.id) <= answer.tx ||
        !Array.isArray(tx.records) || tx.records.length !== 1) return unknown;
    const [record] = tx.records;
    exact(record, ['subject', 'type', 'decisionReceipt', 'decisionItem', 'decisionItemRevision',
      'targetPredicate', 'executionOutcome', 'resultItemRevision', 'executedAt']);
    const {decisionItem, decisionItemRevision, targetPredicate, executionOutcome, resultItemRevision, executedAt} = record;
    const at = utc(executedAt);
    if (record.subject !== ontology + 'decision-execution-' + answer.nonce ||
        record.type !== ontology + 'DecisionExecution' || record.decisionReceipt !== receipt ||
        decisionItem !== answer.seed || decisionItemRevision !== request.itemRevision ||
        targetPredicate !== 'https://schema.org/keywords' || !(answer.recordedAt * 1000 <= at && at <= checked) ||
        !consistent(executionOutcome, decisionItemRevision, integer(resultItemRevision), tx.definiteRefusal)) return unknown;

    return Object.freeze({receipt, item: decisionItem, itemRevision: decisionItemRevision, target: answer.seed,
      targetPredicate, state: executionOutcome, revision: resultItemRevision, at: executedAt});
  } catch {
    return unknown;
  }
}
