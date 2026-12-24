import test from 'node:test';
import assert from 'node:assert/strict';
import {GRAPH} from '../knowledge/model.mjs';
import {observations,change,changeGap,comparison,dayState,captureDaily,dailySeries,riskOwners} from './model.mjs';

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

test('seven UTC dates retain observed snapshots only and require a fresh baseline',()=>{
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
  assert.equal(change(read(view(),now+1,false,now+1),'age'),0);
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
  assert.equal(change(reload(dailySeries([capture(now-day-1),partial],now)),'risk'),0);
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
  const stale=observations();
  stale(view(),now-day,false,now-day);
  assert.equal(changeGap(stale(view(),now,true,now),'risk'),'2026-01-02 stale');
});

const minute=60000,hour=60*minute;
const blocked=n=>row(n,{status:'blocked'});
// Restore scheduled [time, rows, extra view fields] checks as a deployment would.
const scheduled=(...checks)=>{
  const at=checks.at(-1)[0];
  const samples=checks.map(([when,rows,extra])=>captureDaily({...view(...rows),facts:rows.length,...extra},when,at));
  return observations(dailySeries(samples,at))(null,at,true,at);
};

test('both graphs compare real captures 23 to 25 hours apart and report the checks used',()=>{
  for(const gap of [day,day+7,day-7,23*hour,25*hour]){
    const days=scheduled([now-gap,[]],[now,[row(1),blocked(2)]]);
    assert.deepEqual(comparison(days,'age'),{from:now-gap,to:now,delta:84});
    assert.deepEqual(comparison(days,'risk'),{from:now-gap,to:now,delta:1});
  }
});

test('gaps outside 23 to 25 hours are UNKNOWN with the real gap',()=>{
  for(const [gap,reason] of [[23*hour-minute,'samples 22 h 59 min apart, under 23 h'],[23*hour-1,'samples 22 h 59 min apart, under 23 h'],
    [25*hour+minute,'samples 25 h 1 min apart, over 25 h'],[25*hour+1,'samples 25 h 0 min apart, over 25 h']]){
    const days=scheduled([now-gap,[]],[now,[row(1),blocked(2)]]);
    for(const key of ['age','risk']){
      assert.deepEqual(comparison(days,key),{from:now-gap,to:now,gap:reason});
      assert.equal(change(days,key),null);
    }
  }
});

test('the nearest complete sample wins when two UTC dates fall in range',()=>{
  const midnight=Date.parse('2026-01-02T00:00:00Z');
  const pair=(older,newer,extra)=>scheduled([midnight-day-older,[blocked(1)]],
    [midnight-day+newer,[blocked(1),blocked(2)],extra],[midnight,[blocked(1),blocked(2),blocked(3)]]);
  assert.deepEqual(comparison(pair(30*minute,20*minute),'risk'),{from:midnight-day+20*minute,to:midnight,delta:1});
  assert.deepEqual(comparison(pair(20*minute,30*minute),'risk'),{from:midnight-day-20*minute,to:midnight,delta:2});
  // An incomplete nearer sample is no baseline while a complete one is in range.
  assert.deepEqual(comparison(pair(30*minute,20*minute,{incomplete:true}),'risk'),{from:midnight-day-30*minute,to:midnight,delta:2});
});

test('a partial, stale or missing endpoint keeps the change UNKNOWN',()=>{
  const current=[now,[row(1),blocked(2)]];
  const partial=scheduled([now-day-5,[],{incomplete:true}],current);
  const missing=scheduled([now-2*day,[]],current);
  const incomplete=scheduled([now-day-5,[]],[now,[],{incomplete:true}]);
  for(const key of ['age','risk']){
    assert.equal(changeGap(partial,key),'2026-01-01 partial');
    assert.equal(changeGap(missing,key),'no sample 2026-01-01');
    assert.equal(changeGap(incomplete,key),'2026-01-02 partial');
    for(const days of [partial,missing,incomplete])assert.equal(change(days,key),null);
  }
  const page=observations();
  page(view(),now-day-5,false,now-day-5);
  page(view(),now-day-5,true,now-day);
  assert.equal(changeGap(page(view(),now,false,now),'risk'),'2026-01-01 stale');
  const waiting=observations(dailySeries([captureDaily({...view(),facts:0},now-day,now)],now))(null,now,true,now);
  assert.deepEqual(comparison(waiting,'risk'),{gap:'no sample 2026-01-02'});
});

test('checks either side of UTC midnight compare by elapsed time, not by date',()=>{
  const midnight=Date.parse('2026-01-02T00:00:00Z');
  const crossed=scheduled([midnight-day-10,[]],[midnight+5,[blocked(1)]]);
  assert.equal(crossed[5].at,undefined);
  assert.deepEqual(comparison(crossed,'risk'),{from:midnight-day-10,to:midnight+5,delta:1});
  const adjacent=scheduled([midnight-minute,[]],[midnight+minute,[blocked(1)]]);
  assert.equal(changeGap(adjacent,'risk'),'samples 0 h 2 min apart, under 23 h');
});

test('daylight saving changes in the local zone do not alter the elapsed gap or UTC dates',()=>{
  const zone=process.env.TZ;
  process.env.TZ='America/New_York';
  try{
    for(const [before,after,offsets] of [['2026-03-08T00:00:00.004Z','2026-03-09T00:00:00.009Z',[300,240]],
      ['2026-11-01T00:00:00.004Z','2026-11-02T00:00:00.009Z',[240,300]],
      // Local midnights are 23 and 25 real hours apart, the ends of the range.
      ['2026-03-08T05:00:00Z','2026-03-09T04:00:00Z',[300,240]],['2026-11-01T04:00:00Z','2026-11-02T05:00:00Z',[240,300]]]){
      const from=Date.parse(before),to=Date.parse(after);
      assert.deepEqual([from,to].map(at=>new Date(at).getTimezoneOffset()),offsets);
      const days=scheduled([from,[]],[to,[blocked(1)]]);
      assert.deepEqual(days.slice(-2).map(p=>p.day),[before.slice(0,10),after.slice(0,10)]);
      assert.deepEqual(comparison(days,'risk'),{from,to,delta:1});
    }
  }finally{
    if(zone===undefined)delete process.env.TZ;else process.env.TZ=zone;
  }
});

test('risk owners come from the current at-risk rows, with unowned work first',()=>{
  const found=riskOwners(view(row(1,{owner:'https://example.test/principal/calm'}),
    blocked(2),row(3,{status:'blocked',owner:'https://example.test/principal/alpha'}),
    row(4,{due:'2026-01-01',owner:'https://example.test/principal/beta'}),
    row(5,{status:'blocked',owner:'https://example.test/principal/beta'}),
    row(6,{status:'blocked',owner:{}}),row(7,{status:'blocked',owner:' '})),now,false,now);
  assert.equal(found.state,'complete');
  assert.equal(found.at,now);
  assert.deepEqual(found.owners.map(o=>[o.name,o.rows.length]),[['unassigned',1],['owner UNKNOWN',2],['beta',2],['alpha',1]]);
  assert.equal(found.rows.length,6);
});

test('partial, stale, zero and missing owners never stand in for each other',()=>{
  const owners=(v,at=now,stale=false)=>riskOwners(v,at,stale,now);
  assert.deepEqual(owners(view()),{at:now,partial:false,owners:[],rows:[],state:'zero'});
  assert.equal(owners({...view(),incomplete:true}).state,'partial');
  assert.equal(owners({...view(blocked(1)),incomplete:true}).rows.length,1);
  for(const found of [owners(view(blocked(1)),now,true),owners(view(),now,true),owners(view(),now-day-1)])
    assert.equal(found.state,'stale');
  const both=owners({...view(blocked(1)),incomplete:true},now,true);
  assert.deepEqual([both.state,both.partial],['stale',true]);
  for(const found of [owners(null),owners(undefined,undefined),owners(view(),NaN),owners(view(),now+1),
    owners(view(blocked(1),blocked(1))),owners(view(row(1,{revision:0})))])assert.deepEqual(found,{state:'missing'});
});

test('an owner never enters a daily sample',()=>{
  const entry=capture(now,row(1,{status:'blocked',owner:'https://example.test/principal/private'}));
  assert.doesNotMatch(JSON.stringify(entry),/owner|private/);
});
