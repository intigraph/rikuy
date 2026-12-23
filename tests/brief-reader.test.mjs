import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {briefReader} from '../scripts/brief-reader.mjs';
import {boardGraphs} from '../web/today/projection-metrics.mjs';
import {activityParams} from '../web/today/pace/model.mjs';
import {boundary,ask} from './deck-fixture.mjs';
import {readerDefinitions,NATIVE_PROVENANCE_NS} from '../web/deck/reader.mjs';

const load=file=>JSON.parse(readFileSync(new URL('../web/today/'+file+'.json',import.meta.url)));
const control=load('asks/control'),later=load('later/query');
const populated={item:control.template.match(/VALUES .+?<(.*?)>/)[1],revision:1};
const now=Date.parse('2026-01-01T01:00:00Z');
const result=rows=>({count:rows.length,rows,truncated:false});
function fixture(answer){
  const calls=[];
  const handle=briefReader({mode:'split',origin:'https://store.example',token:'synthetic',boundary,now:()=>now,
    fetcher:async(url,options)=>{
      const body=JSON.parse(options.body);
      calls.push({url,options,body});
      return Response.json(answer(body.query,calls.length));
    }});
  const post=(body,path='/ask')=>handle(new Request('https://brief.example'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}));
  return {calls,post,read:(def,params={})=>post({name:def.name,params})};
}
test('legacy leaves the existing routes alone',()=>{
  assert.equal(briefReader(),null);
  assert.throws(()=>briefReader({mode:'split'}));
});
test('split reads authenticate only fixed queries and control an empty result',async()=>{
  const {calls,read}=fixture(q=>result(q===control.template?[populated]:[]));
  const response=await read(later);
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{...result([]),query:later.name,sparql:later.template});
  assert.deepEqual(calls.map(c=>c.body),[{query:later.template},{query:control.template}]);
  for(const {url,options} of calls){
    assert.equal(url,'https://store.example/query');
    assert.equal(options.headers.Authorization,'Bearer synthetic');
    assert.equal(options.redirect,'error');
  }
});
test('unproven, partial and refused reads fail closed without leaked diagnostics',async()=>{
  for(const bad of [result([]),{...result([]),partial:true},{...result([]),state:'UNKNOWN'},{...result([]),error:'synthetic'},{...result([]),truncated:true},{rows:[],count:0}]){
    const {read}=fixture((q,i)=>i===1?bad:result([]));
    const response=await read(later);
    assert.equal(response.status,502);
    assert.doesNotMatch(await response.text(),/synthetic/);
  }
});
test('no generic query, projection, mutation, graph or tx pass-through',async()=>{
  const {calls,post}=fixture(()=>result([]));
  for(const [path,body] of [['/query',{query:'SELECT * WHERE {}'}],['/update',{}],['/projections',{}],['/ask',{name:later.name,params:{},tx:1}],['/ask',{name:later.name,params:{},graph:'urn:foreign'}],['/ask',{name:'other',params:{}}]]){
    assert.ok((await post(body,path)).status>=400);
  }
  assert.equal(calls.length,0);
});
test('pace binds exactly the approved datasets',async()=>{
  for(const file of ['closes','merges','releases']){
    const def=load('pace/'+file),params=activityParams(now,def);
    const {calls,read}=fixture(()=>result([{record:'coverage'}]));
    assert.equal((await read(def,params)).status,200);
    assert.deepEqual([...calls[0].body.query.matchAll(/FROM NAMED <([^>]+)>/g)].map(m=>m[1]),def.graphs??[params.monthNow,params.monthPrev]);
    assert.ok((await read(def,{...params,monthNow:'urn:foreign'})).status>=400);
    assert.equal(calls.length,1);
  }
});
test('deck request and item use distinct explicit graphs',async()=>{
  const defs=readerDefinitions(boundary,NATIVE_PROVENANCE_NS);
  const {calls,read}=fixture(()=>result([{revision:1}]));
  await read(defs.request,{requestId:ask.id});
  await read(defs.item,{seed:ask.seed});
  assert.ok(calls[0].body.query.includes('GRAPH <'+boundary.requestGraph+'>'));
  assert.ok(calls[1].body.query.includes('GRAPH <'+boundary.itemGraph+'>'));
});
