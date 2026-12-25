// Source-only job, with explicit injected governed transport and reader.
// No endpoint, credential, timer or production adapter is selected here.
import {open, lstat, realpath} from 'node:fs/promises';
import {constants} from 'node:fs';
import {resolve, join} from 'node:path';
import {createHash} from 'node:crypto';
import {publicationPlan, publicationReport, publicationReadback} from '../web/deck/curator.mjs';
import {Unknown, iri, text, exact, integer} from '../web/deck/value.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
export class CuratorJob {
  constructor({directory, storeId, registration, inspect, send, readBack}) {
    if (typeof directory !== 'string' || typeof inspect !== 'function' || typeof send !== 'function' || typeof readBack !== 'function') throw new Unknown('Explicit custody and governed adapters required');
    exact(registration, ['iri', 'creation']); iri(registration.iri);
    exact(registration.creation, ['actor', 'timestamp']); text(registration.creation.timestamp);
    if (registration.creation.actor !== null) text(registration.creation.actor);
    this.registration = structuredClone(registration); this.inspect = inspect;
    this.directory = resolve(directory); this.storeId = iri(storeId); this.send = send; this.readBack = readBack;
  }
  async publish(input) {return this.run(input, false);}
  async reconcile(input) {return this.run(input, true);}
  // Same request revision has ONE custody slot, including changed payloads.
  slot(requestGraph, id, revision) {
    return join(this.directory, hash(JSON.stringify([this.storeId, requestGraph, id, revision])));
  }
  async directorySafe() {
    const info = await lstat(this.directory);
    if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o777) !== 0o700 || await realpath(this.directory) !== this.directory) throw new Unknown('Owned private custody directory required');
  }
  async load(path) {
    const retained = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await retained.stat();
      if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o600 || stat.size > 131072) throw new Unknown('Invalid retained custody');
      return JSON.parse(await retained.readFile('utf8'));
    } finally {await retained.close();}
  }
  async retain(path, bytes) {
    const handle = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try {await handle.writeFile(bytes); await handle.sync();} finally {await handle.close();}
    const dir = await open(this.directory, constants.O_RDONLY | constants.O_DIRECTORY);
    try {await dir.sync();} finally {await dir.close();}
  }
  // Read-only view of one slot: null, or the retained plan with state UNKNOWN,
  // or REFUSED when the one send was answered with an explicit zero change.
  async retained(requestId, revision) {
    await this.directorySafe();
    const path = this.slot(this.registration.iri, iri(requestId), integer(revision));
    const optional = async file => {try {return await this.load(file);} catch (error) {if (error.code === 'ENOENT') return null; throw error;}};
    const record = await optional(path + '.json'), refusal = await optional(path + '.refused.json');
    if (!record && !refusal) return null;
    const {state, digest, storeId, registration, plan} = record ?? {};
    if (state !== 'UNKNOWN' || digest !== hash(JSON.stringify({storeId, registration, plan})) || storeId !== this.storeId ||
        JSON.stringify(registration) !== JSON.stringify(this.registration) || plan.next.id !== requestId || plan.next.revision !== revision) throw new Unknown('Changed or incomplete publication custody');
    if (!refusal) return {state: 'UNKNOWN', plan};
    exact(refusal, ['state', 'digest']);
    if (refusal.state !== 'REFUSED' || refusal.digest !== digest) throw new Unknown('Foreign refusal record');
    return {state: 'REFUSED', plan};
  }
  async run(input, readOnly) {
    const plan = publicationPlan(readOnly ? {...input, now: 0} : input), payload = JSON.stringify({storeId: this.storeId, registration: this.registration, plan});
    if (this.registration.iri !== plan.boundary.requestGraph) throw new Unknown('Foreign configured graph');
    const admitted = await this.inspect(this.registration.iri);
    const graph = admitted.graph; integer(graph?.g);
    if (admitted.storeId !== this.storeId || graph.iri !== this.registration.iri || graph.class !== 'committed' || JSON.stringify(graph.creation) !== JSON.stringify(this.registration.creation)) throw new Unknown('Unregistered or replaced publication target');
    await this.directorySafe();
    const slot = this.slot(plan.boundary.requestGraph, plan.next.id, plan.next.revision), path = slot + '.json';
    const record = {state: 'UNKNOWN', digest: hash(payload), storeId: this.storeId, registration: this.registration, plan};
    const bytes = JSON.stringify(record) + '\n';
    if (Buffer.byteLength(bytes) > 131072) throw new Unknown('Publication custody too large');
    let fresh = false;
    try {
      if (readOnly) {const error = new Error('Reconciliation requires retained custody'); error.code = 'EEXIST'; throw error;}
      await this.retain(path, bytes);
      fresh = true;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const existing = await this.load(path);
      if (existing.state !== 'UNKNOWN' || existing.digest !== record.digest || JSON.stringify({storeId: existing.storeId, registration: existing.registration, plan: existing.plan}) !== payload) throw new Unknown('Changed or incomplete publication custody');
    }
    let report = null, outcome = null;
    if (fresh) {
      try {report = await this.send(plan.query); outcome = publicationReport(report, plan);} catch {return {state: 'UNKNOWN', sent: true, transaction: null};}
    }
    // Retained UNKNOWN never resends. Read-only reconciliation is repeatable.
    try {
      const observed = await this.readBack(plan.next.id);
      if (observed.storeId !== this.storeId) throw new Unknown('Foreign store readback');
      publicationReadback(observed.requestRow, plan);
      return {state: 'CONFIRMED', sent: fresh, transaction: report?.tx ?? null};
    } catch {
      // The server answered this one send with an explicit zero change, so it
      // can never commit later. Record that beside the intent, which stays
      // UNKNOWN. Only this lets a later run step over the revision.
      if (outcome === 'NO_CHANGE') await this.retain(slot + '.refused.json', JSON.stringify({state: 'REFUSED', digest: record.digest}) + '\n').catch(() => {});
      return {state: 'UNKNOWN', sent: fresh, transaction: null};
    }
  }
}
