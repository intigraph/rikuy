import test from 'node:test';
import assert from 'node:assert/strict';
import {readJSON,TransportError} from './feed.mjs';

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
