import test from 'node:test';
import assert from 'node:assert/strict';
import {choiceStatus,choiceSteps,mountPlainChoice,provenExecution} from './ask-choice-view.mjs';
import {makeAskChoiceAdapter} from './ask-choice-adapter.mjs';
import {RECORD_GRAPH} from './record-reader.mjs';
import {choiceStore} from '../../tests/choice-store-fixture.mjs';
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

const steps=(s,fact)=>Object.fromEntries(choiceSteps(s,fact));
test('local save, sending, receipt and work are separate steps in every state',()=>{
  const unknown='Not known. A recorded choice is not proof of the work.';
  assert.deepEqual(states.map(s=>[s.phase,Object.values(steps(s))]),[
    ['idle',[]],['saving',['Saving now','Not yet','Not yet','Not known yet']],['unsaved',['Not saved','Nothing was sent']],
    ['sending',['Saved','Trying again now, after 1 try','No receipt yet','Not known yet']],
    ['waiting',['Saved','1 try so far','No receipt yet','Not known yet']],
    ['changed',['Saved','Stopped after 1 try','No receipt for this choice','Not known yet']],
    ['closed',['Saved','Stopped after 1 try','No receipt for this choice','Not known yet']],
    ['recorded',['Nothing left to send','Yes, with a receipt from the service',unknown]]]);
  for(const s of states)assert.doesNotMatch(Object.values(steps(s)).join(' '),/UNKNOWN|undefined|\dT\d/);
});
test('tries are counted, and a first send is not called a retry',()=>{
  const sending=(phase,attempts)=>steps({phase,record:{option,attempts}}).Sending;
  assert.deepEqual([sending('sending',0),sending('sending',2),sending('waiting',0),sending('waiting',3)],
    ['In progress','Trying again now, after 2 tries','Not sent yet','3 tries so far']);
});
test('Later asks for no work, so it has no such step',()=>{
  const later={index:3,text:'Later'};
  for(const s of [{phase:'waiting',record:{option:later,attempts:1}},{phase:'recorded',recorded:{option:later,at:recorded.at}}])
    assert.equal('Carried out' in steps(s),false);
});

// A receipt from the real adapter, and synthetic results for its linked work.
const row={item:'https://example.test/item/ask',title:'Choose (Blue / Green)',revision:3,kind:'ask',linkedResource:true,unblocks:new URL('/item/work',RECORD_GRAPH).href};
const chosenAt='2026-12-10T20:00:00Z',doneAt='2026-12-10T20:05:00Z',now=Date.parse('2026-12-10T20:06:00Z');
const result={receipt:'sample-receipt',item:row.item,itemRevision:3,target:row.unblocks,revision:4,complete:true,stale:false,
  state:'succeeded',at:doneAt,validUntil:'2026-12-10T20:07:00Z',source:'Synthetic executor'};
const makeAdapter=(answer=true)=>makeAskChoiceAdapter({endpoint:'https://example.test/choice'},{readerOrigin:'https://example.test',openStore:choiceStore,
  fetcher:async(_,{body})=>{
    if(!answer)throw Error('offline');
    const {item,itemRevision,option}=JSON.parse(body);
    return Response.json({recorded:{item,itemRevision,option,at:chosenAt,by:'urn:example:writer',record:'sample-receipt'}});
  }});
test('only a current result bound to this receipt says that the work was done',async()=>{
  const adapter=makeAdapter();await adapter.record(row,option);
  const s=adapter.state(row),says=(patch,on=row)=>steps(s,provenExecution(on,s,()=>({...result,...patch}),now))['Carried out'];
  assert.match(says({}),/^Yes\. .+\. Proof: Synthetic executor$/);
  assert.match(says({state:'failed'}),/^No, it failed\. /);
  assert.match(says({state:'pending'}),/^Not finished\. /);
  for(const patch of [{receipt:'other'},{item:'https://example.test/item/other'},{itemRevision:4},{target:row.item},{complete:false},{stale:true},{state:'closed'},{state:'recorded'},{validUntil:doneAt},{source:''}])
    assert.match(says(patch),/^Not known\. /,JSON.stringify(patch));
  assert.match(says({},{...row,revision:4}),/^Not known\. /,'a changed card');
  assert.match(says({},{...row,unblocks:undefined}),/^Not known\. /,'no linked work');
  assert.equal(provenExecution(row,s,undefined,now),null);
  assert.equal(provenExecution(row,s,()=>{throw Error('unreadable');},now),null);
  assert.equal(provenExecution(row,{phase:'recorded',recorded:{...s.recorded}},()=>result,now),null,'a copy is not a receipt');
  assert.equal(provenExecution(row,{phase:'waiting',record:{option,attempts:2}},()=>result,now),null);
});

// Just enough DOM to mount one card.
class Node{
  constructor(doc,tag){Object.assign(this,{ownerDocument:doc,tag,children:[],attrs:{},dataset:{},text:'',className:'',isConnected:true});}
  set textContent(value){this.text=value;this.children=[];}
  get textContent(){return this.text+this.children.map(n=>n.textContent??n).join('');}
  get childElementCount(){return this.children.length;}
  get firstChild(){return this.children[0];}
  setAttribute(key,value){this.attrs[key]=value;}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.text='';this.children=nodes;}
  addEventListener(){}
  all(){return this.children.flatMap(n=>n instanceof Node?[n,...n.all()]:[]);}
  querySelectorAll(selector){return this.all().filter(n=>n.className.split(' ').includes(selector.slice(1)));}
  querySelector(selector){return this.querySelectorAll(selector)[0]??null;}
}
function mount(t,adapter,options={}){
  const before=globalThis.MutationObserver;globalThis.MutationObserver=class{observe(){}disconnect(){}};
  t.after(()=>{globalThis.MutationObserver=before;});
  const doc={createElement:tag=>new Node(doc,tag)};doc.body=doc.createElement('body');
  const section=doc.createElement('section'),note=doc.createElement('p'),card=doc.createElement('article');note.className='decision-status';section.append(note);
  t.after(mountPlainChoice(section,card,row,{choices:[]},adapter,options));
  const list=section.all().find(n=>n.attrs.role==='list');
  return {note,list,lines:()=>list.hidden?[]:list.children.map(n=>n.textContent)};
}
test('the card drops a result when it expires, outside the announced status',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now});
  const adapter=makeAdapter(),card=mount(t,adapter,{verifiedExecution:()=>result});
  assert.deepEqual(card.lines(),[],'nothing before a choice');
  await adapter.record(row,option);
  assert.match(card.lines()[2],/^Carried out Yes\. /);
  assert.doesNotMatch(card.note.textContent,/Carried out/);
  assert.ok(card.list.children.every(n=>n.attrs.role==='listitem'));
  t.mock.timers.tick(60001);
  assert.equal(card.lines()[2],'Carried out Not known. A recorded choice is not proof of the work.');
});
test('the card drops a result that its reader withdraws before it expires',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now});
  let found={...result,validUntil:'2026-12-10T23:00:00Z'};
  const adapter=makeAdapter(),card=mount(t,adapter,{verifiedExecution:()=>found});
  await adapter.record(row,option);
  assert.match(card.lines()[2],/^Carried out Yes\. /);
  found=undefined;t.mock.timers.tick(60001);
  assert.match(card.lines()[2],/^Carried out Not known\. /);
});
test('without a lookup a recorded or read-back choice never claims the work',async t=>{
  const adapter=makeAdapter(),card=mount(t,adapter);
  await adapter.record(row,option);
  assert.match(card.lines()[2],/^Carried out Not known\. /);
  const read=decision=>mount(t,makeAdapter(),{decision,verifiedExecution:()=>result}).lines();
  assert.deepEqual(read('Decided: Blue · '+chosenAt),['Carried out Not known. A recorded choice is not proof of the work.']);
  assert.deepEqual(read('Decided: Later · '+chosenAt),[]);
});
