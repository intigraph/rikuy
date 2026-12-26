// Ten timed runs of the registered Watches query, then one comparison of its answer
// with the query it replaces. This one DOES send requests: 12 stored-query reads, one
// at a time, never retried. Run it by hand, after both queries are registered.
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
import {WATCHES, watchDefinition, watchParams} from '../../web/today/knowledge/watches.mjs';
import {RUNS} from '../../web/today/read-cost.mjs';
import {SCHEMA, templateHash} from './reader-packet.mjs';

export const EARLIER = 'daily_brief_watch_semweb_v1';
const {name, template} = watchDefinition(WATCHES[0]);

export async function measure({origin, task, fetcher = fetch, now = Date.now, clock = () => performance.now(), pause = () => sleep(5000)}) {
  const headers = {'Content-Type': 'application/json', 'X-Quipu-Client': 'agent-adhoc', ...(task && {'X-Quipu-Task': task})};
  const ask = async (query, params) => {
    const started = clock();
    let status = null, body = null;
    try {
      const response = await fetcher(new URL('/ask', origin).href, {method: 'POST', headers, body: JSON.stringify({name: query, params}), signal: AbortSignal.timeout(30000)});
      status = response.status;
      const text = await response.text();
      body = status === 200 ? JSON.parse(text) : null;
    } catch { /* recorded below as a run without a complete answer */ }
    const complete = body?.query === query && Array.isArray(body.rows) && body.count === body.rows.length;
    return {body: complete ? body : null, sample: {status, seconds: (clock() - started) / 1000, truncated: complete ? body.truncated ?? null : null}};
  };
  const measuredAt = new Date(now()).toISOString().replace(/\.\d+Z$/, 'Z'), samples = [];
  for (let i = 0; i < RUNS; i++) {
    samples.push((await ask(name, watchParams(now()))).sample);
    await pause();
  }
  // One window for both, so only the query text can make the answers differ.
  const window = watchParams(now());
  const [earlier, current] = [(await ask(EARLIER, window)).body, (await ask(name, window)).body];
  const complete = earlier?.truncated === false && current?.truncated === false;
  const list = ({rows}) => rows.map(row => JSON.stringify(Object.entries(row).sort()));
  const comparison = !complete ? 'UNKNOWN' : String(list(earlier)) === String(list(current)) ? 'same' : 'DIFFERENT';
  return {comparison, rows: complete ? [earlier.count, current.count] : null, input: {schema: SCHEMA, kind: 'measured',
    readers: [{name, templateSha256: templateHash(template), servedRevision: null, measuredAt, registration: null, rollback: null, samples}]}};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [origin, output, ...rest] = process.argv.slice(2);
  if (!output || rest.length) { console.error('Usage: node scripts/admission/measure-watch.mjs ORIGIN NEW_OUTPUT.json'); process.exit(2); }
  // Claim the file first: an earlier measurement is never overwritten.
  writeFileSync(output, '', {flag: 'wx'});
  const {input, comparison, rows} = await measure({origin, task: process.env.QUIPU_TASK});
  writeFileSync(output, JSON.stringify(input, null, 2) + '\n');
  for (const sample of input.readers[0].samples) console.log(JSON.stringify(sample));
  console.log(`Answers of ${EARLIER} and ${name}: ${comparison}${rows ? ` (${rows.join(' and ')} rows)` : ''}`);
  process.exitCode = {same: 0, DIFFERENT: 1, UNKNOWN: 2}[comparison];
}
