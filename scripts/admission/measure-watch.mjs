// Ten timed pairs of stored-query reads, sequential and never retried.
// Run by hand after both queries are registered. Pair timings go to stdout.
//
//   node scripts/admission/measure-watch.mjs ORIGIN NEW_OUTPUT.json
//
// The output is input for reader-packet.mjs once servedRevision, registration and
// rollback are filled in. It holds timings only, no rows. Exit 0 means the runs were
// recorded and both answers agree; it does not mean that the timings pass.
// NODE_EXTRA_CA_CERTS adds a private CA; QUIPU_TASK sets the X-Quipu-Task header.
import {writeFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {DEFINITION as previous} from '../../tests/fixtures/watch-window.mjs';
import {boundedJSON} from '../../web/offline/transport.mjs';
import {WATCHES, watchDefinition, watchParams, validateWatch} from '../../web/today/knowledge/watches.mjs';
import {RUNS} from '../../web/today/read-cost.mjs';
import {SCHEMA, templateHash} from './reader-packet.mjs';

export const EARLIER = previous.name;
const current = watchDefinition(WATCHES[0]);
const {name, template} = current;

export async function measure({origin, task, fetcher = fetch, now = Date.now, clock = () => performance.now(), pause = () => sleep(5000)}) {
  const headers = {'Content-Type': 'application/json', 'X-Quipu-Client': 'agent-adhoc', ...(task && {'X-Quipu-Task': task})};
  const ask = async (definition, params, at) => {
    const started = clock();
    let status = null, body = null;
    try {
      const response = await fetcher(new URL('/ask', origin).href, {method: 'POST', redirect: 'error', headers, body: JSON.stringify({name: definition.name, params}), signal: AbortSignal.timeout(30000)});
      status = response.status;
      if (status === 200) body = await boundedJSON(response, 262144);
      else await response.body?.cancel();
    } catch { /* recorded below as a run without a complete answer */ }
    const seconds = (clock() - started) / 1000;
    let rows = null;
    try {
      if (!body?.error && Number.isFinite(seconds) && seconds > 0) {
        validateWatch(body, definition, params, at);
        rows = body.rows;
      }
    } catch { /* Identity, coverage or row validation failed. */ }
    return {rows, sample: {status, seconds, truncated: rows ? false : body?.truncated === true ? true : null}};
  };
  const measuredAt = new Date(now()).toISOString().replace(/\.\d+Z$/, 'Z'), pairs = [], samples = [];
  let comparison = 'same';
  for (let i = 0; i < RUNS; i++) {
    if (i) await pause();
    const at = now(), params = watchParams(at);
    const v1 = await ask(previous, params, at);
    const v2 = await ask(current, params, at);
    const result = !v1.rows || !v2.rows ? 'UNKNOWN' : isDeepStrictEqual(v1.rows, v2.rows) ? 'same' : 'DIFFERENT';
    if (result === 'DIFFERENT' || comparison === 'same') comparison = result;
    pairs.push({pair: i + 1, v1: v1.sample, v2: v2.sample, comparison: result,
      counts: [v1.rows?.length ?? null, v2.rows?.length ?? null]});
    // Only a verified pair provides complete evidence for admission.
    samples.push(result === 'same' ? v2.sample : {...v2.sample, truncated: v2.sample.truncated || null});
  }
  return {comparison, pairs, input: {schema: SCHEMA, kind: 'measured',
    readers: [{name, templateSha256: templateHash(template), servedRevision: null, measuredAt, registration: null, rollback: null, samples}]}};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [origin, output, ...rest] = process.argv.slice(2);
  if (!output || rest.length) { console.error('Usage: node scripts/admission/measure-watch.mjs ORIGIN NEW_OUTPUT.json'); process.exit(2); }
  // Claim the file first: an earlier measurement is never overwritten.
  writeFileSync(output, '', {flag: 'wx'});
  const {input, comparison, pairs} = await measure({origin, task: process.env.QUIPU_TASK});
  writeFileSync(output, JSON.stringify(input, null, 2) + '\n');
  for (const pair of pairs) console.log(JSON.stringify(pair));
  console.log(`Answers of ${EARLIER} and ${name}: ${comparison}`);
  process.exitCode = {same: 0, DIFFERENT: 1, UNKNOWN: 2}[comparison];
}
