import {Unknown, NS, RDF_TYPE, exact, integer, iri, strictJson, text, typed, utf8} from '../deck/value.mjs';
import {scope, request as curatedRequest, revisionIri} from '../deck/model.mjs';
import {identity, receiptProof} from '../deck/evidence.mjs';
import {creationBinding, overLimit, NATIVE_PROVENANCE_NS} from '../deck/reader.mjs';
import {decisionWords} from '../deck/answer-status.mjs';
import {renderStored} from './stored-query.mjs';

// The shared query for signed answers. Another repository owns its text, so a
// deployment supplies the admitted definition. Nothing here registers it.
export const SIGNED_ANSWERS = 'ask_signed_answers_v1';
// Places in one call. The control Ask always takes one of them, so a caller that
// does not know it may ask for MAX_ASKS others.
const PLACES = 50;
export const MAX_ASKS = PLACES - 1;
// One reply holds the answers and the history of every Ask in the call.
export const ANSWER_LIMIT = Object.freeze({rows: 500, bytes: 262144});
const slots = Array.from({length: PLACES}, (_, i) => 'ask' + (i + 1));
const PARAMS = ['project', 'requests', 'answers', ...slots];
const ATTESTATION = /^urn:quipu:attest:[0-9a-f]{64}$/;
const admitted = new WeakSet();
export const isSignedStatus = value => admitted.has(value);
const status = value => {const result = Object.freeze(value); admitted.add(result); return result;};
const unknown = ask => status({ask, state: 'unknown'});

// The value that stands for "no question in this slot" belongs to the query. Each
// slot after the first declares it as its default; the first always holds an Ask.
// Null when one is missing or malformed.
function emptySlots(params, b) {
  try {
    return Object.fromEntries(params.slice(1 - PLACES).map(p => {
      if (iri(p.default).startsWith(b.itemPrefix)) throw new Unknown('Empty slot names an item');
      return [p.name, p.default];
    }));
  } catch {return null;}
}

// The settings that this reader cannot do without and cannot check. Null when one
// is missing, empty or malformed.
function operatorSettings(control, evidence, b) {
  try {
    exact(evidence, ['attested_only', 'reader_scope']);
    if (Object.values(evidence).some(proof => !text(proof).trim())) throw new Unknown('Operator evidence required');
    exact(control, ['ask', 'option', 'signed_revision', 'attestation']);
    if (!iri(control.ask).startsWith(b.itemPrefix) || control.ask === b.itemPrefix || !ATTESTATION.test(control.attestation)) throw new Unknown('Foreign control');
    return Object.freeze({ask: control.ask, option: text(control.option), signedRevision: integer(control.signed_revision), receiptIri: control.attestation});
  } catch {return null;}
}

// Every column has its own type. The query also returns records that lack a type
// or another detail, so that they read as unknown and never as "no decision".
// An IRI and a text with the same characters look alike in a row.
const INTEGERS = new Set(['ask_revision', 'request_revision', 'recorded_at']);
function checked(row) {
  const columns = Object.entries(row);
  if (columns.some(([name, value]) => INTEGERS.has(name) ? !Number.isSafeInteger(value) : typeof value !== 'string')) throw new Unknown('Malformed column');
  if (row.decision === undefined && columns.length !== 2) throw new Unknown('Evidence without a decision');
  return row;
}
// One decision row. Trust comes from the configuration, never from the row.
function decision(row, ask, b, operators) {
  if (!/^urn:rikuy:operation:[0-9a-f]{64}$/.test(row.decision) || !ATTESTATION.test(row.attestation)) throw new Unknown('Unattested decision');
  if (row.decision_type !== NS + 'Decision' || row.attestation_type !== NATIVE_PROVENANCE_NS + 'AttestedWrite' || row.seed !== ask) throw new Unknown('Not a signed decision on this Ask');
  const operator = operators.find(who => who.signer === row.signer && who.actor === row.actor);
  if (!operator || row.attest_graph !== b.answerGraph) throw new Unknown('Unauthorized decision');
  const requestId = iri(row.request), requestRevision = integer(row.request_revision), recordedAt = integer(row.recorded_at);
  const expect = strictJson(text(row.expect, 32768, true));
  const signedRevision = conditions(expect, {ask, id: row.decision, requestId, requestRevision}, b);
  // The comparison with its canonical text refuses repeated keys and 7.0 here.
  const manifest = curatedRequest(JSON.parse(text(row.manifest, 16384, true)), b);
  if (JSON.stringify(manifest) !== row.manifest || manifest.id !== requestId || manifest.revision !== requestRevision || manifest.seed !== ask ||
      manifest.itemRevision !== signedRevision || recordedAt >= manifest.expiresAt) throw new Unknown('Decision and request disagree');
  if (!['choose', 'later'].includes(row.action) || !manifest.actions.includes(row.action) ||
      (row.action === 'choose' ? !manifest.options.includes(row.option) : row.option !== undefined)) throw new Unknown('Undeclared choice');
  if (row.action === 'choose') sameWork(expect, manifest.settlement, ask, b);
  return {id: row.decision, attestation: row.attestation, operator, action: row.action, option: row.option, requestId, requestRevision, signedRevision, recordedAt, settlement: manifest.settlement && Object.freeze({...manifest.settlement})};
}
// The Ask revision that was signed. The request has its own, separate revision.
// Two conditions name the decision: neither it nor an answer to this request
// revision existed before. Other conditions may stand beside these five; for a
// choice, sameWork limits those on the revision of another item.
function conditions(expect, {ask, id, requestId, requestRevision}, b) {
  if (!Array.isArray(expect)) throw new Unknown('Malformed signed conditions');
  expect.forEach(e => exact(e, ['graph', 's', 'p', 'o']));
  const one = (graph, s, p, kind) => {
    const found = expect.filter(e => e.graph === graph && e.s === s && e.p === p);
    if (found.length !== 1) throw new Unknown('Missing or repeated signed condition');
    const o = found[0].o === null ? null : typed(found[0].o);
    if ((o?.kind ?? null) !== kind) throw new Unknown('Changed signed condition');
    return o?.value;
  };
  one(b.answerGraph, id, RDF_TYPE, null); one(b.answerGraph, revisionIri({id: requestId, revision: requestRevision}), NS + 'decided', null);
  if (one(b.itemGraph, ask, b.statusPredicate, 'iri') !== b.openStatus || one(b.requestGraph, requestId, NS + 'currentRevision', 'int') !== requestRevision) throw new Unknown('Foreign signed condition');
  return integer(one(b.itemGraph, ask, b.revisionPredicate, 'int'));
}
// The signature does not cover the text of the manifest, but a signed condition
// names the linked work and its revision. The manifest must name the same work, or
// none when none was signed. A Later signs this too, but no card shows its linked
// work, so only a choice is compared.
function sameWork(expect, settlement, ask, b) {
  const signed = expect.filter(e => e.graph === b.itemGraph && e.p === b.revisionPredicate && e.s !== ask);
  if (signed.length !== (settlement ? 1 : 0)) throw new Unknown('Linked work added, removed or repeated');
  if (!settlement) return;
  const [{s, o}] = signed, revision = o === null ? null : typed(o);
  if (s !== settlement.target || revision?.kind !== 'int' || revision.value !== settlement.targetRevision) throw new Unknown('Changed linked work');
}
const shown = ({attestation, action, option, requestId, requestRevision, signedRevision, recordedAt, settlement}) =>
  Object.freeze({action, option, requestId, requestRevision, signedRevision, recordedAt, settlement, receiptIri: attestation});

// {ask, state: 'unknown'} or
// {ask, state: 'answered' | 'unanswered', revision, answer, later, history}.
// History holds every other verified decision, newest first.
function classify(ask, rows, b, operators) {
  rows.forEach(checked);
  const revisions = new Set(rows.map(row => row.ask_revision)), [revision] = revisions;
  if (revisions.size !== 1) throw new Unknown('Ask is not covered or has several revisions');
  integer(revision);
  if (rows.length > 1 && rows.some(row => row.decision === undefined)) throw new Unknown('Contradictory rows');
  const all = rows.filter(row => row.decision !== undefined).map(row => decision(row, ask, b, operators));
  if (new Set(all.map(d => d.id)).size !== all.length || new Set(all.map(d => d.attestation)).size !== all.length) throw new Unknown('Repeated decision');
  if (all.some(d => d.signedRevision > revision)) throw new Unknown('Ask read is older than a decision');
  all.sort((x, y) => y.recordedAt - x.recordedAt);
  const current = all.filter(d => d.signedRevision === revision), choices = current.filter(d => d.action === 'choose');
  const laters = current.filter(d => d.action === 'later'), [answer] = choices;
  if (choices.length > 1 || answer && laters.some(d => d.recordedAt >= answer.recordedAt)) throw new Unknown('Conflicting decisions');
  const later = answer ? undefined : laters[0];
  return {claim: answer ?? later, value: {ask, state: answer ? 'answered' : 'unanswered', revision, answer: answer && shown(answer), later: later && shown(later),
    history: Object.freeze(all.filter(d => d !== answer && d !== later).map(shown))}};
}

// The configured choice is in the reply, as the answer or as history, and its Ask
// passes every check.
function showsControl(control, read) {
  try {
    const {value} = read(control.ask);
    return [value.answer, ...value.history].some(d => d?.action === 'choose' && ['option', 'signedRevision', 'receiptIri'].every(name => d[name] === control[name]));
  } catch {return false;}
}

// operators: every enrolled identity whose answers count, retired ones included.
// answersGraph: the pinned {g, creation} of the answer graph.
// control: {ask, option, signed_revision, attestation} of one choice that is known
// to be signed. Quipu gives no rows and no error for a graph that this reader may
// not see, so a reply without that choice proves nothing about any other Ask.
// evidence: {attested_only, reader_scope}, where the operator recorded the proof
// that the answer graph takes attested writes only, and that this reader may read
// all three graphs. No reply can show either one. Without control and evidence no
// request is sent.
// request: a bounded transport such as readerTransport. It parses the HTTP body,
// so it must also refuse repeated keys and inexact numbers, as strictJson does.
export function signedAnswersReader({endpoint, request, definition, boundary, operators, answersGraph, control, evidence, deadlineMs = 6000}) {
  const b = scope(boundary), origin = new URL(endpoint);
  if (origin.protocol !== 'https:' || origin.origin + '/' !== endpoint || typeof request !== 'function' || !Number.isInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 6000) throw new Unknown('Explicit bounded HTTPS reader required');
  if (definition?.name !== SIGNED_ANSWERS || typeof definition.template !== 'string' || JSON.stringify(definition.params?.map(p => [p.name, p.type])) !== JSON.stringify(PARAMS.map(name => [name, 'iri']))) throw new Unknown('Unadmitted answer query');
  const known = Array.isArray(operators) ? operators.map(identity) : [];
  if (!known.length || new Set(known.map(who => who.signer + '\n' + who.actor)).size !== known.length) throw new Unknown('Enrolled operators required');
  exact(answersGraph, ['g', 'creation']); integer(answersGraph.g);
  const pin = structuredClone(answersGraph), empty = emptySlots(definition.params, b), witness = operatorSettings(control, evidence, b);
  let graphChecked = false;
  return async asks => {
    if (!Array.isArray(asks) || !asks.length || new Set(asks).size !== asks.length || asks.some(ask => typeof ask !== 'string' || !ask.startsWith(b.itemPrefix) || ask === b.itemPrefix)) throw new Unknown('Distinct Asks required');
    asks.forEach(iri);
    if (!witness) throw new Unknown('Control or operator evidence UNKNOWN');
    const places = [...new Set([...asks, witness.ask])];
    if (places.length > PLACES) throw new Unknown('Too many Asks beside the control');
    // Without it the reply cannot be matched, so every Ask is UNKNOWN.
    if (!empty) throw new Unknown('Empty slot value UNKNOWN');
    const stop = new AbortController();
    let timer;
    const late = new Promise((_, reject) => {timer = setTimeout(() => {stop.abort(); reject(new Unknown('Answer read deadline exceeded', 'transport'));}, deadlineMs);});
    late.catch(() => {});
    const call = async (path, body, cap = ANSWER_LIMIT.bytes) => {
      const value = await Promise.race([late, request(new URL(path, endpoint).href, {body, signal: stop.signal, cap})]);
      if (utf8(JSON.stringify(value) ?? '').length > cap) throw overLimit('Answer response exceeds bound');
      return value;
    };
    try {
      // Quipu returns no rows, and no error, for a graph that it does not know.
      if (!graphChecked) {
        const found = await call('/graphs?graph=' + encodeURIComponent(b.answerGraph));
        creationBinding(found, {iri: b.answerGraph, creation: pin.creation});
        if (found.graphs[0].g !== pin.g) throw new Unknown('Replaced answer graph');
        graphChecked = true;
      }
      const params = {project: b.itemGraph, requests: b.requestGraph, answers: b.answerGraph, ...Object.fromEntries(slots.map((slot, i) => [slot, places[i] ?? empty[slot]]))};
      // An omitted slot takes the server's default, which the rendering includes.
      const sent = Object.fromEntries(Object.entries(params).slice(0, PARAMS.length - PLACES + places.length));
      const body = await call('/ask', {name: definition.name, params: sent});
      if (body?.query !== definition.name || body.sparql !== renderStored(definition, params) || body.error || ![true, false].includes(body.truncated) ||
          !Array.isArray(body.rows) || body.count !== body.rows.length) throw new Unknown('Answer coverage UNKNOWN');
      if (body.truncated || body.count > ANSWER_LIMIT.rows) throw overLimit('Answer reply is over the row limit');
      // Quipu returns a text with a language or a datatype as an object. No column
      // here has one, so the value is not taken out of it.
      const {rows} = body;
      if (rows.some(row => !places.includes(row?.ask))) throw new Unknown('Rows for another Ask');
      const read = ask => classify(ask, rows.filter(row => row.ask === ask), b, known);
      if (!showsControl(witness, read)) throw new Unknown('The control choice is not in this read');
      const result = new Map(), claims = [];
      for (const ask of asks) {
        try {
          const {claim, value} = read(ask);
          if (claim) claims.push({ask, claim, value}); else result.set(ask, status(value));
        } catch {result.set(ask, unknown(ask));}
      }
      // A current choice or Later needs its receipt, two reads at a time.
      const next = async () => {
        for (let entry; (entry = claims.shift());) {
          const {ask, claim, value} = entry;
          try {
            const nonce = claim.attestation.slice('urn:quipu:attest:'.length), response = await call('/attest/receipt', {nonce}, 131072);
            const signed = response?.receipt?.challenge?.proposal, proof = await receiptProof(response, signed, claim.operator, nonce);
            const fact = (name, kind, p = NS + name) => {
              const found = signed.datums.filter(d => d.s === claim.id && d.p === p);
              if (found.length !== 1 || found[0].o.kind !== kind) throw new Unknown('Receipt lacks an answer fact');
              return found[0].o.value;
            };
            if (signed.graph !== b.answerGraph || proof.recordedAt !== claim.recordedAt || fact('type', 'iri', RDF_TYPE) !== NS + 'Decision' || fact('seed', 'iri') !== ask || fact('request', 'iri') !== claim.requestId ||
                fact('revision', 'int') !== claim.requestRevision || fact('action', 'str') !== claim.action ||
                (claim.action === 'choose' ? fact('optionLabel', 'str') !== claim.option : signed.datums.some(d => d.p === NS + 'optionLabel')) ||
                conditions(signed.expect, {...claim, ask}, b) !== claim.signedRevision) throw new Unknown('Receipt is for another answer');
            if (claim.action === 'choose') {
              const work = claim.settlement;
              sameWork(signed.expect, work, ask, b);
              if (work ? fact('settlementTarget', 'iri') !== work.target || fact('settlementTargetRevision', 'int') !== work.targetRevision :
                signed.datums.some(d => [NS + 'settlementTarget', NS + 'settlementTargetRevision'].includes(d.p))) throw new Unknown('Receipt is for other linked work');
            }
            result.set(ask, status(value));
          } catch {result.set(ask, unknown(ask));}
        }
      };
      await Promise.all([next(), next()]);
      return result;
    } finally {clearTimeout(timer); stop.abort();}
  };
}

// Plain words for a card, or null when there is nothing signed to show.
export function signedWords(value) {
  if (!isSignedStatus(value) || value.state === 'unknown') throw new Unknown('No verified answer status');
  const found = value.answer ?? value.later ?? value.history[0];
  if (!found) return null;
  const state = value.answer ? 'ANSWERED' : value.later ? 'LATER' : 'HISTORY';
  return {state, ...decisionWords({state, ...found, revision: value.revision})};
}
