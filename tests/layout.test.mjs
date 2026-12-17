import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validateLayout,PANELS,layoutLabel} from '../web/today/layout/model.mjs';
import {readLayout} from '../web/today/layout/reader.mjs';
import {createPageReads} from '../web/today/page-reads.mjs';
const limited=read=>createPageReads({read}).request;
import {renderStored} from '../web/today/stored-query.mjs';
import {layoutRows} from './layout-fixture.mjs';
const definition=JSON.parse(await readFile(new URL('../queries/rikuy-layout-v1.json',import.meta.url)));
const body=(rows=layoutRows('today'))=>({rows,count:rows.length,truncated:false});
const source={definition,coverageVerified:true,admission:{registrationTag:'synthetic',sha:'a'.repeat(40),runsMs:Array(10).fill(1),rollback:'disable'}};
for(const screen of ['today','metrics'])test(screen+' complete valid layout reverses existing panel population',()=>{
  const view=validateLayout(body(layoutRows(screen)),screen);assert.deepEqual(view.panels,[...PANELS[screen]].reverse());assert.equal(view.fallback,false);
});
const cases={
  absent:()=>body([]),
  'unknown panel id':()=>{const b=body();b.rows[0].panel='<script>unknown</script>';return b;},
  'duplicate position':()=>{const b=body();b.rows[0].position=b.rows[1].position;return b;},
  'shape mismatch':()=>{const b=body();delete b.rows[0].version;return b;},
  truncated:()=>({...body(),truncated:true}),
  'read failed':()=>undefined
};
for(const [reason,make] of Object.entries(cases))test(reason+' returns complete built-in order and visible reason',()=>{
  const view=validateLayout(make(),'today');assert.equal(view.reason,reason);assert.deepEqual(view.panels,PANELS.today);assert.equal(layoutLabel(view),`layout: built-in (${reason})`);
});
test('incomplete, competing, expired, malformed and overflowing records fail atomically',()=>{
  const patches=[b=>b.rows.pop(),b=>b.rows[0].layout='urn:other',b=>b.rows[0].version='2',b=>b.rows[0].panel=b.rows[1].panel,b=>b.rows[0].width='enormous',b=>b.rows.forEach(r=>r.validUntil='2001-01-01T00:00:00Z'),b=>b.rows.forEach(r=>r.validFrom='2026-02-31T00:00:00Z'),b=>b.rows.push(...Array(32).fill(b.rows[0]))];
  for(const patch of patches){const b=body();patch(b);b.count=b.rows.length;const v=validateLayout(b,'today');assert.equal(v.fallback,true);assert.deepEqual(v.panels,PANELS.today);}
});
test('reader defaults off, requires admission, uses bounded stored query and handles failure',async()=>{
  let calls=0;const previous=globalThis.location;globalThis.location={origin:'https://example.test'};
  try{
    const options={screen:'today',source,request:limited(async(url,opts)=>{calls++;assert.equal(url,'https://example.test/ask');assert.equal(opts.cap,65536);assert.ok(opts.signal);assert.deepEqual(Object.keys(opts.body.params),['screen','at']);return {...body(),query:definition.name,sparql:renderStored(definition,opts.body.params)};})};
    assert.equal((await readLayout(options)).reason,'reader off');assert.equal(calls,0);
    assert.equal((await readLayout({...options,enabled:true,source:{...source,admission:null}})).reason,'not admitted');assert.equal(calls,0);
    assert.equal((await readLayout({...options,enabled:true})).fallback,false);assert.equal(calls,1);
    assert.equal((await readLayout({...options,enabled:true,request:limited(async()=>{throw Error('network');})})).reason,'read failed');
    assert.equal((await readLayout({...options,enabled:true,request:limited(async()=>({...body(),query:'wrong'}))})).reason,'shape mismatch');
    assert.equal((await readLayout({...options,enabled:true,origin:'https://other.test'})).fallback,true);assert.equal(calls,1);
    await assert.rejects(readLayout({...options,enabled:true,request:undefined}),/page read limiter/);
  }finally{globalThis.location=previous;}
});
