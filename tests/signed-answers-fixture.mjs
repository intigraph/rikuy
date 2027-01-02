// A synthetic answer service for the shared signed-answer query.
import {NS, RDF_TYPE, sha256, utf8} from '../web/deck/value.mjs';
import {requestPublication, revisionIri, operationIri} from '../web/deck/model.mjs';
import {signedAnswersReader} from '../web/today/signed-answers.mjs';
import {ask, action, boundary, evidence, freshItem, make, who} from './deck-fixture.mjs';
import {query} from './signed-answers-query.mjs';

export const definition = query;
const names = definition.params.map(p => p.name);
export const answersGraph = {g: 42, creation: {tx: 7, by: 'synthetic'}};
export const manifestOf = r => requestPublication(r, boundary).datums[1].o.value;
export const requestRow = r => ({graph: boundary.requestGraph, requestId: r.id, currentRevision: r.revision, revisionIri: revisionIri(r), manifest: manifestOf(r), complete: true});

// Changes what a receipt signed. Its hash is made again, so only the meaning differs.
export async function resigned(response, change) {
  const value = structuredClone(response);
  change(value.receipt.challenge.proposal);
  value.receipt.content_hash = 'sha256:' + await sha256(utf8(JSON.stringify(value.receipt.challenge)));
  return value;
}

// One signed decision as the query and the receipt route return it.
export async function decide(r = ask, {operation = 'a', at = 1900000001, actor, ...changes} = {}) {
  const proposal = make({ask: r, freshItem: {...freshItem, seed: r.seed, revision: r.itemRevision},
    ...(r.settlement ? {freshTarget: {graph: boundary.itemGraph, seed: r.settlement.target, revision: r.settlement.targetRevision}} : {}),
    action: {...action, ...(changes.action === 'later' ? {optionLabel: null, comment: ''} : {}), ...changes, operationId: operation.repeat(64)}});
  const {response} = await evidence(proposal), nonce = operation.repeat(64), iri = 'urn:quipu:attest:' + nonce;
  response.receipt.challenge.nonce = nonce; response.receipt_iri = iri; response.receipt.recorded_at = at;
  const bytes = new TextEncoder().encode(JSON.stringify(response.receipt.challenge));
  response.receipt.content_hash = 'sha256:' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x => x.toString(16).padStart(2, '0')).join('');
  const fact = name => proposal.datums.find(d => d.p === NS + name)?.o.value;
  const type = proposal.datums.find(d => d.p === RDF_TYPE).o.value;
  const row = {ask: r.seed, decision: operationIri(nonce), decision_type: type, seed: fact('seed'), request: r.id, request_revision: r.revision, action: fact('action'), option: fact('optionLabel'),
    attestation: iri, attestation_type: 'http://aegis.gastown.local/ontology/AttestedWrite', signer: who.signer, actor: who.actor, attest_graph: boundary.answerGraph, recorded_at: at, expect: JSON.stringify(proposal.expect), manifest: manifestOf(r)};
  if (row.option === undefined) delete row.option;
  return {row, response};
}

// A closed Ask with a known signed choice. It is in every call, as the reader needs it.
const known = {...ask, id: ask.id + '-control', seed: boundary.itemPrefix + 'control'};
export const controlled = await decide(known, {operation: 'f'});
export const control = {ask: known.seed, option: 'Yes', signed_revision: 7, attestation: controlled.row.attestation};
export const proofs = {attested_only: 'https://example.test/proof/1', reader_scope: 'https://example.test/proof/2'};

// asks: {IRI: {revision, decisions}}. change(body, path) may break one reply.
export function answerService(given, {change = value => value, operators = [who], definition: served = definition, ...options} = {}) {
  const asks = {[known.seed]: {revision: 8, decisions: [controlled]}, ...given};
  const calls = [], receipts = new Map(Object.values(asks).flatMap(a => a.decisions ?? []).map(d => [d.row.attestation, d.response]));
  const request = async (address, {body}) => {
    const url = new URL(address); calls.push({path: url.pathname, body});
    if (url.pathname === '/graphs') return change({count: 1, graphs: [{iri: url.searchParams.get('graph'), class: 'committed', ...structuredClone(answersGraph)}]}, url.pathname);
    if (url.pathname === '/attest/receipt') return change(structuredClone(receipts.get('urn:quipu:attest:' + body.nonce)), url.pathname);
    let sparql = served.template;
    for (const p of served.params) sparql = sparql.replaceAll('{' + p.name + '}', body.params[p.name] ?? p.default);
    const rows = names.slice(3).map(name => body.params[name]).filter(iri => asks[iri])
      .flatMap(iri => asks[iri].decisions?.length ? asks[iri].decisions.map(d => ({...d.row, ask_revision: asks[iri].revision})) : [{ask: iri, ask_revision: asks[iri].revision}]);
    return change({query: body.name, sparql, rows, count: rows.length, truncated: false}, url.pathname);
  };
  return {calls, read: signedAnswersReader({endpoint: 'https://quipu.example.test/', request, definition: served, boundary, operators, answersGraph, control, evidence: proofs, ...options})};
}
