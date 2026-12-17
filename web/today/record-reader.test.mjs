import test from 'node:test';
import assert from 'node:assert/strict';
import {makeRecordReader} from './record-reader.mjs';

const entity='https://seeds.local/item/sample';
function read(facts){
  return makeRecordReader({query:async query=>{
    const rows=query.includes('?predicate')?facts:[];
    return {rows,count:rows.length,truncated:false};
  }})(entity);
}

test('mixed predicate forms share one value set and leave evidence intact',async()=>{
  const facts=[
    {predicate:'https://schema.org/name',value:'Choose paint'},
    {predicate:{value:'schema:name'},value:{value:'Choose paint'}},
    {predicate:'rdfs:label',value:'Alternate title'},
    {predicate:'https://seeds.local/ontology/status',value:'open'},
    {predicate:'seeds:status',value:'open'},
    {predicate:'schema:description',value:'schema:name'},
    {predicate:'other:link',value:'https://seeds.local/item/paint',resource:'false'},
    {predicate:'seeds:unblocks',value:'https://example.org/item/paint',resource:true}
  ];
  const record=await read(facts);
  assert.equal(record.title,'Choose paint');
  assert.equal(record.status,'open');
  assert.equal(record.description,'schema:name');
  assert.equal(record.raw.facts[1].predicate,'schema:name');
  assert.deepEqual(record.links,[]);
  await assert.rejects(read([...facts,{predicate:'seeds:status',value:'closed'}]),/Conflicting record field/);
});

test('only exact predicates project, including the label fallback',async()=>{
  const facts=[
    {predicate:'other:name',value:'Other'},
    {predicate:'Schema:name',value:'Case'},
    {predicate:'schema:name:extra',value:'Suffix'},
    {predicate:'schema:status',value:'closed'},
    {predicate:'seeds:Status',value:'open'}
  ];
  const record=await read(facts);
  assert.equal(record.title,'Untitled record');
  assert.equal(record.status,undefined);
  assert.deepEqual(record.raw.facts,facts);
  assert.equal((await read([...facts,{predicate:'rdfs:label',value:'Palette'}])).title,'Palette');
});

import {makeRelationshipReader} from './record-reader.mjs';
const service='urn:record:service:paint',at='2026-01-01T00:00:00Z';
const edge={subject:entity,predicate:'uses',object:service,label:'Paint',source:'catalog',at};
const response={entity,title:'Sample',rows:[edge],count:1,at,stale:false,truncated:false};
const project=changes=>makeRelationshipReader({read:async()=>({...response,...changes})})(entity);

test('board keeps parallel facts, folds compact aliases and confines both reads to items',async()=>{
  const value='https://seeds.local/item/paint';
  const facts=['seeds:uses','https://seeds.local/ontology/uses','seeds:blocks'].map(predicate=>({predicate,value,resource:true}));
  const record=await read([...facts,{...facts[0],value:value+'/other'}]);
  assert.deepEqual(record.links.map(link=>link.relation),['seeds:uses','seeds:blocks']);
  assert.match(record.coverage,/Incoming.*UNKNOWN/);
  let calls=0;
  await assert.rejects(makeRecordReader({query:()=>calls++})(service),/Invalid/);
  assert.equal(calls,0);
});

test('incident facts keep orientation through cycles without expanding neighbours',async()=>{
  const reverse={...edge,subject:service,object:entity};
  const calls=[];
  const reader=makeRelationshipReader({read:async request=>{
    calls.push(request);
    return {...response,entity:request.entity,rows:[edge,reverse,edge],count:3,stale:true};
  }});
  for(const id of [entity,service]){
    const record=await reader(id);
    assert.equal(record.asOf.stale,true);
    assert.deepEqual(record.links.map(l=>l.direction),id===entity?['Outgoing','Incoming']:['Incoming','Outgoing']);
    assert.equal(record.links[0].subject,entity);
  }
  await assert.rejects(reader('https://example.org/other'),/Invalid/);
  assert.deepEqual(calls,[entity,service].map(entity=>({entity,limit:101})));
});

test('empty, truncated, malformed and refused projections never imply absence',async()=>{
  assert.match((await project({rows:[],count:0})).coverage,/UNKNOWN/);
  assert.match((await project({truncated:true})).coverage,/Partial/);
  const rows=Array.from({length:101},(_,i)=>({...edge,predicate:'p'+i}));
  const record=await project({rows,count:101});
  assert.equal(record.links.length,100);
  assert.match(record.coverage,/truncated/);
  for(const changes of [{entity:service},{count:0},{at:null},{rows:[...rows,edge],count:102},
    ...[{subject:service},{object:'https://example.org'},{source:null},{at:'yesterday'},{subject:'urn:record:host:blue'}].map(change=>({rows:[{...edge,...change}]}))])
    await assert.rejects(project(changes));
  await assert.rejects(makeRelationshipReader({read:async()=>{throw Error('refused');}})(entity),/refused/);
});
