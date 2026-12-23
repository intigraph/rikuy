import test from 'node:test';
import assert from 'node:assert/strict';
import {boundary, who, ask} from './deck-fixture.mjs';
import {handoffUrl, readSelection} from '../web/deck/handoff.mjs';
import {mountAskDecision} from '../web/today/ask-decisions.mjs';
import {mountControlledAsk} from '../web/today/controlled-ask-view.mjs';

// Two cards wait on delayed Deck lookups while a card, or the request behind it,
// moves on. The real card view renders the outcome on a minimal synthetic DOM.
class Node {
  constructor(tag) {Object.assign(this, {tag, children: [], attrs: {}, listeners: [], text: '', isConnected: true, ownerDocument: globalThis.document});}
  set textContent(value) {this.text = value; this.children = [];}
  get textContent() {return this.text + this.children.map(c => c.textContent).join('');}
  setAttribute(key, value) {this.attrs[key] = value;}
  append(...nodes) {this.children.push(...nodes);}
  replaceChildren(...nodes) {this.text = ''; this.children = nodes;}
  addEventListener(type, run, {once = false} = {}) {this.listeners.push({type, run, once});}
  all(tag) {return this.children.flatMap(c => [...(c.tag === tag ? [c] : []), ...c.all(tag)]);}
  querySelector(tag) {return this.all(tag)[0] ?? null;}
  // Returns the address a tap would open, or null when nothing opens.
  click() {
    let prevented = false;
    const found = this.listeners.filter(l => l.type === 'click');
    this.listeners = this.listeners.filter(l => !(l.type === 'click' && l.once));
    for (const l of found) l.run({preventDefault() {prevented = true;}});
    return prevented ? null : this.href ?? null;
  }
}
globalThis.document = {createElement: tag => new Node(tag)};
globalThis.fetch = () => {throw Error('this test is offline');};

const item = name => boundary.itemPrefix + name;
const settle = () => new Promise(resolve => setImmediate(resolve));

function fixture(name) {
  const request = {...ask, id: 'https://example.test/request/' + name, seed: item(name), settlement: {target: item(name + '-work'), targetRevision: 4}};
  const row = {kind: 'ask', item: request.seed, id: name, title: 'Synthetic ' + name, status: 'open', answerChecked: true,
    revision: request.itemRevision, unblocks: request.settlement.target, expires: new Date(request.expiresAt * 1000).toISOString(),
    controlled: {revision: request.itemRevision, held: false}};
  return {name, request, row, waiting: []};
}
// The lookup answers with whatever request is current when it finally resolves.
const lookup = card => () => new Promise(resolve => {
  card.waiting.push(() => resolve({handoff: {url: handoffUrl(who.origin, card.request)}}));
});
const resolveLookup = async card => {
  assert.equal(card.waiting.length, 1, card.name + ' has one lookup in flight');
  card.waiting.pop()();
  await settle();
};
function mountCards(t) {
  // Fixed clock; mocked timers also keep the link's expiry timer from running.
  t.mock.timers.enable({apis: ['setTimeout', 'Date'], now: 1900000000 * 1000});
  const cards = ['one', 'two'].map(fixture);
  for (const card of cards) {
    card.root = new Node('article');
    card.refreshes = 0;
    mountControlledAsk(card.root, card.row, {adapter: lookup(card), stale: false, refresh: () => {card.refreshes++;}});
  }
  return cards;
}
const status = card => card.root.all('p')[0].textContent;
function assertOpensOnlyOwn(card) {
  const links = card.root.all('a');
  assert.equal(links.length, 1, card.name + ' has one link');
  assert.match(status(card), /^Ready/);
  assert.equal(card.root.all('button').length, 0);
  const url = links[0].click();
  assert.equal(new URL(url).origin + new URL(url).pathname, who.origin + '/deck/');
  assert.deepEqual({...readSelection(url)}, {request: card.request.id, revision: card.request.revision, seed: card.row.item, itemRevision: card.row.revision,
    target: card.row.unblocks, targetRevision: 4, expiresAt: card.request.expiresAt});
}
function assertRecoverable(card) {
  assert.deepEqual(card.root.all('a'), [], card.name + ' shows no stale or wrong-card link');
  assert.match(status(card), /^Held · no verified signing request for this source revision$/);
  assert.deepEqual(card.root.all('button').map(b => b.textContent), ['Check again']);
}

const onCard = {
  revision: card => {card.row.revision++; card.row.controlled.revision++;},
  target: card => {card.row.unblocks = item('moved-work');}
};
const onRequest = {
  revision: card => {card.request = {...card.request, itemRevision: card.request.itemRevision + 1};},
  target: card => {card.request = {...card.request, settlement: {...card.request.settlement, target: item('moved-work')}};}
};

test('control: without drift each delayed lookup opens only its own card target', async t => {
  const [one, two] = mountCards(t);
  for (const card of [one, two]) {
    assert.deepEqual(card.root.all('a'), [], 'no link before the lookup resolves');
    assert.match(status(card), /^Checking/);
  }
  await resolveLookup(two);
  assertOpensOnlyOwn(two);
  assert.deepEqual(one.root.all('a'), [], 'the other card is still waiting');
  await resolveLookup(one);
  assertOpensOnlyOwn(one);
  assertOpensOnlyOwn(two);
});

for (const field of ['revision', 'target']) {
  for (const [side, drift, catchUp] of [['card', onCard, onRequest], ['request', onRequest, onCard]]) {
    for (const index of [0, 1]) {
      test(`${field} drift on the ${side} of card ${index + 1} is refused there only, then recovers`, async t => {
        const cards = mountCards(t), moved = cards[index], matched = cards[1 - index];
        drift[field](moved);
        await resolveLookup(moved);
        assertRecoverable(moved);
        await resolveLookup(matched);
        assertOpensOnlyOwn(matched);
        assertRecoverable(moved);
        // Once card and request agree again, the offered check restores its own link.
        catchUp[field](moved);
        moved.root.all('button')[0].click();
        assert.equal(moved.refreshes, 1);
        assert.deepEqual(moved.root.all('a'), []);
        await resolveLookup(moved);
        assertOpensOnlyOwn(moved);
        assertOpensOnlyOwn(matched);
      });
    }
  }
}

test('a lookup answering with the other card request is refused on both cards', async t => {
  const [one, two] = mountCards(t);
  // Both cards settle the same work at the same revision, so only the item differs.
  two.row.unblocks = one.row.unblocks;
  two.request = {...two.request, settlement: one.request.settlement};
  [one.request, two.request] = [two.request, one.request];
  await resolveLookup(one);
  await resolveLookup(two);
  assertRecoverable(one);
  assertRecoverable(two);
});

test('the decision mount itself refuses drift and leaves the card root untouched', async () => {
  for (const drift of [null, ...Object.values(onCard), ...Object.values(onRequest)]) {
    const card = fixture('one'), root = new Node('section');
    const mounting = mountAskDecision(root, card.row, lookup(card));
    drift?.(card);
    card.waiting.pop()();
    if (drift) {
      await assert.rejects(mounting, /^Error: Invalid signing handoff$/);
      assert.deepEqual(root.children, []);
    } else {
      await mounting;
      assert.deepEqual(root.children.map(c => c.textContent), ['Sign on the Deck']);
    }
  }
});
