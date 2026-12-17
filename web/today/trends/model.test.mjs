import test from 'node:test';
import assert from 'node:assert/strict';
import {GRAPH} from '../knowledge/model.mjs';
import {observations,change} from './model.mjs';

const now=Date.parse('2026-01-02T12:00:00Z'),day=86400000;
function row(n,extra={}){
  const id=GRAPH.split('/').at(-1)+'-example'+n;
  return {id,item:new URL('/item/'+id,GRAPH).href,title:'Example',priority:0,status:'open',
    created:'2025-12-30T00:00:00Z',modified:'2025-12-31T00:00:00Z',revision:2,answerChecked:true,...extra};
}
const view=(...rows)=>({rows,incomplete:false});
const today=v=>observations()(v,now,false,now).at(-1);

test('oldest ties and distinct risk signals exclude answered age and priority alone',()=>{
  const p=today(view(row(1),row(2,{due:'2026-01-01'}),row(3,{status:'blocked'}),
    row(4,{decision:'answered',created:'2020-01-01T00:00:00Z'})));
  assert.equal(p.age.value,84);
  assert.deepEqual(p.age.rows.map(r=>r.id),[row(1).id,row(2).id]);
  assert.deepEqual(p.risk.rows.map(r=>r.id),[row(2).id,row(3).id]);
  assert.equal(p.risk.value,2);
});

test('zero needs complete coverage and missing checks affect only age',()=>{
  assert.equal(today(view()).age.value,0);
  for(const extra of [{answerChecked:false},{created:'2026-02-30T00:00:00Z'},{created:null}]){
    const p=today(view(row(1,extra)));
    assert.equal(p.age.value,null);
    assert.equal(p.risk.value,0);
  }
  assert.equal(today({...view(),incomplete:true}).risk.value,null);
  assert.equal(today({...view(row(1)),facts:400}).age.partial,true);
  for(const bad of [view(row(1),row(1)),view(row(1,{revision:0})),view(row(1,{item:'foreign'})),
    view(...Array.from({length:426},(_,n)=>row(n)))])assert.equal(today(bad).at,undefined);
});

test('seven UTC dates retain observed snapshots only and require an exact fresh baseline',()=>{
  const read=observations();
  const first=read(view(),now-day,false,now-day);
  assert.equal(first[0].day,'2025-12-26');
  assert.equal(change(first,'age'),null);
  const days=read(view(row(1)),now,false,now);
  assert.equal(days.length,7);
  assert.ok(days.slice(0,5).every(p=>!p.age));
  assert.equal(change(days,'age'),84);
  assert.equal(change(read(view(row(1)),now,true,now),'age'),null);
  const stale=read(view(row(1)),now,true,now+day);
  assert.equal(stale[5].stale,true);
  assert.equal(stale[6].age,undefined);
  assert.equal(change(read(view(),now+1,false,now+1),'age'),null);
  assert.ok(read(null,now,true,now+7*day).every(p=>!p.age));
  assert.equal(read(view(),now+1,false,now).at(-1).at,undefined);
});
