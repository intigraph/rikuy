import test from 'node:test';
import assert from 'node:assert/strict';
import {GRAPH} from '../knowledge/model.mjs';
import {observations,change,changeGap,dayState,captureDaily,dailySeries} from './model.mjs';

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

const capture=(at,...rows)=>captureDaily({...view(...rows),facts:rows.length},at,now);
const reload=series=>observations(JSON.parse(JSON.stringify(series)))(null,now,true,now);

test('seven scheduled checks survive reload without text or invented history',()=>{
  const samples=Array.from({length:6},(_,i)=>capture(now-(6-i)*day));
  samples.push(capture(now,row(1,{due:'2026-01-01',options:'secret'}),
    row(2,{decision:'private'}),row(3,{status:'blocked'})));
  const series=dailySeries(samples,now);
  assert.doesNotMatch(JSON.stringify(series),/secret|private|Example|example2/);
  const days=reload(series);
  assert.equal(days.filter(p=>p.daily).length,7);
  assert.equal(days[0].risk.value,0);
  assert.equal(days[6].age.rows[0].revision,2);
  assert.equal(change(days,'risk'),2);
  assert.equal(change(days,'age',now-3*day),84);
  assert.equal(change(days,'age',now-1),null);
  assert.equal(observations(series)(view(),now+1,false,now+1)[6].risk.value,2);
  samples.splice(5,1);
  assert.equal(change(reload(series),'age'),null);
  assert.equal(reload(series)[5].at,undefined);
});

test('partial snapshots never imply zero or a verified change',()=>{
  const partial=capture(now,row(1,{answerChecked:false}));
  const days=reload(dailySeries([capture(now-day),partial],now));
  assert.equal(days[6].age.value,null);
  assert.equal(days[6].risk.value,0);
  assert.equal(change(days,'age'),null);
  assert.equal(change(days,'risk'),0);
  assert.equal(change(reload(dailySeries([capture(now-day-1),partial],now)),'risk'),null);
});

test('invalid deployments fail closed and bad captures cannot be published',()=>{
  const entry=capture(now,row(1)),proof=entry.rows[0];
  const series=dailySeries([entry],now);
  for(const bad of [{version:2},{scope:'other'},{samples:[entry,entry]},{samples:Array(8).fill(entry)},
    ...[{at:now+1},{at:now-7*day},{agePartial:0},{rows:[proof,proof]},{rows:Array(426).fill(proof)},
      ...[{revision:0},{id:'foreign'},{created:'2025-02-30T12:00:00Z'},{modified:'2027-01-01T00:00:00Z'},
        {due:'bad'},{decision:'text'},{oldest:false}].map(fields=>({rows:[{...proof,...fields}]}))
    ].map(fields=>({samples:[{...entry,...fields}]}))]){
    assert.ok(reload({...series,...bad}).every(p=>!p.age));
  }
  for(const rows of [[row(1),row(1)],[row(1,{due:'invalid'})],[row(1,{revision:0})]]){
    assert.throws(()=>capture(now,...rows));
  }
  assert.throws(()=>capture(now+1));
  assert.throws(()=>captureDaily({...view(),facts:0,stale:true},now,now));
});

test('each day is zero, complete, partial, stale or missing and an unknown change names its gap',()=>{
  const read=observations();
  read({...view(),incomplete:true},now-2*day,true,now-2*day);
  read(view(),now-day,false,now-day);
  const days=read(view(row(1,{answerChecked:false})),now,false,now);
  assert.deepEqual(days.slice(-4).map(p=>dayState(p,'age')),['missing','stale','zero','partial']);
  assert.deepEqual(days.slice(-4).map(p=>dayState(p,'risk')),['missing','stale','zero','zero']);
  assert.equal(changeGap(days,'age'),'2026-01-02 partial');
  assert.equal(change(days,'risk'),0);
  assert.equal(changeGap(days,'risk'),null);
  assert.equal(changeGap(days,'risk',now-day+1),'no sample at last visit');
  assert.equal(dayState(today(view(row(1))),'age'),'complete');
  const empty=observations()(view(),now,false,now);
  assert.equal(changeGap(empty,'age'),'no sample 2026-01-01');
  assert.equal(changeGap(observations()(view(),now,true,now),'risk'),'no sample 2026-01-01');
  const jitter=observations();
  jitter(view(),now-day-1,false,now-day-1);
  const late=jitter(view(),now,false,now);
  assert.equal(changeGap(late,'risk'),'samples not 24 h apart');
  assert.equal(change(late,'risk'),null);
  const stale=observations();
  stale(view(),now-day,false,now-day);
  assert.equal(changeGap(stale(view(),now,true,now),'risk'),'2026-01-02 stale');
});
