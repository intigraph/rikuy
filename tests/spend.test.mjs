import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,definition,params,source} from './spend-fixture.mjs';
import {validateSpend} from '../web/today/spend/model.mjs';
import {readSpend} from '../web/today/spend/reader.mjs';
import {createPageReads} from '../web/today/page-reads.mjs';
import {readJSON} from '../web/today/feed.mjs';
const limited=read=>createPageReads({read}).request;
for(const state of ['measured','partial','absent'])test('synthetic '+state,()=>{
 const v=validateSpend(fixture(state),definition,params);
 assert.equal(v.state,state==='absent'?'Unavailable':state);
 if(state==='absent'){assert.equal(v.tokens,undefined);return;}
 assert.equal(v.tokens,2000);assert.equal(v.groups.length,2);assert.deepEqual(v.coverage,{attributed:5,unattributed:state==='partial'?2:0,other:1});assert.equal(v.usd,null);assert.deepEqual(v.window,{start:params.start,end:params.end});
});
test('incomplete, capped, inconsistent and missing evidence never becomes a zero',()=>{
 for(const patch of [b=>b.partial=true,b=>b.complete=false,b=>b.truncated=true,b=>b.rows[0].missingTokens='1',b=>b.rows[0].tokens='-1',b=>delete b.rows[0].attributed,b=>b.rows[0].end='wrong',b=>b.rows.push(b.rows[0]),b=>b.query='other',b=>b.rows[0].tokens='9007199254740991',b=>b.rows=Array(64).fill(b.rows[0])]){
  const b=fixture();patch(b);b.count=b.rows.length;const v=validateSpend(b,definition,params);assert.equal(v.state,'Unavailable');assert.equal(v.tokens,undefined);
 }
});
test('USD requires a complete cited projection; explicit measured zero is evidence',()=>{
 const b=fixture();for(const r of b.rows){r.usd='0.01';r.catalogue='urn:example:catalogue:v1';r.tokens='0';}
 const v=validateSpend(b,definition,params);assert.equal(v.usd,.02);assert.equal(v.tokens,0);assert.equal(v.catalogue,'urn:example:catalogue:v1');
 delete b.rows[0].catalogue;assert.equal(validateSpend(b,definition,params).usd,null);
});
test('reader gates, exact stored query, bounded window, partial and failures',async()=>{
 const old=globalThis.location;globalThis.location={origin:'https://example.test'};
 let calls=0;
 const options={source,...params,request:limited(async(url,o)=>{calls++;assert.equal(url,'https://example.test/ask');assert.equal(o.cap,65536);assert.equal(o.body.name,definition.name);assert.ok(o.signal);assert.equal(o.deadlineMs,5000);return fixture();})};
 try{
  assert.equal((await readSpend(options)).reason,'Reader off');assert.equal(calls,0);
  assert.equal((await readSpend({...options,enabled:true,source:null})).reason,'Not admitted');assert.equal(calls,0);
  assert.equal((await readSpend({...options,enabled:true})).state,'measured');assert.equal(calls,1);
  for(const patch of [{origin:'https://other.test'},{end:'2026-01-03T00:00:00Z'},{workitem:'bad iri'}])assert.equal((await readSpend({...options,enabled:true,...patch})).state,'Unavailable');
  assert.equal(calls,1);
  assert.equal((await readSpend({...options,enabled:true,request:limited(async()=>{throw Error('timeout');})})).state,'Unavailable');
  assert.equal((await readSpend({...options,enabled:true,request:limited(async()=>({...fixture(),partial:true}))})).state,'Unavailable');
 }finally{globalThis.location=old;}
});
test('deadline abort is Unavailable with timeout reason',async t=>{
 const old=globalThis.location;globalThis.location={origin:'https://example.test'};
 t.mock.timers.enable({apis:['setTimeout']});
 try{
  const fetcher=(url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  const pending=readSpend({enabled:true,source,...params,request:limited((url,o)=>readJSON(url,{...o,fetcher}))});
  for(let i=0;i<10;i++)await Promise.resolve();
  t.mock.timers.tick(5000);
  const v=await pending;assert.equal(v.reason,'Query timed out');assert.equal(v.tokens,undefined);
 }
 finally{globalThis.location=old;}
});
test('a spend read without the page limiter is refused',async()=>{
 const old=globalThis.location;globalThis.location={origin:'https://example.test'};
 try{
  await assert.rejects(readSpend({enabled:true,source,...params}),/page read limiter/);
  await assert.rejects(readSpend({enabled:true,source,...params,request:async()=>fixture()}),/page read limiter/);
 }finally{globalThis.location=old;}
});
