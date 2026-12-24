// # arming: agent-invoked standalone check of the enroll page; not part of `npm run test:browser`.
//
// Run `npm run build` first, then `node scripts/test-enroll-browser.mjs`.
// RIKUY_BROWSER_EXECUTABLE selects an installed browser.
// RIKUY_ENROLL_SCREENSHOTS names a directory outside this repository for page images.
//
// The page is served from dist by a loopback server and every other origin is
// blocked. No credential ceremony runs: the enabled fixture replaces the model
// module, its button is never pressed, and the credential API only counts calls.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir, readFile} from 'node:fs/promises';
import {extname, resolve, sep} from 'node:path';
import {chromium} from 'playwright';

const repository = resolve(import.meta.dirname, '..');
const root = resolve(repository, 'dist');
const shots = process.env.RIKUY_ENROLL_SCREENSHOTS && resolve(process.env.RIKUY_ENROLL_SCREENSHOTS);
if (shots) {
  assert.ok(shots !== repository && !shots.startsWith(repository + sep), 'screenshots stay outside the repository');
  await mkdir(shots, {recursive: true});
}

const MIN_TARGET = 44;
const views = [
  {width: 390, height: 844, font: '100%'},
  {width: 320, height: 568, font: '150%'},
  {width: 320, height: 568, font: '200%'},
  {width: 1280, height: 850, font: '100%'}
];
const admittedModel = `
  export function admitted() {}
  export async function createPublicCredential() { window.ceremonies.push('model'); throw new Error('blocked'); }
`;
const states = {
  default: {disabled: true, status: 'Enrollment is not enabled for this origin.', tabs: ['textarea']},
  unavailable: {disabled: true, status: 'WebAuthn is unavailable in this browser.', tabs: ['textarea'],
    files: {'/enroll/model.mjs': admittedModel}, withoutWebAuthn: true},
  enabled: {disabled: false, tabs: ['button', 'textarea'], files: {'/enroll/model.mjs': admittedModel}}
};

// Failures the page already has. The limits stay the same for them: they are
// printed on every run, and any problem that is not listed here fails the check.
// The page uses the system font. This list was measured with Noto Sans; a wider
// font such as DejaVu Sans also clips the second heading at 200% text and fails.
const knownFailures = [
  {when: (state, view) => view.font === '200%', problems: ['scroll:document', 'clip:h1'],
    why: 'the heading word "credential" is wider than a 320 px screen at 200% text'},
  {when: state => state === 'enabled', problems: ['state:status'],
    why: 'the status still says "Enrollment is not enabled." beside an enabled button'}
];

const mime = {'.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css'};
let files = {};
const server = createServer(async (req, res) => {
  try {
    let path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/favicon.ico') { res.writeHead(204); return res.end(); }
    if (path.endsWith('/')) path += 'index.html';
    const file = resolve(root, '.' + path);
    if (!file.startsWith(root + sep)) throw new Error('outside root');
    const body = Object.hasOwn(files, path) ? files[path] : await readFile(file);
    if (body === null) throw new Error('missing fixture');
    res.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream');
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;

async function open(state, view, extraFiles = {}) {
  files = {...state.files, ...extraFiles};
  const context = await browser.newContext({viewport: {width: view.width, height: view.height},
    serviceWorkers: 'block', reducedMotion: 'reduce'});
  const page = await context.newPage(), errors = [], stylesheets = [];
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(error.message));
  await context.route('**/*', route => {
    const request = route.request();
    if (new URL(request.url()).origin === origin && request.method() === 'GET') return route.continue();
    errors.push('blocked request: ' + request.method() + ' ' + request.url());
    return route.abort();
  });
  const isStyle = request => request.resourceType() === 'stylesheet';
  page.on('requestfailed', request => { if (isStyle(request)) stylesheets.push(request.url()); });
  page.on('response', response => { if (isStyle(response.request()) && !response.ok()) stylesheets.push(response.url()); });
  await page.addInitScript(withoutWebAuthn => {
    window.ceremonies = [];
    window.violations = [];
    document.addEventListener('securitypolicyviolation', event => window.violations.push(event.effectiveDirective));
    const count = name => async () => { window.ceremonies.push(name); throw new Error('blocked'); };
    for (const name of ['create', 'get', 'store']) CredentialsContainer.prototype[name] = count('credentials.' + name);
    if (window.ServiceWorkerContainer) ServiceWorkerContainer.prototype.register = count('serviceWorker.register');
    if (withoutWebAuthn) delete window.PublicKeyCredential;
  }, Boolean(state.withoutWebAuthn));
  await page.goto(origin + '/enroll/');
  await page.evaluate(font => { document.documentElement.style.fontSize = font; }, view.font);
  return {context, page, errors, stylesheets};
}

async function layoutProblems(page) {
  return page.evaluate(minimum => {
    const problems = [], width = document.documentElement.clientWidth;
    const outside = rect => rect.width > 0 && (rect.left < -0.5 || rect.right > width + 0.5);
    if (document.documentElement.scrollWidth > width) problems.push('scroll:document');
    for (const element of document.body.querySelectorAll('*')) {
      const name = element.tagName.toLowerCase(), style = getComputedStyle(element);
      const text = [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).flatMap(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return [...range.getClientRects()];
      });
      const cut = ['hidden', 'clip'].includes(style.overflowX) && element.scrollWidth > element.clientWidth + 1;
      if (cut || [...element.getClientRects(), ...text].some(outside)) problems.push('clip:' + name);
    }
    for (const name of ['button', 'textarea']) {
      const element = document.querySelector(name);
      if (!element) { problems.push('control:' + name); continue; }
      element.scrollIntoView({block: 'center'});
      const box = element.getBoundingClientRect(), style = getComputedStyle(element);
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      if (box.width < minimum || box.height < minimum || style.visibility !== 'visible'
          || Number(style.opacity) === 0 || hit !== element) problems.push('control:' + name);
    }
    scrollTo(0, 0);
    return problems;
  }, MIN_TARGET);
}

async function stateProblems(page, state) {
  const problems = [];
  const button = page.getByRole('button', {name: 'Create signing credential', exact: true});
  const packet = page.getByRole('textbox', {name: 'Public registration packet', exact: true});
  if (await button.count() !== 1 || await button.isDisabled() !== state.disabled) problems.push('state:button');
  const status = await page.locator('[role="status"]').textContent();
  if (state.disabled ? status !== state.status : /not enabled|unavailable/i.test(status)) problems.push('state:status');
  if (await packet.count() !== 1 || await packet.isEditable() || await packet.inputValue() !== '') problems.push('state:packet');
  if (await page.locator('#fingerprint').textContent() !== '') problems.push('state:fingerprint');
  return problems;
}

// A focus mark must be a real style change and must also change the pixels.
async function focusProblems(page, tabs) {
  const problems = [];
  const look = name => page.locator(name).evaluate(element => {
    const style = getComputedStyle(element);
    const outlined = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0
      && !/^rgba\(.*, 0\)$|^transparent$/.test(style.outlineColor);
    return {outline: outlined ? style.outline : 'none', shadow: style.boxShadow, border: style.border};
  });
  for (const name of tabs) {
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => document.activeElement.tagName.toLowerCase());
    if (focused !== name) { problems.push('focus-order:' + name); continue; }
    const image = () => page.screenshot({animations: 'disabled'});
    const styleOn = await look(name), on = await image();
    await page.locator(name).evaluate(element => element.blur());
    const styleOff = await look(name), off = await image();
    assert.ok(off.equals(await image()), 'the unfocused page draws the same image twice');
    if (JSON.stringify(styleOn) === JSON.stringify(styleOff) || on.equals(off)) problems.push('focus:' + name);
  }
  return problems;
}

async function inspect({page, stylesheets}, state) {
  const sheets = await page.evaluate(() => [...document.querySelectorAll('link[rel~="stylesheet"]')].map(link => {
    try { return link.sheet.cssRules.length > 0; } catch { return false; }
  }));
  const problems = stylesheets.length || !sheets.length || sheets.includes(false) ? ['stylesheet'] : [];
  // Tab order comes first: scrolling an element into view moves the point where Tab starts.
  problems.push(...await focusProblems(page, state.tabs), ...await layoutProblems(page), ...await stateProblems(page, state));
  return [...new Set(problems)];
}

async function assertQuiet({context, page, errors}) {
  assert.deepEqual(errors, [], 'no page error and no request outside the local server');
  assert.deepEqual(await page.evaluate(() => window.violations), [], 'no content security policy violation');
  assert.deepEqual(await page.evaluate(() => window.ceremonies), [], 'no credential or service worker call');
  assert.equal(context.serviceWorkers().length, 0);
}

try {
  browser = await chromium.launch({executablePath: process.env.RIKUY_BROWSER_EXECUTABLE || undefined});
  const unexpected = [];
  for (const [name, state] of Object.entries(states)) for (const view of views) {
    const label = `${name} ${view.width}x${view.height} text ${view.font}`;
    const opened = await open(state, view);
    const problems = await inspect(opened, state);
    if (shots) await opened.page.screenshot({fullPage: true,
      path: resolve(shots, `enroll-${name}-${view.width}x${view.height}-${parseInt(view.font)}pct.png`)});
    const known = knownFailures.filter(entry => entry.when(name, view));
    const fresh = problems.filter(problem => !known.some(entry => entry.problems.includes(problem)));
    for (const entry of known) {
      const seen = entry.problems.filter(problem => problems.includes(problem));
      console.log(seen.length ? `PRE-EXISTING FAILURE ${label}: ${seen.join(', ')} (${entry.why})`
        : `NO LONGER FAILS ${label}: remove the known failure ${entry.problems.join(', ')}`);
    }
    if (fresh.length) unexpected.push(`${label}: ${fresh.join(', ')}`);
    console.log(`${fresh.length ? 'FAIL' : known.length ? 'no new problem' : 'PASS'} ${label}${fresh.length ? ': ' + fresh.join(', ') : ''}`);
    await assertQuiet(opened);
    await opened.context.close();
  }
  assert.deepEqual(unexpected, [], 'the enroll page has no new problem');

  // Break one thing at a time. Each fixture must be reported, and nothing else.
  const css = await readFile(resolve(root, 'enroll/style.css'), 'utf8');
  const html = await readFile(resolve(root, 'enroll/index.html'), 'utf8');
  const app = await readFile(resolve(root, 'enroll/app.mjs'), 'utf8');
  const replaced = (text, from, to) => { assert.ok(text.includes(from), 'fixture text exists: ' + from); return text.replace(from, to); };
  const style = rule => ({'/enroll/style.css': css + rule});
  const fixtures = [
    ['wide heading', style('h1 { width: 60rem; }'), ['scroll:document', 'clip:h1']],
    ['clipping hidden by overflow', style('main { overflow-x: hidden; } h1 { white-space: nowrap; }'), ['clip:main', 'clip:h1']],
    ['missing stylesheet', {'/enroll/style.css': null}, ['stylesheet']],
    ['empty stylesheet', {'/enroll/style.css': ''}, ['stylesheet']],
    ['no focus mark', style('textarea:focus { outline: none; }'), ['focus:textarea']],
    ['small button', style('button { padding: 0; }'), ['control:button']],
    ['covered packet', style('main::after { content: ""; position: fixed; inset: 0; } button { position: relative; z-index: 1; }'), ['control:textarea']],
    ['enabled button without admission', {'/enroll/app.mjs': replaced(app, 'button.disabled = !enabled;', 'button.disabled = false;')},
      ['state:button', 'focus-order:textarea']],
    ['wrong status', {'/enroll/app.mjs': replaced(app, 'Enrollment is not enabled for this origin.', 'Ready.')}, ['state:status']],
    ['packet without a label', {'/enroll/index.html': replaced(html, ' for="packet"', '')}, ['state:packet']]
  ];
  for (const [name, broken, expected] of fixtures) {
    const opened = await open(states.default, views[0], broken);
    const problems = await inspect(opened, states.default);
    // A page without its stylesheet may also lose its layout.
    const reported = expected[0] === 'stylesheet' ? problems.filter(problem => problem === 'stylesheet') : problems;
    assert.deepEqual(reported.sort(), [...expected].sort(), `negative fixture is caught: ${name}`);
    await assertQuiet(opened);
    await opened.context.close();
    console.log(`PASS negative fixture caught: ${name} (${expected.join(', ')})`);
  }
  console.log('Enroll browser check: no new problem; zero nonlocal requests, credential calls or service workers.');
} finally {
  await browser?.close();
  await new Promise(done => server.close(done));
}
