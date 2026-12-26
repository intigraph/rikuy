// Keep one current signable request for every open typed Ask. Source only: no
// endpoint, credential, timer or schedule is selected here. Publication stays
// with CuratorJob, so custody, one send and the conditional write are unchanged.
import {CuratorJob} from './deck-curator-job.mjs';
import {publicationPlan} from '../web/deck/curator.mjs';
import {readRequest, scope, decodeProposal} from '../web/deck/model.mjs';
import {Unknown, NS, exact, integer} from '../web/deck/value.mjs';
import {askChoices} from '../web/today/ask-choices.mjs';
import {choiceEvidence} from '../web/today/asks/model.mjs';
import {ASK_REQUEST_PREFIX} from '../web/today/request-batch.mjs';

const ACTIONS = ['choose', 'later', 'comment'];
// Outcomes that need no further work. Every other state needs a later run or a person.
const SETTLED = new Set(['UNCHANGED', 'PUBLISHED', 'SKIPPED']);
class Stop extends Error {
  constructor(state, reason) {super(reason); this.state = state; this.reason = reason;}
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const attempt = (reason, run, state = 'REFUSED') => {
  try {return run();} catch (error) {if (error instanceof Stop) throw error; throw new Stop(state, reason);}
};
const time = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value) || !Number.isFinite(Date.parse(value))) throw new Unknown('Invalid Ask time');
  return Math.floor(Date.parse(value) / 1000);
};

// Join the three population reads. A bad row costs its own Ask, never the others.
export function openAsks({asks, items, requests}, boundary) {
  const b = scope(boundary), groups = new Map(), found = [];
  const keyOf = item => typeof item === 'string' && item.startsWith(b.itemPrefix) && /^[a-z0-9][a-z0-9.-]{0,127}$/.test(item.slice(b.itemPrefix.length)) ? item.slice(b.itemPrefix.length) : null;
  for (const row of asks) {
    if (keyOf(row.item) === null) {if (row.kind === 'ask') found.push({item: null, problem: new Stop('REFUSED', 'MALFORMED_ASK')}); continue;}
    if (!groups.has(row.item)) groups.set(row.item, []);
    const {gate, ...facts} = row; groups.get(row.item).push(facts);
  }
  for (const [item, rows] of groups) {
    if (!rows.some(row => row.kind === 'ask')) continue;
    const id = ASK_REQUEST_PREFIX + keyOf(item);
    try {
      const flat = row => JSON.stringify(Object.keys(row).sort().map(k => [k, row[k]])), row = rows[0];
      if (rows.some(other => flat(other) !== flat(row))) throw new Stop('REFUSED', 'MALFORMED_ASK');
      const ask = attempt('MALFORMED_ASK', () => {
        if (typeof row.title !== 'string' || !row.title.trim() || typeof row.status !== 'string') throw new Unknown('Missing Ask field');
        if (row.unblocks !== undefined && (keyOf(row.unblocks) === null || row.unblocks === item)) throw new Unknown('Invalid Ask link');
        return {item, id, title: row.title, revision: integer(Number(row.revision)), target: row.unblocks, replyBy: row.expires === undefined ? null : time(row.expires)};
      });
      if (['closed', 'tombstone'].includes(row.status)) throw new Stop('SKIPPED', 'CLOSED');
      const details = items.filter(detail => detail.item === item);
      if (details.length !== 1) throw new Stop('REFUSED', 'MALFORMED_DETAILS');
      const [detail] = details;
      if (Number(detail.revision) !== ask.revision || detail.title !== row.title) throw new Stop('DEFERRED', 'CHANGED_DURING_READ');
      if (typeof detail.options !== 'string' || typeof detail.rec !== 'string' || [...detail.options].length > 280) throw new Stop('REFUSED', 'MALFORMED_DETAILS');
      // The same parser that draws the card, over the same excerpts.
      const evidence = choiceEvidence(detail);
      if (evidence.decision) throw new Stop('SKIPPED', 'ANSWERED');
      const parsed = askChoices({title: row.title, default: row.default, ...evidence});
      // Yes / No invented for an Ask that records no options is not its options.
      if (parsed.source === 'fallback') throw new Stop('REFUSED', 'NO_OPTIONS');
      ask.options = parsed.choices.filter(choice => choice.action === 'choose').map(choice => choice.label);
      if (!ask.options.length) throw new Stop('REFUSED', 'INVALID_OPTIONS');
      const heads = requests.filter(head => head.requestId === id);
      if (heads.length > 1) throw new Stop('REFUSED', 'AMBIGUOUS_REQUEST');
      ask.head = heads.length ? attempt('UNREADABLE_REQUEST', () => {
        const {requestId, revision, revisionIri, manifest, ...rest} = heads[0]; exact(rest, []);
        const head = readRequest({graph: b.requestGraph, requestId, currentRevision: revision, revisionIri, manifest, complete: true}, b);
        if (head.seed !== item) throw new Unknown('Request belongs to another item');
        return head;
      }) : null;
      found.push({item, id, ask});
    } catch (problem) {
      if (!(problem instanceof Stop)) throw problem;
      found.push({item, id, problem});
    }
  }
  return found;
}

// The request an Ask should have now, or null when its current one still serves.
export function dueRequest(ask, {now, margin, lifetime, settlement}) {
  const {head} = ask;
  const next = {id: ask.id, revision: (head?.revision ?? 0) + 1, seed: ask.item, itemRevision: ask.revision, title: ask.title, options: ask.options, actions: ACTIONS,
    // A reply-by time that has passed does not close the Ask, so it gets a new window.
    expiresAt: ask.replyBy !== null && ask.replyBy > now + margin ? ask.replyBy : now + lifetime, ...(settlement && {settlement})};
  const content = ({revision, expiresAt, ...rest}) => rest;
  return head && head.expiresAt > now + margin && same(content(head), content(next)) ? null : next;
}

// A decision on the current revision ends renewal, even while its settlement is
// still outstanding. An unreadable answer is never treated as no answer.
export function decided(rows, head, boundary) {
  let result = null;
  for (const row of rows) {
    exact(row, ['subject', 'receiptIri', 'manifest']);
    const p = decodeProposal(row.manifest), of = name => p.datums.filter(d => d.s === row.subject && d.p === NS + name);
    const actions = of('action'), about = of('request'), revision = of('revision');
    if (p.graph !== boundary.answerGraph || actions.length !== 1 || !ACTIONS.includes(actions[0].o.value) || about.length !== 1 || about[0].o.value !== head.id || revision.length !== 1 || revision[0].o.value !== head.revision) throw new Unknown('Unreadable answer');
    if (actions[0].o.value === 'choose') result = 'ANSWERED';
    else if (actions[0].o.value === 'later') result ??= 'LATER';
  }
  return result;
}

export class CuratorRenewal {
  // authorize: async () => ({requestGraph, operation: 'update', validUntil}), the
  //   caller's own verified evidence that the one publisher may write now.
  // settlement: bind every linked Ask to the work it unblocks. An existing
  //   binding is kept either way.
  // held: exact item IRIs that must not be offered for signing, such as the
  //   Asks that the deployment's controlledAsks setting holds.
  constructor({boundary, settlement, lifetime, margin = 900, authorize, population, item, answers, held = [], clock = () => Math.floor(Date.now() / 1000), ...custody}) {
    this.boundary = scope(boundary);
    if (typeof settlement !== 'boolean' || ![authorize, population, item, answers, clock].every(f => typeof f === 'function')) throw new Unknown('Explicit renewal adapters required');
    // A signing challenge can last 300 seconds and must end before the request does.
    if (integer(margin) < 300 || integer(lifetime) <= margin || lifetime > 2592000) throw new Unknown('Invalid request lifetime');
    if (!Array.isArray(held) || held.some(value => typeof value !== 'string' || !value.startsWith(this.boundary.itemPrefix))) throw new Unknown('Invalid held items');
    this.held = new Set(held);
    Object.assign(this, {settlement, lifetime, margin, authorize, population, item, answers, clock});
    this.job = new CuratorJob(custody);
    if (this.job.registration.iri !== this.boundary.requestGraph) throw new Unknown('Foreign configured graph');
  }
  now() {const now = this.clock(); return integer(now);}
  async authority() {
    let grant; try {grant = await this.authorize();} catch {throw new Unknown('Publisher authority unavailable');}
    exact(grant, ['requestGraph', 'operation', 'validUntil']);
    if (grant.requestGraph !== this.boundary.requestGraph || grant.operation !== 'update' || integer(grant.validUntil) <= this.now() + 60) throw new Unknown('Publisher authority missing or lapsed');
  }
  // What a run would publish, as {previous, next}. Sends nothing.
  plan() {return this.sweep(false);}
  async run() {await this.authority(); return this.sweep(true);}
  async sweep(publish) {
    const results = [], custody = {halted: false};
    for (const {item, id = null, ask, problem} of openAsks(await this.population(), this.boundary)) {
      let outcome;
      try {if (problem) throw problem; outcome = await this.renew(ask, publish, custody);}
      catch (error) {
        if (!(error instanceof Stop)) throw error;
        outcome = {state: error.state, reason: error.reason};
      }
      results.push({item, request: id, ...outcome});
    }
    return {complete: results.every(r => SETTLED.has(r.state)), results};
  }
  async read(run) {try {return await run();} catch {throw new Stop('UNKNOWN', 'READ_UNAVAILABLE');}}
  async renew(ask, publish, custody) {
    const {head} = ask, b = this.boundary;
    if (this.held.has(ask.item)) throw new Stop('SKIPPED', 'HELD');
    let settlement;
    if (head?.settlement && !ask.target) throw new Stop('REFUSED', 'SETTLEMENT_LINK_MISSING');
    if (ask.target && (this.settlement || head?.settlement)) settlement = {target: ask.target, targetRevision: (await this.read(() => this.item(ask.target))).revision};
    const due = dueRequest(ask, {now: this.now(), margin: this.margin, lifetime: this.lifetime, settlement});
    if (!due) return {state: 'UNCHANGED', revision: head.revision};
    let priorDecision;
    if (head) {
      const rows = await this.read(() => this.answers(head.id, head.revision));
      priorDecision = attempt('UNREADABLE_ANSWER', () => decided(rows, head, b), 'UNKNOWN');
      // A comment can advance the item revision without changing the question.
      const edited = ask.revision > head.itemRevision && (ask.title !== head.title || !same(ask.options, head.options));
      if (priorDecision && !edited) throw new Stop('SKIPPED', priorDecision);
    }
    // Read the Ask again just before the send: a write that its own conditions
    // would refuse uses up a revision.
    const fresh = await this.read(() => this.item(ask.item));
    if (fresh.revision !== ask.revision) throw new Stop('DEFERRED', 'CHANGED_DURING_READ');
    if (fresh.status !== b.openStatus) throw new Stop('REFUSED', 'NOT_OPEN');

    // Keep the atomic no-decision guard whenever the read saw no decision.
    // An observed decision on an edited question stays on the old manifest.
    const input = {boundary: b, next: due, previous: head, ...(head && !priorDecision && {unanswered: true})};
    for (let step = 0; ; step++) {
      let kept; try {kept = await this.job.retained(due.id, input.next.revision);} catch {throw new Stop('UNKNOWN', 'CUSTODY_UNREADABLE');}
      if (!kept) break;
      if (kept.state === 'UNKNOWN') return this.recover(kept.plan, publish);
      // Two refused revisions in a row are not a passing race.
      if (step || !same(kept.plan.previous, head)) throw new Stop('BLOCKED', 'REFUSED_REVISIONS');
      input.refusal = {state: 'REFUSED', requestGraph: b.requestGraph, previous: head, next: kept.plan.next};
      input.next = {...due, revision: due.revision + 1};
    }
    attempt('INVALID_REQUEST', () => publicationPlan({...input, now: this.now()}));
    const {next} = input;
    if (!publish) return {state: 'DUE', revision: next.revision, input};
    if (custody.halted) throw new Stop('DEFERRED', 'EARLIER_SEND_UNCONFIRMED');
    // One uncertain send ends publishing for this run. An outage or a lapsed
    // grant must not use up a revision of every Ask.
    let result, after;
    try {await this.authority(); result = await this.job.publish({...input, now: this.now()});}
    catch {custody.halted = true; throw new Stop('UNKNOWN', 'PUBLICATION_REFUSED');}
    if (result.state === 'CONFIRMED') return {state: 'PUBLISHED', revision: next.revision};
    try {after = await this.job.retained(next.id, next.revision);} catch {}
    if (after?.state === 'REFUSED') throw new Stop('DEFERRED', 'CONDITIONS_CHANGED');
    custody.halted = true;
    return {state: 'UNKNOWN', reason: 'SEND_UNCONFIRMED', revision: next.revision};
  }
  // An intent already sent is only ever read back.
  async recover({query, ...input}, publish) {
    const {revision} = input.next;
    if (publish) try {if ((await this.job.reconcile(input)).state === 'CONFIRMED') return {state: 'PUBLISHED', revision};} catch {}
    return {state: 'UNKNOWN', reason: 'RETAINED_INTENT', revision};
  }
}
