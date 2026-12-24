const localTime=value=>new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
import {Unknown, NS, sha256} from './value.mjs';
import {scope, readRequest, buildProposal} from './model.mjs';
import {identity, readAnswer, disposition} from './evidence.mjs';
import {operationIri} from './model.mjs';
import {deliveryLabel} from './acknowledgement.mjs';
import {applySettlement} from './settlement.mjs';
import {DeckRefusal, reasonCode, showReason} from './reason.mjs';

// The deployment supplies bounded admitted readers and a durable PendingWrite.
// No endpoint, raw query, credential, enrollment or automatic retry is here.
export async function mount(root, {enabled = false, boundary, identity: who, read, writer, nativeSettlement, acknowledgementReader, onAnswers, onReadRefusal, now = () => Math.floor(Date.now() / 1000)} = {}) {
  const document = root.ownerDocument;
  const node = (tag, text) => {const n = document.createElement(tag);
    if (tag === 'button') n.className = 'rk-choice';
    if (text !== undefined) n.textContent = text; return n;};
  const status = node('p', 'Preview · You can’t sign here yet.'), body = node('section');
  status.setAttribute('data-reason', 'preview'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  root.replaceChildren(status, body);
  if (enabled !== true) return;
  const b = scope(boundary), operator = identity(who);
  if (typeof read !== 'function' || !writer || JSON.stringify(identity(writer.identity)) !== JSON.stringify(operator)) throw new Unknown('Admitted reader and matching durable writer required');
  let bundle, r, admitted = [], busy = false;
  const pending = () => writer.store.get();
  const disable = () => body.querySelectorAll('button').forEach(button => button.disabled = true);
  const settle = async (result, recover = false) => {
    if (result?.state !== 'ACCEPTED') {status.setAttribute('data-reason', 'pending'); status.textContent = 'Pending · receipt or read-back UNKNOWN. Use Recover receipt; do not sign again.'; return;}
    await refresh();
    const op = result.proposal.datums.find(d => d.p === NS + 'operationId')?.o.value;
    const answer = admitted.find(a => a.operationId === op && a.receiptIri === result.proof.receiptIri);
    if (!answer) throw new Unknown('Accepted intent is not in the current reader view');
    if (r.settlement && answer.action === 'choose') {
      await applySettlement({enabled: true, native: nativeSettlement, answer, ask: r, boundary: b, recover});
      await writer.acknowledge(); await refresh();
      status.textContent = 'Decision recorded on linked work · Ask closed.';
    } else {await writer.acknowledge(); await refresh();}
  };
  const run = async operation => {
    if (busy) return;
    busy = true; root.setAttribute('aria-busy', 'true'); disable();
    try {await operation();}
    catch (error) {
      if (error instanceof DeckRefusal) {
        body.replaceChildren();
        if (onReadRefusal) onReadRefusal(error); else showReason(status, reasonCode(error), error);
      } else {status.setAttribute('data-reason', error?.kind === 'transport' ? 'pending' : 'unverified'); status.textContent = 'UNKNOWN · retained intent and source evidence need reconciliation.';}
    }
    finally {
      busy = false;
      try {await controls();} catch {disable(); status.setAttribute('data-reason', 'storage'); status.textContent = 'UNKNOWN · durable intent storage unavailable.';}
      root.setAttribute('aria-busy', 'false');
    }
  };
  async function controls() {
    let record;
    try {record = await pending();}
    catch {disable(); status.setAttribute('data-reason', 'storage'); status.textContent = 'UNKNOWN · durable intent storage unavailable.'; return;}
    body.querySelectorAll('[data-action]').forEach(button => button.disabled = busy || !!record || body.dataset.state !== 'WAITING');
    const recover = body.querySelector('[data-recover]'); if (recover) recover.disabled = busy || !record;
    const cancel = body.querySelector('[data-cancel]'); if (cancel) cancel.disabled = busy || record?.state !== 'PENDING';
    const check = body.querySelector('[data-check]'); if (check) check.disabled = busy;
  }
  async function refresh() {
    const next = await read();
    if (next?.complete !== true || !Array.isArray(next.rows) || next.rows.length > 100) throw new Unknown('Incomplete request/answer read');
    const nextRequest = readRequest(next.requestRow, b);
    const answers = await Promise.all(next.rows.map(({row, receipt}) => readAnswer(row, receipt, nextRequest, b, operator)));
    const view = disposition(answers, nextRequest, b);
    onAnswers?.(answers, nextRequest, b);
    bundle = next; r = nextRequest; admitted = answers;
    body.replaceChildren(); body.dataset.state = view.state;
    body.append(node('h1', r.title), node('p', `Revision ${r.revision} · ${view.state}`));
    if (view.state === 'ANSWERED') {
      const operation = operationIri(view.answer.operationId);
      let delivery;
      try {delivery = (await acknowledgementReader?.read(answers.map(a => operationIri(a.operationId))))?.get(operation);} catch {}
      const mark = node('p', deliveryLabel(delivery, now() * 1000));
      mark.dataset.delivery = delivery?.state ?? 'Unknown'; mark.setAttribute('aria-live', 'polite');
      body.append(mark);
      const refreshDelivery = node('button', 'Refresh delivery');
      refreshDelivery.addEventListener('click', () => run(refresh)); body.append(refreshDelivery);
    }
    const note = node('textarea'); note.maxLength = 4096; note.setAttribute('aria-label', 'Comment');
    body.append(note);
    const addAction = (label, action, optionLabel = null) => {
      const button = node('button', label); button.dataset.action = action; button.disabled = true;
      button.addEventListener('click', () => run(async () => {
        const bytes = new Uint8Array(32); crypto.getRandomValues(bytes);
        const operationId = await sha256(bytes);
        if (r.settlement && action === 'choose' && (!nativeSettlement || typeof nativeSettlement.settle !== 'function' || typeof nativeSettlement.reconcile !== 'function')) throw new Unknown('Seeds settlement is not admitted');
        const p = buildProposal({boundary: b, ask: r, freshItem: bundle.freshItem, ...(r.settlement ? {freshTarget: bundle.freshTarget} : {}), signer: operator.signer, action: {operationId, action, optionLabel, comment: note.value}, now: now()});
        status.textContent = 'Waiting for your authenticator. A lost response stays pending.';
        await settle(await writer.submit(p, r.expiresAt));
      }));
      body.append(button);
    };
    if (r.actions.includes('choose')) for (const choice of r.options) addAction(choice, 'choose', choice);
    if (r.actions.includes('later')) addAction('Later', 'later');
    if (r.actions.includes('comment')) addAction('Add comment', 'comment');
    const recover = node('button', 'Recover receipt'); recover.dataset.recover = ''; recover.disabled = true;
    recover.addEventListener('click', () => run(async () => settle(await writer.reconcile(), true)));
    const cancel = node('button', 'Cancel unsigned attempt'); cancel.dataset.cancel = ''; cancel.disabled = true;
    cancel.addEventListener('click', () => run(async () => {await writer.cancelUnsigned(); await refresh();}));
    body.append(recover, cancel);
    if (r.settlement && view.state === 'ANSWERED') {
      const check = node('button', 'Check linked ruling'); check.dataset.check = '';
      check.addEventListener('click', () => run(async () => {
        await applySettlement({enabled: true, native: nativeSettlement, answer: view.answer, ask: r, boundary: b, recover: true});
        status.textContent = 'Decision recorded on linked work · Ask closed.';
      }));
      body.append(check);
    }
    for (const comment of view.comments) body.append(node('p', `${comment.actor} · ${localTime(comment.recordedAt * 1000)}: ${comment.text}`));
    status.setAttribute('data-reason', view.state.toLowerCase());
    status.textContent = view.state === 'WAITING' ? 'Waiting for a decision.' : view.state === 'LATER' ? 'Saved for later.' : r.settlement ? 'Decision signed · linked work has not been confirmed.' : `Answered · ${view.answer.actor} · ${localTime(view.answer.recordedAt * 1000)}`;
    await controls();
  }
  try {await refresh();}
  catch (error) {body.replaceChildren(); if (onReadRefusal) onReadRefusal(error); else showReason(status, reasonCode(error), error);}
}
