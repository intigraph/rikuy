// arming: agent-invoked/ci. Synthetic loopback source only; no production reads.
import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {readFile, writeFile, mkdir, mkdtemp, rm} from 'node:fs/promises';
import {createServer} from 'node:net';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {SyncSession} from '../web/today/sync-session.mjs';
import {chromium} from 'playwright';
const root = resolve(import.meta.dirname, '..'), release = resolve(root, 'artifacts/replica-release');
const manifest = JSON.parse(await readFile(resolve(root, 'docs/replica/source-assets.json')));
for (const [name, sha] of Object.entries(manifest.archives)) assert.equal(createHash('sha256').update(await readFile(resolve(release, name))).digest('hex'), sha);
for (const [name, sha] of Object.entries(manifest.browserFiles)) assert.equal(createHash('sha256').update(await readFile(resolve(root, 'web/today/replica-pkg', name))).digest('hex'), sha);
const native = resolve(release, 'quipu-quipu-ai-v0.19.7-x86_64-unknown-linux-gnu/quipu-server');
const binding = resolve(release, 'quipu-quipu-ai-v0.19.7-wasm-node/quipu_wasm_explorer.js');
const {Database} = createRequire(import.meta.url)(binding);
const temp = await mkdtemp(resolve(root, 'artifacts/replica-test-'));
const socket = createServer(); socket.listen(0, '127.0.0.1'); await once(socket, 'listening');
const port = socket.address().port; await new Promise(r => socket.close(r));
const source = spawn(native, ['--db', resolve(temp, 'source.db'), '--bind', `127.0.0.1:${port}`], {cwd: temp, stdio: ['ignore', 'pipe', 'pipe']});
let log = ''; source.stdout.on('data', x => log += x); source.stderr.on('data', x => log += x);
const origin = `http://127.0.0.1:${port}`;
const request = async (path, data) => {
  const response = await fetch(origin + path, {signal: AbortSignal.timeout(10000), ...(data ? {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(data)} : {})});
  const text = await response.text(); assert.equal(response.status, 200, text); return text;
};
let browser, db;
try {
  for (let n = 0; ; n++) {
    try {const v = JSON.parse(await request('/version')); assert.equal(v.version, '0.19.7'); break;}
    catch (error) {if (n === 99 || source.exitCode !== null) throw Error(String(error) + log); await new Promise(r => setTimeout(r, 50));}
  }
  await request('/knot', {turtle: '<urn:synthetic:one> <urn:title> "one" .'});
  const frame = await request('/changes?from=0&limit=100&capture=old_and_new_values');
  db = new Database();
  const query = (db, query) => JSON.parse(db.invoke('quipu_query', JSON.stringify({query})));
  const session = new SyncSession({db, query}); await session.open();
  const outcome = await session.feed('quipu.changes', frame, 10);
  assert.equal(outcome.kind, 'applied', JSON.stringify(outcome));
  const expected = JSON.stringify({...JSON.parse(db.replicaProgress()), source_tx: undefined, scope: 'synthetic/all'});
  const maxBytes = 16 * 1024 * 1024;
  const snapshot = db.replicaExportSnapshot(expected, maxBytes);
  const bytes = snapshot.bytes(), receipt = snapshot.receipt(); snapshot.free();
  const record = {bytes: Buffer.from(bytes).toString('base64'), receipt, expected, maxBytes};
  const file = resolve(temp, 'snapshot.json'); await writeFile(file, JSON.stringify(record));
  const child = JSON.parse(execFileSync(process.execPath, [resolve(root, 'scripts/replica-reload-child.mjs'), binding, file], {encoding: 'utf8'}));
  assert.equal(child.result.count, 1);
  for (const [badBytes, badReceipt, badExpected, limit] of [
    [bytes, receipt, expected.replace('synthetic/all', 'wrong/scope'), maxBytes],
    [bytes.slice(0, 100), receipt, expected, maxBytes],
    [bytes, receipt.replace('"source_tx":1', '"source_tx":999'), expected, maxBytes],
    [bytes, receipt, expected, 100]
  ]) assert.throws(() => Database.replicaOpenSnapshot(badBytes, badReceipt, badExpected, limit));
  await request('/knot', {turtle: '<urn:synthetic:two> <urn:title> "two" .'});
  const catchup = await request('/changes?from=1&limit=100&capture=old_and_new_values');
  const restored = Database.replicaOpenSnapshot(bytes, receipt, expected, maxBytes);
  try {
    assert.equal(JSON.parse(restored.replicaFreshness(20)).last_frame_age_ms, null);
    assert.equal(JSON.parse(restored.replicaApplyFrame('quipu.changes', catchup, 30)).kind, 'applied');
    assert.equal(query(restored, 'SELECT ?s WHERE { ?s <urn:title> ?title }').count, 2);
    assert.deepEqual(JSON.parse(restored.replicaFreshness(40)), {source_tx: 2, coverage: null, last_frame_age_ms: 10, staleness_bound_ms: null, bounded: false});
    assert.throws(() => restored.replicaExportSnapshot(expected, 1));
  } finally {restored.free();}

  // Real IndexedDB and the separately pinned browser build, all requests intercepted.
  browser = await chromium.launch({executablePath: process.env.RIKUY_BROWSER_EXECUTABLE || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage']});
  const context = await browser.newContext(), page = await context.newPage(), blocked = [], errors = [];
  await page.exposeFunction('networkRead', async query => JSON.parse(await request('/query', {query})));
  page.on('pageerror', e => errors.push(e.message));
  await context.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.origin === 'https://replica.example.test') {
      if (u.pathname === '/') return route.fulfill({contentType: 'text/html', body: '<main></main>'});
      if (['/web/today/replica-storage.mjs', '/web/today/sync-session.mjs', '/web/today/replica-pkg/quipu_wasm_explorer.js', '/web/today/replica-pkg/quipu_wasm_explorer_bg.wasm'].includes(u.pathname)) return route.fulfill({contentType: u.pathname.endsWith('.wasm') ? 'application/wasm' : 'text/javascript', body: await readFile(root + u.pathname)});
    }
    blocked.push(u.href); await route.abort();
  });
  await page.goto('https://replica.example.test/');
  const first = await page.evaluate(async ({frame, expected, maxBytes}) => {
    const m = await import('/web/today/replica-pkg/quipu_wasm_explorer.js'); await m.default();
    const {ReplicaStorage} = await import('/web/today/replica-storage.mjs');
    const {SyncSession} = await import('/web/today/sync-session.mjs');
    const storage = await ReplicaStorage.open(expected, maxBytes), db = new m.Database();
    const session = new SyncSession({db, query: (db, query) => JSON.parse(db.invoke('quipu_query', JSON.stringify({query})))});
    await session.open(); await session.feed('quipu.changes', frame, 10); await session.persist(storage);
    const size = (await storage.load()).bytes.byteLength; db.free(); storage.close(); return size;
  }, {frame, expected, maxBytes});
  assert.ok(first > 100);
  await page.reload();
  const results = await page.evaluate(async ({expected, maxBytes, catchup}) => {
    const m = await import('/web/today/replica-pkg/quipu_wasm_explorer.js'); await m.default();
    const {ReplicaStorage, restoreReplica, makeReplicaReader} = await import('/web/today/replica-storage.mjs');
    const storage = await ReplicaStorage.open(expected, maxBytes), states = [];
    const query = (db, query) => JSON.parse(db.invoke('quipu_query', JSON.stringify({query})));
    const deps = {Database: m.Database, storage, query, onState: x => states.push(x)};
    const session = await restoreReplica(deps), sparql = 'SELECT ?s WHERE { ?s <urn:title> ?title }';
    const before = await session.read(sparql), freshness = await session.freshness(20);
    await session.feed('quipu.changes', catchup, 30);
    const after = await session.read(sparql); await session.persist(storage); session.db.free();
    const retained = await storage.load();
    await storage.operation('readwrite', {...retained, receipt: '{}'});
    const refused = await makeReplicaReader({...deps, networkRead: window.networkRead});
    const fallback = await refused.read(sparql);
    const stillThere = (await storage.load()).receipt === '{}';
    storage.close(); return {before, after, freshness, states, refused: refused.session, fallback, stillThere};
  }, {expected, maxBytes, catchup});
  assert.equal(results.before.count, 1); assert.equal(results.after.count, 2);
  assert.equal(results.freshness.last_frame_age_ms, null); assert.equal(results.freshness.bounded, false); assert.equal(results.freshness.stale, true);
  assert.equal(results.fallback.count, 2); assert.equal(results.refused, null); assert.equal(results.stillThere, true);
  assert.equal(results.states.at(-1).state, 'snapshot-refused'); assert.equal(results.states.at(-1).networkFallback, true);
  assert.deepEqual(errors, []); assert.deepEqual(blocked, []);
  console.log('PASS: native HTTP frames → released WASM → fresh-process reload → catch-up; four native refusals; browser IndexedDB reload and retained-refusal fallback. Freshness remains unbounded without a challenge.');
} finally {
  db?.free(); await browser?.close();
  if (source.exitCode === null) {source.kill('SIGTERM'); await once(source, 'exit');}
  await rm(temp, {recursive: true, force: true});
}
