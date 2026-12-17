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
