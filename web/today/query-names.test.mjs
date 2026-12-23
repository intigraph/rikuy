import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {queryRows} from './knowledge/model.mjs';

// Every Today panel boots with boot('<panel>',[<json paths>],([<names>])=>...)
// and pins each loaded manifest with expect(<name>,'<stored query name>').
// A pinned name that differs from the file's "name" makes the panel refuse to
// start once readers are on, so the pins must track the files exactly.
const dir = new URL('./', import.meta.url);
const source = readFileSync(new URL('home.mjs', dir), 'utf8');

function pins() {
  const out = [];
  const boots = [...source.matchAll(/boot\('([^']+)',\[([^\]]*)\],(?:async)?\s*\(\[([^\]]*)\]\)=>/g)];
  assert.ok(boots.length > 0, 'no boot() calls found in home.mjs');
  boots.forEach((m, i) => {
    const [, panel, pathList, paramList] = m;
    const paths = [...pathList.matchAll(/'([^']+)'/g)].map(p => p[1]);
    const params = paramList.split(',').map(s => s.trim()).filter(Boolean);
    const end = i + 1 < boots.length ? boots[i + 1].index : source.length;
    const body = source.slice(m.index + m[0].length, end);
    for (const [, param, name] of body.matchAll(/expect\((\w+),'([^']+)'\)/g)) {
      const at = params.indexOf(param);
      assert.ok(at >= 0 && paths[at], `${panel}: expect(${param}) has no loaded manifest`);
      out.push({panel, path: paths[at], name});
    }
  });
  return out;
}

test('every expect() name in home.mjs matches the manifest file it pins', () => {
  const found = pins();
  for (const panel of ['asks', 'later', 'priorities', 'deploys', 'deferred', 'held'])
    assert.ok(found.some(p => p.panel === panel), `no pinned manifest found for ${panel}`);
  for (const file of ['./asks/query.json', './asks/titles.json', './asks/item.json'])
    assert.ok(found.some(p => p.path === file), `${file} is not pinned`);
  const mismatches = found.filter(({path, name}) => JSON.parse(readFileSync(new URL(path, dir), 'utf8')).name !== name)
    .map(({panel, path, name}) => `${panel}: ${path} expected ${name}, file declares ${JSON.parse(readFileSync(new URL(path, dir), 'utf8')).name}`);
  assert.deepEqual(mismatches, []);
});

// The per-seed OPTIONS/REC point read moved to item_v3 (recorded decision evidence),
// then to item_v4, which binds the decision-comment pattern to the seed IRI,
// then to item_v5, which also reads a bare OPTIONS heading.
// Older versions stay registered for rollback, so a stale pin would still boot against
// the slow template; this pins the bump on both sides.
test('the Asks item read is pinned to daily_brief_ask_item_v5 and the file agrees', () => {
  const item = pins().filter(p => p.path === './asks/item.json');
  // Needs-you reads OPTIONS/REC and held work reads titles through the same pin.
  assert.deepEqual(item.map(p => [p.panel, p.name]), [['asks', 'daily_brief_ask_item_v5'], ['held', 'daily_brief_ask_item_v5']]);
  assert.equal(JSON.parse(readFileSync(new URL('./asks/item.json', dir), 'utf8')).name, 'daily_brief_ask_item_v5');
});

// Versioned names and exact response templates form the reader identity contract.
test('decided-state query identities reject old registry names and changed templates', () => {
  for(const [file,name,old] of [
    ['./asks/item.json','daily_brief_ask_item_v5','daily_brief_ask_item_v4'],
    ['./asks/items.json','daily_brief_ask_items_v4','daily_brief_ask_items_v3'],
  ]){
    const definition=JSON.parse(readFileSync(new URL(file,dir),'utf8'));
    assert.equal(definition.name,name);
    assert.match(definition.template,/\?decided \?decision/);
    const params=file.endsWith('/item.json')?{seed:'https://seeds.local/item/sample'}:{};
    const sparql=definition.template.replaceAll('{seed}',params.seed||'');
    const body={query:name,sparql,rows:[],count:0,truncated:false};
    // Point reads expand their IRI before applying the shared identity check.
    const expanded={...definition,template:sparql,params:[]};
    assert.deepEqual(queryRows(body,expanded),[]);
    assert.throws(()=>queryRows({...body,query:old},expanded),/Stored query identity changed/);
    assert.throws(()=>queryRows({...body,sparql:sparql+' '},expanded),/Stored query identity changed/);
    assert.ok(pins().some(pin=>pin.name===name&&pin.path===file));
  }
});

// item_v3 joined `?comment schema:parentItem ?item` inside an OPTIONAL in the
// decision subquery; quipu evaluated that side unbound (every comment in the
// project graph) before joining, so one seed took 4-30 s and hit the 30 s cap.
// item_v4 names the seed IRI in that pattern; no comment pattern may stay unbound.
test('the item point read binds every comment pattern to the seed IRI', () => {
  const {template} = JSON.parse(readFileSync(new URL('./asks/item.json', dir), 'utf8'));
  assert.match(template, /\?comment schema:parentItem <\{seed\}> ;/);
  assert.doesNotMatch(template, /schema:parentItem \?item/);
});

test('priorities constrain active non-inbox P0 membership before expanding the display fields',()=>{
  const def=JSON.parse(readFileSync(new URL('./priorities/query.json',dir),'utf8'));
  assert.equal(def.name,'daily_brief_priorities_v4');
  assert.equal(def.rowCap,21);
  const query=def.template.replace(/\s+/g,' ').trim();
  assert.ok(query.includes('{ VALUES ?status { "open" "in_progress" } ?item seed:priority 0 ; seed:status ?status . FILTER NOT EXISTS { ?item s:keywords "inbox" } } ?item s:identifier'));
  assert.ok(query.endsWith('ORDER BY ?id LIMIT 21'));
  const old={query:'daily_brief_priorities_v3',sparql:def.template,rows:[],count:0,truncated:false};
  assert.throws(()=>queryRows(old,def),/Stored query identity changed/);
});
