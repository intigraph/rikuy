import test from 'node:test';
import assert from 'node:assert/strict';
import {readJSON,readLimiter,TransportError} from './feed.mjs';

const origin='https://example.test';
const options={body:{query:'sample'},cap:128};
const shed=seconds=>new Response(null,{status:429,headers:{'Retry-After':seconds}});

for(const [path,seconds,delay] of [['/ask',1,1000],['/projections',9,5000],['/query',0,0]]) {
  test(path+' retries one 429 after bounded Retry-After plus jitter',async t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    t.mock.method(Math,'random',()=>0.5);
    const calls=[];
    const result=readJSON(origin+path,{...options,fetcher:async(url,init)=>{
      calls.push([url,init]);
      return calls.length===1?shed(seconds):Response.json({ok:true});
    }});
    await Promise.resolve();
    t.mock.timers.tick(delay+124);
    await Promise.resolve();
    assert.equal(calls.length,1);
    t.mock.timers.tick(1);
    assert.deepEqual(await result,{ok:true});
    assert.equal(calls.length,2);
    assert.deepEqual(calls[1],calls[0]);
  });
}

test('second 429 reaches the caller with its own retry hint',async()=>{
  let calls=0;
  await assert.rejects(readJSON(origin+'/ask',{...options,fetcher:async()=>shed(calls++?3:0)}),
    error=>error instanceof TransportError && error.retryAfter===3000);
  assert.equal(calls,2);
});

test('other failures, GETs and write routes are never replayed',async()=>{
  for(const [path,status,body] of [['/ask',503,{}],['/query',408,{}],['/ask',429,undefined],['/choice',429,{}],['/sign',429,{}]]){
    let calls=0;
    await assert.rejects(readJSON(origin+path,{...options,body,fetcher:async()=>{
      calls++;
      return new Response(null,{status});
    }}));
    assert.equal(calls,1);
  }
});

test('abort during Retry-After stops the replay',async()=>{
  const controller=new AbortController();
  let calls=0;
  const result=readJSON(origin+'/query',{...options,signal:controller.signal,fetcher:async()=>{calls++;return shed(5);}});
  await Promise.resolve();
  controller.abort();
  await assert.rejects(result,TransportError);
  assert.equal(calls,1);
});

const pending=()=>{let open;const gate=new Promise(resolve=>{open=resolve;});return {gate,open};};
const settle=()=>new Promise(resolve=>setTimeout(resolve,0));

test('a page of Quipu reads never has more than four in flight',async()=>{
  const limiter=readLimiter({limit:4}),waiting=[];let active=0,peak=0,calls=0;
  const fetcher=async()=>{
    calls++;active++;peak=Math.max(peak,active);
    const {gate,open}=pending();waiting.push(open);await gate;active--;
    return Response.json({ok:true});
  };
  const paths=['/ask','/projections','/query'];
  const all=Promise.all(Array.from({length:38},(_,i)=>
    readJSON(origin+paths[i%3],{...options,limiter,fetcher})));
  while(calls<38||waiting.length){await settle();waiting.splice(0).forEach(open=>open());}
  assert.equal((await all).length,38);
  assert.equal(calls,38);
  assert.equal(peak,4);
  assert.equal(limiter.peak,4);
  assert.equal(limiter.active,0);
});

test('queued reads start in priority order, first come first within a priority',async()=>{
  const limiter=readLimiter({limit:1}),order=[],first=pending();
  const fetcher=async(url,init)=>{
    const name=JSON.parse(init.body).query;order.push(name);
    if(name==='busy')await first.gate;
    return Response.json({name});
  };
  const read=(query,priority)=>readJSON(origin+'/ask',{body:{query},cap:128,limiter,priority,fetcher});
  const reads=[read('busy',0),read('later-a',1),read('paint',0),read('later-b',1)];
  await settle();
  assert.deepEqual(order,['busy']);
  first.open();
  await Promise.all(reads);
  assert.deepEqual(order,['busy','paint','later-a','later-b']);
});

test('a 429 retry gives up its slot while waiting and queues again',async t=>{
  t.mock.method(Math,'random',()=>0);
  const limiter=readLimiter({limit:1}),order=[];let shedOnce=true;
  const fetcher=async(url,init)=>{
    const name=JSON.parse(init.body).query;order.push(name);
    if(name==='shed'&&shedOnce){shedOnce=false;return shed(0);}
    return Response.json({name});
  };
  const read=query=>readJSON(origin+'/ask',{body:{query},cap:128,limiter,fetcher});
  const results=await Promise.all([read('shed'),read('peer')]);
  assert.deepEqual(results,[{name:'shed'},{name:'peer'}]);
  assert.deepEqual(order,['shed','peer','shed']);
  assert.equal(limiter.peak,1);
});

test('a read cancelled while queued never reaches Quipu; GETs bypass the limiter',async()=>{
  const limiter=readLimiter({limit:1}),hold=pending(),controller=new AbortController();let calls=0;
  const fetcher=async(url,init)=>{calls++;if(init.method==='POST'&&calls===1)await hold.gate;return Response.json({});};
  const busy=readJSON(origin+'/ask',{...options,limiter,fetcher});
  const queued=readJSON(origin+'/query',{...options,limiter,fetcher,signal:controller.signal});
  await settle();
  assert.equal(limiter.queued,1);
  await readJSON(origin+'/graphs',{cap:128,limiter,fetcher});
  assert.equal(calls,2);
  controller.abort();
  await assert.rejects(queued,TransportError);
  assert.equal(limiter.queued,0);
  hold.open();await busy;
  assert.equal(calls,2);
  assert.equal(limiter.active,0);
});
