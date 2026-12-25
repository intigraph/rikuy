// # arming: offline browser fixtures with all requests intercepted.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {ask, boundary, freshItem, who} from '../tests/deck-fixture.mjs';
import {handoffUrl} from '../web/deck/handoff.mjs';
import {requestPublication, revisionIri} from '../web/deck/model.mjs';

const source = name => readFile(new URL('../dist/deck/' + name, import.meta.url), 'utf8');
const preview = await source('index.html');
assert.equal(preview.match(/connect-src[^;"]*/g)?.join(), "connect-src 'none'");
const origin = who.origin;
const selected = handoffUrl(origin, ask, 1900000000);
const bundle = {
  complete: true, freshItem, rows: [],
  requestRow: {graph: boundary.requestGraph, requestId: ask.id, currentRevision: ask.revision,
    revisionIri: revisionIri(ask), manifest: requestPublication(ask, boundary).datums[1].o.value, complete: true}
};

// Replace only the deployment-owned config in the enabled fixture.
const adapter = `
  import {readerTransport} from './reader.mjs';
  const read = readerTransport(location.origin + '/');
  const options = body => ({body, signal: AbortSignal.timeout(5000), cap: 16384});
  const identity = ${JSON.stringify(who)};
  export const config = {
    enabled: true, boundary: ${JSON.stringify(boundary)}, identity, now: () => 1900000000,
    read: selection => read(location.origin + '/ask', options({request: selection.request})),
    writer: {
      identity, store: {get: async () => null},
      async submit() {
        const response = await fetch('/attest/challenge', {
          method: 'POST', credentials: 'omit', redirect: 'error', body: 'fixture'
        });
        const {nonce} = await response.json();
        await read(location.origin + '/attest/receipt', options({nonce}));
        return {state: 'UNKNOWN'};
      }
    }
  };
`;

const browser = await chromium.launch({executablePath: process.env.RIKUY_BROWSER_EXECUTABLE || undefined});
try {
  for (const enabled of [false, true]) {
    const context = await browser.newContext({serviceWorkers: 'block'});
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const unexpected = [], calls = [];
    page.on('pageerror', error => unexpected.push(error.message));
    await page.addInitScript(() => {
      window.violations = [];
      document.addEventListener('securitypolicyviolation', e =>
        window.violations.push([e.effectiveDirective, e.blockedURI, e.disposition]));
    });
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (req.url() === selected && req.resourceType() === 'document') {
        const body = enabled ? preview.replace("connect-src 'none'", "connect-src 'self'") : preview;
        return route.fulfill({contentType: 'text/html', body});
      }
      if (url.origin === origin && req.method() === 'GET' && ['script', 'stylesheet'].includes(req.resourceType())
          && /^\/deck\/([a-z-]+\.mjs|(?:style|theme|tokens)\.css)$/.test(url.pathname)) {
        const name = url.pathname.slice('/deck/'.length);
        const body = enabled && name === 'config.mjs' ? adapter : await source(name);
        return route.fulfill({contentType: name.endsWith('.css') ? 'text/css' : 'text/javascript', body});
      }
      if (enabled && url.origin === origin && req.method() === 'POST' && !url.search) {
        calls.push([url.pathname, req.postData()]);
        if (url.pathname === '/ask') return route.fulfill({json: bundle});
        if (url.pathname === '/attest/challenge') return route.fulfill({json: {nonce: 'synthetic'}});
        if (url.pathname === '/attest/receipt') return route.fulfill({json: {found: false}});
      }
      unexpected.push(req.url());
      return route.abort();
    });
    await page.goto(selected);
    if (enabled) {
      await page.getByRole('heading', {name: ask.title}).waitFor();
      assert.equal(await page.locator('label').innerText(), 'Comment');
      assert.equal(await page.getByLabel('Comment').count(), 1);
      assert.equal(await page.getByRole('button', {name: 'Discard draft'}).isDisabled(), true);
      assert.match(await page.getByRole('status').innerText(), /can’t confirm that signing is open/);
      assert.deepEqual(calls, [['/ask', JSON.stringify({request: ask.id})]]);
      await page.getByRole('button', {name: 'Yes', exact: true}).click();
      await page.getByRole('status').filter({hasText: 'do not sign again'}).waitFor();
      assert.deepEqual(calls.slice(1), [['/attest/challenge', 'fixture'],
        ['/attest/receipt', JSON.stringify({nonce: 'synthetic'})]]);
    } else {
      await page.getByRole('status').filter({hasText: 'Preview only — open a decision from the brief to sign it.'}).waitFor();
      assert.equal(await page.getByRole('button').count(), 0);
      assert.deepEqual(calls, []);
    }
    assert.deepEqual(await page.evaluate(() => window.violations), []);

    // Require CSP enforcement before routing, independently of CORS or a network error.
    for (const target of enabled ? ['https://foreign.example.test'] : [origin, 'https://foreign.example.test']) {
      for (const path of ['/ask', '/attest/challenge', '/attest/receipt']) {
        const url = target + path;
        assert.equal(await page.evaluate(url => fetch(url, {method: 'POST'}).then(() => true, () => false), url), false);
        await page.waitForFunction(() => window.violations.length > 0);
        assert.deepEqual(await page.evaluate(() => window.violations.splice(0)), [['connect-src', url, 'enforce']]);
      }
    }
    await context.close();
    assert.deepEqual(unexpected, []);
    assert.equal(calls.length, enabled ? 3 : 0);
    console.log(enabled ? 'PASS Deck same-origin read and unsigned attest probes only' : 'PASS Deck isolated preview');
  }
} finally {
  await browser.close();
}
