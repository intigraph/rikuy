import {requestBatchKind} from './request-batch.mjs';
import {handoffUrl, cardRequest} from '../deck/handoff.mjs';
import {scope,readRequest as decodeRequest} from '../deck/model.mjs';
import {identity as enrolledIdentity} from '../deck/evidence.mjs';
import {webauthnSigner} from '../deck/sign.mjs';
import {PendingWrite} from '../deck/pending.mjs';
import {PendingStore} from '../deck/storage.mjs';

// A factory a deployment may call to build readerConfig.askDecisionAdapter.
// Nothing in this repository calls it outside tests: home.mjs does not import
// or install it. home.mjs only accepts an adapter function that the deployment's
// reader config already supplies, and only when askDecisionsEnabled === true.
// The public build supplies none, so every card stays disabled with its reason.
// It composes the existing Deck signer, durable intent store, signed-write
// transport and native Seeds settlement for mountAskDecision. It owns no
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
//   nativeSettlement,  trusted Seeds port {settle, reconcile}
//   availabilityNote,  optional plain-text note on a signing handoff card
//   openStore,         optional; defaults to the Deck PendingStore
// }
export const NOT_ADMITTED = Object.freeze({
  signer: 'Signing not admitted on this deployment · no enrolled signer',
  origin: 'Signing not admitted on this deployment · this page is not the enrolled secure origin',
  curator: 'Signing not admitted on this deployment · no admitted curator read',
  transport: 'Signing not admitted on this deployment · no admitted signed-write transport',
  settlement: 'Signing not admitted on this deployment · no native Seeds settlement',
  boundary: 'Signing not admitted on this deployment · decision boundary not admitted',
  store: 'Signing not admitted on this deployment · durable intent storage unavailable',
  ask: 'Not a typed Ask · no curated decision request exists'
});
const refuse = key => Object.freeze({enabled: false, reason: NOT_ADMITTED[key]});
const fn = (value, ...names) => !!value && names.every(name => typeof value[name] === 'function');

export function makeAskDecisionAdapter(deployment = {}) {
  const {identity, environment, boundary, readRequest, transport, nativeSettlement, acknowledgementReader, openStore = PendingStore.open} = deployment ?? {};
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
  if (!problem && !foreign && !fn(nativeSettlement, 'settle', 'reconcile')) problem = 'settlement';
  if (!problem) {try {b = scope(boundary);} catch {problem = 'boundary';}}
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
      const request = cardRequest(bundle?.requestRow, b, row);
      return Object.freeze({handoff: Object.freeze({url: handoffUrl(who.origin, request), ...(typeof deployment.availabilityNote === 'string' && deployment.availabilityNote ? {availabilityNote: deployment.availabilityNote} : {})})});
    }
    if (!writer) {
      let store;
      try {store = await openStore(who, b);} catch {return refuse('store');}
      writer = new PendingWrite({identity: who, store, transport, sign: webauthnSigner(who, environment)});
    }
    const card = Object.freeze({...row});
    return Object.freeze({enabled: true, boundary: b, identity: who, writer, nativeSettlement, acknowledgementReader, read: () => readRequest(card)});
  };
}
