// A published request on real Today, then its real Deck page, at phone size.
// Synthetic rows and a fixed clock. Every request is answered here; a challenge,
// an authenticator call or a request to another host fails the run.
import assert from 'node:assert/strict';
import {readFile, mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {answer, projection} from '../tests/today-startup-fixture.mjs';
import {requestPublication, revisionIri} from '../web/deck/model.mjs';
import {requestRow} from '../tests/signed-answers-fixture.mjs';
import * as fixture from '../tests/deck-fixture.mjs';
import {issued} from '../tests/deck-fixture.mjs';
import {grantQuery} from '../web/deck/signing-terms.mjs';

const load = async path => JSON.parse(await readFile('web/today/' + path + '.json', 'utf8'));
const requestsDef = await load('asks/requests'), graph = (await load('asks/query')).graph, prefix = new URL('/item/', graph).href;
const id = name => graph.split('/').at(-1) + '-' + name, at = value => Date.parse(value) / 1000;
const NOW = '2026-12-25T20:00:00Z', REQUEST_END = at('2027-01-01T16:00:00Z'), GRANT_END = at('2026-12-28T17:51:38Z');
const TODAY = 'https://today.example.test', DECK = 'https://sign.example.test';
const boundary = {requestGraph: requestsDef.graph, answerGraph: 'https://example.test/answers', itemGraph: graph, itemPrefix: prefix,
  revisionPredicate: 'urn:revision', statusPredicate: 'urn:status', openStatus: 'urn:open'};
const identity = {signer: 'dGVzdA', audience: 'synthetic-store', origin: DECK, rpId: 'sign.example.test', actor: 'fixture'};
const options = ['Repair the sample lamp for about $25', 'Buy another sample lamp for $275–300', 'Buy neither and use the old one'];
const text = {options: ` A) ${options[0]} B) ${options[1]} C) ${options[2]}\nREC: B because it is ready now`, rec: ' B because it is ready now'};
const ask = (name, changes = {}) => ({id: 'urn:aegis:deck:ask:' + id(name), revision: 1, seed: prefix + id(name), itemRevision: 7, title: 'Which sample lamp should we use?',
  options, actions: ['choose', 'later', 'comment'], expiresAt: REQUEST_END, ...changes});
const manifest = r => requestPublication(r, boundary).datums[1].o.value;
const published = r => ({requestId: r.id, revision: r.revision, revisionIri: revisionIri(r), manifest: manifest(r)});
const row = (name, changes = {}) => ({item: prefix + id(name), id: id(name), title: 'Which sample lamp should we use?', priority: 1, status: 'open', revision: 7,
  modified: '2026-12-25T19:00:00Z', created: '2026-12-24T00:00:00Z', gate: 'needs-stiwi', kind: 'task', ...changes});

const shots = process.env.RIKUY_TERMS_SCREENSHOTS; if (shots) await mkdir(shots, {recursive: true});
const browser = await chromium.launch({executablePath: process.env.RIKUY_BROWSER_EXECUTABLE || undefined});
async function open({today, deck} = {}) {
  const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, locale: 'en-US', timezoneId: 'America/New_York', serviceWorkers: 'block'});
  const page = await context.newPage(), bad = [], writes = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => bad.push(error.message));
  await page.clock.setFixedTime(new Date(NOW));
  await page.addInitScript(() => {
    window.signed = [];
    if (navigator.credentials) navigator.credentials.get = async () => {window.signed.push('authenticator'); throw Error('no authenticator here');};
  });
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (![TODAY, DECK].includes(url.origin)) {bad.push(url.href); return route.abort();}
    if (path === '/favicon.ico') return route.fulfill({status: 204});
    if (request.method() === 'POST') {
      if (url.origin === TODAY && path === '/ask') return route.fulfill({json: reply(request.postDataJSON(), today)});
      if (url.origin === TODAY && path === '/projections') return route.fulfill({json: projection(request.postDataJSON())});
      writes.push(path); return route.abort();
    }
    if (url.origin === TODAY && path === '/today/reader-config.mjs') return route.fulfill({contentType: 'text/javascript', body: `
      import {makeAskDecisionAdapter} from './ask-decision-adapter.mjs';
      export const enabled=true,readerOrigin=location.origin,liveFeed=false,heldTitleBatch=true,askDecisionsEnabled=true,controlledAsks=[];
      export const askChoice={endpoint:location.origin+'/choice'};
      export const askDecisionAdapter=makeAskDecisionAdapter({identity:${JSON.stringify(identity)},boundary:${JSON.stringify(boundary)},
        environment:{secure:true,origin:location.origin},readRequest:async()=>{throw Error('batch only');}});`});
    if (url.origin === DECK && path === '/deck/config.mjs') return route.fulfill({contentType: 'text/javascript', body: `
      const d=${JSON.stringify(deck)};
      window.deck=d;
      export const config={enabled:true,boundary:${JSON.stringify(boundary)},identity:${JSON.stringify(identity)},read:async()=>d.bundle,
        ${'grant' in (deck ?? {}) ? 'readGrant:async()=>d.grant,' : ''}
        writer:{identity:${JSON.stringify(identity)},store:{get:async()=>null},submit:async p=>{window.signed.push(p.datums.find(x=>x.p.endsWith('optionLabel')).o.value);return {state:'UNKNOWN'};}}};`});
    if (path === '/today/recently-deferred/coverage.json') return route.fulfill({json: {contract: 'seeds-deferral-coverage/v1', since: '2026-01-01T00:00:00Z', installationReceipt: 'synthetic'}});
    // The signing origin serves only its own pages.
    if (url.origin === DECK && !path.startsWith('/deck/')) {bad.push(url.href); return route.fulfill({status: 404});}
    try {
      const name = path.endsWith('/') ? path + 'index.html' : path;
      await route.fulfill({contentType: /\.m?js$/.test(name) ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : name.endsWith('.json') ? 'application/json' : 'text/html', body: await readFile('dist' + name)});
    } catch {await route.fulfill({status: 404});}
  });
  return {page, close: async (signed = []) => {
    assert.deepEqual([bad, writes, await page.evaluate(() => window.signed)], [[], [], signed]);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390, 'no sideways scroll');
    await context.close();
  }};
}
function reply(body, {rows, requests}) {
  const base = answer(body), found = {
    daily_brief_asks_v6: rows, daily_brief_deck_requests_v1: requests,
    daily_brief_ask_items_v4: rows.map(({gate, kind, ...r}) => ({...r, ...text}))
  }[body.name];
  return found ? {...base, rows: found, count: found.length} : base;
}
const lamp = ask('lamp'), bundle = (r = lamp, itemText = {}) => ({complete: true, rows: [], freshItem: {graph, seed: r.seed, revision: 7, status: boundary.openStatus},
  requestRow: {graph: boundary.requestGraph, requestId: r.id, currentRevision: r.revision, revisionIri: revisionIri(r), manifest: manifest(r), complete: true},
  ...(itemText && {itemText: {graph, seed: r.seed, revision: 7, ...text, ...itemText}})});
const grant = {...await grantQuery(lamp, boundary, identity), validFrom: at(NOW) - 60, validUntil: GRANT_END, revoked: false};
let link;

const cases = {
  async 'Today links every item type with a published request'() {
    const kinds = {lamp: {}, typed: {kind: 'ask', gate: 'ask-type'}, bug: {kind: 'bug'}, plain: {kind: undefined}};
    const old = {stale: {itemRevision: 6}, newer: {itemRevision: 8}, lapsed: {expiresAt: at(NOW) - 1}};
    const rows = [...Object.entries(kinds).map(([name, extra]) => row(name, extra)), ...Object.keys(old).map(name => row(name)), row('unpublished')];
    const requests = [...Object.keys(kinds).map(name => published(ask(name))), ...Object.entries(old).map(([name, extra]) => published(ask(name, extra)))];
    const {page, close} = await open({today: {rows, requests}});
    await page.goto(TODAY + '/today/');
    const card = name => page.locator(`.ask[data-item="${id(name)}"], .ask:has([data-item="${id(name)}"])`).first();
    for (const name of Object.keys(kinds)) {
      const sign = card(name).getByRole('link', {name: 'Sign on the Deck'}); await sign.waitFor();
      const url = new URL(await sign.getAttribute('href'));
      assert.equal(url.origin + url.pathname, DECK + '/deck/');
      assert.deepEqual(Object.fromEntries(url.searchParams), {request: ask(name).id, revision: '1', seed: prefix + id(name), itemRevision: '7', expiresAt: String(REQUEST_END)});
      assert.equal(await card(name).locator('.decision-choice:visible').count(), 0, name + ': no plain choice beside the link');
      if (name === 'lamp') {link = url.href; if (shots) {await card(name).scrollIntoViewIfNeeded(); await page.screenshot({path: shots + '/today-task-390.png'});}}
    }
    for (const name of Object.keys(old)) {
      await card(name).getByRole('button', {name: 'Check again'}).waitFor();
      assert.equal(await card(name).getByRole('link', {name: 'Sign on the Deck'}).count(), 0, name);
      assert.equal(await card(name).locator('.decision-choice:enabled').count(), 0, name + ': a bad request never opens a plain choice');
      assert.doesNotMatch(await card(name).innerText(), /Being prepared/);
    }
    await card('unpublished').locator('.decision-choice:enabled').first().waitFor();
    assert.equal(await card('unpublished').getByRole('link', {name: 'Sign on the Deck'}).count(), 0);
    await close();
  }
};
const deckCase = (name, deck, check, signed) => {cases['Deck: ' + name] = async () => {
  const {page, close} = await open({deck: {bundle: bundle(), ...deck}});
  await page.goto(link); await page.getByRole('heading', {name: lamp.title}).waitFor();
  await page.waitForFunction(() => document.querySelector('[data-action]'));
  assert.deepEqual(await page.evaluate(() => window.signed), [], 'opening the page signs nothing');
  const say = key => page.locator(`[data-${key}]:not(button)`).innerText(), enabled = page.locator('[data-action]:enabled');
  await check({page, say, enabled});
  if (shots) await page.screenshot({path: `${shots}/deck-${name.replace(/[^a-z]+/gi, '-').toLowerCase()}-390.png`});
  await close(signed);
};};
const open6 = async enabled => {await enabled.first().waitFor(); assert.equal(await enabled.count(), 5);};
deckCase('grant ends first', {grant}, async ({page, say, enabled}) => {
  await open6(enabled);
  assert.equal(await say('recommendation'), 'Recommended: ' + options[1]);
  assert.equal(await say('sign-by'), 'Sign by Dec 28, 2026, 12:51:38 PM EST.');
  assert.equal(await page.locator('[data-sign-by] time').getAttribute('datetime'), '2026-12-28T17:51:38.000Z');
  assert.match(await say('passkey'), /^Tapping a choice, Later or Add comment starts signing with your existing passkey\./);
  assert.deepEqual(await page.locator('button[data-recommended]').allInnerTexts().then(all => all.map(t => t.replace(/\s+/g, ' '))), [options[1] + ' Recommended']);
  const [terms, first] = await Promise.all([page.locator('.signing-terms').boundingBox(), enabled.first().boundingBox()]);
  assert.ok(terms.y + terms.height <= Math.min(844, first.y), 'the terms are on the first screen, above every choice');
});
deckCase('request ends first', {grant: {...grant, validUntil: REQUEST_END + 86400}}, async ({say, enabled}) => {
  await open6(enabled); assert.equal(await say('sign-by'), 'Sign by Jan 1, 2027, 11:00:00 AM EST.');
});
deckCase('no grant evidence', {}, async ({page, say, enabled}) => {
  await open6(enabled);
  assert.equal(await say('sign-by'), 'Sign-by time unavailable. The request ends Jan 1, 2027, 11:00:00 AM EST, but signing can close sooner and this page can’t read when.');
  assert.match(await page.getByRole('status').innerText(), /can’t confirm that signing is open/);
});
const blocked = words => async ({page, say, enabled}) => {
  assert.match(await say('sign-by'), words); assert.equal(await enabled.count(), 0);
  assert.equal(await page.locator('[data-passkey]').count(), 0);
  assert.equal(await page.getByRole('status').innerText(), 'You can’t sign this decision now.');
};
deckCase('no grant exists', {grant: null}, blocked(/^Signing isn’t open/));
deckCase('grant for another signer', {grant: {...grant, signer: 'b3RoZXI'}}, blocked(/^UNKNOWN — do not sign/));
deckCase('grant for an older request', {grant: {...grant, requestRevision: 2}}, blocked(/^UNKNOWN — do not sign/));
deckCase('grant revoked', {grant: {...grant, revoked: true}}, blocked(/^Signing was withdrawn/));
deckCase('grant ended', {grant: {...grant, validUntil: at(NOW) - 1}}, blocked(/^Signing closed Dec 25, 2026, 2:59:59 PM EST/));
for (const [name, value] of [['no item text', bundle(lamp, null)], ['item text for another version', bundle(lamp, {revision: 8})], ['item options differ', bundle(lamp, {options: 'A) One B) Two'})]])
  deckCase(name, {grant, bundle: value}, async ({page, say, enabled}) => {
    await open6(enabled); assert.match(await say('recommendation'), /^Recommendation unavailable/); assert.equal(await page.locator('button[data-recommended]').count(), 0);
  });
deckCase('one tap signs one choice', {grant}, async ({page, enabled}) => {
  await open6(enabled); await page.locator('button[data-recommended]').tap();
  await page.getByRole('status').filter({hasText: 'do not sign again'}).waitFor();
}, [options[1]]);
deckCase('time passes while open', {grant}, async ({page, say, enabled}) => {
  await open6(enabled); await page.clock.setFixedTime(new Date(GRANT_END * 1000));
  await enabled.first().tap(); await page.locator('[data-sign-by=ended]').waitFor();
  assert.match(await say('sign-by'), /^Signing closed Dec 28/); assert.equal(await enabled.count(), 0);
});

deckCase('retry delay from service and proxy', {}, async ({page, enabled}) => {
  await page.evaluate(async () => {
    const {config} = await import('/deck/config.mjs');
    const {PendingWrite} = await import('/deck/pending.mjs');
    const {mount} = await import('/deck/view.mjs');
    const failures = [Error('Too many challenges, try again in 17 seconds'), new Response(null, {status: 429, headers: {'Retry-After': '24'}}), {status: 429}];
    config.writer = new PendingWrite({identity: config.identity, store: {get: async () => null},
      transport: {challenge: async () => {throw failures.shift();}}, sign: () => window.signed.push('unexpected')});
    await mount(document.querySelector('main'), config);
  });
  for (const seconds of [17, 24, null]) {
    await enabled.first().tap();
    await page.locator('main[aria-busy=false]').waitFor();
    assert.equal(await page.getByRole('status').innerText(), 'Too many attempts just now, try again ' + (seconds ? 'in ' + seconds + ' seconds' : 'in a moment'));
    await open6(enabled);
  }
});

deckCase('manual status recovers a throttled receipt and fact read', {}, async ({page, enabled}) => {
  const {ask, boundary, who, freshItem} = fixture;
  await page.exposeFunction('issue', p => issued(p));
  await page.exposeFunction('evidence', p => fixture.evidence(p));
  await page.evaluate(async ({boundary, who, bundle}) => {
    const {mount} = await import('/deck/view.mjs');
    const {PendingWrite} = await import('/deck/pending.mjs');
    const {PendingStore} = await import('/deck/storage.mjs');
    const store = await PendingStore.open(who, boundary);
    window.counts = {signs: 0, commits: 0, receipts: 0, facts: 0};
    let proof;
    const now = () => 1900000000;
    const writer = new PendingWrite({identity: who, store, now,
      sign: async () => {counts.signs++; return {client_data_json: 'a', authenticator_data: 'b', signature: 'c'};},
      transport: {
        challenge: async p => {proof = await window.evidence(p); return window.issue(p);},
        commit: async () => {counts.commits++;},
        receipt: async () => {
          if (++counts.receipts === 1) throw new Response(null, {status: 429});
          return proof.response;
        },
        readback: async () => ++counts.facts === 1 ? {status: 429, retryAfter: 17} : proof.readback
      }});
    await mount(document.querySelector('main'), {enabled: true, boundary, identity: who, writer, now,
      read: async () => proof ? {...bundle, rows: [{row: proof.row, receipt: proof.response}]} : bundle});
  }, {boundary, who, bundle: {complete: true, requestRow: requestRow(ask), rows: [], freshItem}});
  await enabled.first().tap();
  for (const hint of ['try again in a moment', 'try again in 17 seconds']) {
    await page.locator('main[aria-busy=false]').waitFor();
    const message = await page.getByRole('status').innerText();
    assert.ok(message.includes(hint), message);
    assert.match(message, /Delivery is unknown/);
    assert.doesNotMatch(message, /nothing was saved|nothing was sent/i);
    assert.equal(await enabled.count(), 0);
    await page.getByRole('button', {name: 'Check status'}).tap();
  }
  await page.locator('main[aria-busy=false] section[data-state=ANSWERED]').waitFor();
  assert.deepEqual(await page.evaluate(() => counts), {signs: 1, commits: 1, receipts: 3, facts: 2});
});

deckCase('commit limit checks without another signature', {}, async ({page, enabled}) => {
  await page.exposeFunction('issueLimited', p => issued(p, {audience: identity.audience, actor: identity.actor, expires_at: at(NOW) + 300}));
  await page.evaluate(async () => {
    const {config} = await import('/deck/config.mjs');
    const {PendingStore} = await import('/deck/storage.mjs');
    const {PendingWrite} = await import('/deck/pending.mjs');
    const {mount} = await import('/deck/view.mjs');
    const store = await PendingStore.open(config.identity, config.boundary);
    window.counts = {signs: 0, commits: 0, reads: 0};
    const writer = new PendingWrite({identity: config.identity, store,
      sign: async () => {counts.signs++; return {client_data_json: 'a', authenticator_data: 'b', signature: 'c'};},
      transport: {
        challenge: window.issueLimited,
        commit: async () => {
          counts.commits++;
          return new Response(null, {status: 429, headers: {'Retry-After': '17', Date: new Date().toUTCString()}});
        },
        receipt: async () => {counts.reads++; return {found: false};}
      }});
    await mount(document.querySelector('main'), {...config, writer});
    const schedule = window.setTimeout;
    window.setTimeout = (fn, ms, ...args) => {
      if (ms < 10000) return schedule(fn, ms, ...args);
      window.nextCheck = fn;
      window.delay = ms;
    };
  });
  await enabled.first().tap();
  await page.waitForFunction(() => window.nextCheck);
  assert.equal(await page.getByRole('status').innerText(), 'Too many attempts just now. Checking whether your answer arrived, next look in 17 seconds.');
  for (let i = 0; i < 5; i++) {
    assert.equal(await enabled.count(), 0);
    const delay = await page.evaluate(() => {
      const next = window.nextCheck;
      window.nextCheck = null;
      next();
      return window.delay;
    });
    if (i < 4) assert.equal(delay, 17000);
    else assert.ok(delay > 17000 && delay <= 306000);
    await page.locator('main[aria-busy=false]').waitFor();
  }
  assert.equal(await page.evaluate(() => window.nextCheck), null);
  await page.getByRole('button', {name: 'Check again'}).tap();
  await page.locator('main[aria-busy=false]').waitFor();
  assert.deepEqual(await page.evaluate(() => counts), {signs: 1, commits: 1, reads: 7});
});

deckCase('database upgrade fences both opening orders', {}, async ({page}) => {
  const results = await page.evaluate(async () => {
    const {config} = await import('/deck/config.mjs');
    const {PendingStore} = await import('/deck/storage.mjs');
    const {sha256, utf8} = await import('/deck/value.mjs');
    const {identity} = await import('/deck/evidence.mjs');
    const {scope} = await import('/deck/model.mjs');
    const name = 'rikuy-online-intent-v1-' + await sha256(utf8(JSON.stringify([identity(config.identity), scope(config.boundary)])));
    const legacy = () => new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('pending');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const current = () => PendingStore.open(config.identity, config.boundary);
    const old = await legacy();
    const blocked = await current().then(store => store.close(), error => error.message);
    old.close();
    const modern = await current();
    const fenced = await legacy().then(db => db.close(), error => error.name);
    modern.close();
    return [blocked, fenced];
  });
  assert.deepEqual(results, ['Close other tabs with this page, then reload', 'VersionError']);
});

deckCase('waiting views lose their shared attempt or leave the page', {}, async ({page}) => {
  const {ask, boundary, who, freshItem} = fixture;
  const results = await page.evaluate(async ({boundary, who, bundle, proof, grant}) => {
    const {mount} = await import('/deck/view.mjs');
    const {PendingWrite} = await import('/deck/pending.mjs');
    const {PendingStore} = await import('/deck/storage.mjs');
    const {row, response, readback} = proof, {challenge, content_hash} = response.receipt;
    const timers = [], schedule = window.setTimeout;
    window.setTimeout = (fn, ms, ...args) => ms === 17000 ? timers.push(fn) : schedule(fn, ms, ...args);
    const results = [];
    for (const scenario of ['accepted', 'ended', 'replaced', 'detached']) {
      const roots = [document.createElement('div'), document.createElement('div')];
      document.querySelector('main').replaceChildren(...roots);
      const stores = await Promise.all(roots.map(() => PendingStore.open(who, boundary)));
      const slot = stores[0].forRequest({id: bundle.requestRow.requestId, revision: bundle.requestRow.currentRevision});
      const record = {nonce: challenge.nonce, proposal: challenge.proposal, contentHash: content_hash,
        notAfter: 2000000000, state: 'PENDING'};
      await slot.insert(record);
      await slot.change(record.nonce, {state: 'UNKNOWN', expired: true, delay: 17, grantEnded: scenario !== 'accepted'});
      let reads = 0, grants = 0, receipts = 0, resolved = false;
      for (const [i, root] of roots.entries()) {
        const writer = new PendingWrite({identity: who, store: stores[i], sign: () => window.signed.push('unexpected'),
          transport: {receipt: async () => {receipts++; return scenario === 'accepted' ? response : {found: false};},
            readback: async () => readback}});
        await mount(root, {enabled: true, boundary, identity: who, writer, now: () => 1900000000,
          read: async () => {
            if (i) reads++;
            return resolved && scenario === 'accepted' ? {...bundle, rows: [{row, receipt: response}]} : bundle;
          },
          readGrant: async () => {
            if (i) grants++;
            if (resolved) throw Error('permission unavailable');
            return grant;
          }});
      }
      const fire = async root => {
        timers.shift()();
        while (root.getAttribute('aria-busy') === 'true') await new Promise(resolve => schedule(resolve, 0));
      };
      resolved = true;
      if (scenario === 'detached') {
        roots[1].remove();
        timers.shift();
      } else {
        await fire(roots[0]);
        if (await slot.get()) throw Error('first view did not clear the attempt');
        if (scenario === 'replaced') await slot.insert({...record, nonce: 'c'.repeat(64)});
      }
      const before = receipts;
      await fire(roots[1]);
      const enabled = roots[1].querySelectorAll('[data-action]:enabled').length;
      roots[1].querySelector('[data-action]').click();
      results.push([scenario, roots[1].querySelector('section').dataset.state, reads, grants, receipts - before,
        enabled, roots[1].getAttribute('aria-busy') === 'true']);
      const left = await slot.get();
      if (left?.state === 'PENDING') await slot.remove(left.nonce, left.state);
      stores.forEach(store => store.close());
    }
    return results;
  }, {boundary, who, bundle: {complete: true, requestRow: requestRow(ask), rows: [], freshItem},
    proof: await fixture.evidence(), grant: {...await grantQuery(ask, boundary, who), validFrom: 1899999999, validUntil: 1900000300, revoked: false}});
  assert.deepEqual(results, [
    ['accepted', 'ANSWERED', 2, 1, 0, 0, false],
    ['ended', 'WAITING', 2, 2, 0, 0, false],
    ['replaced', 'WAITING', 2, 2, 0, 0, false],
    ['detached', 'WAITING', 1, 1, 0, 0, false]
  ]);
});

deckCase('ended permission disables choices', {}, async ({page, enabled}) => {
  await page.evaluate(async () => {
    const {config} = await import('/deck/config.mjs');
    config.writer.submit = async () => ({state: 'GRANT_ENDED'});
  });
  await enabled.first().tap();
  await page.locator('main[aria-busy=false]').waitFor();
  assert.equal(await enabled.count(), 0);
  assert.equal(await page.getByRole('status').innerText(), 'Signing is not possible right now, the permission for it has ended. Nothing was saved.');
});

deckCase('retained intents stay with their request across reload', {}, async ({page, enabled}) => {
  // Start in the original single-slot database, before the request expires.
  await page.evaluate(async ({lamp, now}) => {
    const {config} = await import('/deck/config.mjs');
    const {PendingStore} = await import('/deck/storage.mjs');
    const {buildProposal} = await import('/deck/model.mjs');
    const store = await PendingStore.open(config.identity, config.boundary);
    const proposal = buildProposal({boundary: config.boundary, ask: lamp, freshItem: window.deck.bundle.freshItem, signer: config.identity.signer, now,
      action: {operationId: 'a'.repeat(64), action: 'comment', optionLabel: null, comment: 'A note'}});
    const nonce = 'b'.repeat(64);
    await store.insert({proposal, nonce, contentHash: 'sha256:' + 'c'.repeat(64), notAfter: lamp.expiresAt, state: 'PENDING'});
    await store.change(nonce, {state: 'ACCEPTED'});
    store.close();
  }, {lamp, now: at(NOW)});
  await page.reload();
  let challenges = 0;
  await page.exposeFunction('issueFixture', p => issued(p, {
    nonce: (++challenges).toString(16).padStart(64, '0'), audience: identity.audience,
    actor: identity.actor, expires_at: REQUEST_END + 300
  }));
  const draw = async current => page.evaluate(async current => {
    const {config} = await import('/deck/config.mjs');
    const {PendingStore} = await import('/deck/storage.mjs');
    const {PendingWrite} = await import('/deck/pending.mjs');
    const {mount} = await import('/deck/view.mjs');
    const store = await PendingStore.open(config.identity, config.boundary);
    let commits = 0;
    const writer = new PendingWrite({identity: config.identity, store,
      sign: async () => ({client_data_json: 'a', authenticator_data: 'b', signature: 'c'}),
      transport: {
        challenge: window.issueFixture,
        commit: async ({nonce}) => {
          if (++commits === 1) return {nonce, status: 410, code: 'challenge_expired'};
          throw Error('lost reply');
        },
        receipt: async () => ({found: false})
      }});
    window.intentStore = store;
    await mount(document.querySelector('main'), {...config, writer, read: async () => current});
  }, current);
  await draw(bundle());
  assert.equal(await enabled.count(), 0);
  await draw(bundle(ask('other')));
  await open6(enabled);
  await page.clock.setFixedTime(new Date(REQUEST_END * 1000));
  const renewed = {...lamp, revision: 2, expiresAt: REQUEST_END + 86400};
  await draw(bundle(renewed));
  await open6(enabled);
  await enabled.first().tap();
  await page.locator('[data-reason=refused]').waitFor();
  await open6(enabled);
  await enabled.first().tap();
  await page.locator('[data-recover]:enabled').waitFor();
  assert.equal(challenges, 2);
  assert.equal(await enabled.count(), 0);
  // A delayed refusal from the previous attempt cannot discard the new one.
  assert.deepEqual(await page.evaluate(async ({lamp, renewed}) => {
    const slot = window.intentStore.forRequest(renewed);
    const refused = await slot.refused('1'.padStart(64, '0')).then(() => true, () => false);
    return [refused, (await slot.get()).state, (await window.intentStore.forRequest(lamp).get()).state];
  }, {lamp, renewed}), [false, 'UNKNOWN', 'ACCEPTED']);
  await page.clock.setFixedTime(new Date((REQUEST_END + 601) * 1000));
  await draw(bundle(renewed));
  await page.locator('[data-recover]:enabled').tap();
  await page.locator('main[aria-busy=false]').waitFor();
  assert.equal(await enabled.count(), 0);
  assert.equal(challenges, 2);
  await draw(bundle(ask('other', {expiresAt: REQUEST_END + 86400})));
  await open6(enabled);
});

try {
  const [first, ...rest] = Object.entries(cases);
  const run = async ([name, check]) => {try {await check();} catch (error) {error.message = name + ': ' + error.message; throw error;} console.log('PASS ' + name);};
  await run(first); // Gives the link that every Deck case opens.
  for (let i = 0; i < rest.length; i += 2) await Promise.all(rest.slice(i, i + 2).map(run));
  console.log('PASS signing terms at 390x844: no challenge, authenticator call or nonlocal request on load');
} finally {await browser.close();}
