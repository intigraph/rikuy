import test from 'node:test';
import assert from 'node:assert/strict';
import {makeAskChoiceAdapter,hasCuratedRequest} from '../web/today/ask-choice-adapter.mjs';
const row={item:'https://example.test/item/sample',revision:3},option={index:0,text:'Blue'};
const receipt={...row,itemRevision:3,option,at:'2026-12-10T20:00:00Z',by:'https://example.test/actor/demo',record:'sample-record'};
const config={endpoint:'https://example.test/choice'};
const setup=options=>makeAskChoiceAdapter(config,{readerOrigin:'https://example.test',...options});
test('same-origin endpoint boundary',()=>{
  for(const endpoint of ['https://other.test/choice','https://user@example.test/choice','file:///choice','https://example.test/choice#fragment'])assert.throws(()=>makeAskChoiceAdapter({endpoint},{readerOrigin:'https://example.test'}));
});
test('records bound receipt, credentials, client time and coalesces double taps',async()=>{
  let calls=0,release;
  const adapter=setup({now:()=>receipt.at,fetcher:async(url,init)=>{
    calls++;assert.equal(url,config.endpoint);assert.equal(init.credentials,'same-origin');assert.equal(init.redirect,'error');
    assert.deepEqual(JSON.parse(init.body),{item:row.item,itemRevision:3,option,clientTime:receipt.at});
    await new Promise(r=>release=r);return new Response(JSON.stringify({recorded:receipt}));
  }});
  const first=adapter.record(row,option);await adapter.record({...row},option);assert.equal(calls,1);assert.equal(adapter.state(row).phase,'recording');
  const refreshed={...row,revision:4};
  assert.equal(adapter.state(refreshed).phase,'recording');
  release();await first;
  assert.equal(adapter.state(refreshed).recorded.at,receipt.at);
  await adapter.record(refreshed,option);
  assert.equal(adapter.state(row).phase,'recorded');await adapter.record(row,option);assert.equal(calls,1);
});
for(const code of ['stale','closed','not-ask','unknown-option','unavailable'])test('verbatim refusal: '+code,async()=>{
  let reloads=0;
  const reason='<b>Source refusal</b>\nTry later.';
  const adapter=setup({reload:()=>reloads++,fetcher:async()=>new Response(JSON.stringify({refused:code,reason}),{status:409})});
  await adapter.record(row,option);assert.equal(adapter.state(row).reason,reason);assert.equal(adapter.state(row).phase,'refused');assert.equal(reloads,code==='stale'?1:0);
});
test('timeout terminates even a fetcher that ignores abort',async()=>{
  let writes=0;
  const adapter=setup({timeoutMs:5,fetcher:()=>{writes++;return new Promise(()=>{});}});
  await adapter.record(row,option);assert.match(adapter.state(row).reason,/timed out/);
  await adapter.record(row,option);
  const refreshed={...row,revision:4};
  assert.equal(adapter.state(refreshed).code,'unknown');
  await adapter.record(refreshed,option);
  assert.equal(writes,1);
});
test('unbound and malformed receipts never mark decided',async()=>{
  for(const recorded of [{...receipt,itemRevision:4},{...receipt,option:{index:1,text:'Green'}},{...receipt,by:null}]){
    const adapter=setup({fetcher:async()=>new Response(JSON.stringify({recorded}))});await adapter.record(row,option);assert.equal(adapter.state(row).phase,'refused');
  }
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
test('choice submission never retries a 429',async()=>{
  let calls=0;
  const adapter=setup({fetcher:async()=>{
    calls++;
    return Response.json({refused:'unavailable',reason:'Busy'},{status:429});
  }});
  await adapter.record(row,option);
  assert.equal(calls,1);
  assert.equal(adapter.state(row).code,'unavailable');
});
