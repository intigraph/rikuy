// One atomic native SQLite image + receipt. No JavaScript facts or cursor.
const MAX_BYTES = 64 * 1024 * 1024;
function bounds(expected, maxBytes) {
  if (typeof expected !== 'string' || new TextEncoder().encode(expected).length > 4096) throw Error('Invalid replica identity');
  const identity = JSON.parse(expected);
  if (!identity || Object.keys(identity).sort().join(',') !== 'log_epoch,scope,store_id' || Object.values(identity).some(v => typeof v !== 'string' || !v || v.length > 1024)) throw Error('Invalid replica identity');
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_BYTES) throw Error('Invalid replica byte limit');
  return JSON.stringify({store_id: identity.store_id, log_epoch: identity.log_epoch, scope: identity.scope});
}
export class ReplicaStorage {
  constructor(db, expected, maxBytes) {this.db = db; this.expected = bounds(expected, maxBytes); this.maxBytes = maxBytes;}
  static async open(expected, maxBytes, indexedDB = globalThis.indexedDB) {
    bounds(expected, maxBytes);
    if (!indexedDB) throw Error('Replica persistence unavailable');
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('rikuy-native-replica-v1', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('snapshots');
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(Error('Replica persistence blocked'));
      request.onsuccess = () => resolve(request.result);
    });
    return new ReplicaStorage(db, expected, maxBytes);
  }
  operation(mode, record) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('snapshots', mode), store = tx.objectStore('snapshots');
      const request = mode === 'readonly' ? store.get(this.expected) : store.put(record, this.expected);
      tx.oncomplete = () => resolve(mode === 'readonly' ? request.result ?? null : undefined);
      tx.onabort = () => reject(tx.error || Error('Replica persistence aborted'));
      tx.onerror = () => {};
    });
  }
  load() {return this.operation('readonly');} // Also available for inspection after refusal.
  async save(db) {
    const snapshot = await db.replicaExportSnapshot(this.expected, this.maxBytes);
    try {
      const bytes = snapshot.bytes(), receipt = snapshot.receipt();
      if (!(bytes instanceof Uint8Array) || bytes.byteLength > this.maxBytes || typeof receipt !== 'string' || new TextEncoder().encode(receipt).length > 16384) throw Error('Replica snapshot exceeds storage budget');
      await this.operation('readwrite', {bytes, receipt, expected: this.expected});
    } finally {snapshot.free();}
  }
  close() {this.db.close();}
}

// The caller supplies its admitted network reader as fallback. A refused image
// stays in IndexedDB for inspection; no delete, clear, or second fact store.
export async function restoreReplica({Database, storage, query, onState}) {
  if (typeof onState !== 'function') throw Error('A visible replica status handler is required');
  let db;
  try {
    const record = await storage.load();
    if (!record) {onState({state: 'no-snapshot', networkFallback: true}); return null;}
    if (record.expected !== storage.expected || !(record.bytes instanceof Uint8Array) || record.bytes.byteLength > storage.maxBytes || typeof record.receipt !== 'string' || new TextEncoder().encode(record.receipt).length > 16384) throw Error('Retained replica record is invalid or exceeds its budget');
    db = await Database.replicaOpenSnapshot(record.bytes, record.receipt, storage.expected, storage.maxBytes);
    const {SyncSession} = await import('./sync-session.mjs');
    const session = new SyncSession({db, query, onState});
    await session.open();
    onState({state: 'restored', stale: true, bounded: false, last_frame_age_ms: null, networkFallback: false});
    return session;
  } catch (error) {
    db?.free();
    onState({state: 'snapshot-refused', reason: String(error.message || error), retained: true, networkFallback: true});
    return null;
  }
}

// Compose with the existing admitted point reader. No request or credential is
// created here, and a scope invalidated during catch-up also uses that reader.
export async function makeReplicaReader({networkRead, ...deps}) {
  if (typeof networkRead !== 'function') throw Error('An admitted network reader is required');
  const session = await restoreReplica(deps);
  return {session, read: sparql => session?.readable ? session.read(sparql) : networkRead(sparql)};
}
