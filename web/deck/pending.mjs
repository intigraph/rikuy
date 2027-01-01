import {Unknown, NS, exact, integer} from './value.mjs';
import {readStatus} from './answer-status.mjs';
import {canonicalProposal, proposal} from './model.mjs';
import {admittedChallenge, identity, receiptProof, readbackProof} from './evidence.mjs';

// Quipu's one refusal for a grant without a free challenge place, as a whole:
// src/store/attested_write/gateway/reservation.rs, attest_gateway_reserve. Its
// HTTP error field adds the fixed prefix. No open challenge outlives 300 seconds.
const FULL_GRANT = /^(?:policy denied: attested write: )?too many open challenges for this grant; retry in ([1-9][0-9]{0,2}) seconds$/;
const FULL_GRANT_SECONDS = 300;

// The injected transport can return or throw a bounded service error.
// Never render server text or infer refusal from the local clock.
function limit(reply) {
  const message = reply?.error ?? reply?.message;
  const full = reply?.status === 403 && typeof message === 'string' ? Number(FULL_GRANT.exec(message)?.[1]) : NaN;
  if (full <= FULL_GRANT_SECONDS) return {state: 'LIMITED', seconds: full};
  const hint = typeof message === 'string' && message.length <= 512 && /try again in ([0-9]{1,6}) seconds?\.?$/i.exec(message);
  if (reply?.status !== 429 && !hint) return null;
  const delay = reply?.headers?.get?.('Retry-After') ?? reply?.retryAfter ?? hint?.[1];
  const seconds = /^[1-9][0-9]{0,5}$/.test(delay) ? Number(delay) : undefined;
  return {state: 'LIMITED', seconds};
}
function expiry(reply) {
  if (![400, 401, 403, 409, 410, 422].includes(reply?.status)) return;
  const reason = reply.code ?? reply.error ?? reply.message;
  if (typeof reason !== 'string') return;
  return /^(challenge|grant)[ _-](?:has |is )?(expired|ended)\.?$/i.exec(reason)?.[1].toLowerCase();
}

// Only a service response can establish the deadline. A timer merely wakes
// the reader. Require an HTTP date with second precision and allow for rounding.
function remaining(reply, expiresAt) {
  const date = reply?.headers?.get?.('Date');
  const time = Date.parse(date);
  if (!Number.isFinite(time) || new Date(time).toUTCString() !== date) return;
  return expiresAt + 6 - time / 1000;
}

function absent(response, nonce) {
  return response?.found === false && (response.verified === undefined || response.verified === false) && response.receipt == null &&
    response.tx == null && response.receipt_iri == null && (response.nonce === undefined || response.nonce === nonce) &&
    Object.keys(response).every(key => ['found', 'verified', 'receipt', 'tx', 'receipt_iri', 'headers', 'nonce'].includes(key));
}

async function revisionReceipt(record, reader, who) {
  const {read, boundary} = reader;
  const bundle = await read();
  const view = await readStatus(bundle, boundary, who);
  const slots = record.proposal.expect.filter(e => e.p === NS + 'currentRevision');
  if (record.proposal.graph !== boundary.answerGraph || slots.length !== 1 ||
      slots[0].graph !== boundary.requestGraph || slots[0].s !== view.ask.id ||
      slots[0].o.kind !== 'int' || slots[0].o.value !== view.ask.revision) throw new Unknown('Foreign revision read');
  if (!view.answers.length) return null;
  const match = bundle.rows.find(({row}) => row.receiptIri === 'urn:quipu:attest:' + record.nonce);
  if (!match) throw new Unknown('Other answers on retained revision');
  return match.receipt;
}

// An online nonce is committed at most once. Persistence and the trusted
// transport are injected; no endpoint, bearer or writer is selected here.
export class PendingWrite {
  constructor({identity: who, store, transport, sign, reader, now = () => Math.floor(Date.now() / 1000)}) {
    Object.assign(this, {identity: identity(who), store, transport, sign, reader, now});
    this.busy = false;
  }
  forRequest(request, reader = this.reader) {
    return new PendingWrite({...this, reader, store: this.store.forRequest?.(request) ?? this.store});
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
      catch (error) {
        if (expiry(error) === 'grant') return {state: 'GRANT_ENDED'};
        const limited = limit(error);
        if (limited) return limited;
        throw error;
      }
      if (expiry(issued) === 'grant') return {state: 'GRANT_ENDED'};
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
      const expiresAt = admitted.challenge.expires_at;
      await this.store.change(record.nonce, {state: 'UNKNOWN', expiresAt});
      let reply;
      try {reply = await this.transport.commit({nonce: record.nonce, ...assertion});}
      catch (error) {reply = error;}
      const reason = expiry(reply);
      const expired = (reason === 'challenge' && reply.nonce === record.nonce) || remaining(reply, expiresAt) <= 0;
      const grantEnded = reason === 'grant' && (!reply.nonce || reply.nonce === record.nonce);
      const delay = reply?.status === 429 ? limit(reply).seconds ?? 5 : undefined;
      if (expired || grantEnded || delay) {
        await this.store.change(record.nonce, {state: 'UNKNOWN', expired, grantEnded, delay});
      }
      return await this.#recover(record.nonce, remaining(reply, expiresAt));
    } finally { this.busy = false; }
  }
  async reconcile(nonce) {return this.#recover(nonce);}
  async #recover(nonce, wait) {
    const record = await this.store.get();
    if (!record) return null;
    if (nonce && record.nonce !== nonce) throw new Unknown('Concurrent online intent change');
    if (canonicalProposal(record.proposal) !== JSON.stringify(record.proposal)) throw new Unknown('Changed retained intent');
    let proof;
    const unknown = () => ({...record, state: 'UNKNOWN', wait});
    try {
      const lookup = () => this.transport.receipt({nonce: record.nonce});
      let response = await lookup();
      if (record.state === 'UNKNOWN' && absent(response, record.nonce)) {
        wait = remaining(response, record.expiresAt) ?? wait;
        if (record.expired !== true && !(wait <= 0)) return unknown();
        // If this receipt supplied the time proof, read again strictly after it.
        if (record.expired !== true) response = await lookup();
        if (absent(response, record.nonce)) {
          response = await revisionReceipt(record, this.reader, this.identity);
          if (response === null) {
            await this.store.refused(record.nonce);
            return {state: record.grantEnded ? 'GRANT_ENDED' : 'REFUSED'};
          }
        }
      }
      proof = await receiptProof(response, record.proposal, this.identity, record.nonce);
      if (proof.contentHash !== record.contentHash) throw new Unknown('Changed retained content hash');
      if (proof.expiresAt > integer(record.notAfter)) throw new Unknown('Receipt exceeds retained request deadline');
      readbackProof(await this.transport.readback(proof), proof);
    } catch { return unknown(); }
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
