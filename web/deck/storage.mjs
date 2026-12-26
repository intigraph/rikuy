import {Unknown, NS, exact, integer, hexId, sha256, utf8} from './value.mjs';
import {proposal, scope, revisionIri} from './model.mjs';
import {identity} from './evidence.mjs';

function intentKey(value) {
  const slots = proposal(value).expect.filter(e => e.p === NS + 'currentRevision');
  if (slots.length !== 1 || slots[0].o?.kind !== 'int') throw new Unknown('Missing retained request');
  return revisionIri({id: slots[0].s, revision: integer(slots[0].o.value)});
}

// Separate database/domain from the offline outbox. One retained online
// intent per request revision within the operator/store/graph scope; never fall back to memory storage.
export class PendingStore {
  constructor(db, key = 'intent') { this.db = db; this.key = key; }
  forRequest(request) {return new PendingStore(this.db, revisionIri(request));}
  static async open(who, boundary, indexedDB = globalThis.indexedDB) {
    if (!indexedDB) throw new Unknown('Durable online intent storage unavailable');
    const name = 'rikuy-online-intent-v1-' + await sha256(utf8(JSON.stringify([identity(who), scope(boundary)])));
    const db = await new Promise((resolve, reject) => {
      let blocked = false;
      const request = indexedDB.open(name, 2);
      request.onupgradeneeded = event => {
        if (event.oldVersion === 0) request.result.createObjectStore('pending');
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(new Unknown('Close other tabs with this page, then reload', 'storage-blocked'));
      };
      request.onsuccess = () => blocked ? request.result.close() : resolve(request.result);
    });
    return new PendingStore(db);
  }
  operation(mode, fn) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('pending', mode), store = tx.objectStore('pending'); let result;
      tx.oncomplete = () => resolve(structuredClone(result));
      tx.onabort = () => reject(tx.error || new Unknown('Concurrent online intent change'));
      tx.onerror = () => {};
      // Older pages used one slot. Keep its custody and CAS in place, but
      // consult it only for the exact request revision named by the proposal.
      const legacy = store.get('intent');
      const get = this.key === 'intent' ? legacy : store.get(this.key);
      get.onsuccess = () => {
        try {
          const matches = legacy.result && this.key !== 'intent' && intentKey(legacy.result.proposal) === this.key;
          if (matches && get.result) throw new Unknown('Conflicting retained intents');
          result = fn(matches ? legacy.result : get.result ?? null, store, matches ? 'intent' : this.key);
        }
        catch (error) {tx.abort(); reject(error);}
      };
    });
  }
  get() {return this.operation('readonly', value => value);}
  insert(record) {
    exact(record, ['proposal', 'nonce', 'contentHash', 'notAfter', 'state']);
    const p = proposal(record.proposal); hexId(record.nonce); integer(record.notAfter);
    if (this.key !== 'intent' && intentKey(p) !== this.key) throw new Unknown('Foreign retained request');
    if (record.state !== 'PENDING' || !/^sha256:[0-9a-f]{64}$/.test(record.contentHash)) throw new Unknown('Invalid initial intent');
    return this.operation('readwrite', (old, store, key) => {
      if (old) throw new Unknown('An intent already has durable custody');
      const value = {...record, proposal: p}; store.add(structuredClone(value), key); return value;
    });
  }
  change(nonce, patch) {
    if (!patch || Object.keys(patch).some(k => !['state', 'proof', 'expiresAt', 'expired', 'grantEnded', 'delay'].includes(k)) || !['UNKNOWN', 'ACCEPTED'].includes(patch.state)) throw new Unknown('Immutable online intent');
    return this.operation('readwrite', (old, store, key) => {
      if (!old || old.nonce !== nonce || old.state === 'ACCEPTED' && patch.state !== 'ACCEPTED') throw new Unknown('Concurrent online intent change');
      const value = {...old, ...structuredClone(patch)};
      if (utf8(JSON.stringify(value)).length > 131072) throw new Unknown('Online intent storage bound exceeded');
      store.put(value, key); return value;
    });
  }
  refused(nonce) {
    return this.operation('readwrite', (old, store, key) => {
      if (old?.nonce !== nonce || old.state !== 'UNKNOWN') throw new Unknown('Concurrent online intent change');
      store.delete(key);
    });
  }
  remove(nonce, state) {
    return this.operation('readwrite', (old, store, key) => {
      if (!old || old.nonce !== nonce || old.state !== state || !['PENDING', 'ACCEPTED'].includes(state)) throw new Unknown('A possibly submitted intent cannot be discarded');
      store.delete(key); return null;
    });
  }
  close() {this.db.close();}
}
