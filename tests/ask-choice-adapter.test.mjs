import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import {makeAskChoiceAdapter,hasCuratedRequest,isChoiceReceipt} from '../web/today/ask-choice-adapter.mjs';
import {choiceEvidence} from '../web/today/asks/model.mjs';
import {readFileSync} from 'node:fs';
import {choiceStore} from './choice-store-fixture.mjs';
const row={item:'https://example.test/item/sample',revision:3,title:'Pick a color'},option={index:0,text:'Blue'};
const receipt={item:row.item,itemRevision:3,option,at:'2026-12-10T20:00:00Z',by:'https://example.test/actor/demo',record:'sample-record'};
const config={endpoint:'https://example.test/choice'};
const setup=({store,...options}={})=>makeAskChoiceAdapter(config,{readerOrigin:'https://example.test',openStore:async()=>store??choiceStore(),...options});
const refused=(status,error='refused',headers)=>Response.json({error},{status,headers});
const recorded=(changes={})=>Response.json({recorded:{...receipt,option:{...option},...changes}});
const settled=()=>new Promise(resolve=>setImmediate(resolve));
const flush=async()=>{for(let turn=0;turn<20;turn++)await settled();};

// A page is a window with events. A reload is a second page on one store.
function openPage(store,fetcher,options={}){
  const page=new EventTarget();page.document=new EventTarget();page.document.hidden=false;
  const adapter=setup({store,fetcher,...options});
  return {adapter,page,start:()=>adapter.start(page),online:()=>page.dispatchEvent(new Event('online')),
    visible:()=>page.document.dispatchEvent(new Event('visibilitychange'))};
}
// The service commits a choice once and returns the same receipt for a repeat.
function service(reply=()=>undefined){
  const posts=[],comments=[];
  return {posts,comments,fetcher:async(_,init)=>{
    posts.push(init.body);
    const early=reply(posts.length,'before');if(early)return early;
    const body=JSON.parse(init.body),key=JSON.stringify([body.item,body.itemRevision,body.option]);
    if(!comments.includes(key))comments.push(key);
    const lost=reply(posts.length,'after');if(lost)return lost;
    return Response.json({recorded:{...receipt,item:body.item,itemRevision:body.itemRevision,option:body.option}});
  }};
}
const offline=()=>{throw new TypeError('no network');};

test('same-origin endpoint boundary',()=>{
  for(const endpoint of ['https://other.test/choice','https://user@example.test/choice','file:///choice','https://example.test/choice#fragment'])assert.throws(()=>makeAskChoiceAdapter({endpoint},{readerOrigin:'https://example.test'}));
});
test('saves first, then sends once for a double tap and binds the receipt',async()=>{
  let calls=0,release;
  const store=await choiceStore(),phases=[],receipts=[];
  const adapter=setup({store,now:()=>receipt.at,onRecorded:(...args)=>receipts.push(args),fetcher:async(url,init)=>{
    calls++;assert.equal(url,config.endpoint);assert.equal(init.credentials,'same-origin');assert.equal(init.redirect,'error');
    const [kept]=store.records.values(),{choiceId,...body}=JSON.parse(init.body);
    assert.equal(kept.wire,init.body,'the exact bytes are stored before they are sent');
    assert.equal(choiceId,kept.id);assert.match(choiceId,/^[0-9a-f]{32}$/);
    assert.deepEqual(body,{item:row.item,itemRevision:3,option,clientTime:receipt.at});
    await new Promise(r=>release=r);return recorded();
  }});
  adapter.subscribe(row,s=>phases.push(s.phase));
  const first=adapter.record(row,option);await adapter.record({...row},option);await flush();
  assert.equal(calls,1);assert.deepEqual(phases,['idle','saving','sending']);
  const refreshed={...row,revision:4};
  assert.equal(adapter.state(refreshed).phase,'sending');
  release();await first;
  assert.equal(adapter.state(refreshed).recorded.at,receipt.at);
  assert.equal(isChoiceReceipt(receipts[0][1]),true);assert.equal(receipts[0][0],row);
  await adapter.record(refreshed,option);await adapter.record(row,option);
  assert.equal(calls,1);assert.equal(store.records.size,0);
});
test('a choice that cannot be saved is never sent',async()=>{
  let calls=0,broken=true;
  const store=await choiceStore(),adapter=setup({fetcher:async()=>{calls++;return recorded();},openStore:async()=>{if(broken)throw Error('Storage is full.');return store;}});
  await adapter.record(row,option);
  assert.equal(adapter.state(row).phase,'unsaved');assert.equal(adapter.state(row).reason,'Storage is full.');assert.equal(calls,0);
  broken=false;await adapter.record(row,option);
  assert.equal(adapter.state(row).phase,'recorded');assert.equal(calls,1);
});
for(const [name,reply,why] of [
  ['403',()=>refused(403),/not allowed to record it now \(403\)/],
  ['429',()=>refused(429),/busy \(429\)/],
  ['503',()=>refused(503,'record-indeterminate'),/could not confirm it \(503\)/],
  ['no network',offline,/could not be reached/],
  ['no answer',()=>new Promise(()=>{}),/did not answer in time/],
  ['a receipt for another revision',()=>recorded({itemRevision:4}),/receipt .* could not be verified/],
  ['a receipt for another option',()=>recorded({option:{index:1,text:'Green'}}),/receipt .* could not be verified/],
  ['a receipt without an author',()=>recorded({by:null}),/receipt .* could not be verified/],
  ['a cut reply',()=>new Response('{"recorded":'),/receipt .* could not be verified/],
])test(`${name} keeps the choice, and Retry sends the same bytes until it is recorded`,async()=>{
  const bytes=[],store=await choiceStore();let answer=reply;
  const adapter=setup({store,timeoutMs:20,fetcher:async(_,init)=>{bytes.push(init.body);return answer();}});
  await adapter.record(row,option);
  assert.equal(adapter.state(row).phase,'waiting');assert.match(adapter.state(row).reason,why);
  await adapter.record(row,option);await adapter.record({...row,revision:4},option);
  assert.equal(bytes.length,1,'another tap on an option sends nothing');
  assert.equal([...store.records.values()][0].state,'waiting');
  answer=()=>recorded();await adapter.retry(row);
  assert.equal(adapter.state(row).phase,'recorded');
  assert.equal(bytes.length,2);assert.equal(bytes[0],bytes[1]);assert.equal(store.records.size,0);
});
test('offline tap, closed page, then online: one comment with the original time',async()=>{
  const store=await choiceStore(),server=service(),first=openPage(store,offline,{now:()=>receipt.at});
  await first.adapter.record(row,option);
  assert.equal(first.adapter.state(row).phase,'waiting');
  // The page is gone. The next one starts offline too, then gets a connection.
  const received=[];let connected=false;
  const next=openPage(store,(...args)=>connected?server.fetcher(...args):offline(),{now:()=>'2027-01-01T00:00:00Z',onRecorded:(...args)=>received.push(args)});
  await next.start();
  assert.equal(next.adapter.state(row).phase,'waiting');
  mock.timers.enable({apis:['Date'],now:Date.now()+2000});
  try{connected=true;next.online();await flush();}finally{mock.timers.reset();}
  assert.equal(next.adapter.state(row).phase,'recorded');
  assert.equal(server.comments.length,1);assert.equal(JSON.parse(server.posts[0]).clientTime,receipt.at);
  assert.deepEqual(received[0][0],{item:row.item,revision:3,title:row.title},'the outcome has its title without a card');
  assert.equal(store.records.size,0);
});
test('a lost reply after the commit gives one comment, also across a reload',async()=>{
  const store=await choiceStore(),server=service((n,when)=>n===1&&when==='after'?offline():undefined);
  await openPage(store,server.fetcher).adapter.record(row,option);
  const next=openPage(store,server.fetcher);await next.start();
  assert.equal(next.adapter.state(row).phase,'recorded');
  assert.equal(server.posts.length,2);assert.equal(server.posts[0],server.posts[1]);assert.equal(server.comments.length,1);
});
test('sends again by itself with growing pauses, when visible, and not before Retry-After',async()=>{
  mock.timers.enable({apis:['setTimeout','Date'],now:1000000});
  try{
    let calls=0,answer=()=>refused(403);
    const tab=openPage(await choiceStore(),async()=>{calls++;return answer();});
    await tab.start();await tab.adapter.record(row,option);assert.equal(calls,1);
    for(const seconds of [5,15,30,60,120,300,300]){
      const before=calls;
      mock.timers.tick(seconds*1000-1);await flush();assert.equal(calls,before,`quiet for ${seconds} s`);
      mock.timers.tick(1);await flush();assert.equal(calls,before+1,`sends after ${seconds} s`);
    }
    let before=calls;tab.visible();await flush();
    assert.equal(calls,before,'not twice at the same moment');
    mock.timers.tick(2000);answer=()=>refused(429,'rate-limit',{'Retry-After':'60'});tab.visible();await flush();
    assert.equal(calls,++before);
    mock.timers.tick(30000);tab.visible();await flush();assert.equal(calls,before,'the service asked for a pause');
    answer=()=>recorded();await tab.adapter.retry(row);
    assert.equal(calls,before+1);assert.equal(tab.adapter.state(row).phase,'recorded');
    mock.timers.tick(3600000);await flush();assert.equal(calls,before+1);
  }finally{mock.timers.reset();}
});
test('a changed card (409) never gets the old choice; a new answer replaces it',async()=>{
  const store=await choiceStore(),bodies=[];let reloads=0;
  const fetcher=async(_,init)=>{const body=JSON.parse(init.body);bodies.push(body);return body.itemRevision===3?refused(409,'stale'):recorded({itemRevision:4});};
  const tab=openPage(store,fetcher,{reload:()=>reloads++});
  await tab.adapter.record(row,option,['Blue','Green']);
  assert.equal(tab.adapter.state(row).phase,'changed');assert.equal(reloads,1);
  const next=openPage(store,fetcher);await next.start();await next.adapter.retry(row);
  const {phase,record}=next.adapter.state(row);
  assert.equal(phase,'changed');assert.deepEqual([record.title,record.options,record.option],['Pick a color',['Blue','Green'],option]);
  assert.equal(bodies.length,1);
  await next.adapter.record({...row,revision:4},option);
  assert.equal(next.adapter.state(row).phase,'recorded');
  assert.notEqual(bodies[0].choiceId,bodies[1].choiceId);assert.equal(store.records.size,0);
});
test('a closed card (422) keeps the text until it is removed',async()=>{
  const store=await choiceStore();let calls=0;
  const fetcher=async()=>{calls++;return refused(422,'not-open-ask');};
  await openPage(store,fetcher).adapter.record(row,option);
  const next=openPage(store,fetcher);await next.start();
  const [{state,shown}]=next.adapter.saved();
  assert.equal(state.phase,'closed');assert.equal(state.reason,'The card is closed.');assert.equal(state.record.option.text,'Blue');assert.equal(shown,false);
  assert.equal(calls,1);
  await next.adapter.discard(row);
  assert.equal(next.adapter.state(row).phase,'idle');assert.equal(store.records.size,0);
});
test('a waiting choice cannot be removed',async()=>{
  const store=await choiceStore(),adapter=setup({store,fetcher:offline});
  await adapter.record(row,option);await adapter.discard(row);
  assert.equal(adapter.state(row).phase,'waiting');assert.equal(store.records.size,1);
});
const definition=JSON.parse(readFileSync(new URL('../web/today/asks/items.json',import.meta.url)));
const actor=definition.template.match(/STRSTARTS\(\?askTitle, "ASK (\w+)"\)/)[1];
const evidence=(text,revision=4)=>choiceEvidence({item:row.item,revision,decided:1,options:'',rec:'',decision:`DECISION (${actor}, via example.test Today, ${receipt.at}): option 0: ${text}`}).writerChoice;
test('a decision read back from the card ends a choice whose reply was lost',async()=>{
  const store=await choiceStore();let calls=0;
  // A service that forgets an old repeat answers 409 to the second send.
  const adapter=setup({store,fetcher:async()=>++calls===1?offline():refused(409,'stale')});
  await adapter.record(row,option);await adapter.retry(row);
  assert.equal(adapter.state(row).phase,'changed');
  await adapter.settle(row,{...evidence('Blue')});assert.equal(adapter.state(row).phase,'changed','a copy is not evidence');
  await adapter.settle(row,evidence('Blue',3));assert.equal(adapter.state(row).phase,'changed','the choice advances the revision');
  await adapter.settle(row,evidence('Blue'));
  assert.equal(adapter.state(row).phase,'idle');assert.equal(store.records.size,0);
});
test('a choice that loads after its decided card is not sent again',async()=>{
  const store=await choiceStore();
  await setup({store,fetcher:offline}).record(row,option);
  let calls=0;const next=openPage(store,async()=>{calls++;return refused(409,'stale');});
  await next.adapter.settle(row,evidence('Blue'));await next.start();
  assert.equal(next.adapter.state(row).phase,'idle');assert.equal(calls,0);assert.equal(store.records.size,0);
});
test('another recorded decision stops the saved choice and says so',async()=>{
  const store=await choiceStore();let calls=0;
  const adapter=setup({store,fetcher:async()=>{calls++;return offline();}});
  await adapter.record(row,option);await adapter.settle(row,evidence('Green'));
  assert.equal(adapter.state(row).phase,'closed');assert.match(adapter.state(row).reason,/Another choice is recorded: “Green”/);
  await adapter.retry(row);assert.equal(calls,1);assert.equal([...store.records.values()][0].state,'closed');
});
test('two tabs send the first saved choice, and one of them records it',async()=>{
  const store=await choiceStore(),server=service();let reloads=0;
  const a=openPage(store,offline),b=openPage(store,offline,{reload:()=>reloads++});
  await a.adapter.record(row,option);await b.adapter.record(row,{index:1,text:'Green'});
  assert.equal(b.adapter.state(row).record.option.text,'Blue');assert.equal(store.records.size,1);
  const c=openPage(store,server.fetcher);await c.start();
  await b.adapter.retry(row);
  assert.equal(server.comments.length,1);assert.equal(b.adapter.state(row).phase,'idle');assert.equal(reloads,1);
});
test('one card without an answer does not hold back another',async()=>{
  const other={...row,item:row.item+'-2'},server=service();
  const adapter=setup({timeoutMs:20,fetcher:(url,init)=>JSON.parse(init.body).item===row.item?new Promise(()=>{}):server.fetcher(url,init)});
  await Promise.all([adapter.record(row,option),adapter.record(other,option)]);
  assert.equal(adapter.state(row).phase,'waiting');assert.equal(adapter.state(other).phase,'recorded');
});
test('curated presence prevents plain path; unreadable coverage is UNKNOWN',()=>{
  assert.equal(hasCuratedRequest({rows:[]},row),false);
  assert.equal(hasCuratedRequest({rows:[{requestId:'urn:aegis:deck:ask:sample',manifest:JSON.stringify({seed:row.item})}]},row),true);
  for(const batch of [null,{rows:[{}]},{rows:[{requestId:'urn:aegis:deck:ask:sample',manifest:'{}'}]},{rows:[{requestId:'urn:aegis:deck:ask:sample',manifest:'invalid'}]}])assert.throws(()=>hasCuratedRequest(batch,row));
});

test('request coverage isolates malformed rows by Ask identity',()=>{
  const ask={requestId:'urn:aegis:deck:ask:sample',manifest:JSON.stringify({seed:row.item})};
  const probe={requestId:'urn:aegis:deck:probe:sample',manifest:'not JSON'};
  const scratch={requestId:'urn:aegis:deck:scratch:sample',manifest:JSON.stringify({seed:row.item+'/other'})};
  const batch={rows:[ask,probe,scratch]};
  assert.equal(hasCuratedRequest(batch,row),true);
  assert.equal(hasCuratedRequest(batch,{item:row.item+'/other'}),true);
  assert.equal(hasCuratedRequest(batch,{item:'https://example.test/item/other'}),false);
  const malformed={rows:[{...ask,manifest:'not JSON'},probe,scratch]};
  assert.throws(()=>hasCuratedRequest(malformed,row),/UNKNOWN/);
  assert.equal(hasCuratedRequest(malformed,{item:'https://example.test/item/other'}),false);
});
