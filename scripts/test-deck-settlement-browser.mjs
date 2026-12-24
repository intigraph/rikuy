// # arming: ci synthetic Deck settlement integration; every request intercepted.
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('../', import.meta.url));
const browser = await chromium.launch({executablePath: process.env.RIKUY_BROWSER_EXECUTABLE || undefined,
  headless: process.env.RIKUY_BROWSER_HEADED !== '1', args: ['--no-sandbox', '--disable-dev-shm-usage']});
try {
  for (const mode of ['storage-failure', 'draft', 'uncertain', 'signed', 'accepted', 'lost-response', 'disabled', 'today-card', 'mismatched-card', 'adapter-card', 'adapter-mismatch']) {
    const context = await browser.newContext(process.env.RIKUY_SETTLEMENT_DEMO_DIR && mode === 'accepted' ? {viewport: {width: 1280, height: 720}, recordVideo: {dir: process.env.RIKUY_SETTLEMENT_DEMO_DIR, size: {width: 1280, height: 720}}} : {}), page = await context.newPage(), errors = [], blocked = [];
    page.on('pageerror', e => errors.push(e.message));
    await context.route('**/*', async route => {
      const u = new URL(route.request().url());
      if (u.origin === 'https://sign.example.test') {
        if (u.pathname === '/') return route.fulfill({contentType: 'text/html', body: '<main></main>'});
        if (/^\/(web\/deck\/[a-z-]+|tests\/deck-(?:fixture|reasons-fixture)|web\/today\/ask-decisions|web\/today\/ask-decision-adapter|web\/today\/request-batch|web\/today\/knowledge\/model)\.mjs$/.test(u.pathname)) return route.fulfill({contentType: 'text/javascript', body: await readFile(root + u.pathname)});
      }
      blocked.push(u.href); await route.abort();
    });
    await page.goto('https://sign.example.test/');
    await page.evaluate(async mode => {
      const f = await import('/tests/deck-fixture.mjs'), m = await import('/web/deck/model.mjs'), {mount} = await import('/web/deck/view.mjs');
      const adapterMode = mode.startsWith('adapter-'), today = mode === 'today-card' || mode === 'mismatched-card' || adapterMode;
      const boundary = today ? {...f.boundary, itemPrefix: 'https://seeds.local/item/', itemGraph: 'https://seeds.local/project/aegis'} : f.boundary;
      const ask = {...f.ask, ...(today ? {seed: boundary.itemPrefix + 'aegis-fixture'} : {}), settlement: {target: boundary.itemPrefix + 'aegis-linked', targetRevision: 12}};
      const restored = {draft: 'PENDING', uncertain: 'UNKNOWN', signed: 'ACCEPTED'}[mode];
      let evidence, pending = restored ? {state: restored} : null, result, closed = false;
      window.calls = {send: 0, read: 0, sign: 0};
      const native = {
        settle: async b => {window.calls.send++; closed = true; result = {...b, askRevision: 8, targetRevision: 13, commentIndex: 1, complete: true}; if (mode === 'lost-response') throw Error('lost response'); return result;},
        reconcile: async () => {window.calls.read++; if (!result) throw Error('unproven'); return result;}
      };
      const writer = {identity: f.who, store: {get: async () => {if (mode === 'storage-failure') throw Error('IndexedDB transaction failed'); return pending;}},
        submit: async p => {window.calls.sign++; pending = {state: 'SENT'}; evidence = await f.evidence(p); return {state: 'ACCEPTED', proposal: p, proof: {receiptIri: evidence.row.receiptIri}};},
        reconcile: async () => ({state: 'ACCEPTED', proposal: JSON.parse(evidence.row.manifest), proof: {receiptIri: evidence.row.receiptIri}}),
        acknowledge: async () => {pending = null;}
      };
      const deps = {enabled: true, boundary, identity: f.who, writer,
        nativeSettlement: mode === 'disabled' ? undefined : native, now: () => 1900000000,
        read: async () => ({complete: true, requestRow: {graph: boundary.requestGraph, requestId: ask.id, currentRevision: ask.revision, revisionIri: m.revisionIri(ask), manifest: m.requestPublication(ask, boundary).datums[1].o.value, complete: true},
          freshItem: {...f.freshItem, graph: boundary.itemGraph, seed: ask.seed, ...(closed ? {revision: 8, status: 'urn:closed'} : {})},
          freshTarget: {graph: boundary.itemGraph, seed: ask.settlement.target, revision: closed ? 13 : 12},
          rows: evidence ? [{row: evidence.row, receipt: evidence.response}] : []})};
      if (today) {
        const {mountAskDecision} = await import('/web/today/ask-decisions.mjs');
        const row = {kind: 'ask', item: ask.seed, revision: ask.itemRevision, unblocks: ask.settlement.target, expires: new Date(ask.expiresAt * 1000).toISOString()};
        if (mode === 'mismatched-card' || mode === 'adapter-mismatch') row.unblocks = boundary.itemPrefix + 'aegis-other';
        let adapter = async () => deps;
        if (adapterMode) {
          // The real factory composes the Deck PendingWrite; no authenticator is touched here.
          const {makeAskDecisionAdapter} = await import('/web/today/ask-decision-adapter.mjs');
          const refused = async () => {throw Error('no signed write in this check');};
          adapter = makeAskDecisionAdapter({identity: f.who, boundary, nativeSettlement: native, openStore: async () => f.memory(), readRequest: async () => deps.read(),
            environment: {secure: true, origin: location.origin, credentials: {get: async () => {window.calls.sign++; throw Error('no authenticator in this check');}}},
            transport: {challenge: refused, commit: refused, receipt: refused, readback: refused}});
        }
        try {await mountAskDecision(document.querySelector('main'), row, adapter);}
        catch (e) {if (mode !== 'mismatched-card' && mode !== 'adapter-mismatch') throw e; document.querySelector('main').textContent = 'Mismatched card refused';}
      } else await mount(document.querySelector('main'), deps);
    }, mode);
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
    if (mode === 'mismatched-card' || mode === 'adapter-mismatch') {
      assert.equal(await page.locator('button').count(), 0);
      assert.deepEqual(await page.evaluate(() => window.calls), {send: 0, read: 0, sign: 0});
      assert.deepEqual(errors, []); assert.deepEqual(blocked, []);
      console.log('PASS mismatched Today card: no signing controls or writes');
      await context.close(); continue;
    }
    if (process.env.RIKUY_SETTLEMENT_DEMO_DIR && mode === 'accepted') await page.waitForTimeout(1000);
    await page.getByRole('button', {name: 'Yes', exact: true}).click();
    if (mode === 'lost-response') {
      await page.getByRole('status').filter({hasText: 'without signing again'}).waitFor();
      await page.getByRole('button', {name: 'Check status'}).click();
    }
    if (mode === 'disabled') {
      await page.getByRole('status').filter({hasText: 'UNKNOWN'}).waitFor();
      assert.deepEqual(await page.evaluate(() => window.calls), {send: 0, read: 0, sign: 0});
    } else {
      await page.getByRole('status').filter({hasText: 'request is closed'}).waitFor();
      assert.equal((await page.evaluate(() => window.calls)).send, 1);
      assert.equal((await page.evaluate(() => window.calls)).sign, 1);
      if (mode === 'lost-response') assert.equal((await page.evaluate(() => window.calls)).read, 1);
      await page.getByRole('button', {name: 'Check linked work'}).click();
      await page.getByRole('status').filter({hasText: 'request is closed'}).waitFor();
      assert.equal((await page.evaluate(() => window.calls)).send, 1);
      await page.waitForFunction(() => document.querySelector('main').getAttribute('aria-busy') === 'false');
      assert.equal(await page.getByRole('button', {name: 'Check linked work'}).isEnabled(), true);
    }
    if (process.env.RIKUY_SETTLEMENT_DEMO_DIR && mode === 'accepted') {await page.screenshot({path: process.env.RIKUY_SETTLEMENT_DEMO_DIR + '/after.png'}); await page.waitForTimeout(1200);}
    assert.deepEqual(errors, []); assert.deepEqual(blocked, []);
    console.log(`PASS ${mode}: synthetic admitted answer + native port; no external requests, no automatic resend`);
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
