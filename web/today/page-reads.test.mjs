import {asksReader,batchChoicesReader,batchRequestReader} from './asks/model.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createPageReads,requireLimited} from './page-reads.mjs';
import {readJSON} from './feed.mjs';
import {readMetrics} from './metrics/reader.mjs';
import {readLayout} from './layout/reader.mjs';
import {StatsClient} from './projection-metrics.mjs';
import {PriorityClient} from './priorities/model.mjs';
import {readCostPacket} from '../../tests/read-cost-fixture.mjs';
import {semwebReader,REGISTRATION_SHA} from './watches/model.mjs';
import {WATCHES,watchDefinition,watchParams} from '../knowledge/watches.mjs';
import {sources} from '../../tests/metrics-fixture.mjs';
import {readFile} from 'node:fs/promises';

const origin='https://brief.example';
const settle=()=>new Promise(r=>setImmediate(r));
// A synthetic Quipu: every POST read is held until the test releases it.
function heldQuipu(){
  const held=[];let inFlight=0,peak=0;
  const fetcher=(url,init)=>new Promise((resolve,reject)=>{
    inFlight++;peak=Math.max(peak,inFlight);
    const entry={url:String(url),body:init.body?JSON.parse(init.body):undefined,signal:init.signal,
      finish:(status=503)=>{inFlight--;resolve(new Response('{}',{status}));}};
    init.signal.addEventListener('abort',()=>{inFlight--;entry.aborted=init.signal.reason;reject(init.signal.reason);},{once:true});
    held.push(entry);
  });
  return {fetcher,held,get inFlight(){return inFlight;},get peak(){return peak;}};
}

test('a reader handed no limiter, or an unbranded transport, is refused',()=>{
  assert.throws(()=>requireLimited(undefined,'Metrics'),/page read limiter/);
  assert.throws(()=>requireLimited(readJSON,'Metrics'),/page read limiter/);
  assert.equal(typeof requireLimited(createPageReads().request,'Metrics'),'function');
});

test('every Today entry point mounting together keeps at most four reads in flight',async()=>{
  const previous=globalThis.location;globalThis.location={origin};
  const quipu=heldQuipu(),page=createPageReads({read:(url,options)=>readJSON(url,{...options,fetcher:quipu.fetcher})});
  try{
    const definition=JSON.parse(await readFile(new URL('../../queries/rikuy-layout-v1.json',import.meta.url)));
    const layoutSource={definition,coverageVerified:true,admission:{registrationTag:'synthetic',sha:'a'.repeat(40),runsMs:Array(10).fill(1),rollback:'disable'}};
    // Home panels: seven stored queries, two of them identical source-control reads.
    const home=['daily_brief_source_control_v3','daily_brief_source_control_v3','daily_brief_later_v1','daily_brief_priorities_v4','daily_brief_deploys_v1','daily_brief_held_head_v1','daily_brief_recently_deferred_v1']
      .map(name=>page.request(origin+'/ask',{body:{name,params:{}},cap:16384}).catch(()=>null));
    const stats=new StatsClient({request:(body,signal)=>page.request(origin+'/projections',{body,signal,cap:1048576}),render:()=>{},status:()=>{}});
    const statsRun=stats.start();
    const metrics=readMetrics({enabled:true,origin,sources,request:page.request,now:new Date(sources.board.params.end)});
    const layout=readLayout({enabled:true,origin,source:layoutSource,screen:'today',request:page.request});
    await settle();
    let released=0;
    for(let round=0;round<200&&quipu.held.some(r=>!r.done);round++){
      assert.ok(quipu.inFlight<=4,`in flight ${quipu.inFlight}`);
      const next=quipu.held.find(r=>!r.done&&!r.aborted);if(!next)break;
      next.done=true;next.finish();released++;await settle();await settle();
    }
    await Promise.all([...home,metrics,layout]);stats.pause();await statsRun;
    assert.ok(released>=15,`released ${released}`);
    assert.equal(quipu.peak,4,'the shared limiter fills, but never exceeds, four slots');
    assert.equal(page.stats().peak,4);
    assert.equal(page.stats().coalesced.filter(r=>r.query==='daily_brief_source_control_v3').length,1,'an identical in-flight read is coalesced');
  }finally{globalThis.location=previous;}
});

test('metrics reads queue behind home reads instead of bypassing the cap',async()=>{
  const previous=globalThis.location;globalThis.location={origin};
  const quipu=heldQuipu(),page=createPageReads({read:(url,options)=>readJSON(url,{...options,fetcher:quipu.fetcher})});
  try{
    const home=Array.from({length:4},(_,i)=>page.request(origin+'/ask',{body:{name:'home_'+i,params:{}},cap:16384}).catch(()=>null));
    const metrics=readMetrics({enabled:true,origin,sources,request:page.request,now:new Date(sources.board.params.end)});
    await settle();
    assert.equal(quipu.inFlight,4,'metrics waits for a slot');
    assert.equal(quipu.held.filter(r=>r.body?.name!==undefined&&r.body.name.startsWith('home_')).length,4);
    while(quipu.held.some(r=>!r.done)){const next=quipu.held.find(r=>!r.done);next.done=true;next.finish();await settle();await settle();}
    await Promise.all([...home,metrics]);
    assert.equal(quipu.peak,4);
    assert.deepEqual(page.stats().aborts,[],'no metrics read is cancelled by a failed sibling');
  }finally{globalThis.location=previous;}
});

test('a caller leaving a coalesced read never cancels it for the others',async()=>{
  const quipu=heldQuipu(),page=createPageReads({read:(url,options)=>readJSON(url,{...options,fetcher:quipu.fetcher})});
  const leaving=new AbortController(),body={name:'shared',params:{}};
  const first=page.request(origin+'/ask',{body,cap:1024,signal:leaving.signal});
  const second=page.request(origin+'/ask',{body,cap:1024});
  await settle();assert.equal(quipu.held.length,1);
  leaving.abort();await assert.rejects(first);
  assert.equal(quipu.held[0].aborted,undefined,'the shared read keeps going');
  quipu.held[0].finish(200);assert.deepEqual(await second,{});
  assert.deepEqual(page.stats().aborts,[]);
});

for(const cause of ['deadline','navigation']){
  test('asks panel records '+cause+' for a stalled control read',async t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const quipu=heldQuipu(),page=createPageReads({read:(url,options)=>readJSON(url,{...options,fetcher:quipu.fetcher})});
    const control={name:'control'},asks={name:'asks'};
    const read=asksReader({request:page.request,endpoint:origin,control,definitions:{asks}});
    const panel=new PriorityClient({read,definition:asks,deadlineMs:15000,render:()=>{},status:()=>{}});
    const run=panel.start();
    await settle();
    assert.equal(quipu.inFlight,1);
    if(cause==='navigation')panel.pause();
    else t.mock.timers.tick(6000);
    await run;
    panel.pause();
    assert.deepEqual(page.stats().aborts.map(a=>[a.query,a.cause,a.sent]),[['control',cause,true]]);
  });
}

test('choices and request batches record their local deadlines',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const quipu=heldQuipu(),page=createPageReads({read:(url,options)=>readJSON(url,{...options,fetcher:quipu.fetcher})});
  const options={request:page.request,endpoint:origin};
  const choices=batchChoicesReader({...options,definition:{name:'choices'}});
  const requests=batchRequestReader({...options,definition:{name:'requests'}});
  const run=Promise.all([assert.rejects(choices.rows()),assert.rejects(requests())]);
  await settle();
  assert.equal(quipu.inFlight,2);
  t.mock.timers.tick(6000);
  await run;
  assert.deepEqual(page.stats().aborts.map(a=>[a.query,a.cause,a.sent]),[['choices','deadline',true],['requests','deadline',true]]);
});

test('semweb is aborted only by its own deadline, measured from when it is sent',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const quipu=heldQuipu(),page=createPageReads({read:(url,options)=>readJSON(url,{...options,fetcher:quipu.fetcher})});
  const now=Date.parse('2026-10-25T03:00:00Z'),definition=watchDefinition(WATCHES[0]);
  const admission={enabled:true,scope:'default ROOT',windowDays:30,capBytes:262144,deadlineMs:6000,registrationSHA:REGISTRATION_SHA,readCostReceipt:readCostPacket(definition.name)};
  const read=semwebReader({request:page.request,endpoint:origin,definition,admission,now:()=>now});
  // The reader hashes its definition once. A refused call waits for that and sends nothing.
  await assert.rejects(read({name:'other'}),/Unadmitted watch query/);
  // Four sibling reads occupy every slot; one of them is later superseded.
  const sibling=new AbortController();
  const siblings=Array.from({length:4},(_,i)=>page.request(origin+'/ask',{body:{name:'sibling_'+i,params:{}},cap:1024,...(i===0?{signal:sibling.signal}:{})}).catch(()=>null));
  const client=new PriorityClient({definition,read,decode:body=>body,getParams:()=>watchParams(now),now:()=>now,deadlineMs:null,refreshMs:60000,render:()=>{},status:()=>{}});
  const tick=client.start();
  // A refresh asks for the same semweb read; then gives up on it.
  const refresh=new AbortController(),duplicate=read({name:definition.name,params:watchParams(now)},refresh.signal).catch(()=>null);
  await settle();
  const semweb=()=>quipu.held.find(r=>r.body?.name===definition.name);
  assert.equal(semweb(),undefined,'semweb waits for a slot');
  t.mock.timers.tick(5000);await settle();
  const {abortReason}=await import('./feed.mjs');sibling.abort(abortReason('superseded'));await settle();await settle();
  assert.equal(semweb(),undefined,'an aborted fetch holds its slot through cancellation');
  t.mock.timers.tick(0);await settle();
  assert.ok(semweb(),'semweb is sent once a slot frees');
  refresh.abort(abortReason('superseded'));await settle();
  t.mock.timers.tick(1000);await settle();
  assert.equal(semweb().aborted,undefined,'six seconds after the tick, but one after sending: still running');
  t.mock.timers.tick(4999);await settle();
  assert.equal(semweb().aborted,undefined,'a sibling or a refresh never cancels it');
  t.mock.timers.tick(1);await settle();await settle();
  assert.equal(semweb().aborted?.cause,'deadline');
  await tick;await duplicate;
  for(const r of quipu.held)if(!r.aborted&&!r.done){r.done=true;r.finish();}
  await Promise.all(siblings);client.pause();
  const aborts=page.stats().aborts;
  assert.deepEqual(aborts.filter(a=>a.query===definition.name).map(a=>[a.cause,a.sent]),[['deadline',true]]);
  assert.deepEqual(aborts.filter(a=>a.query==='sibling_0').map(a=>a.cause),['superseded'],'every abort records its cause');
});

test('polling keeps bounded detail and lifetime totals for every event type',async()=>{
  const page=createPageReads({read:async(_url,{onAbort})=>{onAbort('deadline',true);throw Error('timeout');}});
  for(let i=0;i<300;i++){
    const options={body:{name:'test'+i}};
    await Promise.allSettled([page.request('/ask',options),page.request('/ask',options)]);
  }
  const stats=page.stats();
  for(const kind of ['issued','coalesced','aborts']){
    assert.equal(stats[kind].length,128);
    assert.equal(stats[kind].at(-1).query,'test299');
    assert.equal(stats.totals[kind],300);
  }
});

test('staggered live reconnects share settled source control across panels, reload reads again',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {deferredReader}=await import('./recently-deferred/model.mjs');
  const {renderStored}=await import('./stored-query.mjs');
  const load=async path=>JSON.parse(await readFile(new URL(path+'.json',import.meta.url)));
  const [control,asks,titles,definition]=await Promise.all(['asks/control','asks/query','asks/titles','recently-deferred/query'].map(load));
  const coverage={contract:'seeds-deferral-coverage/v1',since:'2025-01-01T00:00:00Z',installationReceipt:'fixture'};
  let time=0;
  const now=()=>Date.parse('2026-01-01T00:00:00Z')+time;
  const advance=async ms=>{time+=ms;t.mock.timers.tick(ms);await settle();};
  const calls=[];
  const page=createPageReads({clock:now,read:async(_url,{body:{name,params}})=>{
    calls.push([name,time]);
    const def=[control,asks,titles,definition].find(d=>d.name===name);
    const rows=def===control?[{item:control.template.match(/<([^>]+\/item\/[^>]+)>/)[1],revision:1}]:[];
    if(time===100&&def===definition||def===control)await new Promise(resolve=>setTimeout(resolve,def===definition?5000:100));
    return {query:name,sparql:renderStored(def,params),rows,count:rows.length,truncated:false};
  }});
  const common={endpoint:origin,request:page.request,control,now};
  const options={now,feed:{live:()=>true},deadlineMs:null,decode:x=>x,render:()=>{},status:s=>assert.match(s,/^Live/)};
  const a=new PriorityClient({...options,definition:asks,read:asksReader({...common,definitions:{asks,titles},batch:{refresh(){},rows:async()=>null}})});
  const d=new PriorityClient({...options,definition,getParams:()=>({since:coverage.since}),read:deferredReader({...common,definition,coverage})});
  const startup=Promise.all([a.start(),d.start()]);
  await advance(100);
  await advance(5000);
  await startup;
  await advance(8900);
  a.kick('live');d.kick('live');
  await advance(100);
  await advance(3000);
  const controls=()=>calls.filter(([name])=>name===control.name).map(([,at])=>at);
  assert.deepEqual(controls(),[0,14000]);
  assert.deepEqual(calls.filter(([name])=>name===definition.name).map(([,at])=>at),[100,17100]);
  d.kick('reload');
  assert.deepEqual(controls(),[0,14000,17100]);
  await advance(100);
  a.pause();d.pause();
});

test('feed reuse isolates responses, respects params and expires from settlement',async()=>{
  let time=0,calls=0;
  const page=createPageReads({clock:()=>time,read:async()=>({revision:++calls})});
  const read=(id,refresh=true)=>page.request('/ask',{body:{name:'control',params:{id}},refresh});
  const first=await read(1,false);
  first.revision=99;
  time=11999;
  assert.equal((await read(1)).revision,1);
  assert.equal((await read(2)).revision,2);
  time=12000;
  assert.equal((await read(1)).revision,3);
});

const askList={name:'daily_brief_asks_v6',params:{}};
test('startup Metrics enforces its own byte cap on the exact home read, including JSON whitespace',async()=>{
  const page=createPageReads();
  page.expectAsks();
  const metrics=page.request.followAsks(origin+'/ask',{body:askList,cap:2,deadlineMs:5000});
  const home=page.request(origin+'/ask',{body:askList,refresh:false,cap:32,fetcher:async()=>new Response('  {}')});
  await assert.rejects(metrics,/budget/);
  assert.deepEqual(await home,{});
  assert.equal(page.stats().totals.issued,1);
});

test('startup Metrics shares the home Ask list for 1500 ms, then reads on its own',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const [wait,issued] of [[1499,1],[1500,2]]){
    const page=createPageReads(),fetcher=async()=>new Response('{"count":1}');
    page.expectAsks();
    const metrics=page.request.followAsks(origin+'/ask',{body:askList,cap:16,deadlineMs:5000,fetcher});
    t.mock.timers.tick(wait);
    const home=page.request(origin+'/ask',{body:askList,refresh:false,cap:32,fetcher});
    assert.deepEqual(await Promise.all([metrics,home]),[{count:1},{count:1}]);
    const {totals,aborts}=page.stats();
    assert.deepEqual([totals.issued,totals.coalesced,aborts],[issued,2-issued,[]],`home starts ${wait} ms after Metrics`);
  }
});

test('startup Metrics timeout detaches without cancelling home',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const page=createPageReads(),quipu=heldQuipu();
  page.expectAsks();
  const metrics=page.request.followAsks(origin+'/ask',{body:askList,cap:16,deadlineMs:5000});
  const home=page.request(origin+'/ask',{body:askList,refresh:false,cap:32,fetcher:quipu.fetcher});
  await settle();t.mock.timers.tick(5000);
  await assert.rejects(metrics,e=>e.abortCause==='deadline');
  assert.equal(quipu.held[0].aborted,undefined);
  quipu.held[0].finish(200);
  assert.deepEqual(await home,{});
});

test('a different Ask scope reads independently and navigation cancels a pending join',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const page=createPageReads(),url=origin+'/ask';
  const options={body:askList,cap:16,deadlineMs:5000,fetcher:async()=>new Response('{"count":1}')};
  page.expectAsks();
  const metrics=page.request.followAsks(url,options);
  const home=page.request(url,{...options,body:{...askList,params:{scope:'other'}},refresh:false,fetcher:async()=>new Response('{}')});
  assert.deepEqual(await home,{});
  t.mock.timers.tick(1500);
  assert.deepEqual(await metrics,{count:1});
  assert.equal(page.stats().totals.issued,2);
  page.expectAsks();
  const waiting=page.request.followAsks(url,options);
  page.abortAll();
  await assert.rejects(waiting,/interrupted/);
  t.mock.timers.tick(2000);
  assert.equal(page.stats().totals.issued,2);
});
