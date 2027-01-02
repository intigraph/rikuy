// Compare the first watch query (v1) with its rewrites on a local Quipu binary.
// The page sends windowFirst (v2).
// It uses synthetic data in a temporary store over stdio. It contacts no server
// and reads no user configuration. A memory-backed TMPDIR avoids disk waits.
//
//   TMPDIR=/dev/shm node scripts/compare-watch-window.mjs [path-to-quipu]
//
// Exit 1 if a rewrite that should keep the answer changes it, if the engine and
// the offline evaluator disagree, or if a value leaves its string in v2. Timings are from one machine and a small
// store; they say nothing about a served instance.
import {execFileSync, spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {run} from '../tests/fixtures/sparql-subset.mjs';
import {CANDIDATES, CASES, COUNTEREXAMPLES, DEFINITION, HOSTILE, PARAMS, SHIPPED, expand, fill, history} from '../tests/fixtures/watch-window.mjs';

const binary = process.argv[2] ?? 'quipu', RUNS = 5, STAMP = '2026-10-20T04:30:00Z';
const root = mkdtempSync(join(tmpdir(), 'watch-window-'));
// Only PATH survives, so no server address, token or store path can leak in.
const options = {cwd: root, env: {PATH: process.env.PATH, HOME: root}};
const lines = quads => quads.map(([s, p, o]) => `${s} ${p} ${o} .\n`).join('');
const bag = rows => rows.map(row => JSON.stringify(Object.entries(row).sort())).sort().join('\n');
const list = rows => rows.map(row => JSON.stringify(Object.entries(row).sort())).join('\n');
let stores = 0;

function load(quads) {
  const db = join(root, `${stores++}.db`), file = `${db}.ttl`;
  const inRoot = [...new Set(lines(quads.filter(q => !q[3])).split('\n'))].filter(Boolean);
  writeFileSync(file, inRoot.join('\n') + '\n');
  execFileSync(binary, ['knot', file, '--timestamp', STAMP, '--db', db], {...options, stdio: 'pipe'});
  for (const graph of new Set(quads.map(q => q[3]).filter(Boolean))) {
    const body = lines(quads.filter(q => q[3] === graph));
    writeFileSync(file, body);
    execFileSync(binary, ['ingest', file, '--graph', graph.slice(1, -1), '--timestamp', STAMP, '--declare-count', String(body.trim().split('\n').length),
      '--declare-sha256', createHash('sha256').update(body).digest('hex'), '--db', db], {...options, stdio: 'pipe'});
  }
  return db;
}

async function session(db, work) {
  const child = spawn(binary, ['mcp', '--db', db], {...options, stdio: 'pipe'}), waiting = new Map();
  let next = 0, failed, log = '';
  child.stderr.on('data', data => { log = (log + data).slice(-600); });
  const fail = error => { failed = error; for (const {reject} of waiting.values()) reject(error); waiting.clear(); };
  child.on('error', fail); child.on('exit', code => fail(Error(`${binary} mcp exited ${code}: ${log}`)));
  createInterface({input: child.stdout}).on('line', line => {
    let message; try { message = JSON.parse(line); } catch { return; }
    waiting.get(message.id)?.resolve(message); waiting.delete(message.id);
  });
  const send = (method, params) => new Promise((resolve, reject) => {
    if (failed) return reject(failed);
    const id = ++next; waiting.set(id, {resolve, reject});
    child.stdin.write(JSON.stringify({jsonrpc: '2.0', id, method, params}) + '\n');
  });
  const call = async (name, args) => {
    const {result, error} = await send('tools/call', {name, arguments: args});
    if (error || result.isError) throw Error(`Query refused: ${JSON.stringify(error ?? result.content)}`);
    return JSON.parse(result.content[0].text);
  };
  const query = sparql => call('quipu_query', {query: sparql, execution_profile: true, verbose: true});
  try {
    await send('initialize', {protocolVersion: '2024-11-05', capabilities: {}, clientInfo: {name: 'watch-window', version: '0'}});
    child.stdin.write(JSON.stringify({jsonrpc: '2.0', method: 'notifications/initialized'}) + '\n');
    return await work(query, call);
  } finally { child.removeAllListeners('exit'); child.kill(); }
}

// Typed literals arrive as {value, datatype}; the reader uses the value only.
const present = rows => rows.map(row => Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null).map(([k, v]) => [k, v.value ?? v])));
let bad = 0;
try {
  console.log(execFileSync(binary, ['--version'], {...options, encoding: 'utf8'}).trim());
  console.log('\nAnswers: engine against the v1 query on the engine, and against the offline evaluator');
  const check = ([name, {quads, tied}]) => session(load(quads), async query => {
    const same = tied === 'at the cap' ? rows => rows.length : tied ? bag : list;
    const before = present((await query(expand(DEFINITION.template))).rows);
    const agrees = same(before) === same(run(expand(DEFINITION.template), quads));
    if (!agrees) bad++;
    const verdicts = [`offline evaluator ${agrees ? 'agrees' : 'DIFFERS'}`];
    for (const [candidate, template] of Object.entries(CANDIDATES)) {
      const kept = same(present((await query(expand(template))).rows)) === same(before);
      if (!kept) bad++;
      verdicts.push(`${candidate} ${kept ? 'same' : 'CHANGED'}`);
    }
    for (const [other, {template, shownBy}] of Object.entries(COUNTEREXAMPLES)) if (shownBy === name) {
      let result;
      try { result = same(present((await query(expand(template))).rows)) === same(before) ? 'same here' : 'changed, as expected'; } catch (error) { result = error.message; }
      verdicts.push(`counterexample ${other}: ${result}`);
    }
    return `  ${name}\n    ${verdicts.join('\n    ')}`;
  });
  // Four at a time: start-up dominates, and nothing is timed here.
  const cases = Object.entries(CASES);
  while (cases.length) for (const report of await Promise.all(cases.splice(0, 4).map(check))) console.log(report);
  console.log('\nStored queries: the engine fills in the values itself');
  await session(load([...CASES.order.quads, ...CASES['nothing in the window'].quads]), async (query, call) => {
    const ask = {};
    for (const {name, description, template, params} of [DEFINITION, SHIPPED]) {
      await call('quipu_queries', {action: 'load', name, description, template, params});
      ask[name] = async values => {
        const {sparql, rows} = await call('quipu_ask', {name, params: values});
        // The offline tests fill in values with `fill`, so it has to match the engine.
        if (sparql !== fill(template, values)) { bad++; console.log(`  ${name}: the engine filled in a value differently`); }
        return list(present(rows));
      };
    }
    const first = ask[DEFINITION.name], shipped = ask[SHIPPED.name], usual = await first(PARAMS);
    const kept = usual !== '' && await shipped(PARAMS) === usual;
    if (!kept) bad++;
    console.log(`  ordinary values: ${kept ? 'same' : 'CHANGED'}`);
    for (const [name, values] of Object.entries(HOSTILE)) {
      const held = await shipped(values) === '';
      if (!held) bad++;
      let before;
      try { before = await first(values) === '' ? 'stays a value' : 'leaves its string'; } catch { before = 'breaks the query'; }
      console.log(`  ${name}: ${held ? 'stays a value' : 'LEAVES ITS STRING'} (v1: ${before})`);
    }
  });
  console.log('\nWork: rows produced by all profiled operators, and the fastest of', RUNS, 'runs');
  for (const size of [{}, {old: 20}, {old: 40}, {old: 80}, {noise: 80}]) await session(load(history(size)), async query => {
    console.log(`  ${JSON.stringify({recent: 4, findings: 6, old: 0, noise: 0, ...size})}`);
    for (const [name, template] of Object.entries({v1: DEFINITION.template, ...CANDIDATES})) {
      const times = []; let profile, count;
      for (let i = 0; i < RUNS; i++) { ({execution_profile: profile, count} = await query(expand(template))); times.push(profile.elapsed_us / 1000); }
      const rows = profile.operators.reduce((sum, operator) => sum + operator.output_rows_sum, 0);
      console.log(`    ${name.padEnd(18)} answer ${count}  operator rows ${String(rows).padStart(7)}  ${Math.min(...times).toFixed(1)} ms`);
    }
  });
} finally { rmSync(root, {recursive: true, force: true}); }
if (bad) { console.error(`${bad} answers differ`); process.exitCode = 1; }
