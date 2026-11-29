// # arming: ci synthetic probe UI; all requests intercepted, no live service.
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const browser = await chromium.launch({executablePath:process.env.RIKUY_BROWSER_EXECUTABLE || undefined, args:['--no-sandbox','--disable-dev-shm-usage']});
try {
  const context = await browser.newContext(), page = await context.newPage(), unexpected = [], errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === 'https://example.test' && ['/enroll/probe/', '/enroll/probe/probe.mjs', '/enroll/model.mjs', '/enroll/cose.mjs', '/enroll/style.css'].includes(url.pathname)) {
      const path = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname;
      return route.fulfill({contentType:path.endsWith('.mjs')?'text/javascript':path.endsWith('.css')?'text/css':'text/html',body:await readFile(new URL('../web'+path,import.meta.url))});
    }
    unexpected.push(url.href); await route.abort();
  });
  await page.addInitScript(() => {
    window.probeCalls=0; window.networkCalls=0;
    window.fetch=() => {window.networkCalls++; throw Error('Network forbidden');};
    window.XMLHttpRequest=function(){window.networkCalls++; throw Error('Network forbidden');};
    Object.defineProperty(navigator.credentials,'create',{value:async options => {
      window.probeCalls++; window.probeOptions={rp:options.publicKey.rp.id,selection:options.publicKey.authenticatorSelection};
      const auth=new Uint8Array(37); auth[32]=0x45;
      return {authenticatorAttachment:'platform',response:{getAuthenticatorData:()=>auth.buffer,getTransports:()=>['internal']}};
    }});
  });
  await page.goto('https://example.test/enroll/probe/');
  await page.getByRole('button').click();
  await page.getByRole('status').filter({hasText:'DEVICE-BOUND: BE=0, BS=0. Option B works on this device'}).waitFor();
  assert.equal(await page.getByRole('button').isDisabled(),true);
  assert.deepEqual(await page.evaluate(()=>({calls:window.probeCalls,network:window.networkCalls,options:window.probeOptions})),{calls:1,network:0,options:{rp:'example.test',selection:{userVerification:'required',residentKey:'discouraged',requireResidentKey:false}}});
  assert.match(await page.locator('textarea').inputValue(),/internal/);
  assert.deepEqual(unexpected,[]); assert.deepEqual(errors,[]);
  console.log('PASS probe UI creates one synthetic credential with no outbound calls');
  await context.close();
} finally { await browser.close(); }
