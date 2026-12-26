// # arming: ci synthetic acknowledgement demo; all nonfixture requests blocked.
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const browser = await chromium.launch({executablePath: process.env.RIKUY_BROWSER_EXECUTABLE || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage']});
try {
  const context = await browser.newContext({viewport: {width: 390, height: 844}, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'America/New_York'});
  const blocked = [], errors = [];
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === 'https://sign.example.test') {
      if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/web/theme/theme.css"><link rel="stylesheet" href="/web/deck/style.css"><main></main>'});
      if (/^\/(web\/deck\/[a-z-]+\.mjs|web\/deck\/style.css|web\/theme\/(theme|tokens)\.css|tests\/deck-fixture.mjs)$/.test(url.pathname)) return route.fulfill({contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript', body: await readFile(new URL('..' + url.pathname, import.meta.url))});
    }
    blocked.push(url.href); await route.abort();
  });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto('https://sign.example.test/');
  await page.evaluate(async () => {
    const f = await import('/tests/deck-fixture.mjs');
    const m = await import('/web/deck/model.mjs');
    const {mount} = await import('/web/deck/view.mjs');
    const {AcknowledgementReader, acknowledgementDefinition} = await import('/web/deck/acknowledgement.mjs');
    const {renderReaderQuery} = await import('/web/deck/reader.mjs');
    const {sha256, utf8} = await import('/web/deck/value.mjs');
    const evidence = await f.evidence(), graph = 'https://example.test/acknowledgements', def = acknowledgementDefinition(graph);
    window.demoMode = 'Sent';
    const registration = {iri: graph, creation: {tx: 1}};
    const acknowledgementReader = new AcknowledgementReader({enabled: true, endpoint: 'https://example.test/', graph, registration,
      queryHash: await sha256(utf8(JSON.stringify(def))), now: () => 1900000000000,
      request: async (url, {body}) => {
        if (window.demoMode === 'Unknown') throw Error('synthetic read failure');
        if (new URL(url).pathname === '/graphs') return {count: 1, graphs: [{...registration, class: 'committed', g: 1}]};
        const rows = window.demoMode === 'Heard' ? ['2030-01-02T12:00:00Z', '2030-01-01T12:00:00Z'].map((heardAt, i) => ({operation: m.operationIri(f.action.operationId), notice: 'synthetic-' + i, heardBy: 'urn:example:reader', heardAt})) : [];
        return {query: def.name, sparql: renderReaderQuery(def, body.params), rows, count: rows.length, truncated: false};
      }});
    await mount(document.querySelector('main'), {enabled: true, boundary: f.boundary, identity: f.who, acknowledgementReader, now: () => 1900000060,
      writer: {identity: f.who, store: {get: async () => null}},
      read: async () => ({complete: true, freshItem: f.freshItem, requestRow: {graph: f.boundary.requestGraph, requestId: f.ask.id, currentRevision: f.ask.revision, revisionIri: m.revisionIri(f.ask), manifest: m.requestPublication(f.ask, f.boundary).datums[1].o.value, complete: true}, rows: [{row: evidence.row, receipt: evidence.response}]})});
  });
  for (const state of ['Sent', 'Heard', 'Unknown']) {
    if (state !== 'Sent') {await page.evaluate(state => {window.demoMode = state;}, state); await page.getByRole('button', {name: 'Refresh delivery'}).click();}
    const mark = page.locator('[data-delivery="' + state + '"]'); await mark.waitFor();
    if (state === 'Heard') assert.match(await mark.textContent(), /Jan 1, 2030, 7:00\s*AM/);
    if (state === 'Unknown') assert.match(await mark.textContent(), /last good read 60s ago/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(await mark.evaluate(el => {const s = getComputedStyle(el); return [s.color, s.backgroundColor, s.animationName, s.transitionDuration, matchMedia('(prefers-reduced-motion: reduce)').matches];}), ['rgb(239, 226, 195)', 'rgb(14, 24, 34)', 'none', '0s', true]);
    if (process.env.RIKUY_ACK_DEMO_DIR) await page.screenshot({path: `${process.env.RIKUY_ACK_DEMO_DIR}/${state.toLowerCase()}.png`});
    console.log(`PASS ${state}: synthetic answered card at 390px, AA contrast (above 4.5:1), reduced motion`);
  }
  assert.deepEqual(errors, []); assert.deepEqual(blocked, []);
  await context.close();
} finally {await browser.close();}
