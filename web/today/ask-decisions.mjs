import {mount} from '../deck/view.mjs';
import {readRequest, scope} from '../deck/model.mjs';
import {readSelection} from '../deck/handoff.mjs';
import {readStatus} from '../deck/answer-status.mjs';
import {isSignedStatus, signedWords} from './signed-answers.mjs';
import {awaitsRequest, preparing} from './request-batch.mjs';
import {GRAPH} from './knowledge/model.mjs';

function handoffLink(document, row, handoff) {
  const url = new URL(handoff.url), selection = readSelection(url);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/deck/' ||
      selection.seed !== row.item || selection.itemRevision !== Number(row.revision) ||
      ('target' in selection && selection.target !== row.unblocks) || selection.expiresAt <= Date.now() / 1000) throw Error('Invalid signing handoff');
  const link = document.createElement('a'), nodes = [link];
  link.href = url.href; link.textContent = 'Sign on the Deck';
  if (typeof handoff.availabilityNote === 'string' && handoff.availabilityNote) {
    const note = document.createElement('p');
    note.textContent = handoff.availabilityNote;
    nodes.push(note);
  }
  return nodes;
}

// A deployment may inject an admitted signer/reader adapter.
// No factory, transport, enrollment or writer is selected in the public build.
// Resolves to {state, status, preparing} for a verified signed answer, or to undefined.
export async function mountAskDecision(root, row, adapter, onAnswers) {
  // The published request decides whether a card can be signed, not the item type.
  if (typeof adapter !== 'function') throw Error('Admitted adapter required');
  const deps = await adapter(Object.freeze({...row}));
  if (deps?.signed) {
    // Only a status that the answer reader verified in this page passes here.
    const status = deps.signed, words = signedWords(status), document = root.ownerDocument;
    if (!words || status.ask !== row.item || status.revision !== Number(row.revision) || status.answer && deps.handoff) throw Error('Signed answer does not match the displayed Ask');
    const link = deps.handoff ? handoffLink(document, row, deps.handoff) : [];
    root.replaceChildren(...[['strong', words.headline], ['p', words.detail], ['p', words.limit],
      ['p', deps.preparing && preparing(row).reason]].filter(([, text]) => text).map(([tag, text]) => {
      const node = document.createElement(tag); node.textContent = text; return node;
    }), ...link);
    return {state: words.state, status, preparing: deps.preparing === true};
  }
  if (deps?.handoff) {
    root.replaceChildren(...handoffLink(root.ownerDocument, row, deps.handoff));
    return;
  }
  // A refusing adapter states why; the card shows that reason on disabled choices.
  if (deps?.enabled !== true || typeof deps.read !== 'function') throw Object.assign(Error('Decision adapter is not admitted'), {reason: typeof deps?.reason === 'string' ? deps.reason : 'Signing not admitted on this deployment'});
  const b = scope(deps.boundary), read = deps.read;
  const checkedRead = async () => {
    const bundle = await read();
    if (bundle?.complete === true && bundle.requestRow === null && awaitsRequest(row, null)) throw preparing(row);
    const r = readRequest(bundle?.requestRow, b);
    // Target and deadline bound a new signature. A verified answer needs neither.
    const decided = bundle.rows?.length > 0 && (await readStatus(bundle, b, deps.identity)).state !== 'WAITING';
    if (!decided && r.seed === row.item && awaitsRequest(row, r, deps.now?.())) throw preparing(row);
    // The card and the answer read must show the same Ask revision, in both directions.
    if (decided && r.seed === row.item && bundle.freshItem.revision !== Number(row.revision)) throw Object.assign(Error('Answer read and card show different revisions'),
      {code: 'answer-unknown', reason: `Answer UNKNOWN · this card shows version ${row.revision}, but the answer read found version ${bundle.freshItem.revision}`});
    if (b.itemGraph !== GRAPH || b.itemPrefix !== 'https://seeds.local/item/' || r.seed !== row.item ||
        (!decided && (r.itemRevision !== Number(row.revision) ||
        (r.settlement && r.settlement.target !== row.unblocks) || (row.expires !== undefined && r.expiresAt !== Date.parse(row.expires) / 1000)))) throw Object.assign(Error('Curated decision does not match the displayed Ask'), {reason: 'Decision refused · the curated request does not match this card'});
    return bundle;
  };
  // Do not display signing controls until the exact card/request binding reads.
  const first = await checkedRead(); let initial = true;
  return mount(root, {...deps, onAnswers, onReadRefusal(error) {
    deps.onReadRefusal?.(error);
    throw error;
  }, read: async () => {
    if (initial) {initial = false; return first;}
    return checkedRead();
  }});
}
