import test from 'node:test';
import assert from 'node:assert/strict';
import {panelOrder,decodeLayout,readLayout,BUILT_INS} from '../web/today/layout.mjs';
import {layoutRows,sources,results} from './metrics-fixture.mjs';
const rows=layoutRows('metrics',['asks','delivery','throughput']);
test('typed positions reorder a complete record, independent of transport row order',()=>{
  assert.deepEqual(panelOrder([...rows].reverse()).panels,['asks','delivery','throughput']);
  assert.equal(panelOrder(rows).fallback,false);
});
for(const [reason,change] of [
  ['absent',()=>[]],['unknown panel id',r=>{r[0].panel='unknown';return r;}],
  ['duplicate position',r=>{r[1].position=r[0].position;return r;}],
  ['shape mismatch',r=>{delete r[0].version;return r;}],
  ['truncated',r=>Array(32).fill(r[0])],
  ['inactive',r=>r.map(row=>({...row,validUntil:'2021-01-01T00:00:00Z'}))]
])test('atomic fallback: '+reason,()=>{
  const view=panelOrder(change(structuredClone(rows)));
  assert.equal(view.reason,reason);assert.deepEqual(view.panels,BUILT_INS.metrics);
});
test('incomplete, overlapping and malformed slot records fail closed',()=>{
  const mutations=[r=>r.slice(1),r=>{r[0].layout+='other';return r;},r=>{r[0].width='giant';return r;},r=>{r[0].validFrom='2026-02-31T00:00:00Z';return r;},r=>{r[0].position='1.5';return r;},r=>{r[0].slot=r[1].slot;return r;},r=>{r[0].panel=r[1].panel;return r;}];
  for(const mutate of mutations)assert.equal(panelOrder(mutate(structuredClone(rows))).reason,'shape mismatch');
});
test('envelope identity, truncation and failed reads retain explicit reasons',()=>{
  assert.equal(decodeLayout(undefined,sources.layout,'metrics').reason,'read failed');
  assert.equal(decodeLayout({...results.layout,truncated:true},sources.layout,'metrics').reason,'truncated');
  assert.equal(decodeLayout({...results.layout,query:'wrong'},sources.layout,'metrics').reason,'shape mismatch');
});
test('Today uses the same validator with its complete tab vocabulary',()=>{
  const order=[...BUILT_INS.today].reverse();assert.deepEqual(panelOrder(layoutRows('today',order),'today').panels,order);
});
test('reader off and incomplete admission make no calls; transport failures fall back',async()=>{
  let calls=0;const request=async()=>{calls++;throw Error('offline');};
  assert.equal((await readLayout({request})).reason,'reader off');
  assert.equal((await readLayout({enabled:true,request})).reason,'not admitted');assert.equal(calls,0);
  const previous=globalThis.location;globalThis.location={origin:'https://example.test'};
  try{assert.equal((await readLayout({enabled:true,source:sources.layout,screen:'metrics',origin:'https://example.test',request})).reason,'read failed');assert.equal(calls,1);}finally{globalThis.location=previous;}
});
