import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {batchChoicesReader,batchRequestReader} from './model.mjs';
const def=JSON.parse(readFileSync(new URL('./items.json',import.meta.url)));
const fixture=def.graph.replace('/project/','/item/')+'-fixture';
const row={item:fixture,revision:2,options:'A | B',rec:'A'};
const body=rows=>({query:def.name,sparql:def.template,rows,count:rows.length,truncated:false});
test('many cards share one batch; missing and changed items stay UNKNOWN',async()=>{
 let calls=0;
 const read=batchChoicesReader({endpoint:'https://reader.example',definition:def,request:async()=>{calls++;return body([row]);}});
 const results=await Promise.all(Array.from({length:63},()=>read(row.item,2)));
 assert.equal(calls,1);assert.deepEqual(results[0],{options:'A | B',rec:'A'});
 await assert.rejects(read(row.item,3));await assert.rejects(read(fixture+'2',1));assert.equal(calls,1);
 read.refresh();await read(row.item,2);assert.equal(calls,2);
});
test('unregistered query never falls back to point reads',async()=>{
 const names=[];const read=batchChoicesReader({endpoint:'https://reader.example',definition:def,request:async(_,o)=>{names.push(o.body.name);throw Error('unregistered');}});
 for(let i=0;i<3;i++)await assert.rejects(read(row.item,2));
 assert.deepEqual(names,[def.name]);
});
test('identity, duplicate, excerpt and row bounds are enforced',async()=>{
 for(const value of [body([row,row]),body([{...row,options:'x'.repeat(281)}]),body(Array.from({length:def.rowCap},()=>row)),{...body([row]),sparql:'wrong'},{...body([row]),truncated:true}]){
 const read=batchChoicesReader({endpoint:'https://reader.example',definition:def,request:async()=>value});await assert.rejects(read(row.item,2));
 }
});
test('deck request batch shares one bounded read',async()=>{
 let calls=0;const read=batchRequestReader({endpoint:'https://reader.example',definition:def,request:async()=>{calls++;return body([]);}});
 await Promise.all(Array.from({length:20},()=>read()));assert.equal(calls,1);
});
test('batch membership derives the current Ask set without list parameters',()=>{
 assert.deepEqual(def.params,[]);assert.ok(def.rowCap>=401);assert.match(def.template,/issueType/);assert.match(def.template,/stiwi-later/);assert.match(def.template,/ASK Stiwi/);assert.doesNotMatch(def.template,/\{seed\}/);
});

test('decision lookup filters writers before joining parent items and reading comment bodies',()=>{
 const lookup=def.template.slice(def.template.indexOf('OPTIONAL { SELECT ?item'));
 const writers='{ ?comment schema:author ?writer . FILTER(STRENDS(STR(?writer), "/brief-choice-writer")) }';
 assert.ok(lookup.includes(writers+' ?comment schema:parentItem ?item .'));
 assert.ok(lookup.indexOf('schema:text ?body')>lookup.indexOf(writers));
 assert.match(lookup,/STRAFTER\(MAX\(\?candidate\)/);
 assert.ok(lookup.includes('FILTER(!BOUND(?body) || STRSTARTS(STR(?body), "DECISION"))'));
});
