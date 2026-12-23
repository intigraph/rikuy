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

import {readBoard,heldDefinition,heldParams} from '../web/today/split-board.mjs';
import {statsWindow} from '../web/today/projection-metrics.mjs';
import {makeRecordReader} from '../web/today/record-reader.mjs';
const coverage=boardGraphs.map((g,i)=>({g,kind:'coverage',members:i?0:2,ids:i?0:2,valid:i?0:2,joined:i?0:2}));
test('one explicit board read carries validity, active and daily totals',async()=>{
  const rows=[...coverage,{g:boardGraphs[0],kind:'active',key:'open',n:1},
    {g:boardGraphs[0],kind:'closed',key:'2026-01-01',priority:1,n:1}];
  const {calls,post}=fixture(()=>result(rows));
  const board=await readBoard(async body=>(await post(body)).json(),statsWindow(now),now);
  assert.equal(board.active.open,1);
  assert.equal(board.daily_work.at(-1).closed_p1,1);
  assert.equal(calls.length,1);
  for(const g of boardGraphs)assert.ok(calls[0].body.query.includes('GRAPH <'+g+'>'));
  for(const invalid of [[],coverage.slice(1),[...coverage,coverage[0]],[{...coverage[0],valid:1},coverage[1]]]){
    const bad=fixture(()=>result(invalid));
    await assert.rejects(readBoard(async body=>(await bad.post(body)).json(),statsWindow(now),now));
  }
});
test('held work can only bind a bounded list of principals',async()=>{
  const work=load('held/work'),def=heldDefinition(work),owner=work.principalPrefix+'example';
  const {calls,read}=fixture(q=>result(q===control.template?[populated]:[]));
  assert.equal((await read(def,heldParams([owner]))).status,200);
  assert.ok(calls[0].body.query.includes('<'+owner+'>'));
  assert.throws(()=>heldParams(Array(101).fill(owner)));
  assert.ok((await read(def,heldParams(['urn:other']))).status>=400);
});
test('point reads admit only canonical facts and comments',async()=>{
  const {post,calls}=fixture(q=>result(q===control.template?[populated]:q.includes('?predicate')?[{predicate:'schema:name',value:'Sample'}]:[]));
  const read=makeRecordReader({query:async query=>(await post({query},'/query')).json()});
  assert.equal((await read(populated.item)).title,'Sample');
  assert.equal(calls.length,3);
  assert.equal((await post({query:calls[0].body.query+' # changed'},'/query')).status,400);
});
