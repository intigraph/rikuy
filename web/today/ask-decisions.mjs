import {mount} from '../deck/view.mjs';
import {readRequest, scope} from '../deck/model.mjs';
import {readSelection} from '../deck/handoff.mjs';
import {answerStatus, answerWords, readStatus} from '../deck/answer-status.mjs';
import {GRAPH} from './knowledge/model.mjs';

// A deployment may inject an admitted signer/reader adapter.
// No factory, transport, enrollment or writer is selected in the public build.
// Resolves to the state of a verified signed answer, or to undefined.
export async function mountAskDecision(root, row, adapter, onAnswers) {
  if (row.kind !== 'ask' || typeof adapter !== 'function') throw Error('Typed Ask and admitted adapter required');
  const deps = await adapter(Object.freeze({...row}));
  if (deps?.signed) {
    // Only answers that readAnswer admitted in this page pass this second check.
    const {answers, ask, item} = deps.signed, status = answerStatus(answers, ask, deps.boundary, item);
    if (status.state === 'WAITING' || ask.seed !== row.item || item.revision !== Number(row.revision)) throw Error('Signed answer does not match the displayed Ask');
    const words = answerWords(status), document = root.ownerDocument;
    root.replaceChildren(...[['strong', words.headline], ['p', words.detail], ['p', words.limit]].filter(([, text]) => text).map(([tag, text]) => {
      const node = document.createElement(tag); node.textContent = text; return node;
    }));
    if (status.state !== 'HISTORY') onAnswers?.(answers, ask, deps.boundary);
    return status.state;
  }
  if (deps?.handoff) {
    const url = new URL(deps.handoff.url);
    const selection = readSelection(url);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/deck/' ||
        selection.seed !== row.item || selection.itemRevision !== Number(row.revision) ||
        ('target' in selection && selection.target !== row.unblocks) || selection.expiresAt <= Date.now() / 1000) throw Error('Invalid signing handoff');
    const link = root.ownerDocument.createElement('a');
    link.href = url.href; link.textContent = 'Sign on the Deck';
    root.replaceChildren(link);
    if (typeof deps.handoff.availabilityNote === 'string' && deps.handoff.availabilityNote) {
      const note = root.ownerDocument.createElement('p');
      note.textContent = deps.handoff.availabilityNote;
      root.append(note);
    }
    return;
  }
  // A refusing adapter states why; the card shows that reason on disabled choices.
  if (deps?.enabled !== true || typeof deps.read !== 'function') throw Object.assign(Error('Decision adapter is not admitted'), {reason: typeof deps?.reason === 'string' ? deps.reason : 'Signing not admitted on this deployment'});
  const b = scope(deps.boundary), read = deps.read;
  const checkedRead = async () => {
    const bundle = await read(), r = readRequest(bundle?.requestRow, b);
    // Target and deadline bound a new signature. A verified answer needs neither.
    const decided = bundle.rows?.length > 0 && (await readStatus(bundle, b, deps.identity)).state !== 'WAITING';
    if (b.itemGraph !== GRAPH || b.itemPrefix !== 'https://seeds.local/item/' || r.seed !== row.item ||
        (decided ? bundle.freshItem.revision < Number(row.revision) : r.itemRevision !== Number(row.revision) ||
        (r.settlement && r.settlement.target !== row.unblocks) || (row.expires !== undefined && r.expiresAt !== Date.parse(row.expires) / 1000))) throw Object.assign(Error('Curated decision does not match the displayed Ask'), {reason: 'Decision refused · the curated request does not match this card'});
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
