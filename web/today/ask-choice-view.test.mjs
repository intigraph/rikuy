import test from 'node:test';
import assert from 'node:assert/strict';
import {choiceStatus} from './ask-choice-view.mjs';
const option={index:0,text:'Blue'},record={option,attempts:1};
const recorded={option,at:'2026-12-10T20:00:00Z'};
const states=[{phase:'idle'},{phase:'saving',option},{phase:'unsaved',option,reason:'The quota is used up.'},{phase:'sending',record},
  {phase:'waiting',record,reason:'This phone is offline.'},{phase:'changed',record,reason:''},{phase:'closed',record,reason:'The card is closed.'},{phase:'recorded',recorded}];
const text=s=>{const {headline,detail='',reason=''}=choiceStatus(s);return [headline,detail,reason].join(' ');};
test('no state shows a code word to the reader',()=>{
  for(const s of states)assert.doesNotMatch(text(s),/UNKNOWN|JSON|\dT\d|undefined/,JSON.stringify(s));
});
test('every state has its tone and names the option, or the card',()=>{
  assert.deepEqual(states.map(s=>[s.phase,choiceStatus(s).state,choiceStatus(s).headline]),[
    ['idle','idle','Choose an option to record'],['saving','recording','Saving: Blue'],['unsaved','refused','Not saved: Blue'],
    ['sending','recording','Sending: Blue'],['waiting','waiting','Waiting to send: Blue'],['changed','changed','This card changed'],
    ['closed','refused','Not sent again: Blue'],['recorded','recorded','Recorded: Blue']]);
});
test('a waiting choice says that it is saved, not recorded, and why',()=>{
  const s=choiceStatus({phase:'waiting',record,reason:'<b>Offline.</b>'});
  assert.equal(s.detail,'Saved on this phone, not recorded yet. It will be sent again.');
  assert.equal(s.reason,'<b>Offline.</b>');
});
test('a choice that is not sent again says when an earlier try may have been recorded',()=>{
  const closed=attempts=>text({phase:'closed',record:{option,attempts},reason:'The card is closed.'});
  assert.doesNotMatch(closed(1),/may have been recorded/);
  assert.match(closed(2),/An earlier try may have been recorded/);
});
