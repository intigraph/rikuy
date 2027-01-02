// One refused Today source must not cost the reader another panel. These tests
// run the shipped home.html and home.mjs offline: a small DOM, synthetic answers
// at the fetch boundary and no other stand-ins. Asks and Deploys are refused in
// turn, on a cold load and on a refresh, against healthy and empty controls.
import {choiceDatabase} from './choice-store-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {register} from 'node:module';
import {readFile} from 'node:fs/promises';
import {HELD_HOST, answer, projection} from './today-startup-fixture.mjs';
import {renderStored} from '../web/today/stored-query.mjs';

const ORIGIN = 'https://brief.example.test';
const load = async path => JSON.parse(await readFile(new URL('../web/today/' + path, import.meta.url), 'utf8'));
const [asksDef, itemsDef, requestsDef, deploysDef] = await Promise.all(
  ['asks/query.json', 'asks/items.json', 'asks/requests.json', 'pace/query.json'].map(load));
const html = await readFile(new URL('../web/today/home.html', import.meta.url), 'utf8');

// Page modules hold state, so every page gets its own module graph: ?page=N is
// carried from home.mjs to each of its imports. Only the deployment-owned
// reader configuration is replaced, as a deployment replaces it.
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    const found = await next(specifier, context);
    const page = /[?]page=\\d+$/.exec(context.parentURL ?? '')?.[0];
    return page && found.url.startsWith('file:') && !found.url.includes('?') ? {...found, url: found.url + page} : found;
  }
  export async function load(url, context, next) {
    if (!/[/]today[/]reader-config[.]mjs[?]page=/.test(url)) return next(url, context);
    return {format: 'module', shortCircuit: true, source: \`
      export * from './reader-config.mjs?public';
      export const enabled = true;
      export const heldHost = '${HELD_HOST}';
      export const askChoice = {endpoint: '${ORIGIN}/choice'};\`};
  }`));

// ---- A DOM just large enough for the page. Unsupported selectors throw. ----
class Text {
  constructor(value) {this.data = String(value);}
  get textContent() {return this.data;}
  remove() {this.parentNode?.detach(this);}
}
function compound(source) {
  const checks = [];
  const rest = source.replace(/^[a-z][a-z0-9]*|#[\w-]+|\.[\w-]+|\[([\w-]+)(?:="?([^\]"]*)"?)?\]/gi, (token, name, value) => {
    if (token[0] === '#') checks.push(node => node.id === token.slice(1));
    else if (token[0] === '.') checks.push(node => node.classList.contains(token.slice(1)));
    else if (token[0] === '[') checks.push(node => value === undefined ? node.attributes.has(name) : node.attributes.get(name) === value);
    else checks.push(node => node.tagName === token.toUpperCase());
    return '';
  });
  if (rest || !checks.length) throw Error('Unsupported selector ' + source);
  return node => checks.every(check => check(node));
}
function matcher(selector) {
  const options = selector.split(',').map(part => part.trim().split(/\s+/).map(compound));
  return node => options.some(parts => {
    if (!parts.at(-1)(node)) return false;
    let up = node.parentNode;
    for (const part of parts.slice(0, -1).reverse()) {
      while (up && !part(up)) up = up.parentNode;
      if (!up) return false;
      up = up.parentNode;
    }
    return true;
  });
}
class Element {
  constructor(tag, document) {
    Object.assign(this, {tagName: tag.toUpperCase(), ownerDocument: document, attributes: new Map(), childNodes: [],
      parentNode: null, listeners: [], hidden: false, disabled: false, open: false, style: {}});
    const {attributes} = this;
    const key = name => 'data-' + name.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
    this.dataset = new Proxy({}, {
      get: (_, name) => attributes.get(key(name)),
      set: (_, name, value) => {attributes.set(key(name), String(value)); return true;}
    });
    const names = () => new Set((attributes.get('class') ?? '').split(/\s+/).filter(Boolean));
    const save = set => attributes.set('class', [...set].join(' '));
    this.classList = {
      contains: name => names().has(name),
      add: (...list) => save(new Set([...names(), ...list])),
      toggle: name => {const set = names(), on = !set.delete(name); if (on) set.add(name); save(set); return on;}
    };
  }
  get id() {return this.attributes.get('id') ?? '';}
  set id(value) {this.attributes.set('id', value);}
  get className() {return this.attributes.get('class') ?? '';}
  set className(value) {this.attributes.set('class', value);}
  setAttribute(name, value) {this.attributes.set(name, String(value));}
  getAttribute(name) {return this.attributes.get(name) ?? null;}
  get children() {return this.childNodes.filter(node => node instanceof Element);}
  get firstChild() {return this.childNodes[0] ?? null;}
  get isConnected() {let node = this; while (node.parentNode) node = node.parentNode; return node === this.ownerDocument.root;}
  get textContent() {return this.childNodes.map(node => node.textContent).join('');}
  set textContent(value) {this.replaceChildren(...(value === '' || value == null ? [] : [String(value)]));}
  detach(node) {this.childNodes.splice(this.childNodes.indexOf(node), 1); node.parentNode = null;}
  insert(at, nodes) {
    for (const value of nodes) {
      const node = value instanceof Element || value instanceof Text ? value : new Text(value);
      node.remove();
      node.parentNode = this;
      this.childNodes.splice(at++, 0, node);
    }
  }
  append(...nodes) {for (const node of nodes) this.insert(this.childNodes.length, [node]);}
  prepend(...nodes) {this.insert(0, nodes);}
  before(...nodes) {this.parentNode.insert(this.parentNode.childNodes.indexOf(this), nodes);}
  after(...nodes) {this.parentNode.insert(this.parentNode.childNodes.indexOf(this) + 1, nodes);}
  remove() {this.parentNode?.detach(this);}
  replaceChildren(...nodes) {for (const node of [...this.childNodes]) node.remove(); this.append(...nodes);}
  descendants() {return this.children.flatMap(node => [node, ...node.descendants()]);}
  contains(node) {return node === this || this.descendants().includes(node);}
  querySelectorAll(selector) {return this.descendants().filter(matcher(selector));}
  querySelector(selector) {return this.querySelectorAll(selector)[0] ?? null;}
  closest(selector) {const match = matcher(selector); let node = this; while (node && !match(node)) node = node.parentNode; return node;}
  addEventListener(type, run, options) {this.listeners.push({type, run, once: options?.once});}
  dispatch(type) {
    for (const entry of this.listeners.filter(entry => entry.type === type)) {
      if (entry.once) this.listeners.splice(this.listeners.indexOf(entry), 1);
      entry.run({type, target: this, preventDefault() {}, stopPropagation() {}});
    }
  }
  click() {if (!this.disabled) this.dispatch('click');}
  focus() {this.ownerDocument.activeElement = this;}
  showModal() {this.open = true;}
  close() {this.open = false; this.dispatch('close');}
}
function parsePage(source) {
  const document = {hidden: false, activeElement: null, scrollingElement: {scrollTop: 0}, listeners: []};
  const root = document.root = new Element('html', document);
  Object.assign(document, {
    createElement: tag => new Element(tag, document), createTextNode: value => new Text(value),
    getElementById: id => root.descendants().find(node => node.id === id) ?? null,
    querySelector: selector => root.querySelector(selector), querySelectorAll: selector => root.querySelectorAll(selector),
    addEventListener: Element.prototype.addEventListener, dispatch: Element.prototype.dispatch
  });
  let at = root;
  for (const [, close, tag, attributes, text] of source.matchAll(/<(\/?)([a-z][a-z0-9]*)((?:"[^"]*"|[^">])*)>|([^<]+)/gi)) {
    if (text !== undefined) {at.append(text); continue;}
    if (tag === 'html') continue;
    if (close) {at = at.closest(tag).parentNode; continue;}
    const node = new Element(tag, document);
    for (const [, name, value] of attributes.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
      node.attributes.set(name, value ?? '');
      if (name === 'hidden') node.hidden = true;
    }
    at.append(node);
    if (!['meta', 'link', 'input'].includes(tag)) at = node;
  }
  document.body = root.querySelector('body');
  return document;
}

// ---- Synthetic sources ----
const prefix = asksDef.graph.split('/').at(-1), itemRoot = 'https://seeds.local/item/';
const plainId = prefix + '-samplea', curatedId = prefix + '-sampleb', workId = prefix + '-samplework';
const iso = ms => new Date(ms).toISOString();
const reply = (definition, params, rows) => ({query: definition.name, sparql: renderStored(definition, params), rows, count: rows.length, truncated: false});

function ask(id, title, now) {
  return {item: itemRoot + id, id, title, priority: 1, status: 'open', revision: 3, modified: iso(now - 7200000), created: iso(now - 86400000),
    gate: 'ask-type', kind: 'ask', unblocks: itemRoot + workId, linkedResource: true, default: 'Keep the sample colour', expires: iso(now + 86400000)};
}
const asked = now => [ask(plainId, 'Which sample colour?', now), ask(curatedId, 'Approve the sample plan?', now)];
const deployed = now => ['succeeded', 'succeeded', 'failed'].map((outcome, i) => ({
  e: 'http://aegis.gastown.local/ontology/deployment-event-sample-' + i, t: iso(now - (i + 1) * 3600000), outcome,
  service: 'https://example.test/service/sample-' + i}));
// One curated Ask, beside records of other producers that do not parse. The
// second must neither block the plain Ask nor open the curated one.
const requested = [
  {requestId: 'urn:aegis:deck:ask:' + curatedId, revision: 1, revisionIri: 'urn:sample:1', manifest: JSON.stringify({seed: itemRoot + curatedId})},
  {requestId: 'urn:aegis:deck:probe:sample', revision: 1, revisionIri: 'urn:sample:2', manifest: 'not JSON'},
  {requestId: 'urn:aegis:deck:scratch:sample', revision: 1, revisionIri: 'urn:sample:3', manifest: 'not JSON'}
];

const refusals = {
  'an HTTP refusal': {reply: () => new Response('refused', {status: 403}), reason: 'Reader returned HTTP 403'},
  // Zero rows in an answer that does not verify. It must never read as "none".
  'an unverified empty answer': {reply: ({name}) => Response.json({query: name, sparql: 'changed', rows: [], count: 0, truncated: false}),
    reason: 'Stored query identity changed'}
};

// What the writer adds to an Ask that stays open: a comment, a label and so a revision.
const actor = itemsDef.template.match(/"ASK (\w+)"/)[1];
function committed(page, {item}, now, detail) {
  const choice = item === itemRoot + plainId && page.sources.decided;
  return choice ? {revision: 4, ...(detail && {decided: 1, decision: `DECISION (${actor}, via example.test Today, ${iso(now - 60000)}): option 1: ${choice}`})} : {};
}

let pages = 0;
async function openToday(t, sources = {}) {
  const document = parsePage(html), window = new Element('window', document), choices = [], foreign = [], phone = new Map();
  const page = {document, sources, choices, foreign, phone, inflight: 0, advance: ms => t.mock.timers.tick(ms), $: id => document.getElementById(id), text: id => document.getElementById(id).textContent};
  async function fetchSynthetic(input, init) {
    page.inflight++;
    try {return await respond(input, init);} finally {page.inflight--;}
  }
  async function respond(input, init = {}) {
    const url = new URL(input);
    if (url.protocol === 'file:') return new Response(await readFile(url));
    const body = init.body && JSON.parse(init.body);
    if (url.origin !== ORIGIN || init.method !== 'POST') {foreign.push(url.href); throw Error('Unexpected request');}
    if (url.pathname === '/choice') {
      choices.push(body);
      if (page.sources.loseReply) throw new TypeError('connection lost');
      return Response.json({recorded: {item: body.item, itemRevision: body.itemRevision, option: body.option, at: iso(Date.now()), by: 'https://example.test/actor/sample', record: 'sample-record'}});
    }
    if (url.pathname === '/projections') return Response.json(projection(body));
    if (url.pathname !== '/ask') {foreign.push(url.href); throw Error('Unexpected request');}
    const now = Date.now(), {name, params} = body;
    if (name === asksDef.name) return page.sources.asks?.reply(body) ?? Response.json(reply(asksDef, params, page.sources.noAsks ? [] : asked(now).map(row => ({...row, ...committed(page, row, now)}))));
    if (name === deploysDef.name) return page.sources.deploys?.reply(body) ?? Response.json(reply(deploysDef, params, page.sources.noDeploys ? [] : deployed(now)));
    if (name === itemsDef.name) return Response.json(reply(itemsDef, params, asked(now).map(row => ({item: row.item, revision: row.revision, options: 'Blue | Green', rec: 'Blue', ...committed(page, row, now, true)}))));
    if (name === requestsDef.name) return Response.json(reply(requestsDef, params, requested));
    return Response.json(answer(body));
  }
  const globals = {document, window, fetch: fetchSynthetic, location: {origin: ORIGIN, hash: ''}, history: {replaceState() {}},
    addEventListener() {}, indexedDB: choiceDatabase(phone), requestAnimationFrame: run => setImmediate(run), MutationObserver: class {observe() {} disconnect() {}}};
  const saved = Object.keys(globals).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
  t.after(async () => {
    window.dispatch('pagehide');
    await new Promise(setImmediate);
    for (const [name, descriptor] of saved) descriptor ? Object.defineProperty(globalThis, name, descriptor) : delete globalThis[name];
  });
  // Only the clock is held, so each panel's checked time is exact.
  t.mock.timers.enable({apis: ['Date'], now: Math.floor(Date.now() / 1000) * 1000});
  page.opened = Date.now();
  await import(`../web/today/home.mjs?page=${++pages}`);
  await sources.pending?.(page);
  await settled(page);
  return page;
}
// Quiet: nothing in flight for several turns and no decision card still checking.
async function settled(page) {
  for (let i = 0, quiet = 0; i < 600; i++) {
    quiet = page.inflight || /Checking signing|checking…|Saving on this phone|Sending: /.test(page.text('v-today')) ? 0 : quiet + 1;
    if (quiet === 6) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail('Today did not settle: ' + page.text('connection'));
}
// Hiding and showing the page is how a reader's phone starts its next reads.
async function reopen(page, sources, elapsed) {
  Object.assign(page, {sources, opened: page.opened + elapsed});
  page.document.hidden = true;
  page.document.dispatch('visibilitychange');
  await settled(page);
  page.advance(elapsed);
  page.document.hidden = false;
  page.document.dispatch('visibilitychange');
  await settled(page);
}

// ---- What a reader can rely on ----
import {localTime as stamp} from '../web/today/local-time.mjs';
const pick = (page, selector) => page.document.querySelectorAll(selector);
const texts = (page, selector) => pick(page, selector).map(node => node.textContent);
const card = (page, id) => [...pick(page, '#ask-top .ask'), ...pick(page, '#asks .ask')].find(node => node.dataset.item === id);
const glance = (page, label) => pick(page, '#glance .tile').find(node => node.querySelector('.k').textContent === label).querySelector('.v').textContent;
const askLabel = 'Asks on the current page', deployLabel = 'Deploy events · last 24 hours';
const deployPanel = page => pick(page, '#overview-panels .brief-panel')[1];
const deployPanels = ['today-pace', 'pace-detail', 'log'], askPanels = ['ask-top', 'asks'];

function assertAsksFresh(page) {
  assert.match(page.text('asks-status'), /^2 asks · 1 featured · /);
  assert.ok(page.text('asks-status').includes('checked ' + stamp(page.opened)), 'Asks carry their own checked time');
  for (const id of ['asks-status', ...askPanels]) assert.equal(page.$(id).dataset.stale, 'false', id);
  assert.equal(page.$('ask-count').hidden, false);
  assert.equal(page.text('ask-count'), '2');
  assert.equal(glance(page, askLabel), '2');
  assert.match(page.text('today'), /2 items need you\./);
  assert.doesNotMatch(page.text('connection'), /asks:/);
}
// Usable means the plain Ask can be answered, not merely that it is drawn.
async function assertAsksUsable(page) {
  const plain = card(page, plainId), curated = card(page, curatedId);
  const buttons = plain.querySelectorAll('.decision-choice');
  assert.deepEqual(buttons.map(button => [button.dataset.action, button.disabled]), [['choose', false], ['choose', false], ['later', false], ['comment', true]]);
  assert.equal(plain.querySelector('.decision-status').textContent, 'Choose an option to record');
  // The curated Ask needs a signature, so it must not offer a plain choice.
  assert.ok(curated.querySelectorAll('.decision-choice').every(button => button.disabled));
  assert.match(curated.querySelector('.decision-status').textContent, /^Signing is off here/);
  buttons[1].click();
  const sheet = page.document.querySelector('.choice-confirm');
  assert.equal(sheet.querySelector('.choice-option').textContent, 'Green');
  assert.deepEqual(page.choices, [], 'nothing is sent before the reader confirms');
  sheet.querySelector('button').click();
  await settled(page);
  assert.deepEqual(page.choices.map(({clientTime, choiceId, ...choice}) => choice), [{item: itemRoot + plainId, itemRevision: 3, option: {index: 1, text: 'Green'}}]);
  assert.match(plain.querySelector('.decision-status').textContent, /^Recorded: Green /);
}
function assertAsksUnavailable(page, reason) {
  for (const id of askPanels) assert.equal(page.text(id), `Unavailable: ${reason}Checked ${stamp(page.opened)}`, id);
  assert.equal(page.text('asks-status'), 'Live asks · count unavailable');
  assert.equal(page.$('ask-count').hidden, true);
  assert.equal(page.text('ask-count'), '');
  assert.equal(glance(page, askLabel), '—');
  assert.match(page.text('today'), /^Needs-you status is unavailable.*Items needing you: UNKNOWN \(the asks read failed\)\./);
  assert.doesNotMatch(page.text('v-today'), /Nothing is waiting|\b0 (?:asks|items? needs?|other decisions)/);
  assert.ok(page.text('connection').includes(`asks: unavailable (${reason})`));
}

function assertDeploysFresh(page) {
  assert.deepEqual(texts(page, '#pace-tiles .v'), ['2', '0', '1']);
  assert.ok(page.text('pace-src').includes('checked ' + stamp(page.opened)), 'Deploys carry their own checked time');
  for (const id of ['pace-src', ...deployPanels]) assert.equal(page.$(id).dataset.stale, 'false', id);
  assert.equal(glance(page, deployLabel), '3');
  assert.match(page.text('today'), /3 deploy events in the last 24h: 2 succeeded, 0 rolled back, 1 failed\./);
  assert.equal(pick(page, '#log .entry').length, 3);
  assert.doesNotMatch(page.text('connection'), /deploys:/);
}
function assertDeploysUsable(page) {
  deployPanel(page).querySelector('.failed').click();
  const dialog = page.document.querySelector('dialog.evidence');
  assert.equal(dialog.open, true);
  assert.deepEqual(dialog.querySelectorAll('h3').map(node => node.textContent), ['sample-2 · failed']);
  assert.equal(dialog.querySelector('[role=status]').textContent, 'Selected snapshot');
  dialog.close();
}
function assertDeploysUnavailable(page, reason) {
  for (const id of deployPanels) assert.equal(page.text(id), `Unavailable: ${reason}Checked ${stamp(page.opened)}`, id);
  assert.match(deployPanel(page).textContent, /^Deployments · last 24 hoursUnavailable: /);
  assert.ok(deployPanel(page).textContent.includes(reason));
  assert.equal(deployPanel(page).querySelector('.outcome-counts'), null);
  assert.deepEqual(texts(page, '#pace-tiles .v'), ['—', '—', '—']);
  assert.ok(page.text('pace-src').startsWith('Unavailable: ' + reason));
  assert.equal(glance(page, deployLabel), '—');
  assert.match(page.text('today'), /Deploy events in the last 24h: UNKNOWN \(the deploy read failed\)\./);
  for (const id of ['v-today', 'v-pace', 'v-log']) assert.doesNotMatch(page.text(id), /No governed deploys|\b0 (?:deploy events|applied|succeeded|rolled back|failed)/, id);
  assert.ok(page.text('connection').includes(`deploys: unavailable (${reason})`));
}
const sourcesAvailable = page => page.text('connection').match(/^(\d\/4) live sources available/)?.[1];

// ---- Controls ----
test('control: with every source healthy both panels are fresh and usable', async t => {
  const page = await openToday(t);
  assert.equal(sourcesAvailable(page), '4/4');
  assertAsksFresh(page);
  assertDeploysFresh(page);
  await assertAsksUsable(page);
  assertDeploysUsable(page);
  // The failure checks below must be able to fail.
  for (const {reason} of Object.values(refusals)) {
    assert.throws(() => assertAsksUnavailable(page, reason), assert.AssertionError);
    assert.throws(() => assertDeploysUnavailable(page, reason), assert.AssertionError);
  }
  assert.deepEqual(page.foreign, []);
});

test('control: a verified empty read says zero, which an unavailable panel never does', async t => {
  const page = await openToday(t, {noAsks: true, noDeploys: true});
  assert.equal(sourcesAvailable(page), '4/4');
  assert.deepEqual([glance(page, askLabel), glance(page, deployLabel)], ['0', '0']);
  assert.deepEqual(texts(page, '#pace-tiles .v'), ['0', '0', '0']);
  assert.match(page.text('ask-top'), /^Nothing is waiting on you in the verified board\.$/);
  assert.match(page.text('log'), /^No governed deploys in the verified last 24 hours\.$/);
  for (const {reason} of Object.values(refusals)) {
    assert.throws(() => assertAsksUnavailable(page, reason), assert.AssertionError);
    assert.throws(() => assertDeploysUnavailable(page, reason), assert.AssertionError);
  }
});

// ---- One source refused ----
for (const [kind, refusal] of Object.entries(refusals)) {
  test(`Deploys refused by ${kind}: Asks stay fresh and can be answered`, async t => {
    const page = await openToday(t, {deploys: refusal});
    assert.equal(sourcesAvailable(page), '3/4');
    assertDeploysUnavailable(page, refusal.reason);
    assertAsksFresh(page);
    await assertAsksUsable(page);
    // Answering an Ask neither repairs nor hides the failed panel.
    assertDeploysUnavailable(page, refusal.reason);
    assert.deepEqual(page.foreign, []);
  });

  test(`Asks refused by ${kind}: Deploys stay fresh and can be inspected`, async t => {
    const page = await openToday(t, {asks: refusal});
    assert.equal(sourcesAvailable(page), '3/4');
    assertAsksUnavailable(page, refusal.reason);
    assertDeploysFresh(page);
    assertDeploysUsable(page);
    assert.deepEqual(page.choices, []);
    assert.deepEqual(page.foreign, []);
  });
}

// ---- A source that fails after a good read keeps its own, older time ----
const minutes = 5, elapsed = minutes * 60000;
const staleBadge = `STALE · last successful read ${minutes} min ago · live read failed`;
function assertStale(page, ids, key, reason) {
  for (const id of ids) {
    assert.equal(page.$(id).dataset.stale, 'true', id);
    assert.ok(page.text(id).startsWith(staleBadge), id);
  }
  assert.ok(page.text('connection').includes(`${key}: STALE · last successful read ${minutes} min ago (${reason})`));
}

test('Deploys refused on a refresh turn stale alone; Asks advance and can be answered', async t => {
  const page = await openToday(t), first = page.opened;
  await reopen(page, {deploys: refusals['an HTTP refusal']}, elapsed);
  assert.equal(sourcesAvailable(page), '3/4');
  assertAsksFresh(page);
  await assertAsksUsable(page);
  assertStale(page, ['pace-src', ...deployPanels], 'deploys', 'Reader returned HTTP 403');
  assert.ok(page.text('pace-src').includes('checked ' + stamp(first)), 'the failed read does not renew the checked time');
  assert.deepEqual(texts(page, '#pace-tiles .v'), ['2', '0', '1'], 'the last verified counts are kept');
  await reopen(page, {}, elapsed);
  assert.equal(sourcesAvailable(page), '4/4');
  assertDeploysFresh(page);
});

test('Asks refused on a refresh turn stale alone; Deploys advance and can be inspected', async t => {
  const page = await openToday(t), first = page.opened;
  await reopen(page, {asks: refusals['an HTTP refusal']}, elapsed);
  assert.equal(sourcesAvailable(page), '3/4');
  assertDeploysFresh(page);
  assertDeploysUsable(page);
  assertStale(page, ['asks-status', ...askPanels], 'asks', 'Reader returned HTTP 403');
  assert.ok(page.text('asks-status').includes('checked ' + stamp(first)), 'the failed read does not renew the checked time');
  assert.equal(glance(page, askLabel), '2', 'the last verified Asks are kept');
  await reopen(page, {}, elapsed);
  assert.equal(sourcesAvailable(page), '4/4');
  assertAsksFresh(page);
});

test('pending asks stay loading across the four-second fallback until verified', async t => {
  const held = Promise.withResolvers(), started = Promise.withResolvers();
  const page = await openToday(t, {
    asks: {reply() {started.resolve(); return held.promise;}},
    async pending(page) {
      await started.promise;
      try {
        for (const id of askPanels) assert.match(page.text(id), /^Loading asks/);
        await new Promise(resolve => setTimeout(resolve, 4100));
        for (const id of askPanels) assert.match(page.text(id), /^Loading asks/);
        assert.equal(page.$('ask-count').hidden, true);
      } finally {
        held.resolve(Response.json(reply(asksDef, {}, asked(Date.now()))));
      }
    }
  });
  assertAsksFresh(page);
  await assertAsksUsable(page);
});

// ---- A confirmed decision is no longer pending ----
function assertDecided(page) {
  assert.match(page.text('asks-status'), /^1 ask · 1 featured · 1 decided · /);
  assert.equal(page.text('ask-count'), '1');
  assert.equal(glance(page, askLabel), '1');
  assert.match(page.text('today'), /1 item needs you\./);
  assert.equal(card(page, plainId), undefined, 'the answered card is gone');
  assert.ok(card(page, curatedId), 'the other card stays');
  // The answer itself stays in reach.
  assert.match(page.text('last-decision'), /Last decision · Green/);
  pick(page, '#asks-status [data-inspect]').find(node => node.dataset.inspect === 'decided').click();
  const dialog = page.document.querySelector('dialog.evidence');
  assert.deepEqual(dialog.querySelectorAll('h3').map(node => node.textContent), ['Which sample colour?']);
  assert.match(dialog.textContent, /Decided: Green · /);
  dialog.close();
}

test('a confirmed decision leaves pending, and stays out after a reload and a return', async t => {
  const page = await openToday(t);
  await assertAsksUsable(page);
  await reopen(page, {decided: 'Green'}, elapsed);
  assertDecided(page);
  await reopen(page, {decided: 'Green'}, elapsed);
  assertDecided(page);
});
test('a new page load starts without the decided Ask', async t => assertDecided(await openToday(t, {decided: 'Green'})));
test('Later is recorded but its Ask stays pending', async t => {
  const page = await openToday(t, {decided: 'Later'});
  assertAsksFresh(page);
  assert.match(card(page, plainId).querySelector('.decision-status').textContent, /Later/);
});
test('a lost reply ends with the decision that was read back, without its card', async t => {
  const page = await openToday(t, {loseReply: true});
  card(page, plainId).querySelectorAll('.decision-choice')[1].click();
  page.document.querySelector('.choice-confirm').querySelector('button').click();
  await settled(page);
  assert.match(card(page, plainId).querySelector('.decision-status').textContent, /^Waiting to send: Green/);
  assert.equal(page.phone.size, 1);
  await reopen(page, {loseReply: true, decided: 'Green'}, elapsed);
  assertDecided(page);
  assert.equal(page.phone.size, 0, 'nothing is left waiting on the phone');
});
