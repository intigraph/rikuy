// Offline check of recorded reader timings. It opens local files only: it sends no
// request, registers nothing and turns no reader on.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {watchDefinition, WATCHES} from '../../web/today/knowledge/watches.mjs';
import {BUDGET_SECONDS, PACKET_SCHEMA, RUNS} from '../../web/today/read-cost.mjs';

export const SCHEMA = 'rikuy-reader-samples/v1';

// Every stored query the Today page can send. Tests compare this list with home.mjs.
const files = ['asks/query', 'asks/titles', 'asks/item', 'asks/items', 'asks/control', 'asks/requests',
  'changes/query', 'held/head', 'held/titles', 'later/query', 'pace/query', 'priorities/query',
  'recently-deferred/query'];
const load = file => JSON.parse(readFileSync(new URL(`../../web/today/${file}.json`, import.meta.url), 'utf8'));
export const templateHash = template => createHash('sha256').update(template).digest('hex');
export function requiredReaders() {
  return [...files.map(load), watchDefinition(WATCHES[0])]
    .map(({name, template}) => ({name, templateSha256: templateHash(template)}))
    .sort((a, b) => a.name < b.name ? -1 : 1);
}

function exact(value, keys, what) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).sort().join('|') !== [...keys].sort().join('|')) throw Error(`${what}: expected exactly ${keys.join(', ')}`);
}
const text = value => typeof value === 'string' && value.trim().length > 0;
// A rollback names its own control (a "...-rollback" tag) or says in a sentence what
// to undo. This only catches placeholders: a reviewer still confirms that it works.
const PLACEHOLDER = /\b(tbd|todo|fixme|placeholder)\b/i, CONTROL = /\b[a-z0-9]+(-[a-z0-9]+)+-rollback\b/i;
const UNDO = /\b(revert|remove|restore|reapply|unregister|disable|roll back)\b/i;
const namesRollback = value => !PLACEHOLDER.test(value)
  && (CONTROL.test(value) || UNDO.test(value) && value.trim().split(/\s+/).length >= 4);
const matches = (value, pattern) => typeof value === 'string' && pattern.test(value);
const SHA = /^[0-9a-f]{40}$/, UTC = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;

// Input with every current name and no evidence, ready for real measurements.
export const emptyInput = () => ({schema: SCHEMA, kind: 'measured', readers: requiredReaders().map(reader => ({
  ...reader, servedRevision: null, measuredAt: null, registration: null, rollback: null, samples: []}))});

function assessReader({name, templateSha256}, entry) {
  const failures = [], gaps = [];
  let timing = {runs: 0, p50Seconds: null, maxSeconds: null};
  if (!entry) return {name, state: 'UNKNOWN', ...timing, registration: null, rollback: null, reasons: ['no entry for this reader']};
  exact(entry, ['name', 'templateSha256', 'servedRevision', 'measuredAt', 'registration', 'rollback', 'samples'], name);
  if (!Array.isArray(entry.samples)) throw Error(`${name}: samples must be a list`);
  if (entry.templateSha256 !== templateSha256) failures.push('timings belong to a different query template');
  if (!matches(entry.servedRevision, SHA)) gaps.push('served revision not recorded');
  if (!matches(entry.measuredAt, UTC) || !Number.isFinite(Date.parse(entry.measuredAt))) gaps.push('measurement time not recorded');
  if (entry.registration !== null) exact(entry.registration, ['tag', 'sha'], `${name} registration`);
  if (!text(entry.registration?.tag) || !matches(entry.registration?.sha, SHA)) gaps.push('registration tag or full SHA not recorded');
  if (!text(entry.rollback)) gaps.push('rollback not recorded');
  else if (!namesRollback(entry.rollback)) gaps.push('rollback names no way to undo the registration');

  const seconds = [];
  entry.samples.forEach((sample, i) => {
    exact(sample, ['status', 'seconds', 'truncated'], `${name} sample ${i + 1}`);
    if (sample.status !== 200) failures.push(`sample ${i + 1} returned ${sample.status === null ? 'no status' : `HTTP ${sample.status}`}`);
    else if (sample.truncated !== false) failures.push(`sample ${i + 1} is not a complete response`);
    else if (!Number.isFinite(sample.seconds) || sample.seconds <= 0) failures.push(`sample ${i + 1} has no valid duration`);
    else seconds.push(sample.seconds);
  });
  if (entry.samples.length < RUNS) gaps.push(`${entry.samples.length} of ${RUNS} runs recorded`);
  if (entry.samples.length > RUNS) failures.push(`${entry.samples.length} runs recorded; exactly ${RUNS} are required`);
  // No p50 or max from a partial set: it would look like a finished measurement.
  if (seconds.length === RUNS && entry.samples.length === RUNS) {
    seconds.sort((a, b) => a - b);
    timing = {p50Seconds: (seconds[RUNS / 2 - 1] + seconds[RUNS / 2]) / 2, maxSeconds: seconds.at(-1)};
    for (const [label, value] of [['p50', timing.p50Seconds], ['max', timing.maxSeconds]])
      if (!(value < BUDGET_SECONDS)) failures.push(`${label} ${value} s is not under ${BUDGET_SECONDS} s`);
  }
  return {name, state: failures.length ? 'FAIL' : gaps.length ? 'UNKNOWN' : 'PASS', ...timing, runs: seconds.length,
    registration: entry.registration, rollback: entry.rollback, reasons: [...failures, ...gaps]};
}

export function buildPacket(input) {
  exact(input, ['schema', 'kind', 'readers'], 'input');
  if (input.schema !== SCHEMA) throw Error(`input: schema must be ${SCHEMA}`);
  if (!['measured', 'synthetic'].includes(input.kind)) throw Error('input: kind must be measured or synthetic');
  if (!Array.isArray(input.readers)) throw Error('input: readers must be a list');
  const required = requiredReaders(), entries = new Map();
  for (const entry of input.readers) {
    if (!required.some(r => r.name === entry?.name)) throw Error(`input: ${entry?.name} is not a current Today query name`);
    if (entries.has(entry.name)) throw Error(`input: ${entry.name} appears twice`);
    entries.set(entry.name, entry);
  }
  const readers = required.map(reader => assessReader(reader, entries.get(reader.name)));
  const checks = ['FAIL', 'UNKNOWN'].find(state => readers.some(r => r.state === state)) ?? 'PASS';
  // Synthetic input exercises the arithmetic. It can never be admission evidence.
  const state = input.kind === 'synthetic' && checks === 'PASS' ? 'UNKNOWN' : checks;
  return {schema: PACKET_SCHEMA, kind: input.kind, state, checks, readers};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 1) throw Error('Usage: node scripts/admission/reader-packet.mjs INPUT.json | --template');
    const template = args[0] === '--template';
    const output = template ? emptyInput() : buildPacket(JSON.parse(readFileSync(args[0], 'utf8')));
    console.log(JSON.stringify(output, null, 2));
    if (!template) process.exitCode = {PASS: 0, FAIL: 1, UNKNOWN: 2}[output.state];
  } catch (error) {
    console.error(`UNKNOWN: ${error.message}`);
    process.exitCode = 2;
  }
}
