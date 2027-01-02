import {requestBatchKind, awaitsRequest, preparing} from './request-batch.mjs';
import {handoffUrl, cardRequest} from '../deck/handoff.mjs';
import {scope,readRequest as decodeRequest} from '../deck/model.mjs';
import {identity as enrolledIdentity} from '../deck/evidence.mjs';
import {ANSWER_LIMIT, MAX_ASKS, isSignedStatus, signedWords} from './signed-answers.mjs';
import {webauthnSigner} from '../deck/sign.mjs';
import {PendingWrite} from '../deck/pending.mjs';
import {PendingStore} from '../deck/storage.mjs';

// A factory a deployment may call to build readerConfig.askDecisionAdapter.
// Nothing in this repository calls it outside tests: home.mjs does not import
// or install it. home.mjs only accepts an adapter function that the deployment's
// reader config already supplies, and only when askDecisionsEnabled === true.
// The public build supplies none, so every card stays disabled with its reason.
// It composes the existing Deck signer, durable intent store and signed-write
// transport for mountAskDecision. A signed answer counts from its verified
// Decision, so no settlement port is accepted or needed here. It owns no
// store, endpoint or writer of its own, and has no unsigned fallback: a
// decision is the enrolled operator's signature or it is not offered.
// On another secure origin, only identity, boundary and the admitted curator
// read are needed: return {handoff: {url}} to the identity's HTTPS /deck/.
// This branch never opens storage, constructs a writer, or navigates.
//
// deployment = {
//   identity,          enrolled signer {signer, audience, origin, rpId, actor}
//   environment,       {secure, origin, credentials} for the WebAuthn signer
//   boundary,          Deck graph/item boundary
//   readRequest,       admitted curator read: async row => request/answer bundle
//   transport,         attested-write {challenge, commit, receipt, readback}
//   readAnswers,       optional, for handoff cards: a signedAnswersReader. It
//                      takes Ask IRIs, never request IDs. Cards drawn together
//                      share calls of up to MAX_ASKS. A missing entry is
//                      UNKNOWN. Without it a card offers the link and claims
//                      no answer.
//   readGrant,         optional, on the signing origin: see ../deck/signing-terms.mjs
//   availabilityNote,  optional plain-text note on a signing handoff card
//   openStore,         optional; defaults to the Deck PendingStore
// }
export const NOT_ADMITTED = Object.freeze({
  signer: 'Signing is off here · no signing key is registered',
  origin: 'Signing is off here · open the secure site where you registered',
  curator: 'Signing is off here · we can’t check the request',
  transport: 'Signing is off here · we can’t send a signed answer',
  boundary: 'Signing is off here · we can’t verify what this answer would authorize',
  store: 'Signing is off here · this device can’t save your answer',
  answer: 'Answer UNKNOWN · we can’t verify whether this is already answered',
  answerLimit: `Answer UNKNOWN · the answers and history of the questions read together are over the limit of ${ANSWER_LIMIT.rows} rows or ${ANSWER_LIMIT.bytes / 1024} KB`,
  ask: 'Not a typed Ask · no curated decision request exists'
});
const refuse = key => Object.freeze({enabled: false, reason: NOT_ADMITTED[key]});
const fn = (value, ...names) => !!value && names.every(name => typeof value[name] === 'function');

// One read for the cards that are drawn together, never one read per card.
const BATCH_MS = 20;
function batched(read) {
  let open;
  return async id => {
    if (!open || open.ids.size >= MAX_ASKS) {
      const batch = open = {ids: new Set()};
      batch.reply = new Promise(resolve => setTimeout(resolve, BATCH_MS)).then(() => {
        if (open === batch) open = undefined;
        return read(Object.freeze([...batch.ids]));
      });
    }
    open.ids.add(id);
    const found = await open.reply;
    if (!(found instanceof Map) || !found.has(id)) throw new Error('Answer read does not cover this Ask');
    return found.get(id);
  };
}

export function makeAskDecisionAdapter(deployment = {}) {
  const {identity, environment, boundary, readRequest, readAnswers, transport, acknowledgementReader, readGrant, openStore = PendingStore.open} = deployment ?? {};
  // Checked once per factory: a missing piece refuses every card the same way.
  let who, b, problem = null;
  let foreign = false;
  try {
    const source = new URL(environment?.origin);
    foreign = environment?.secure === true && source.protocol === 'https:' && source.origin === environment.origin && source.origin !== identity?.origin;
  } catch {}
  try {who = enrolledIdentity(identity);} catch {problem = 'signer';}
  if (!problem && !foreign && (environment?.secure !== true || environment.origin !== who.origin || !fn(environment.credentials, 'get'))) problem = 'origin';
  if (!problem && typeof readRequest !== 'function') problem = 'curator';
  if (!problem && !foreign && !fn(transport, 'challenge', 'commit', 'receipt', 'readback')) problem = 'transport';
  if (!problem) {try {b = scope(boundary);} catch {problem = 'boundary';}}
  const answersFor = typeof readAnswers === 'function' ? batched(readAnswers) : null;
  // The one curated request for this Ask as {row, id, revision, ...}, or null
  // when a complete read found none.
  const currentRequest = async (row, today) => {
    let requestRow;
    if (today) {
      const batch = await today.requests(), found = [];
      if (batch.graph !== b.requestGraph) throw new Error('Foreign request batch graph');
      for (const value of batch.rows) {
        const kind = requestBatchKind(value, row.item);
        if (kind === 'ignore') continue;
        try {
          const {requestId, revision, revisionIri, manifest, ...rest} = value;
          if (Object.keys(rest).length) throw new Error('Unexpected request batch fields');
          const candidate = {graph: b.requestGraph, requestId, currentRevision: revision, revisionIri, manifest, complete: true};
          if (decodeRequest(candidate, b).seed === row.item) found.push(candidate);
          else if (kind === 'ask') throw new Error('Request names this item but binds another');
        } catch (error) {if (kind === 'ask') throw error;}
      }
      if (found.length > 1) throw new Error('Request batch ambiguous');
      requestRow = found[0] ?? null;
    } else {
      const bundle = await readRequest(Object.freeze({...row}));
      requestRow = bundle?.complete === true && bundle.requestRow === null ? null : bundle?.requestRow;
    }
    return requestRow === null ? null : {...decodeRequest(requestRow, b), row: requestRow};
  };
  let writer;
  return async (row,today) => {
    if (problem) return refuse(problem);
    // A published request binds any item type. Without one, only a typed Ask can
    // wait for the curator; another item keeps its ordinary card.
    let published;
    if (row?.kind !== 'ask') {
      published = await currentRequest(row, today);
      if (published === null) return refuse('ask');
    }
    if (foreign) {
      // The request and the answer are separate facts. Neither read can hide or
      // stand in for the other, and only a current request can give a link.
      let unread = {code: 'answer-unknown', reason: NOT_ADMITTED.answer};
      const [current, status] = await Promise.all([
        Promise.resolve(published ?? currentRequest(row, today)).then(value => ({value}), error => ({error})),
        answersFor?.(row.item).then(value => isSignedStatus(value) && value.ask === row.item && value.state !== 'unknown' &&
          value.revision === Number(row.revision) ? value : null, failure => {
            if (failure?.code === 'reply-limit') unread = {code: 'answer-limit', reason: NOT_ADMITTED.answerLimit};
            return null;
          })
      ]);
      let {error} = current, handoff;
      if (!error) try {
        if (awaitsRequest(row, current.value)) throw preparing(row);
        if (!current.value) throw new Error('Request missing');
        const request = cardRequest(current.value.row, b, row);
        handoff = Object.freeze({url: handoffUrl(who.origin, request), ...(typeof deployment.availabilityNote === 'string' && deployment.availabilityNote ? {availabilityNote: deployment.availabilityNote} : {})});
      } catch (refusal) {error = refusal;}
      if (status === undefined) {if (error) throw error; return Object.freeze({handoff});}
      if (status === null) {
        if (error?.code === 'preparing') throw Object.assign(error, {reason: `${error.reason} · ${unread.reason}`});
        throw error ?? Object.assign(new Error('Signed answer UNKNOWN'), unread);
      }
      if (!signedWords(status)) {if (error) throw error; return Object.freeze({handoff});}
      // One request takes one decision, so a used request gives no second link.
      const used = status.answer || status.later && status.later.requestId === current.value?.id && status.later.requestRevision === current.value.revision;
      return Object.freeze({signed: status, preparing: !status.answer && error?.code === 'preparing', ...(handoff && !used ? {handoff} : {})});
    }
    if (!writer) {
      let store;
      try {store = await openStore(who, b);} catch {return refuse('store');}
      writer = new PendingWrite({identity: who, store, transport, sign: webauthnSigner(who, environment)});
    }
    const card = Object.freeze({...row});
    return Object.freeze({enabled: true, boundary: b, identity: who, writer, acknowledgementReader, readGrant, read: () => readRequest(card)});
  };
}
