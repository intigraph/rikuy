// # arming: ci synthetic Deck answer states at phone size; every request intercepted.
// The historical settlement port is offered as a trap and must never be called.
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('../', import.meta.url));
const browser = await chromium.launch({executablePath: process.env.RIKUY_BROWSER_EXECUTABLE || undefined,
  headless: process.env.RIKUY_BROWSER_HEADED !== '1', args: ['--no-sandbox', '--disable-dev-shm-usage']});
try {
  for (const mode of ['storage-failure', 'draft', 'uncertain', 'signed', 'accepted', 'lost-response', 'no-port', 'no-target', 'later', 'answered', 'closed', 'history', 'expired-answer', 'expired', 'conflict', 'forged', 'today-card', 'mismatched-card', 'newer-card', 'history-card', 'adapter-card', 'adapter-mismatch']) {
    const context = await browser.newContext(process.env.RIKUY_SETTLEMENT_DEMO_DIR && mode === 'accepted' ? {viewport: {width: 1280, height: 720}, recordVideo: {dir: process.env.RIKUY_SETTLEMENT_DEMO_DIR, size: {width: 1280, height: 720}}} : {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true}), page = await context.newPage(), errors = [], blocked = [];
    page.on('pageerror', e => errors.push(e.message));
    await context.route('**/*', async route => {
      const u = new URL(route.request().url());
      if (u.origin === 'https://sign.example.test') {
        if (u.pathname === '/') return route.fulfill({contentType: 'text/html', body: '<meta name=viewport content="width=device-width"><main></main>'});
        if (/^\/(web\/deck\/[a-z-]+|tests\/deck-(?:fixture|reasons-fixture)|web\/today\/ask-decisions|web\/today\/ask-decision-adapter|web\/today\/(?:request-batch|signed-answers|stored-query|split|reader-mode)|web\/today\/knowledge\/model)\.mjs$/.test(u.pathname)) return route.fulfill({contentType: 'text/javascript', body: await readFile(root + u.pathname)});
      }
      blocked.push(u.href); await route.abort();
    });
    await page.goto('https://sign.example.test/');
    await page.evaluate(async mode => {
      const f = await import('/tests/deck-fixture.mjs'), m = await import('/web/deck/model.mjs'), {mount} = await import('/web/deck/view.mjs');
      const adapterMode = mode.startsWith('adapter-'), today = ['today-card', 'mismatched-card', 'newer-card', 'history-card'].includes(mode) || adapterMode;
      const boundary = today ? {...f.boundary, itemPrefix: 'https://seeds.local/item/', itemGraph: 'https://seeds.local/project/aegis'} : f.boundary;
      const ask = {...f.ask, ...(today ? {seed: boundary.itemPrefix + 'aegis-fixture'} : {}), settlement: {target: boundary.itemPrefix + 'aegis-linked', targetRevision: 12}};
      if (mode === 'no-target') delete ask.settlement;
      const restored = {draft: 'PENDING', uncertain: 'UNKNOWN', signed: 'ACCEPTED'}[mode];
      let evidence, second, pending = restored ? {state: restored} : null, lost = mode === 'lost-response';
      window.calls = {send: 0, read: 0, sign: 0}; window.pending = () => pending;
      const native = {
        settle: async () => {window.calls.send++; throw Error('settlement is off');},
        reconcile: async () => {window.calls.read++; throw Error('settlement is off');}
      };
      const writer = {identity: f.who, store: {get: async () => {if (mode === 'storage-failure') throw Error('IndexedDB transaction failed'); return pending;}},
        submit: async p => {window.calls.sign++; pending = {state: 'SENT'}; evidence = await f.evidence(p); return {state: lost ? 'UNKNOWN' : 'ACCEPTED', proposal: p, proof: {receiptIri: evidence.row.receiptIri}};},
        reconcile: async () => ({state: 'ACCEPTED', proposal: JSON.parse(evidence.row.manifest), proof: {receiptIri: evidence.row.receiptIri}}),
        acknowledge: async () => {pending = null;}
      };
      const signed = ['answered', 'closed', 'history', 'expired-answer', 'conflict', 'forged', 'newer-card', 'history-card'].includes(mode);
      if (signed) {
        const answer = (operationId, optionLabel) => f.evidence(m.buildProposal({boundary, ask, signer: f.who.signer, now: 1900000000, action: {operationId, action: 'choose', optionLabel, comment: ''},
          freshItem: {...f.freshItem, graph: boundary.itemGraph, seed: ask.seed}, freshTarget: {graph: boundary.itemGraph, seed: ask.settlement.target, revision: 12}}));
        evidence = await answer('a'.repeat(64), 'Yes');
        if (mode === 'conflict') second = await answer('c'.repeat(64), 'No');
        if (mode === 'forged') evidence.response.verified = false;
      }
      const deps = {enabled: true, boundary, identity: f.who, writer,
        nativeSettlement: mode === 'no-port' ? undefined : native, now: () => mode.startsWith('expired') ? ask.expiresAt : 1900000000,
        read: async () => ({complete: true, requestRow: {graph: boundary.requestGraph, requestId: ask.id, currentRevision: ask.revision, revisionIri: m.revisionIri(ask), manifest: m.requestPublication(ask, boundary).datums[1].o.value, complete: true},
          freshItem: {...f.freshItem, graph: boundary.itemGraph, seed: ask.seed, ...(['history', 'newer-card', 'history-card'].includes(mode) ? {revision: 8} : mode === 'closed' ? {revision: 8, status: 'urn:closed'} : {})},
          ...(ask.settlement ? {freshTarget: {graph: boundary.itemGraph, seed: ask.settlement.target, revision: 12}} : {}),
          rows: [evidence, second].filter(Boolean).map(e => ({row: e.row, receipt: e.response}))})};
      if (today) {
        const {mountAskDecision} = await import('/web/today/ask-decisions.mjs');
        const row = {kind: 'ask', item: ask.seed, revision: ask.itemRevision, unblocks: ask.settlement.target, expires: new Date(ask.expiresAt * 1000).toISOString()};
        if (mode === 'mismatched-card' || mode === 'adapter-mismatch') row.unblocks = boundary.itemPrefix + 'aegis-other';
        if (mode === 'history-card') row.revision = 8;
        let adapter = async () => deps;
        if (adapterMode) {
          // The real factory composes the Deck PendingWrite; no authenticator is touched here.
          const {makeAskDecisionAdapter} = await import('/web/today/ask-decision-adapter.mjs');
          const refused = async () => {throw Error('no signed write in this check');};
          adapter = makeAskDecisionAdapter({identity: f.who, boundary, openStore: async () => f.memory(), readRequest: async () => deps.read(),
            environment: {secure: true, origin: location.origin, credentials: {get: async () => {window.calls.sign++; throw Error('no authenticator in this check');}}},
            transport: {challenge: refused, commit: refused, receipt: refused, readback: refused}});
        }
        try {await mountAskDecision(document.querySelector('main'), row, adapter);}
        catch (e) {if (mode === 'newer-card') document.querySelector('main').textContent = e.reason;
          else if (mode !== 'mismatched-card' && mode !== 'adapter-mismatch') throw e; else document.querySelector('main').textContent = 'Mismatched card refused';}
      } else if (mode.startsWith('expired')) {
        const {mountDeck} = await import('/web/deck/selected.mjs'), {handoffUrl} = await import('/web/deck/handoff.mjs');
        await mountDeck(document.querySelector('main'), deps, handoffUrl(location.origin, ask, 1900000000));
      } else await mount(document.querySelector('main'), deps);
    }, mode);
    const shown = {answered: ['answered', /^Answered: Yes\. .*does not show that the task is closed/], closed: ['history', /^Earlier answer: Yes\. .*for version 7\./],
      'expired-answer': ['answered', /^Answered: Yes\./], 'history-card': ['history', /^Earlier answer: Yes\. .*now at version 8/], history: ['history', /^Earlier answer: Yes\. .*for version 7\. .*now at version 8, so this answer is history/],
      expired: ['expired', /expired at/], conflict: ['unverified', /^UNKNOWN/], forged: ['unverified', /^UNKNOWN/]}[mode];
    if (shown) {
      const status = page.getByRole('status'), box = await status.boundingBox();
      assert.equal(await status.getAttribute('data-reason'), shown[0]);
      assert.match(await status.innerText(), shown[1]);
      assert.equal(await page.locator('[data-action]:enabled').count(), 0, 'no state here may be signed again');
      assert.ok(box.x >= 0 && box.x + box.width <= 390);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
      assert.deepEqual(await page.evaluate(() => window.calls), {send: 0, read: 0, sign: 0});
      assert.deepEqual(errors, []); assert.deepEqual(blocked, []);
      console.log(`PASS ${mode}: ${shown[0]} at 390x844, nothing signed or sent`);
      await context.close(); continue;
    }
    if (['draft', 'uncertain', 'signed'].includes(mode)) {
      const draft = mode === 'draft';
      assert.match(await page.getByRole('status').innerText(), draft ? /Nothing was sent/ : mode === 'signed' ? /answer is signed/ : /without signing again/);
      assert.equal(await page.getByRole('button', {name: 'Discard draft'}).isEnabled(), draft);
      assert.ok(await page.getByRole('button', {name: 'Check status'}).isEnabled());
      assert.ok(await page.getByRole('button', {name: 'Yes', exact: true}).isDisabled());
      assert.deepEqual(await page.evaluate(() => window.calls), {send: 0, read: 0, sign: 0});
      assert.deepEqual(errors, []); assert.deepEqual(blocked, []);
      console.log(`PASS restored ${mode} offers safe next steps`);
      await context.close(); continue;
    }
    if (mode === 'storage-failure') {
      assert.equal(await page.locator('[role=status]').getAttribute('data-reason'), 'storage');
      assert.equal(await page.locator('[role=status]').textContent(), 'UNKNOWN — allow browser storage and reopen this decision before signing.');
      assert.equal(await page.locator('h1').textContent(), (await page.evaluate(async () => (await import('/tests/deck-fixture.mjs')).ask.title)));
      assert.match(await page.locator('main').textContent(), /Request version 3/);
      assert.ok(await page.locator('button').count() > 0);
      assert.equal(await page.locator('button:enabled').count(), 0);
      assert.deepEqual(await page.evaluate(() => window.calls), {send: 0, read: 0, sign: 0});
      assert.deepEqual(errors, []); assert.deepEqual(blocked, []);
      console.log('PASS initial storage failure retains verified request and disables every button');
      await context.close(); continue;
    }
    if (mode === 'adapter-card') {
      await page.getByRole('button', {name: 'Yes', exact: true}).waitFor();
      assert.equal(await page.getByRole('button', {name: 'No', exact: true}).count(), 1);
      assert.equal(await page.getByRole('button', {name: 'Later', exact: true}).count(), 1);
      assert.deepEqual(await page.evaluate(() => window.calls), {send: 0, read: 0, sign: 0});
      assert.deepEqual(errors, []); assert.deepEqual(blocked, []);
      console.log('PASS admitted adapter fixture mounts Today card through mountAskDecision; no signing or writes');
      await context.close(); continue;
    }
    if (mode === 'mismatched-card' || mode === 'adapter-mismatch' || mode === 'newer-card') {
      if (mode === 'newer-card') assert.equal(await page.locator('main').innerText(), 'Answer UNKNOWN · this card shows version 7, but the answer read found version 8');
      assert.equal(await page.locator('button').count(), 0);
      assert.deepEqual(await page.evaluate(() => window.calls), {send: 0, read: 0, sign: 0});
      assert.deepEqual(errors, []); assert.deepEqual(blocked, []);
      console.log(`PASS ${mode}: no signing controls or writes`);
      await context.close(); continue;
    }
    if (process.env.RIKUY_SETTLEMENT_DEMO_DIR && mode === 'accepted') await page.waitForTimeout(1000);
    const choice = mode === 'later' ? 'Later' : 'Yes';
    await page.getByRole('button', {name: choice, exact: true}).click();
    if (mode === 'lost-response') {
      await page.getByRole('status').filter({hasText: 'without signing again'}).waitFor();
      assert.ok(await page.evaluate(() => window.pending()), 'an unknown delivery keeps its intent');
      await page.getByRole('button', {name: 'Check status'}).click();
    }
    await page.getByRole('status').filter({hasText: mode === 'later' ? 'Saved for later' : 'Answered: Yes'}).waitFor();
    await page.waitForFunction(() => document.querySelector('main').getAttribute('aria-busy') === 'false');
    // One signature, a released intent, and no call to the settlement port.
    assert.deepEqual(await page.evaluate(() => window.calls), {send: 0, read: 0, sign: 1});
    assert.equal(await page.evaluate(() => window.pending()), null);
    assert.equal(await page.locator('[data-action]:enabled').count(), 0);
    assert.equal(await page.getByRole('button', {name: 'Check linked work'}).count(), 0);
    if (process.env.RIKUY_SETTLEMENT_DEMO_DIR && mode === 'accepted') {await page.screenshot({path: process.env.RIKUY_SETTLEMENT_DEMO_DIR + '/after.png'}); await page.waitForTimeout(1200);}
    assert.deepEqual(errors, []); assert.deepEqual(blocked, []);
    console.log(`PASS ${mode}: verified answer counts at once; one signature, no settlement, no external requests`);
    await context.close();
  }
  for (const code of ['none', 'malformed', 'foreign', 'missing', 'superseded', 'expired', 'changed', 'unreachable', 'unverified']) {
    const context = await browser.newContext(), page = await context.newPage(), blocked = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await context.route('**/*', async route => {
      const u = new URL(route.request().url());
      if (u.origin === 'https://sign.example.test') {
        if (u.pathname === '/') return route.fulfill({contentType: 'text/html', body: '<main></main>'});
        if (/^\/(web\/deck\/[a-z-]+|tests\/deck-(?:fixture|reasons-fixture))\.mjs$/.test(u.pathname)) return route.fulfill({contentType: 'text/javascript', body: await readFile(root + u.pathname)});
      }
      blocked.push(u.href); await route.abort();
    });
    await page.goto('https://sign.example.test/');
    const expected = await page.evaluate(async code => {
      const {reasonFixture, reasonCases} = await import('/tests/deck-reasons-fixture.mjs');
      const {mountDeck} = await import('/web/deck/selected.mjs');
      const f = reasonFixture(code);
      await mountDeck(document.querySelector('main'), f.config, f.url);
      return {sentence: reasonCases[code], reads: f.reads(), admitted: f.admitted};
    }, code);
    const status = page.getByRole('status');
    assert.equal(await status.getAttribute('data-reason'), code);
    assert.ok((await status.textContent()).includes(expected.sentence));
    assert.equal((await status.textContent()).includes('UNKNOWN'), code === 'unverified');
    assert.equal(await page.locator('button').count(), 0);
    assert.equal(expected.reads, ['none', 'malformed', 'foreign'].includes(code) ? 0 : 1);
    if (code === 'superseded') {
      const link = new URL(await status.locator('a').getAttribute('href'));
      assert.equal(link.searchParams.get('revision'), String(expected.admitted.revision));
      assert.equal(link.searchParams.get('request'), expected.admitted.id);
    }
    assert.deepEqual(errors, []); assert.deepEqual(blocked, []);
    console.log(`PASS typed Deck reason ${code}: synthetic evidence, no signing controls or external requests`);
    await context.close();
  }
} finally {await browser.close();}
