// Synthetic data and query rewrites for the 30-day Watches window. The baseline is
// the first registered query, word for word; the reader now sends the windowFirst
// rewrite. Nothing here is sent to a server. All data is invented.
import {WATCHES, watchDefinition, watchParams, expandedWatch} from '../../web/today/knowledge/watches.mjs';

export const NOW = Date.parse('2026-10-20T04:30:00Z');
export const SHIPPED = watchDefinition(WATCHES[0]);
const window = '?episode a:groupId "semweb-watch" ; prov:generatedAtTime ?checked . FILTER(?checked >= "{start}"^^<http://www.w3.org/2001/XMLSchema#dateTime> && ?checked <= "{end}"^^<http://www.w3.org/2001/XMLSchema#dateTime>)';
/** The query every rewrite is compared with. A test pins its registration SHA. */
export const DEFINITION = {...SHIPPED, name: 'daily_brief_watch_semweb_v1',
  template: `PREFIX a: <http://aegis.gastown.local/ontology/> PREFIX prov: <http://www.w3.org/ns/prov#> SELECT ?run ?episode ?checked ?runDate ?archive ?finding ?title ?date ?kind ?url ?angle WHERE { ${window} ?run a a:Observation ; a:kind "run" ; prov:wasGeneratedBy ?episode ; a:date ?runDate . OPTIONAL { ?run a:notesFile ?archive } OPTIONAL { ?run a:hasFinding ?finding . ?finding a a:Observation ; prov:wasGeneratedBy ?episode ; a:title ?title ; a:date ?date ; a:kind ?kind . OPTIONAL { ?finding a:url ?url } OPTIONAL { ?finding a:quipuAngle ?angle } } } ORDER BY DESC(?checked) ?run ?finding LIMIT 101`};
export const PARAMS = watchParams(NOW);
const NS = 'http://aegis.gastown.local/ontology/';
const PROV = 'http://www.w3.org/ns/prov#', DATETIME = 'http://www.w3.org/2001/XMLSchema#dateTime';
const TYPE = '<http://www.w3.org/1999/02/22-rdf-syntax-ns#type>';
const id = name => `<${NS}${name}>`, text = value => `"${value}"`;
const at = value => `"${value}"^^<${DATETIME}>`;
const FOREIGN_GRAPH = '<urn:example:graph:other>';

// ---- Rewrites -------------------------------------------------------------

// The baseline keeps the double quotes it was registered with. Every rewrite starts
// from the same text with {start} and {end} in single quotes, as the shipped query has.
const singleQuotes = DEFINITION.template.replace(/"(\{\w+\})"/g, "'$1'");

function edit(from, to, template = singleQuotes) {
  if (template.split(from).length !== 2) throw Error(`Rewrite anchor not found exactly once: ${from}`);
  return template.replace(from, () => to);
}
const EPISODE = /\?episode a:groupId "[^"]+" ; prov:generatedAtTime \?checked \./.exec(singleQuotes)[0];
const FILTER = /FILTER\([^()]*\)/.exec(singleQuotes)[0];
const HEAD = `${EPISODE} ${FILTER}`;
const FINDING = '?finding a a:Observation ; prov:wasGeneratedBy ?episode ; a:title ?title ; a:date ?date ; a:kind ?kind .';
const ORDER = ' ORDER BY DESC(?checked) ?run ?finding LIMIT 101';

const LINK = 'prov:wasGeneratedBy ?episode ;';
const windowFirst = edit(HEAD, `{ ${HEAD} }`);

/** Rewrites that must return what the baseline returns. */
export const CANDIDATES = {
  // Only the quotes around the two parameters differ.
  singleQuotes,
  // The filter written last in the same group: the same algebra, so no change.
  filterWrittenLast: edit(`} }${ORDER}`, `} ${FILTER} }${ORDER}`, edit(` ${FILTER}`, '')),
  // The shipped query: the window closes over the episode before any join.
  windowFirst,
  // No move at all. The run is tied to its episode before its type is matched.
  linkFirst: edit(`?run a a:Observation ; a:kind "run" ; ${LINK}`, `?run ${LINK} a a:Observation ; a:kind "run" ;`),
  // The shipped query, with the window repeated in the finding block, which is otherwise read for all history.
  windowFirstTwice: edit(`?run a:hasFinding ?finding . ${FINDING}`, `{ { ${HEAD} } ?run a:hasFinding ?finding . ${FINDING} }`, windowFirst),
};

/** Look-alike moves that change the answer, each with the case that shows it. */
export const COUNTEREXAMPLES = {
  filterInsideOptional: {
    template: edit(`${FINDING} `, `${FINDING} ${FILTER} `, edit(` ${FILTER}`, '')), shownBy: 'cutoff',
    why: 'a failed OPTIONAL keeps its left row, so runs outside the window return',
  },
  filterAwayFromBinding: {
    template: edit(FILTER, `{ ${FILTER} }`), shownBy: 'optional fields',
    why: '?checked is unbound inside that group, so every row is dropped',
  },
  timeReboundOutside: {
    template: edit(HEAD, `{ SELECT ?episode WHERE { ${HEAD} } } ?episode prov:generatedAtTime ?checked .`), shownBy: 'duplicate facts',
    why: 'an episode with a second, older timestamp returns that timestamp too',
  },
  windowAsText: {
    template: singleQuotes.replace(FILTER, () => FILTER.replaceAll('?checked', 'STR(?checked)').replaceAll(`^^<${DATETIME}>`, '')), shownBy: 'cutoff',
    why: 'text order is not time order once a timestamp has an offset', engineOnly: true,
  },
  episodesCapped: {
    template: edit(HEAD, `{ SELECT ?episode ?checked WHERE { ${HEAD} } ORDER BY DESC(?checked) LIMIT 101 }`), shownBy: 'cap: episodes without runs',
    why: 'the cap counts rows, not episodes; 101 newer episodes without a run hide an older run',
  },
  orderMovedInside: {
    template: edit(ORDER, ' LIMIT 101', edit(HEAD, `{ SELECT ?episode ?checked WHERE { ${HEAD} } ORDER BY DESC(?checked) }`)), shownBy: 'order',
    why: 'run and finding order is lost',
  },
};
export const expand = template => expandedWatch({...DEFINITION, template}, PARAMS);
/** Fill in text values as Quipu does: in declared order, escaping only \ and '. */
export const fill = (template, params) => DEFINITION.params.reduce((filled, {name}) =>
  filled.replaceAll(`{${name}}`, () => params[name].replace(/[\\']/g, '\\$&')), template);
const EARLY = '2026-07-01T00:00:00Z';
/** Values the page never sends. Each must stay one value, which is no time, so nothing matches. */
export const HOSTILE = {
  // In double quotes this one ends its string and opens the window to an earlier start.
  'a double quote': {...PARAMS, start: `${EARLY}"^^<${DATETIME}> && ?checked >= "${EARLY}`},
  'a single quote': {...PARAMS, start: `${EARLY}'^^<${DATETIME}> && ?checked >= '${EARLY}`},
  'a backslash at the end': {...PARAMS, start: `${EARLY}\\`, end: ` && ?checked >= "${EARLY}`},
  'the other placeholder': {...PARAMS, start: '{end}"{end}'},
};

// ---- Data -----------------------------------------------------------------

const episode = (name, times, {group = 'semweb-watch', graph} = {}) => [
  [id(name), id('groupId'), text(group), graph],
  ...[times].flat().map(time => [id(name), `<${PROV}generatedAtTime>`, time.startsWith('"') ? time : at(time), graph]),
];
const run = (name, from, {type = 'Observation', kind = 'run', date = '2026-10-20', archive, graph} = {}) => [
  [id(name), TYPE, id(type), graph], [id(name), id('kind'), text(kind), graph], [id(name), id('date'), text(date), graph],
  ...[from].flat().map(source => [id(name), `<${PROV}wasGeneratedBy>`, id(source), graph]),
  ...[archive ?? []].flat().map(file => [id(name), id('notesFile'), text(file), graph]),
];
const finding = (name, owner, from, {type = 'Observation', title = name, date = '2026-10-13', kind = 'paper', url, angle, graph, linkGraph = graph} = {}) => [
  [id(owner), id('hasFinding'), id(name), linkGraph], [id(name), TYPE, id(type), graph],
  [id(name), `<${PROV}wasGeneratedBy>`, id(from), graph], [id(name), id('date'), text(date), graph], [id(name), id('kind'), text(kind), graph],
  ...(title === null ? [] : [title].flat().map(value => [id(name), id('title'), text(value), graph])),
  ...[url ?? []].flat().map(value => [id(name), id('url'), text(value), graph]),
  ...(angle ? [[id(name), id('quipuAngle'), text(angle), graph]] : []),
];
const quads = (...parts) => parts.flat().map(quad => quad[3] === undefined ? quad.slice(0, 3) : quad);
const pad = n => String(n).padStart(3, '0');
const RECENT = '2026-10-20T04:22:13Z', OLD = '2026-08-01T00:00:00Z';
const manyFindings = n => quads(episode('e', RECENT), run('r', 'e'), ...Array.from({length: n}, (_, i) => finding(`f${pad(i)}`, 'r', 'e')));

/** `rows` lists the expected [run, finding] pairs in order; `count` is used where a list would be long. */
export const CASES = {
  'optional fields': {
    quads: quads(
      episode('e1', '2026-10-19T00:00:00Z'), run('r1', 'e1', {archive: 'archive/one.md'}),
      finding('f1', 'r1', 'e1', {url: 'https://example.org/1', angle: 'An angle'}), finding('f2', 'r1', 'e1', {angle: 'No link'}),
      finding('f3', 'r1', 'e1', {url: 'https://example.org/3'}), finding('f4', 'r1', 'e1'),
      finding('f5', 'r1', 'e1', {title: null, url: 'https://example.org/5'}), // a required finding fact is missing
      episode('e2', '2026-10-18T00:00:00Z'), run('r2', 'e2'), // no finding, no archive
      episode('e3', '2026-10-17T00:00:00Z'), run('r3', 'e3'), finding('f6', 'r3', 'e3', {title: null}),
      episode('e4', '2026-10-16T00:00:00Z')), // no typed run
    rows: [['r1', 'f1'], ['r1', 'f2'], ['r1', 'f3'], ['r1', 'f4'], ['r2'], ['r3']], accepted: true,
  },
  'duplicate facts': {
    quads: quads(
      episode('e1', [RECENT, RECENT]), run('r1', 'e1'), finding('f1', 'r1', 'e1'), finding('f1', 'r1', 'e1'), // repeated triples
      episode('e2', ['2026-10-10T00:00:00Z', OLD]), run('r2', 'e2'), finding('f2', 'r2', 'e2')), // second time is outside
    rows: [['r1', 'f1'], ['r2', 'f2']], accepted: true,
  },
  'duplicate values': {
    quads: quads(
      episode('e1', [RECENT, '2026-10-19T00:00:00Z']), run('r1', 'e1', {archive: ['archive/a.md', 'archive/b.md']}),
      finding('f1', 'r1', 'e1', {title: ['One', 'Two'], url: ['https://example.org/a', 'https://example.org/b']})),
    count: 16, accepted: false, tied: true,
  },
  cutoff: {
    quads: quads(...[
      ['start', '2026-09-20T04:30:00Z'], ['before', '2026-09-20T04:29:59.999Z'], ['end', '2026-10-20T04:30:00Z'], ['after', '2026-10-20T04:30:00.001Z'],
      ['offsetin', '2026-09-20T00:30:00-04:00'], ['offsetout', '2026-09-20T06:00:00+02:00'], ['untyped', text('2026-10-01T00:00:00Z')],
    ].flatMap(([name, time]) => [episode(`e-${name}`, time), run(`r-${name}`, `e-${name}`), finding(`f-${name}`, `r-${name}`, `e-${name}`)])),
    rows: [['r-end', 'f-end'], ['r-offsetin', 'f-offsetin'], ['r-start', 'f-start']], accepted: true,
  },
  'nothing in the window': {quads: quads(episode('e', OLD), run('r', 'e'), finding('f', 'r', 'e')), rows: [], accepted: false},
  scope: {
    quads: quads(
      episode('e1', RECENT), run('r1', 'e1'), finding('f1', 'r1', 'e1'),
      episode('e2', RECENT, {group: 'other-watch'}), run('r2', 'e2'), finding('f2', 'r2', 'e2'),
      episode('e3', RECENT, {graph: FOREIGN_GRAPH}), run('r3', 'e3', {graph: FOREIGN_GRAPH}), finding('f3', 'r3', 'e3', {graph: FOREIGN_GRAPH}),
      episode('e4', RECENT, {graph: FOREIGN_GRAPH}), run('r4', 'e4'), // only the episode is elsewhere
      finding('f5', 'r1', 'e1', {graph: FOREIGN_GRAPH, linkGraph: undefined})), // only the finding is elsewhere
    rows: [['r1', 'f1']], accepted: true,
  },
  provenance: {
    quads: quads(
      episode('e1', RECENT), episode('e2', '2026-10-19T00:00:00Z'), episode('eold', OLD),
      run('r1', 'e1'), finding('f1', 'r1', 'e1'), finding('f2', 'r1', 'e2'), finding('f3', 'r1', 'eold'), // other episodes' findings
      run('r2', 'e2', {kind: 'summary'}), run('r3', 'e2', {type: 'Activity'}), run('r4', 'e2'), finding('f4', 'r4', 'e2', {type: 'Activity'}),
      run('r5', ['e2', 'eold']), finding('f5', 'r5', 'eold')),
    rows: [['r1', 'f1'], ['r4'], ['r5']], accepted: true,
  },
  'provenance: one run, two episodes': {
    quads: quads(episode('e1', RECENT), episode('e2', '2026-10-19T00:00:00Z'), run('r1', ['e1', 'e2']), finding('f1', 'r1', 'e1'), finding('f2', 'r1', 'e2')),
    rows: [['r1', 'f1'], ['r1', 'f2']], accepted: false,
  },
  order: {
    quads: quads(
      episode('e1', '2026-10-18T00:00:00Z'), run('r1', 'e1'), finding('f9', 'r1', 'e1'), finding('f1', 'r1', 'e1'),
      episode('e3', RECENT), run('r3', 'e3'), finding('f7', 'r3', 'e3'), run('r2', 'e3'), finding('f8', 'r2', 'e3'), finding('f2', 'r2', 'e3')),
    rows: [['r2', 'f2'], ['r2', 'f8'], ['r3', 'f7'], ['r1', 'f1'], ['r1', 'f9']], accepted: true,
  },
  'cap: 100 rows': {quads: manyFindings(100), count: 100, accepted: true},
  'cap: 101 rows': {quads: manyFindings(101), count: 101, accepted: false},
  'cap: 103 rows': {quads: manyFindings(103), count: 101, accepted: false},
  'cap: a tie at the cut': {
    quads: quads(manyFindings(100), finding('f100', 'r', 'e', {title: ['One', 'Two']})), count: 101, accepted: false, tied: 'at the cap',
  },
  'cap: episodes without runs': {
    quads: quads(...Array.from({length: 101}, (_, i) => episode(`e${pad(i)}`, RECENT)), episode('older', '2026-10-01T00:00:00Z'), run('r', 'older'), finding('f', 'r', 'older')),
    rows: [['r', 'f']], accepted: true,
  },
};

/** Watch history of a chosen size, for comparing work. `noise` adds other producers' episodes. */
export function history({recent = 4, old = 0, findings = 6, noise = 0}) {
  const day = n => new Date(NOW - n * 86400000).toISOString();
  const set = (prefix, i, time, group) => [
    episode(`e-${prefix}${i}`, time, {group}), run(`r-${prefix}${i}`, `e-${prefix}${i}`, {archive: `archive/${prefix}${i}.md`}),
    ...Array.from({length: findings}, (_, f) => finding(`f-${prefix}${i}-${f}`, `r-${prefix}${i}`, `e-${prefix}${i}`, {url: `https://example.org/${prefix}${i}/${f}`, angle: 'An angle'})),
  ].flat();
  return quads(
    ...Array.from({length: recent}, (_, i) => set('new', i, day(1 + i))),
    ...Array.from({length: old}, (_, i) => set('old', i, day(40 + i))),
    ...Array.from({length: noise}, (_, i) => set('noise', i, day(1 + i % 25), 'other-watch')));
}
/** The [run, finding] names of each row, as CASES lists them. */
export const plainPairs = rows => rows.map(row => [row.run, row.finding].filter(Boolean).map(value => value.slice(NS.length)));
