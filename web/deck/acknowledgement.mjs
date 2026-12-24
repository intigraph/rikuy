import {Unknown, NS, iri, exact, text, utf8, sha256} from './value.mjs';
import {readerRows} from './reader.mjs';

// Source only: registration, graph creation and read-cost admission are separate.
// Twenty operations match the Deck answer population bound. Padding repeats an
// IRI, never widens the population. A saturated 100-row reply is UNKNOWN.
export function acknowledgementDefinition(graph) {
  iri(graph);
  const params = Object.fromEntries(Array.from({length: 20}, (_, i) => [`operation${i}`, 'iri']));
  return {name: 'rikuy_acknowledgements_v1', params, cap: 100,
    template: `SELECT DISTINCT ?operation ?notice ?heardBy ?heardAt WHERE { GRAPH <${graph}> { VALUES ?operation { ${Object.keys(params).map(k => `<{${k}}>`).join(' ')} } ?ack a <${NS}Acknowledgement> ; <${NS}operation> ?operation ; <${NS}notice> ?notice ; <${NS}heardBy> ?heardBy ; <${NS}heardAt> ?heardAt } } LIMIT 100`};
}

export function acknowledgementStates(operations, rows) {
  const states = new Map(operations.map(op => [iri(op), {state: 'Sent'}]));
  for (const row of rows) {
    exact(row, ['operation', 'notice', 'heardBy', 'heardAt']);
    if (!states.has(row.operation)) continue;
    text(row.notice); iri(row.heardBy);
    if (typeof row.heardAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(row.heardAt) || !Number.isFinite(Date.parse(row.heardAt))) throw new Unknown('Delivery time requires timezone');
    const previous = states.get(row.operation);
    if (previous.state !== 'Heard' || Date.parse(row.heardAt) < Date.parse(previous.heardAt)) states.set(row.operation, {state: 'Heard', heardAt: row.heardAt});
  }
  return states;
}

export class AcknowledgementReader {
  constructor({enabled = false, endpoint, graph, queryHash, registration, request, deadlineMs = 6000, now = () => Date.now()} = {}) {
    Object.assign(this, {enabled, endpoint, graph, queryHash, registration, request, deadlineMs, now});
    this.lastGood = new Map(); this.busy = false;
  }
  async read(operations) {
    const unknown = () => new Map(operations.map(op => [op, {state: 'Unknown', lastGoodAt: this.lastGood.get(op) ?? null}]));
    if (this.enabled !== true || this.busy) return unknown();
    this.busy = true;
    const ctl = new AbortController(); let timer;
    try {
      if (!Array.isArray(operations) || !operations.length || operations.length > 20 || new Set(operations).size !== operations.length) throw new Unknown('Bounded operation set required');
      operations.forEach(iri);
      const url = new URL(this.endpoint);
      if (url.protocol !== 'https:' || url.origin + '/' !== this.endpoint || url.username || url.password || typeof this.request !== 'function' || !Number.isInteger(this.deadlineMs) || this.deadlineMs < 1 || this.deadlineMs > 6000) throw new Unknown('Bounded admitted reader required');
      const def = acknowledgementDefinition(this.graph);
      if (this.queryHash !== await sha256(utf8(JSON.stringify(def)))) throw new Unknown('Unadmitted acknowledgement definition');
      const timeout = new Promise((_, reject) => {timer = setTimeout(() => {ctl.abort(); reject(new Unknown('Acknowledgement deadline exceeded'));}, this.deadlineMs);});
      const call = async (path, body) => {
        const value = await Promise.race([this.request(new URL(path, url).href, {body, signal: ctl.signal, cap: 131072}), timeout]);
        if (ctl.signal.aborted || utf8(JSON.stringify(value)).length > 131072) throw new Unknown('Acknowledgement response exceeds bound');
        return value;
      };
      const registration = this.registration;
      if (registration?.iri !== this.graph || !registration.creation) throw new Unknown('Graph creation receipt required');
      const registered = await call('/graphs?graph=' + encodeURIComponent(this.graph));
      const observed = registered?.graphs?.[0];
      if (registered.count !== 1 || registered.graphs.length !== 1 || observed.iri !== this.graph || observed.class !== 'committed' || !Number.isSafeInteger(observed.g) || observed.g < 1 || JSON.stringify(observed.creation) !== JSON.stringify(registration.creation)) throw new Unknown('Graph creation identity changed');
      const params = Object.fromEntries(Object.keys(def.params).map((key, i) => [key, operations[i] ?? operations[0]]));
      const rows = readerRows(await call('/ask', {name: def.name, params}), def, params);
      const states = acknowledgementStates(operations, rows);
      for (const op of operations) {
        this.lastGood.delete(op); this.lastGood.set(op, this.now());
        if (this.lastGood.size > 100) this.lastGood.delete(this.lastGood.keys().next().value);
      }
      return states;
    } catch {return unknown();}
    finally {clearTimeout(timer); ctl.abort(); this.busy = false;}
  }
}

export function deliveryLabel(value, now = Date.now()) {
  if (value?.state === 'Heard') return `Heard · ${new Date(value.heardAt).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})}`;
  if (value?.state === 'Sent') return 'Sent';
  return value?.lastGoodAt != null ? `Unknown · last good read ${Math.max(0, Math.floor((now - value.lastGoodAt) / 1000))}s ago` : 'Unknown · no successful acknowledgement read';
}
