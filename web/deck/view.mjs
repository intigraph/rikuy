const localTime=value=>new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
import {Unknown, NS, sha256} from './value.mjs';
import {scope, buildProposal, operationIri} from './model.mjs';
import {identity} from './evidence.mjs';
import {readStatus, answerWords} from './answer-status.mjs';
import {deliveryLabel} from './acknowledgement.mjs';
import {recommendation, recommendationWords, readTerms, termsWords, passkeyWords, zonedTime} from './signing-terms.mjs';
import {DeckRefusal, reasonCode, showReason} from './reason.mjs';

// The deployment supplies bounded admitted readers and a durable PendingWrite.
// No endpoint, raw query, credential, enrollment or automatic submission is here.
export async function mount(root, {enabled = false, boundary, identity: who, read, writer, acknowledgementReader, readGrant, onAnswers, onReadRefusal, now = () => Math.floor(Date.now() / 1000)} = {}) {
  const document = root.ownerDocument;
  const node = (tag, text) => {const n = document.createElement(tag);
    if (tag === 'button') n.className = 'rk-choice';
    if (text !== undefined) n.textContent = text; return n;};
  const status = node('p', 'Preview only — open a decision from the brief to sign it.'), body = node('section');
  status.setAttribute('data-reason', 'preview'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  root.replaceChildren(status, body);
  if (enabled !== true) return;
  const b = scope(boundary), operator = identity(who);
  if (typeof read !== 'function' || !writer || JSON.stringify(identity(writer.identity)) !== JSON.stringify(operator)) throw new Unknown('Admitted reader and matching durable writer required');
  let bundle, r, terms, admitted = [], busy = false;
  let observedNonce, lostAttempt = false, timer, checking, looks = 0, deadline;
  let limited;
  const retryHint = ({seconds}) => 'Too many attempts just now, try again ' + (seconds ? 'in ' + seconds + ' seconds' : 'in a moment');
  const baseWriter = writer;
  const pending = () => writer.store.get();
  const disable = () => body.querySelectorAll('button').forEach(button => button.disabled = true);
  const storageError = error => {
    disable();
    if (error?.kind === 'storage-blocked') return showReason(status, reasonCode(error));
    status.setAttribute('data-reason', 'storage');
    status.textContent = 'UNKNOWN — allow browser storage and reopen this decision before signing.';
  };
  // The verified read-back of the signed answer ends custody of the intent.
  // Nothing here waits for, sends or infers a change to the Ask itself.
  const confirm = async result => {
    clearTimeout(timer);
    limited = result?.limited;
    if (result === null) lostAttempt = true;
    if (result?.state === 'REFUSED' || result?.state === 'GRANT_ENDED') observedNonce = undefined;
    if (result?.nonce) observedNonce = result.nonce;
    if (result?.state === 'GRANT_ENDED') {
      terms = {...terms, blocked: true};
      status.setAttribute('data-reason', 'grant-ended');
      status.textContent = 'Signing is not possible right now, the permission for it has ended. Nothing was saved.';
      return;
    }
    if (result?.state === 'LIMITED') {
      status.setAttribute('data-reason', 'limited');
      status.textContent = retryHint(result);
      return;
    }
    if (result?.state === 'REFUSED') {
      status.setAttribute('data-reason', 'refused');
      status.textContent = 'Signing time ran out. Nothing was saved. Choose again.';
      return;
    }
    if (result?.state === 'UNKNOWN' && (result.delay || result.grantEnded)) {
      if (result.wait !== undefined) deadline = performance.now() + result.wait * 1000;
      return;
    }
    if (result?.state !== 'ACCEPTED') {status.setAttribute('data-reason', 'pending'); status.textContent = 'Delivery is unknown — do not sign again.'; return;}
    await refresh();
    const op = result.proposal.datums.find(d => d.p === NS + 'operationId')?.o.value;
    const answer = admitted.find(a => a.operationId === op && a.receiptIri === result.proof.receiptIri);
    if (!answer) throw new Unknown('Accepted intent is not in the current reader view');
    await writer.acknowledge(result.nonce); observedNonce = undefined; await refresh();
  };
  const run = async operation => {
    if (busy) return;
    busy = true; root.setAttribute('aria-busy', 'true'); disable();
    try {await operation();}
    catch (error) {
      if (error instanceof DeckRefusal) {
        body.replaceChildren();
        if (onReadRefusal) onReadRefusal(error); else showReason(status, reasonCode(error), error);
      } else {status.setAttribute('data-reason', error?.kind === 'transport' ? 'pending' : 'unverified'); status.textContent = 'UNKNOWN — reopen this decision from the brief to check what was saved.';}
    }
    finally {
      busy = false;
      try {await controls();} catch (error) {storageError(error);}
      root.setAttribute('aria-busy', 'false');
    }
  };
  function schedule(record, recover) {
    if (checking !== record.nonce) {
      checking = record.nonce;
      looks = 0;
      deadline ??= performance.now() + 306000;
    }
    recover.textContent = 'Check again';
    status.setAttribute('data-reason', record.grantEnded ? 'grant-ended' : 'checking');
    const prefix = record.grantEnded ? 'Signing permission has ended. ' : 'Too many attempts just now. ';
    if (looks >= 5) {
      status.textContent = prefix + 'Delivery is unknown. Check again without signing.';
      return;
    }
    const remaining = Math.ceil((deadline - performance.now()) / 1000);
    const delay = record.delay ?? 5;
    const seconds = remaining > 0 ? Math.min(remaining, looks === 4 ? remaining : delay) : delay;
    status.textContent = prefix + 'Checking whether your answer arrived, next look in ' + seconds + ' seconds.';
    recover.disabled = true;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!recover.isConnected || !root.contains(recover)) return;
      looks++;
      run(async () => confirm(await writer.reconcile(record.nonce)));
    }, seconds * 1000);
  }
  async function controls() {
    let record;
    try {record = await pending();}
    catch (error) {storageError(error); return;}
    // Another tab may have finished or replaced the attempt, even while
    // reconciliation was reading its receipt. Never reuse the old WAITING view.
    if (lostAttempt || (observedNonce && observedNonce !== record?.nonce)) {
      disable();
      lostAttempt = true;
      checking = deadline = undefined;
      try {await refresh();}
      catch {
        status.setAttribute('data-reason', 'unverified');
        status.textContent = 'UNKNOWN — reopen this decision from the brief to check what was saved.';
        return;
      }
      limited = undefined;
      lostAttempt = false;
      record = await pending();
    }
    observedNonce = record?.nonce;
    if (record && !busy && body.querySelector('[data-recover]')) {
      status.setAttribute('data-reason', 'pending');
      status.textContent = record.state === 'PENDING'
        ? 'Nothing was sent — choose “Discard draft” to start again.'
        : record.state === 'ACCEPTED'
          ? 'Your answer is signed — choose “Check status” to verify the result.'
          : 'Delivery is unknown — choose “Check status” without signing again.';
    }
    body.querySelectorAll('[data-action]').forEach(button => button.disabled = busy || !!record || body.dataset.state !== 'WAITING' || terms.blocked);
    const recover = body.querySelector('[data-recover]'); if (recover) recover.disabled = busy || !record;
    if (recover && !busy && record && limited) {
      recover.textContent = 'Check status';
      status.textContent = retryHint(limited) + '. ' + status.textContent;
    } else if (recover && !busy && record?.state === 'UNKNOWN' && (record.delay || record.grantEnded)) schedule(record, recover);
    const cancel = body.querySelector('[data-cancel]'); if (cancel) cancel.disabled = busy || record?.state !== 'PENDING';
  }
  async function refresh() {
    const next = await read();
    const view = await readStatus(next, b, operator), {answers, ask: nextRequest} = view;
    // An expired request takes no new answer. A verified answer outlives it.
    if (view.state === 'WAITING' && now() >= nextRequest.expiresAt) throw new DeckRefusal('expired', {request: nextRequest});
    const waiting = view.state === 'WAITING';
    let nextTerms = waiting ? await readTerms(readGrant, nextRequest, b, operator, now) : null;
    if ((lostAttempt || terms?.blocked) && nextTerms?.state === 'unavailable') nextTerms = {...nextTerms, blocked: true};
    if (view.state !== 'HISTORY') onAnswers?.(answers, nextRequest, b);
    writer = baseWriter.forRequest?.(nextRequest, {read, boundary: b}) ?? baseWriter;
    bundle = next; r = nextRequest; terms = nextTerms; admitted = answers;
    body.replaceChildren(); body.dataset.state = view.state;
    body.append(node('h1', r.title), node('p', `Request version ${r.revision}`));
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
    const advice = waiting && r.actions.includes('choose') ? recommendation(next.itemText, r, b) : null;
    if (waiting) {
      const facts = node('div'); facts.className = 'signing-terms';
      if (advice) {const line = node('p', recommendationWords(advice)); line.dataset.recommendation = advice.state; facts.append(line);}
      const [before, seconds, after = ''] = termsWords(terms, r), line = node('p', before);
      line.dataset.signBy = terms.state;
      if (seconds !== undefined) {
        const time = node('time', zonedTime(seconds)); time.dateTime = new Date(seconds * 1000).toISOString();
        line.append(time, after);
      }
      facts.append(line);
      if (!terms.blocked) {const how = node('p', passkeyWords(r.actions)); how.dataset.passkey = ''; facts.append(how);}
      body.append(facts);
    }
    const label = node('label', 'Comment');
    const note = node('textarea'); note.maxLength = 4096;
    label.append(note);
    body.append(label);
    const addAction = (label, action, optionLabel = null) => {
      const button = node('button', label); button.dataset.action = action; button.disabled = true;
      if (action === 'choose' && advice?.option === optionLabel) {
        button.dataset.recommended = 'true';
        if (!/\brecommended\b/i.test(label)) button.append(node('small', 'Recommended'));
      }
      button.addEventListener('click', () => run(async () => {
        // The page can stay open past the time it showed. Read again, sign nothing.
        if (now() >= terms.until) {await refresh(); return;}
        const bytes = new Uint8Array(32); crypto.getRandomValues(bytes);
        const operationId = await sha256(bytes);
        const p = buildProposal({boundary: b, ask: r, freshItem: bundle.freshItem, ...(r.settlement ? {freshTarget: bundle.freshTarget} : {}), signer: operator.signer, action: {operationId, action, optionLabel, comment: note.value}, now: now()});
        status.textContent = 'Follow the prompt on your device to confirm your choice.';
        checking = deadline = undefined;
        await confirm(await writer.submit(p, r.expiresAt));
      }));
      body.append(button);
    };
    if (r.actions.includes('choose')) for (const choice of r.options) addAction(choice, 'choose', choice);
    if (r.actions.includes('later')) addAction('Later', 'later');
    if (r.actions.includes('comment')) addAction('Add comment', 'comment');
    const recover = node('button', 'Check status'); recover.dataset.recover = ''; recover.disabled = true;
    recover.addEventListener('click', () => run(async () => confirm(await writer.reconcile(observedNonce))));
    const cancel = node('button', 'Discard draft'); cancel.dataset.cancel = ''; cancel.disabled = true;
    cancel.addEventListener('click', () => run(async () => {await writer.cancelUnsigned(); observedNonce = undefined; await refresh();}));
    body.append(recover, cancel);
    for (const comment of view.comments) body.append(node('p', `${comment.actor} · ${localTime(comment.recordedAt * 1000)}: ${comment.text}`));
    status.setAttribute('data-reason', view.state.toLowerCase());
    if (waiting && terms.blocked) {
      status.setAttribute('data-reason', ['mismatch', 'unavailable'].includes(terms.state) ? 'unverified' : 'signing-closed');
      status.textContent = 'You can’t sign this decision now.';
    } else if (waiting && terms.state === 'unavailable') {
      status.textContent = 'Not answered yet. This page can’t confirm that signing is open.';
    } else if (waiting) {
      status.textContent = r.actions.includes('choose')
        ? 'Choose an answer, then confirm it on your device.'
        : r.actions.includes('comment') ? 'Write a comment and choose “Add comment” to send it.'
        : 'Choose “Later” to put off this decision.';
    } else {
      const words = answerWords(view);
      status.textContent = [words.headline + '.', words.detail, words.limit].filter(Boolean).join(' ');
    }
  }
  try {await refresh(); await controls();}
  catch (error) {body.replaceChildren(); if (onReadRefusal) onReadRefusal(error); else showReason(status, reasonCode(error), error);}
}
