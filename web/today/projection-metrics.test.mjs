import test from 'node:test';
import assert from 'node:assert/strict';
import {metricRequests,snapshotTx,readMetrics,StatsClient} from './projection-metrics.mjs';
const window={start:'2026-10-01T00:00:00Z',end:'2026-11-01T00:00:00Z'};
test('month bounds are explicit half-open instants and day dimensions use UTC API buckets',()=>{
 const m=metricRequests(window);
 assert.equal(m.created.since.at,'2026-10-01T00:00:00.000Z');assert.equal(m.created.until.at,'2026-11-01T00:00:00.000Z');
 assert.deepEqual(m.closed.group_by,[{column:'closed',bucket:'day'},'priority']);
 const shifted=metricRequests({start:'2026-10-01T02:00:00+02:00',end:window.end});assert.deepEqual(shifted,m);
});
test('inbox exclusion uses the dedicated presence column, preserving unrelated labels',()=>{
 const r=metricRequests(window).created;
 assert.deepEqual(r.where,{inbox:[null]});assert.equal(Object.hasOwn(r.where,'keywords'),false);
 // Contract presence values: unlabeled and ordinary-labelled work both have
 // absent inbox; a row carrying inbox plus other labels has inbox present.
 const rows=[{title:'plain',inbox:null},{title:'labelled',inbox:null},{title:'mail',inbox:'inbox'}];
 assert.deepEqual(rows.filter(row=>r.where.inbox.includes(row.inbox)).map(row=>row.title),['plain','labelled']);
 assert.deepEqual(metricRequests(window).closed.where,{inbox:[null]});
});

const graph='https://seeds.local/project/aegis',at=Date.parse('2026-10-24T12:00:00Z');
const sourceRow=id=>({graph,entity:'https://seeds.local/item/'+id,key:'open',key_plain:true,multi:false,
 columns:{identifier:id,title:id,priority:1,created:'2026-10-24T01:00:00.123456789Z',closed:null},
 plain:{identifier:true,title:true,priority:false,created:false}});
function protocol(change=()=>{}){
 const calls=[];
 const request=async body=>{
  calls.push(structuredClone(body));let answer;
  if(body.action==='rows')answer=body.after?{rows:[sourceRow('aegis-b')],truncated:false}:{rows:[sourceRow('aegis-a')],truncated:true,next_after:{graph,entity:'https://seeds.local/item/aegis-a'}};
  else if(body.group_by==='key')answer={groups:[{graph,value:'open',plain:true,n:2}],total:2,truncated:false};
  else if(Array.isArray(body.group_by))answer={groups:[{graph,values:['2026-10-24',1],plain:[true,false],n:1}],total:1,truncated:false};
  else answer={groups:[{graph,value:'2026-10-24',plain:true,n:2}],total:2,truncated:false};
  answer={tx:7,multi_valued_rows:0,...answer};change(answer,body,calls.length);return answer;
 };
 return {request,calls};
}
test('complete projection protocol combines both pages and zero-fills the 31 UTC days',async()=>{
 const {request,calls}=protocol(),view=await readMetrics(request,{now:at});
 assert.equal(view.tx,7);assert.equal(view.validity_rows,2);assert.equal(view.validity_pages,2);
 assert.equal(view.daily_work.length,31);assert.equal(view.daily_work[0].created,0);
 assert.deepEqual(view.daily_work.at(-1),{day:'2026-10-24',created:2,closed:1,closed_p0:0,closed_p1:1});
 assert.deepEqual(calls[3].after,{graph,entity:'https://seeds.local/item/aegis-a'});
 assert.deepEqual(calls[2].where,{inbox:[null]});assert.deepEqual(calls[4].where,{inbox:[null]});
});
test('changed snapshot, truncated aggregates, ambiguous rows and wrong graph never produce totals',async()=>{
 for(const change of [

  (a,b)=>{if(b.action==='aggregate')a.truncated=true;},
  a=>{a.multi_valued_rows=1;},
  a=>{if(a.groups)a.groups[0].graph='urn:foreign';},
  a=>{if(a.total)a.total++;},
  a=>{if(a.rows)a.rows[0].columns.priority='1';},
  a=>{if(a.rows)a.rows[0].plain.created=true;},
  (a,b)=>{if(b.after)a.rows=[sourceRow('aegis-a')];},
  a=>{if(a.next_after)delete a.next_after;},
 ]){const {request}=protocol(change);await assert.rejects(readMetrics(request,{now:at}));}
});
test('an empty aggregate is valid only with populated complete validity evidence',async()=>{
 const {request}=protocol(a=>{if(a.groups){a.groups=[];a.total=0;}}),view=await readMetrics(request,{now:at});
 assert.equal(view.created_total,0);assert.equal(view.active_total,0);
 const empty=protocol(a=>{if(a.rows){a.rows=[];a.truncated=false;}});
 await assert.rejects(readMetrics(empty.request,{now:at}),/coverage/);
});
test('pagination follows the opaque cursor, not IRI lexical order',async()=>{
 const {request}=protocol((a,b)=>{if(a.rows){a.rows=[sourceRow(b.after?'aegis-a':'aegis-z')];if(a.truncated)a.next_after={graph,entity:'https://seeds.local/item/aegis-z'};}});
 assert.equal((await readMetrics(request,{now:at})).validity_rows,2);
});
test('deadline abort stops paging and does not start another cycle',async()=>{
 const ctl=new AbortController(),{request,calls}=protocol((a,b,n)=>{if(n===4)ctl.abort();});
 await assert.rejects(readMetrics(request,{now:at,signal:ctl.signal}),/budget/);assert.equal(calls.length,4);
});
test('hidden-tab pause discards a late result and cancels its deadline',async()=>{
 let release;const first=new Promise(resolve=>{release=resolve;}),{request}=protocol(),rendered=[],timers=new Map();let next=0;
 const client=new StatsClient({request:async body=>{await first;return request(body);},render:x=>rendered.push(x),status:()=>{},now:()=>at,schedule:(fn,ms)=>{timers.set(++next,{fn,ms});return next;},cancel:id=>timers.delete(id)});
 const pending=client.start();client.pause();release();await pending;
 assert.deepEqual(rendered,[]);assert.equal(timers.size,0);assert.equal(client.busy,false);
});
test('scope and validity columns stay explicit; builder performs no I/O',()=>{
 const m=metricRequests(window);for(const r of Object.values(m)){assert.equal(r.name,'board_items');assert.equal(r.graphs.length,2);}
 assert.deepEqual(m.validity.columns,['identifier','title','priority','created','closed']);assert.equal(m.validity.limit,1000);
 m.created.graphs.length=0;assert.equal(m.closed.graphs.length,2);assert.equal(metricRequests(window).created.graphs.length,2);
});
test('invalid windows refuse rather than widen to all history',()=>{
 for(const values of [{start:'2026-10-01',end:window.end},{start:window.end,end:window.start},{start:window.start,end:'2026-12-01T00:00:00Z'}])assert.throws(()=>metricRequests(values));
});
test('mixed snapshot, truncation and absent evidence cannot become totals',()=>{
 assert.equal(snapshotTx([{tx:7,truncated:false},{tx:7,truncated:false}]),7);
 for(const answers of [[],[{tx:7,truncated:true}],[{tx:7}],[{tx:7,truncated:false},{tx:8,truncated:false}]])assert.throws(()=>snapshotTx(answers));
});

test('one snapshot race restarts from active and returns only the new snapshot',async()=>{
 const {request,calls}=protocol((a,b,n)=>{if(n>=4){a.tx=8;if(a.groups){a.groups[0].n+=10;a.total+=10;}}});
 const view=await readMetrics(request,{now:at});
 assert.equal(calls[4].group_by,'key');assert.equal(view.tx,8);
 assert.equal(view.active_total,12);assert.equal(view.created_total,12);assert.equal(view.closed_total,11);
 assert.equal(calls.length,8);
});
test('persistent snapshot races stop after exactly three whole-bundle attempts',async()=>{
 const {request,calls}=protocol((a,b,n)=>{a.tx=n;});
 await assert.rejects(readMetrics(request,{now:at}),/snapshot changed/);
 assert.equal(calls.length,6);assert.equal(calls.filter(b=>b.group_by==='key').length,3);
});
test('non-snapshot failures never restart',async()=>{
 for(const change of [a=>{a.multi_valued_rows=1;},a=>{a.total++;},a=>{a.tx=-1;}]){
  const {request,calls}=protocol(change);await assert.rejects(readMetrics(request,{now:at}));assert.equal(calls.length,2);
 }
});
test('one deadline bounds restarts and stops an in-flight final response',async()=>{
 const controller=new AbortController();
 const {request,calls}=protocol((a,b,n)=>{a.tx=n;if(n===4)controller.abort();});
 await assert.rejects(readMetrics(request,{now:at,signal:controller.signal}),/budget/);
 assert.equal(calls.length,4);
});
test('failed refresh retains last-good as stale and snapshot races retry in 15 seconds',async()=>{
 let race=false,time=at;const rendered=[],statuses=[],timers=new Map();let id=0;
 const {request}=protocol((a,b,n)=>{if(race)a.tx=n;});
 const client=new StatsClient({request,render:(value,meta)=>rendered.push({value,meta}),status:s=>statuses.push(s),now:()=>time,
  schedule:(fn,ms)=>{timers.set(++id,{fn,ms});return id;},cancel:i=>timers.delete(i)});
 await client.start();const good=rendered[0].value;
 race=true;time+=120000;await client.tick();
 assert.equal(rendered.at(-1).value,good);assert.deepEqual(rendered.at(-1).meta,{stale:true});
 assert.match(statuses.at(-1),/^STALE · last successful read 2 min ago/);
 assert.equal([...timers.values()].at(-1).ms,15000);client.pause();
});
test('without last-good a snapshot race remains unavailable',async()=>{
 const {request}=protocol((a,b,n)=>{a.tx=n;});const rendered=[],statuses=[];
 const client=new StatsClient({request,render:v=>rendered.push(v),status:s=>statuses.push(s),schedule:()=>0,cancel:()=>{}});
 await client.start();assert.deepEqual(rendered,[null]);assert.match(statuses[0],/^UNKNOWN/);client.pause();
});
test('StatsClient keeps a single five-second deadline across attempts and retains data on budget exhaustion',async()=>{
 let elapsed=0,slow=false;const timers=new Map(),rendered=[],statuses=[];let id=0;
 const {request,calls}=protocol((a,b,n)=>{if(slow){elapsed+=1500;a.tx=n;for(const timer of [...timers.values()])if(timer.at<=elapsed)timer.fn();}});
 const client=new StatsClient({request,render:(v,m)=>rendered.push([v,m]),status:s=>statuses.push(s),now:()=>at+elapsed,
  schedule:(fn,ms)=>{timers.set(++id,{fn,ms,at:elapsed+ms});return id;},cancel:i=>timers.delete(i)});
 await client.start();const good=rendered[0][0];timers.clear();calls.length=0;slow=true;
 await client.tick();
 assert.equal(calls.length,4);assert.equal(elapsed,6000);
 assert.equal(rendered.at(-1)[0],good);assert.deepEqual(rendered.at(-1)[1],{stale:true});
 assert.match(statuses.at(-1),/five-second budget/);
 assert.equal([...timers.values()].some(t=>t.ms===5000),false);client.pause();
});

test('validity overlaps aggregates but a snapshot restart drains the outstanding page first',async()=>{
 const {request,calls}=protocol((answer,body,n)=>{if(n>=3)answer.tx=8;});
 const gate=Promise.withResolvers();
 const pending=readMetrics(async body=>{
  const reply=request(body);
  if(calls.length===4)await gate.promise;
  return reply;
 },{now:at});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(calls.map(b=>b.action),['aggregate','rows','aggregate','rows']);
 gate.resolve();
 const view=await pending;
 assert.equal(view.tx,8);
 assert.equal(view.validity_rows,2);
 assert.equal(calls[5].after,undefined);
});

test('retry uses only matching evidence after verifying the new prefix',async()=>{
 for(const [scenario,expected] of [['same',7],['new cursor',8],['new tx',9]]){
  const {request,calls}=protocol((a,b,n)=>{
   if(n>=3)a.tx=scenario==='new tx'&&n>=5?9:8;
   if(a.next_after)a.next_after.token=scenario==='new cursor'&&n>=5?'new':'old';
  });
  const view=await readMetrics(request,{now:at});
  assert.equal(view.validity_rows,2);
  assert.equal(view.tx,scenario==='new tx'?9:8);
  assert.equal(calls.length,expected,scenario);
  if(scenario==='new cursor')assert.equal(calls.at(-2).after.token,'new');
 }
});

test('reused responses still require complete and unambiguous evidence',async()=>{
 for(const corrupt of [a=>{a.multi_valued_rows=1;},a=>{a.rows[0].plain.created=true;}]){
  const {request,calls}=protocol((a,b,n)=>{
   if(n>=3)a.tx=8;
   if(n===4)corrupt(a);
  });
  await assert.rejects(readMetrics(request,{now:at}),/Ambiguous|datatypes/);
  assert.equal(calls.length,6);
 }
});

test('eight-page scan avoids repeat reads only with complete projection validity',async()=>{
 for(const certified of [false,true]){
  for(const [changeAt,expected] of [[Infinity,11],[3,13],[4,14],[5,15],[11,21]]){
   const {request,calls}=protocol((answer,body,n)=>{
    if(certified)answer.validity='opaque:one';
    if(n>=changeAt)answer.tx=8;
    if(!answer.rows)return;
    const page=body.after?Number(body.after.entity.split('/').at(-1))+1:1;
    const row=sourceRow(String(page));
    answer.rows=[row];answer.truncated=page<8;
    if(answer.truncated)answer.next_after={graph,entity:row.entity};
   });
   const view=await readMetrics(request,{now:at});
   assert.equal(view.tx,changeAt===Infinity?7:8);
   assert.equal(view.validity_pages,8);
   assert.equal(view.validity_rows,8);
   assert.equal(calls.length,certified?11:expected);
  }
 }
});

test('every aggregate and page must agree before and after a transaction change',async()=>{
 for(const changeAt of [2,5]){
  for(const badAt of [1,2,3,4,5]){
   for(const invalid of [undefined,null,'','  ',17,{},['proof'],'proof ']){
    const {request,calls}=protocol((answer,body,n)=>{
     answer.tx=n<changeAt?7:8;
     if(n!==badAt)answer.validity='proof';
     else if(invalid!==undefined)answer.validity=invalid;
    });
    const view=await readMetrics(request,{now:at});
    assert.equal(view.tx,8);
    assert.equal(calls.filter(body=>body.group_by==='key').length,2);
   }
  }
 }
});

test('same transaction needs no proof and matching proof tolerates repeated churn',async()=>{
 for(const churn of [false,true]){
  const {request,calls}=protocol((answer,body,n)=>{
   answer.validity=churn?'opaque':n===2?'different':null;
   if(churn)answer.tx=20-n;
  });
  const view=await readMetrics(request,{now:at});
  assert.equal(view.tx,churn?19:7);
  assert.equal(calls.length,5);
 }
});

test('a projected write discards the prefix and follows only the rebuilt cursor',async()=>{
 const {request,calls}=protocol((answer,body,n)=>{
  const changed=n>=4;
  answer.tx=changed?8:7;
  answer.validity=changed?'new':'old';
  if(answer.next_after)answer.next_after.token=answer.validity;
  if(changed&&answer.groups){answer.groups[0].n++;answer.total++;}
 });
 const view=await readMetrics(request,{now:at});
 assert.equal(view.active_total,3);
 assert.equal(view.created_total,3);
 assert.deepEqual(calls.filter(b=>b.after).map(b=>b.after.token),['old','new']);
});

test('matching proof cannot excuse invalid data or malformed transaction ids',async()=>{
 for(const corrupt of [a=>{a.tx=-1;},a=>{a.multi_valued_rows=1;},a=>{a.rows[0].plain.created=true;}]){
  const {request,calls}=protocol((answer,body,n)=>{
   answer.validity='same';answer.tx=n;
   if(n===4)corrupt(answer);
  });
  await assert.rejects(readMetrics(request,{now:at}),/Invalid|Ambiguous|datatypes/);
  assert.equal(calls.length,4);
 }
});

test('persistent projected changes exhaust three attempts even with valid tokens',async()=>{
 const {request,calls}=protocol((answer,body,n)=>{
  answer.tx=n;answer.validity=String(n);
 });
 await assert.rejects(readMetrics(request,{now:at}),/snapshot changed/);
 assert.equal(calls.length,6);
});
