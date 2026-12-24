// A choice is committed, its reply is lost, and the page is reloaded before the
// writer's record reaches the read side. Synthetic data; no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeAskChoiceAdapter} from '../web/today/ask-choice-adapter.mjs';
import {choiceStore} from './choice-store-fixture.mjs';
import {choiceReads} from '../web/today/ask-choice-reads.mjs';
import {batchChoicesReader} from '../web/today/asks/model.mjs';
import {latest,plainDecision} from '../web/today/outcome/model.mjs';

const definition=JSON.parse(readFileSync(new URL('../web/today/asks/items.json',import.meta.url)));
const origin='https://reader.example';
const sample=definition.graph.replace('/project/','/item/')+'-sample',other=sample+'2';
const actor=definition.template.match(/STRSTARTS\(\?askTitle, "ASK (\w+)"\)/)[1];
const at='2026-12-10T20:00:00Z',checked=Date.parse(at)+1000;
const option={index:1,text:'Green'};
const recorded=`Decided: Green · ${at}`;
const comment=({index,text})=>`DECISION (${actor}, via example.test Today, ${at}): option ${index+1}: ${text}`;

// Both ways to lose a reply after the commit.
const drops={
  'before the headers':()=>{throw new TypeError('connection lost');},
  'inside the body':()=>new Response(new ReadableStream({
    start(c){c.enqueue(new TextEncoder().encode('{"recorded":'));},
    pull(c){c.error(new TypeError('connection lost'));}
  }))
};

// The writer commits at once. The read side shows only what settle() projects.
function deployment(drop){
  const posts=[],commits=[],phone=new Map();
  const rows=new Map([sample,other].map(item=>[item,{item,revision:3,options:'Blue | Green',rec:''}]));
  const settle=(item,choice)=>rows.set(item,{...rows.get(item),revision:4,decided:1,decision:comment(choice)});
  return {
    posts,commits,phone,
    row:item=>({item,title:'Sample choice',revision:rows.get(item).revision}),
    settleCommitted:()=>{for(const {item,option:choice} of commits)settle(item,choice);},
    settleUnrelated:()=>settle(other,option),
    fetcher:async(url,init)=>{
      assert.equal(init.method,'POST');
      const body=JSON.parse(init.body);
      posts.push(body);commits.push(body);
      return drop();
    },
    request:async(url,{body})=>{
      assert.equal(body.name,definition.name);
      const found=[...rows.values()];
      return {query:definition.name,sparql:definition.template,rows:found,count:found.length,truncated:false};
    }
  };
}

// One page load. Two pages share only the deployment and the phone's storage.
// These pages do not send again, so only the read side can settle the choice.
function openPage(server){
  const phases=[],receipts=[];
  const adapter=makeAskChoiceAdapter({endpoint:origin+'/choice'},{
    readerOrigin:origin,openStore:()=>choiceStore(server.phone),fetcher:server.fetcher,onRecorded:(...args)=>receipts.push(args)});
  const batch=batchChoicesReader({endpoint:origin,definition,request:server.request});
  const reads=choiceReads(batch);
  return {
    adapter,phases,receipts,
    watch:row=>adapter.subscribe(row,s=>phases.push(s.phase)),
    // What the card and the last-decision panel can claim for this row.
    async read(row){
      batch.refresh();
      const card=await new Promise(done=>{
        const started=reads.request(row,done);
        if(started.state!=='loading')done(started);
      });
      const proof=await batch(row.item,row.revision).then(found=>found.writerChoice,()=>undefined);
      return {card,outcome:latest([plainDecision(row,proof,checked)])};
    }
  };
}

const batchProof=server=>batchChoicesReader({endpoint:origin,definition,request:server.request})(sample,4);
function assertUnknown({card,outcome}){
  assert.deepEqual(card,{state:'read',options:'Blue | Green',rec:''});
  assert.equal(outcome,null);
}

// Choose, lose the reply, tap again, then reload while settlement is pending.
async function loseReplyAndReload(drop){
  const server=deployment(drop),row=server.row(sample),first=openPage(server);
  first.watch(row);
  await first.adapter.record(row,option);
  await first.adapter.record(row,option);
  await first.adapter.record({...row,revision:4},option);
  assert.deepEqual(first.phases,['idle','saving','sending','waiting']);
  assert.equal(server.phone.size,1);
  assert.equal(server.commits.length,1);
  assertUnknown(await first.read(row));

  const page=openPage(server);
  page.watch(row);
  assertUnknown(await page.read(server.row(sample)));
  return {server,first,page};
}

function assertNoReceipt({server,first,page}){
  assert.deepEqual(server.posts.map(({item,itemRevision,option:choice})=>({item,itemRevision,choice})),
    [{item:sample,itemRevision:3,choice:option}]);
  assert.equal(first.adapter.state({item:sample,revision:4}).phase,'waiting');
  for(const {phases,receipts} of [first,page]){
    assert.ok(!phases.includes('recorded'));
    assert.deepEqual(receipts,[]);
  }
}

for(const [name,drop] of Object.entries(drops)){
  test(`reply lost ${name}: the matching settlement shows the recorded choice after reload`,async()=>{
    const run=await loseReplyAndReload(drop),{server,page}=run;
    server.settleCommitted();
    const {card,outcome}=await page.read(server.row(sample));
    assert.equal(card.decision,recorded);
    assert.equal(outcome.item,sample);
    assert.equal(outcome.choice,option.text);
    assert.equal(outcome.revision,4);
    // The settlement binds to its own revision, never to the one submitted.
    const old=await page.read({...server.row(sample),revision:3});
    assert.deepEqual(old,{card:{state:'failed'},outcome:null});
    assertNoReceipt(run);
    // The read-back decision ends the saved choice. An old card does not.
    const proof=(await batchProof(server)).writerChoice;
    await run.first.adapter.settle(server.row(sample),proof);
    assert.equal(run.first.adapter.state({item:sample}).phase,'idle');
    assert.equal(server.phone.size,0);
  });

  test(`reply lost ${name}: an unrelated settlement leaves the choice unknown after reload`,async()=>{
    const run=await loseReplyAndReload(drop),{server,page}=run;
    server.settleUnrelated();
    assertUnknown(await page.read(server.row(sample)));
    // The unrelated record is readable, so the unknown is not a failed read.
    assert.equal((await page.read(server.row(other))).card.decision,recorded);
    assertNoReceipt(run);
  });
}
