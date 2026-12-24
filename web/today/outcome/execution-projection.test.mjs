import test from 'node:test';
import assert from 'node:assert/strict';
import {makeAskChoiceAdapter} from '../ask-choice-adapter.mjs';
import {choiceStore} from '../../../tests/choice-store-fixture.mjs';
import {RECORD_GRAPH,makeRecordReader} from '../record-reader.mjs';
import {makeVerifiedExecution,MAX_ROWS} from './execution-projection.mjs';
import {execution,plainDecision,workOwner} from './model.mjs';

// Synthetic data only: example.test origins, sample receipts and principals.
const readerOrigin='https://example.test',graph='https://example.test/graph/execution';
const deployment={readerOrigin,graph,trustedPrincipals:['urn:example:executor']};
const now=1900000100000,iso=ms=>new Date(ms).toISOString();
const item='https://example.test/item/1',target=new URL('/item/work',RECORD_GRAPH).href,owner=new URL('/item/owner',RECORD_GRAPH).href;
const fact={receipt:'sample',item,itemRevision:7,target,revision:4,state:'pending',at:iso(now-500),
  validUntil:iso(now+60000),transaction:'tx-1',principal:'urn:example:executor',authenticated:true,source:'Synthetic executor'};
const projection=rows=>({origin:readerOrigin,graph,snapshot:'snapshot-1',checkedAt:iso(now-100),complete:true,stale:false,rows});
const make=(rows,clock=()=>now,config=deployment)=>makeVerifiedExecution(config,projection(rows),{now:clock});

test('a unique, authenticated, current result is returned with every binding',()=>{
  for(const state of ['pending','succeeded','failed']){
    const result=make([{...fact,state}])('sample');
    assert.deepEqual({...result},{receipt:'sample',item,itemRevision:7,target,revision:4,state,at:fact.at,
      validUntil:fact.validUntil,source:fact.source,complete:true,stale:false});
    assert.ok(Object.isFrozen(result));
  }
  assert.equal(make([fact])('other'),undefined);
  assert.equal(make([fact])(undefined),undefined);
});

test('the latest result wins only when it is unique and moves forward',()=>{
  const later={...fact,state:'succeeded',revision:5,at:iso(now-200),transaction:'tx-2'};
  assert.equal(make([later,fact])('sample').state,'succeeded');
  assert.equal(make([fact,{...fact}])('sample').state,'pending');
  for(const rows of [
    [fact,{...fact,state:'failed',transaction:'tx-2'}],
    [fact,{...fact,transaction:'tx-2'}],
    [fact,{...later,revision:3}],
    [fact,{...later,target:new URL('/item/other',RECORD_GRAPH).href}],
    [fact,{...later,itemRevision:8}],
    [fact,{...later,item:'https://example.test/item/2'}]
  ])assert.equal(make(rows)('sample'),undefined);
  const other={...fact,receipt:'other',transaction:'tx-3'};
  assert.equal(make([fact,{...fact,state:'failed',transaction:'tx-2'},other])('other').state,'pending');
});

test('unverified rows or projections refuse the whole snapshot',()=>{
  for(const patch of [{authenticated:false},{authenticated:'true'},{principal:'urn:example:intruder'},{principal:undefined},
    {state:'closed'},{state:'signed'},{state:'accepted'},{receipt:''},{receipt:' sample'},{target:item},{target:'not an iri'},
    {revision:0},{itemRevision:1.5},{at:'2026-12-10 20:00:00'},{at:iso(now)},{validUntil:fact.at},{transaction:''},
    {source:''},{source:'x'.repeat(129)},{closed:true,state:undefined}])
    assert.equal(make([fact,{...fact,...patch,receipt:patch.receipt??'second'}]),undefined,JSON.stringify(patch));
  const ok=projection([fact]);
  for(const patch of [{origin:'https://elsewhere.test'},{graph:'https://example.test/graph/other'},{snapshot:''},{complete:false},
    {stale:true},{stale:undefined},{checkedAt:iso(now+1)},{checkedAt:'yesterday'},{rows:undefined},
    {rows:Array.from({length:MAX_ROWS+1},(_,i)=>({...fact,receipt:'r'+i}))}])
    assert.equal(makeVerifiedExecution(deployment,{...ok,...patch},{now:()=>now}),undefined,Object.keys(patch)[0]);
  for(const config of [null,{...deployment,readerOrigin:'https://example.test/'},{...deployment,trustedPrincipals:[]},
    {...deployment,trustedPrincipals:'urn:example:executor'},{...deployment,graph:''},{...deployment,maxAgeMs:0}])
    assert.equal(make([fact],()=>now,config),undefined);
  assert.equal(makeVerifiedExecution(deployment,null),undefined);
});

test('freshness ends at the fact deadline and at the snapshot age bound',()=>{
  let clock=now;
  const lookup=make([fact],()=>clock);
  assert.equal(lookup('sample').state,'pending');
  clock=Date.parse(fact.validUntil);
  assert.equal(lookup('sample'),undefined);
  const aged=make([{...fact,validUntil:iso(now+10*60000)}],()=>clock,{...deployment,maxAgeMs:1000});
  clock=now;
  assert.equal(aged('sample').state,'pending');
  clock=now+1000;
  assert.equal(aged('sample'),undefined);
  clock=now-200;
  assert.equal(aged('sample'),undefined);
});

test('the lookup is a copy: later edits to the projection change nothing',()=>{
  const rows=[{...fact}],input=projection(rows);
  const lookup=makeVerifiedExecution(deployment,input,{now:()=>now});
  rows[0].state='failed';
  rows.push({...fact,state:'succeeded',transaction:'tx-9'});
  input.stale=true;
  assert.equal(lookup('sample').state,'pending');
  assert.ok(Object.isFrozen(lookup));
});

test('synthetic receipt navigates to work and owner without replay or writes',async()=>{
  const requests=[],original=globalThis.fetch;
  globalThis.fetch=async(...args)=>{requests.push(args);throw new Error('no transport in tests');};
  try{
    const row={item,title:'Synthetic ask',revision:7,kind:'ask',linkedResource:true,unblocks:target};
    const recorded={item,itemRevision:7,option:{index:1,text:'Blue'},at:iso(now-1000),by:'urn:example:writer',record:'sample'};
    let choices=0;
    const adapter=makeAskChoiceAdapter({endpoint:'https://example.test/choice'},{readerOrigin,openStore:choiceStore,
      fetcher:async()=>{choices++;return Response.json({recorded});}});
    await adapter.record(row,recorded.option);
    const value=plainDecision(row,adapter.state(row).recorded,now);
    const lookup=make([fact]);
    for(const state of ['pending','succeeded','failed']){
      assert.equal(execution(value,make([{...fact,state}]),now).state,state);
    }
    // Execution never follows from a closed work record or a missing provider.
    assert.equal(execution(value,undefined,now),null);
    assert.equal(execution(value,make([]),now),null);
    const reads=[];
    const read=makeRecordReader({now:()=>now,query:async query=>{
      if(query.startsWith('SELECT ?comment'))return {rows:[],count:0};
      const work=query.includes('<'+target+'>');
      reads.push(work?'work':'owner');
      const rows=[{predicate:'schema:name',value:work?'Restart service':'Sample owner'},{predicate:'seeds:status',value:'closed'}];
      if(work)rows.push({predicate:'schema:agent',resource:true,value:owner});
      return {rows,count:rows.length};
    }});
    for(let visit=0;visit<2;visit++){
      assert.equal(execution(value,lookup,now).state,'pending');
      const work=await read(target);
      assert.equal(work.title,'Restart service');
      const next=workOwner(work,target);
      assert.equal(next,owner);
      assert.equal((await read(next)).title,'Sample owner');
    }
    assert.equal(choices,1);
    assert.deepEqual(requests,[]);
    assert.deepEqual(reads.filter(name=>name==='work').length,reads.filter(name=>name==='owner').length);
  }finally{globalThis.fetch=original;}
});
