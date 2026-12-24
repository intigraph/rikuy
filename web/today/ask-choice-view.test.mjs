import test from 'node:test';
import assert from 'node:assert/strict';
import {choiceStatus} from './ask-choice-view.mjs';
import {makeAskChoiceAdapter} from './ask-choice-adapter.mjs';
const option={index:0,text:'Blue'},row={item:'https://example.test/item/sample',revision:3};
const text=s=>{const {headline,detail='',reason=''}=choiceStatus(s);return [headline,detail,reason].join(' ');};
const answered=async(body,status=409)=>{
  const adapter=makeAskChoiceAdapter({endpoint:'https://example.test/choice'},{readerOrigin:'https://example.test',fetcher:async()=>Response.json(body,{status})});
  await adapter.record(row,option);
  return adapter.state(row);
};
test('no state shows a code word to the reader',()=>{
  const states=[{phase:'idle'},{phase:'recording',option},{phase:'waiting',option},{phase:'recorded',recorded:{option,at:'2026-12-10T20:00:00Z'}},
    ...['stale','closed','not-ask','unknown-option','unavailable','unknown'].map(code=>({phase:'refused',code,option,reason:code})),
    ...['Choice recording timed out','Failed to fetch','Unexpected token < in JSON'].map(reason=>({phase:'refused',code:'unknown',option,reason}))];
  for(const s of states)assert.doesNotMatch(text(s),/UNKNOWN|not-ask|unknown-option|JSON|\dT\d|undefined/,JSON.stringify(s));
});
test('the waiting state names the option and lets the adapter say why',()=>{
  assert.deepEqual(choiceStatus({phase:'waiting',option}),{state:'waiting',headline:'Waiting to send: Blue',detail:'Not recorded yet. It is sent when the connection is back.'});
  assert.equal(choiceStatus({phase:'waiting',option,reason:'Kept on this phone.'}).detail,'Kept on this phone.');
});
test('a refusal keeps the source reason after the plain one',()=>{
  const s=choiceStatus({phase:'refused',code:'closed',option,reason:'<b>Answered</b> at noon.'});
  assert.equal(s.detail,'This question is no longer open for an answer.');
  assert.equal(s.reason,'<b>Answered</b> at noon.');
});
test('a bare error code is explained and never unlocks the card',async()=>{
  for(const [error,state] of [['stale','changed'],['conflict','changed'],['not-open-ask','refused'],['unknown-option','refused'],['rate-limit','refused'],
    ['record-indeterminate','unconfirmed'],['toString','unconfirmed']]){
    const s=await answered({error});
    assert.equal(s.phase,'refused');assert.equal(s.code,'unknown','the adapter state is unchanged for '+error);
    assert.equal(choiceStatus(s).state,state,error);
    assert.equal(choiceStatus(s).reload,state==='unconfirmed'?undefined:true,error);
  }
  assert.equal(choiceStatus(await answered({error:'stale'},200)).state,'unconfirmed','a success status with an error is not a refusal');
});
