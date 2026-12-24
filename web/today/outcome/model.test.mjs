import test from 'node:test';
import assert from 'node:assert/strict';
import {ask,boundary,who,evidence} from '../../../tests/deck-fixture.mjs';
import {readAnswer} from '../../deck/evidence.mjs';
import {makeAskChoiceAdapter} from '../ask-choice-adapter.mjs';
import {choiceStore} from '../../../tests/choice-store-fixture.mjs';
import {RECORD_GRAPH} from '../record-reader.mjs';
import {plainDecision,signedDecision,execution,latest,workOwner} from './model.mjs';

const row={item:ask.seed,title:ask.title,revision:ask.itemRevision,kind:'ask',linkedResource:true,unblocks:new URL('/item/work',RECORD_GRAPH).href};
const now=1900000100000,at=new Date(now-1000).toISOString();
const option={index:1,text:'Blue'};
const recorded={item:row.item,itemRevision:row.revision,option,at,by:'urn:example:writer',record:'sample'};
async function receipt(){
  const adapter=makeAskChoiceAdapter({endpoint:'https://example.test/choice'},{
    readerOrigin:'https://example.test',openStore:choiceStore,fetcher:async()=>Response.json({recorded})});
  await adapter.record(row,option);
  return adapter.state(row).recorded;
}

test('only bound adapter receipts and admitted Deck answers can be reopened',async()=>{
  const proof=await receipt();
  assert.equal(plainDecision(row,recorded,now),null);
  assert.equal(plainDecision({...row,revision:9},proof,now),null);
  const plain=plainDecision(row,proof,now);
  assert.equal(plainDecision({...row,linkedResource:false},proof,now).target,undefined);
  assert.equal(plainDecision(row,proof,now-2000),null);
  assert.equal(latest([plain,plainDecision({...row,unblocks:new URL('/item/other',RECORD_GRAPH).href},proof,now)]),null);
  const {row:entry,response}=await evidence();
  const answer=await readAnswer(entry,response,ask,boundary,who);
  const signed=signedDecision(row,[answer],ask,boundary,now);
  assert.equal(signed.choice,'Yes');
  assert.equal(signed.target,undefined);
  assert.equal(signedDecision(row,[{...answer}],ask,boundary,now),null);
  assert.equal(signedDecision({...row,item:'other'},[answer],ask,boundary,now),null);
  assert.equal(latest([plain,signed,{...signed,at}]),plain);
  assert.equal(execution(signed,()=>({state:'succeeded'}),now),null);
});

test('execution requires explicit fresh, complete and receipt-bound writer evidence',async()=>{
  const value=plainDecision(row,await receipt(),now);
  const fact={receipt:'sample',item:row.item,itemRevision:row.revision,target:row.unblocks,revision:4,
    complete:true,stale:false,state:'pending',at,validUntil:new Date(now+1000).toISOString(),source:'Synthetic writer'};
  for(const state of ['pending','succeeded','failed'])assert.equal(execution(value,()=>({...fact,state}),now).state,state);
  for(const patch of [{receipt:'other'},{target:row.item},{itemRevision:8},{complete:false},{stale:true},{validUntil:at},{state:'closed'},{state:'accepted'}])
    assert.equal(execution(value,()=>({...fact,...patch}),now),null);
  assert.equal(execution(value,undefined,now),null);
  assert.equal(execution(value,()=>{throw Error();},now),null);
});

test('owner must be a unique resource on the exact current work record',()=>{
  const owner=new URL('/item/example',RECORD_GRAPH).href;
  const edge={relation:'schema:agent',subject:row.unblocks,object:owner,iri:owner,source:RECORD_GRAPH,at};
  const read=links=>workOwner({iri:row.unblocks,asOf:{stale:false,at},raw:{scope:RECORD_GRAPH},links},row.unblocks);
  assert.equal(read([edge]),owner);
  for(const links of [[],[edge,edge],[{...edge,subject:owner}],[{...edge,relation:'author'}],[{...edge,source:'other'}]])assert.equal(read(links),null);
});
