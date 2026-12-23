import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {evaluateHold} from '../scripts/check-reader-hold.mjs';

// Synthetic probe history: one attempt every 15 min, scraped every minute.
const T0=Date.parse('2026-01-05T00:00:00Z')/1000,STEP=900;
function history(count,edit=()=>({})){
  const series={probe_success:[],probe_timestamp_seconds:[],live_sources:[],expected_sources:[],unavailable_panels:[]};
  for(let i=0;i<count;i++){
    const o={live:4,expected:4,unavailable:0,fail:false,inFlight:0,skip:false,...edit(i)};
    if(o.skip)continue;
    for(let s=0;s<15;s++){
      const at=T0+i*STEP+s*60,zero=o.fail||s<o.inFlight,put=(k,v)=>series[k].push([at,String(v)]);
      put('probe_success',zero?0:1);put('probe_timestamp_seconds',T0+i*STEP);
      if(!zero){put('live_sources',o.live);put('expected_sources',o.expected);put('unavailable_panels',o.unavailable);}
    }
  }
  return {status:'success',data:{resultType:'matrix',result:Object.entries(series).map(([k,values])=>({metric:{__name__:'brief_reader_'+k},values}))}};
}
const end=count=>T0+(count-1)*STEP+840;
const hold=(count,edit,now=end(count))=>evaluateHold(history(count,edit),now);

test('a complete elapsed day of 4/4 observations passes',()=>{
  const r=hold(97);
  assert.equal(r.verdict,'PASS');assert.equal(r.run.count,97);assert.equal(r.lastBreak,null);
});
test('96 observations do not pass before 24 hours have elapsed',()=>{
  const r=hold(96);
  assert.equal(r.verdict,'UNKNOWN');assert.equal(r.run.count,96);assert.match(r.reason,/96 of 96 observations over 23\.98 of 24 h/);
});
test('one observation below 4/4, or one Unavailable panel, restarts the window',()=>{
  for(const bad of [{live:3},{live:0},{unavailable:1},{live:3,expected:3}]){
    const r=hold(97,i=>i===50?bad:{});
    assert.equal(r.verdict,'FAIL',JSON.stringify(bad));assert.equal(r.run.count,46);assert.equal(r.below,1);
  }
  assert.equal(hold(148,i=>i===50?{live:3}:{}).verdict,'PASS','a full clean day after the break passes');
});
test('a failed probe is UNKNOWN and restarts the window',()=>{
  const r=hold(97,i=>i===50?{fail:true}:{});
  assert.equal(r.verdict,'UNKNOWN');assert.equal(r.unknown,1);assert.equal(r.below,0);assert.equal(r.run.count,46);
});
test('missing observations are UNKNOWN; a single skipped one is already a gap',()=>{
  const r=hold(97,i=>({skip:i===50}));
  assert.equal(r.verdict,'UNKNOWN');assert.equal(r.lastBreak.reason,'no observation for 1800 s');assert.equal(r.run.count,46);
});
test('in-flight zeros are neither an outage nor a pass',()=>{
  const r=hold(97,()=>({inFlight:1}));
  assert.equal(r.verdict,'UNKNOWN');assert.equal(r.below,0);assert.equal(r.unknown,0);
  assert.equal(r.run.count,97);assert.equal(r.run.inFlightScrapes,97);assert.match(r.reason,/in-flight/);
});
test('in-flight zeros before the clean run do not taint it',()=>{
  assert.equal(hold(148,i=>i<50?{inFlight:1}:i===50?{fail:true}:{}).verdict,'PASS');
});
test('a zero after a completed result is a failure, not in flight',()=>{
  const h=history(97),success=h.data.result[0].values;success[50*15+10][1]='0';
  const r=evaluateHold(h,end(97));
  assert.equal(r.verdict,'UNKNOWN');assert.equal(r.run.count,46);assert.equal(r.lastBreak.reason,'result changed after completion');
});
test('stale and future exports are UNKNOWN',()=>{
  assert.equal(hold(97,undefined,T0+96*STEP+1199).verdict,'PASS');
  assert.match(hold(97,undefined,T0+96*STEP+1200).reason,/1200 s old/);
  assert.match(hold(97,undefined,T0).reason,/newer than/);
});
test('zero samples and absent series are UNKNOWN',()=>{
  assert.equal(hold(0,undefined,T0).verdict,'UNKNOWN');
  const h=history(97);h.data.result=h.data.result.filter(s=>s.metric.__name__!=='brief_reader_unavailable_panels');
  const r=evaluateHold(h,end(97));assert.equal(r.verdict,'UNKNOWN');assert.equal(r.run.count,0);
});
test('ambiguous, partial or malformed exports are refused',()=>{
  const twice=history(97);twice.data.result.push(twice.data.result[0]);
  assert.throws(()=>evaluateHold(twice,end(97)),/more than one/);
  assert.throws(()=>evaluateHold({...history(97),warnings:['partial']},end(97)),/partial/);
  assert.throws(()=>evaluateHold({status:'error'},end(97)),/range response/);
  const nan=history(97);nan.data.result[2].values[3][1]='NaN';
  assert.throws(()=>evaluateHold(nan,end(97)),/unreadable/);
  assert.throws(()=>evaluateHold(history(97),NaN),/evaluation time/);
});
test('the command exits 0 for PASS, 1 for FAIL and 2 for UNKNOWN',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'reader-hold-')),script=resolve(import.meta.dirname,'../scripts/check-reader-hold.mjs');
  try{
    const at=new Date(end(97)*1000).toISOString();
    for(const [name,body,code] of [['pass',JSON.stringify(history(97)),0],['fail',JSON.stringify(history(97,i=>i===96?{live:3}:{})),1],['unknown',JSON.stringify(history(3)),2],['broken','{',2]]){
      const file=join(dir,name+'.json');await writeFile(file,body);
      assert.equal(spawnSync(process.execPath,[script,file,'--at',at]).status,code,name);
    }
    assert.equal(spawnSync(process.execPath,[script]).status,2,'usage');
  }finally{await rm(dir,{recursive:true,force:true});}
});
