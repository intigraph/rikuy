import {requestBatchKind} from './request-batch.mjs';
import {handoffUrl, cardRequest} from '../deck/handoff.mjs';
import {scope,readRequest as decodeRequest} from '../deck/model.mjs';
import {identity as enrolledIdentity} from '../deck/evidence.mjs';
import {readStatus} from '../deck/answer-status.mjs';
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
//   readAnswers,       optional, for handoff cards: async requestIds => a Map
//                      from request ID to its DeckReader bundle. Cards drawn
//                      together share one call. A missing entry is UNKNOWN.
//                      Without it a card offers the link and claims no answer.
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
  ask: 'Not a typed Ask · no curated decision request exists'
});
const refuse = key => Object.freeze({enabled: false, reason: NOT_ADMITTED[key]});
const fn = (value, ...names) => !!value && names.every(name => typeof value[name] === 'function');

// One read for the cards that are drawn together, never one read per card.
const BATCH_MS = 20, BATCH_IDS = 50;
function batched(read) {
  let open;
  return async id => {
    if (!open || open.ids.size >= BATCH_IDS) {
      const batch = open = {ids: new Set()};
      batch.reply = new Promise(resolve => setTimeout(resolve, BATCH_MS)).then(() => {
        if (open === batch) open = undefined;
        return read(Object.freeze([...batch.ids]));
      });
    }
    open.ids.add(id);
    const found = await open.reply;
    if (!(found instanceof Map) || !found.has(id)) throw new Error('Answer read does not cover this request');
    return found.get(id);
  };
}

export function makeAskDecisionAdapter(deployment = {}) {
  const {identity, environment, boundary, readRequest, readAnswers, transport, acknowledgementReader, openStore = PendingStore.open} = deployment ?? {};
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
  let writer;
  return async (row,today) => {
    if (problem) return refuse(problem);
    if (row?.kind !== 'ask') return refuse('ask');
    if (foreign) {
      let bundle;
      if(today){
        const batch=await today.requests(),found=[];
        if(batch.graph!==b.requestGraph)throw new Error('Foreign request batch graph');
        const rows=batch.rows;
        for(const value of rows){
          const kind=requestBatchKind(value,row.item);
          if(kind==='ignore')continue;
          try {
            const {requestId,revision,revisionIri,manifest,...rest}=value;
            if(Object.keys(rest).length)throw new Error('Unexpected request batch fields');
            const requestRow={graph:b.requestGraph,requestId,currentRevision:revision,revisionIri,manifest,complete:true};
            const decoded=decodeRequest(requestRow,b);
            if(decoded.seed===row.item)found.push(requestRow);
          } catch(error) {if(kind==='ask')throw error;}
        }
        if(found.length!==1)throw new Error('Request batch missing or ambiguous');
        bundle={requestRow:found[0]};
      }else bundle = await readRequest(Object.freeze({...row}));
      if (readAnswers !== undefined) {
        let status;
        try {
          const curated = decodeRequest(bundle?.requestRow, b), observed = await answersFor(curated.id);
          status = await readStatus(observed, b, who);
          if (JSON.stringify(status.ask) !== JSON.stringify(curated) || status.ask.seed !== row.item) throw new Error('Answer read is for another request');
          if (status.item.revision !== Number(row.revision)) throw new Error('Answer read and card show different revisions');
        } catch (error) {
          // A request that no longer fits the card has its own clearer refusal.
          cardRequest(bundle?.requestRow, b, row);
          throw Object.assign(new Error('Signed answer UNKNOWN', {cause: error}), {code: 'answer-unknown', reason: NOT_ADMITTED.answer});
        }
        if (status.state !== 'WAITING') return Object.freeze({signed: status, boundary: b});
      }
      const request = cardRequest(bundle?.requestRow, b, row);
      return Object.freeze({handoff: Object.freeze({url: handoffUrl(who.origin, request), ...(typeof deployment.availabilityNote === 'string' && deployment.availabilityNote ? {availabilityNote: deployment.availabilityNote} : {})})});
    }
    if (!writer) {
      let store;
      try {store = await openStore(who, b);} catch {return refuse('store');}
      writer = new PendingWrite({identity: who, store, transport, sign: webauthnSigner(who, environment)});
    }
    const card = Object.freeze({...row});
    return Object.freeze({enabled: true, boundary: b, identity: who, writer, acknowledgementReader, read: () => readRequest(card)});
  };
}
