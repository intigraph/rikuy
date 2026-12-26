import {Unknown, exact, integer} from './value.mjs';
import {canonicalProposal, proposal} from './model.mjs';
import {admittedChallenge, identity, receiptProof, readbackProof} from './evidence.mjs';

// The injected transport can return or throw a bounded service error.
// Never render server text or infer refusal from the local clock.
function limit(reply) {
  const message = reply?.error ?? reply?.message;
  const hint = typeof message === 'string' && message.length <= 512 && /try again in ([0-9]{1,6}) seconds?\.?$/i.exec(message);
  if (reply?.status !== 429 && !hint) return null;
  const delay = reply?.headers?.get?.('Retry-After') ?? reply?.retryAfter ?? hint?.[1];
  const seconds = /^[1-9][0-9]{0,5}$/.test(delay) ? Number(delay) : undefined;
  return {state: 'LIMITED', seconds};
}
function refused(reply, nonce) {
  if (reply?.nonce !== undefined && reply.nonce !== nonce) return null;
  if (reply?.status === 429) return limit(reply);
  if (![400, 401, 403, 409, 410, 422].includes(reply?.status)) return null;
  const reason = reply.code ?? reply.error ?? reply.message;
  return typeof reason === 'string' && /^(challenge|grant)[ _-](?:has |is )?(expired|ended)\.?$/i.test(reason) ? {state: 'REFUSED'} : null;
}

// An online nonce is committed at most once. Persistence and the trusted
// transport are injected; no endpoint, bearer or writer is selected here.
export class PendingWrite {
  constructor({identity: who, store, transport, sign, now = () => Math.floor(Date.now() / 1000)}) {
    Object.assign(this, {identity: identity(who), store, transport, sign, now});
    this.busy = false;
  }
  forRequest(request) {
    if (!this.store.forRequest) return this;
    return new PendingWrite({...this, store: this.store.forRequest(request)});
  }
  async submit(expected, notAfter) {
    if (this.busy) throw new Unknown('An intent is already active');
    this.busy = true;
    try {
      const before = await this.store.get();
      if (before) throw new Unknown('Reconcile the retained intent before another submission');
      const p = proposal(expected);
      integer(notAfter);
      let issued;
      try {issued = await this.transport.challenge(p);}
      catch (error) {const limited = limit(error); if (limited) return limited; throw error;}
      const limited = limit(issued);
      if (limited) return limited;
      const admitted = await admittedChallenge(issued, p, this.identity, this.now());
      if (admitted.challenge.expires_at > notAfter) throw new Unknown('Server challenge would outlive the request');
      // Durable custody precedes the authenticator and the one commit call.
      const record = {proposal: p, nonce: admitted.challenge.nonce, contentHash: admitted.contentHash, notAfter, state: 'PENDING'};
      await this.store.insert(record);
      let assertion;
      try { assertion = await this.sign(admitted); }
      catch { return record; } // No commit; explicit operator reconciliation required.
      exact(assertion, ['client_data_json', 'authenticator_data', 'signature']);
      await this.store.change(record.nonce, {state: 'UNKNOWN'});
      let reply;
      try {reply = await this.transport.commit({nonce: record.nonce, ...assertion});}
      catch (error) {reply = error;}
      const refusal = refused(reply, record.nonce);
      if (refusal) {
        await this.store.refused(record.nonce);
        return refusal;
      }
      return await this.reconcile(record.nonce);
    } finally { this.busy = false; }
  }
  async reconcile(nonce) {
    const record = await this.store.get();
    if (!record) return null;
    if (nonce && record.nonce !== nonce) throw new Unknown('Concurrent online intent change');
    if (canonicalProposal(record.proposal) !== JSON.stringify(record.proposal)) throw new Unknown('Changed retained intent');
    let proof;
    try {
      proof = await receiptProof(await this.transport.receipt({nonce: record.nonce}), record.proposal, this.identity, record.nonce);
      if (proof.contentHash !== record.contentHash) throw new Unknown('Changed retained content hash');
      if (proof.expiresAt > integer(record.notAfter)) throw new Unknown('Receipt exceeds retained request deadline');
      readbackProof(await this.transport.readback(proof), proof);
    } catch { return {...record, state: 'UNKNOWN'}; }
    // The persistence adapter must compare the nonce atomically. Unknown,
    // absent, malformed and foreign receipts never clear pending custody.
    await this.store.change(record.nonce, {state: 'ACCEPTED', proof});
    return {...record, state: 'ACCEPTED', proof};
  }
  async acknowledge(nonce) {
    const record = await this.store.get();
    if (record?.state !== 'ACCEPTED' || nonce && record.nonce !== nonce) throw new Unknown('Verified receipt and fact read-back required');
    await this.store.remove(record.nonce, 'ACCEPTED');
  }
  async cancelUnsigned() {
    const record = await this.store.get();
    if (record?.state !== 'PENDING') throw new Unknown('A possibly submitted intent cannot be discarded');
    await this.store.remove(record.nonce, 'PENDING');
  }
}
