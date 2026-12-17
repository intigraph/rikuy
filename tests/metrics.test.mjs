import test from 'node:test';
import assert from 'node:assert/strict';
import {deploymentMetrics,leadTime,restoreTime,weeklyRows,metricsView,QUERIES,weeklyWindow} from '../web/today/metrics/model.mjs';
import {readMetrics} from '../web/today/metrics/reader.mjs';
import {createPageReads} from '../web/today/page-reads.mjs';
const limited=read=>createPageReads({read}).request;
import {params,sources,results,data} from './metrics-fixture.mjs';
test('six outputs equal synthetic stored-query inputs, with record order',()=>{
  const v=metricsView(results,sources);
  assert.deepEqual(v.errors,{});
  assert.equal(v.frequency.value,2);assert.equal(v.lead.value,2);assert.equal(v.failure.value,12.5);assert.equal(v.restore.value,30);assert.equal(v.asks.value,2);
  assert.equal(v.weeks.length,9);assert.equal(v.weeks[0].created,280);assert.equal(v.weeks[8].partial,true);
  assert.deepEqual(v.layout,{panels:['asks','delivery','throughput'],fallback:false});
});
test('missing merge, opening, commit-linked deployment, or open failure stays UNKNOWN',()=>{
  assert.equal(leadTime([],[],params).value,null);
  assert.equal(leadTime([{...data.steps[0],opened:'none'}],data.delivered,params).value,null);
  assert.equal(leadTime(data.steps,[],params).value,null);
  assert.equal(leadTime(data.steps,[{...data.delivered[0],deployedAt:'none'}],params).value,null);
  assert.equal(restoreTime([{...data.restore[0],restoredAt:'open'}],params).value,null);
  assert.equal(deploymentMetrics([],params).frequency.value,null);
  assert.equal(deploymentMetrics([{outcome:'succeeded',deployments:0}],params).failure.value,null);
});
test('malformed, negative, duplicate and out-of-window evidence fails closed',()=>{
  for(const rows of [[{outcome:'new',deployments:1}],[{outcome:'succeeded',deployments:-1}],[...data.deployments,data.deployments[0]]])assert.throws(()=>deploymentMetrics(rows,params));
  assert.throws(()=>leadTime(data.steps,[{...data.delivered[0],deployedAt:'2026-11-01T00:00:00Z'}],params));
  assert.throws(()=>leadTime([...data.steps,...data.steps],data.delivered,params));
  assert.throws(()=>restoreTime([{...data.restore[0],firstFailedAt:'2026-10-01T00:00:00Z'}],params));
});
test('bounded responses, query identity and coverage control independent panels',()=>{
  for(const patch of [{count:99},{truncated:true},{query:'another'},{sparql:'SELECT * {}'},{rows:Array(401).fill(data.asks[0]),count:401}]){
    const v=metricsView({...results,asks:{...results.asks,...patch}},sources);assert.equal(v.asks.value,null);assert.equal(v.frequency.value,2);
  }
  const v=metricsView(results,{...sources,steps:{...sources.steps,coverageVerified:false}});assert.equal(v.lead.value,null);assert.equal(v.failure.value,12.5);
});
test('weekly contract validates windows, ordering, columns and bounds',()=>{
  assert.deepEqual(weeklyWindow(new Date('2026-11-11T12:00:00Z')),{start:'2026-09-14T00:00:00.000Z',end:'2026-11-11T12:00:00.000Z'});
  const p=sources.board.params;
  assert.equal(weeklyRows(data.board,p).length,9);
  for(const rows of [[],data.board.slice(1),[...data.board].reverse(),[...data.board,...data.board],data.board.map(r=>({created:r.created,closed:r.closed})),data.board.map(r=>({...r,created:-1})),data.board.map(r=>({...r,week_start:r.week_start.replace('00:00:00','01:00:00')}))])assert.throws(()=>weeklyRows(rows,p));
  for(const patch of [{rows:data.board.map(({closed,...r})=>r),count:9},{rows:Array(12).fill(data.board[0]),count:12}])assert.equal(metricsView({...results,board:{...results.board,...patch}},sources).weeks,null);
  assert.throws(()=>weeklyRows(data.board,{...p,end:p.start}));
});
test('public config never calls transport; incomplete admission never calls transport',async()=>{
  let reads=0;const request=limited(async()=>{reads++;throw Error('unexpected read');});
  await readMetrics({request});assert.equal(reads,0);
  const previous=globalThis.location;globalThis.location={origin:'https://example.test'};
  try{
    await readMetrics({enabled:true,origin:'https://example.test',sources:{asks:{...sources.asks,admission:null}},request});assert.equal(reads,0);
    await assert.rejects(readMetrics({enabled:true,origin:'https://other.test',request}));
    await assert.rejects(readMetrics({enabled:true,origin:'https://example.test',sources}),/page read limiter/,'a metrics reader with no injected request is refused');
    await assert.rejects(readMetrics({enabled:true,origin:'https://example.test',sources,request:async()=>{reads++;}}),/page read limiter/,'an unlimited transport is refused');
    assert.equal(reads,0);
    let readsBoard=0;
    const v=await readMetrics({enabled:true,origin:'https://example.test',sources,now:new Date(sources.board.params.end),request:limited(async(url,options)=>{
      if(options.body.name==='board_items'){
        assert.equal(url,'https://example.test/projections');
        assert.equal(options.body.since.at,sources.board.params.start);
        return results.board[readsBoard++];
      }
      reads++;assert.equal(url,'https://example.test/ask');assert.equal(options.cap,131072);assert.ok(options.signal);assert.equal(options.deadlineMs,5000);return results[Object.keys(QUERIES).find(k=>QUERIES[k]===options.body.name)];
    })});
    assert.equal(reads,6);assert.equal(readsBoard,4);assert.equal(v.weeks.length,9);assert.equal(v.asks.value,2);assert.equal(v.lead.value,2);
  }finally{globalThis.location=previous;}
});

test('weekly projections reject mixed snapshots, incomplete coverage and possible duplicates',()=>{
  for(const mutate of [
    p=>p.pop(),p=>p[1].tx++,p=>p[2].certificate.tx++,p=>p[0].certificate.members_without_key++,
    p=>p[0].certificate.unique.identifier.duplicated++,p=>p[1].total++,p=>p[0].multi_valued_rows++,
    p=>p[1].truncated=true,p=>p[0].groups.push(p[0].groups[0]),p=>p[1].groups[0].value='2020-01-01',
    p=>p[1].groups[0].plain=false,p=>p[2].certificate.rows=p[2].certificate.members=1,p=>p[2]=structuredClone(p[0])
  ]){
    const board=structuredClone(results.board);
    mutate(board);
    assert.equal(metricsView({...results,board},sources).weeks,null);
  }
  const board=structuredClone(results.board);
  board[0].total-=board[0].groups.shift().n;
  const view=metricsView({...results,board},sources);
  assert.equal(view.weeks[0].created,0);
  assert.equal(view.weeks[0].closed,210);
});

test('weekly evidence retains only contributing certified days and exact UTC bounds',()=>{
  const board=structuredClone(results.board);
  const first=board[0].groups.shift();
  board[0].total-=first.n;
  const weeks=metricsView({...results,board},sources).weeks;
  assert.deepEqual(weeks[0].evidence.created,[]);
  assert.equal(weeks[0].created,0);
  assert.deepEqual(weeks[0].evidence.closed,[{day:first.value,count:210}]);
  assert.equal(weeks[0].evidence.tx,42);
  assert.equal(weeks[0].evidence.from,sources.board.params.start);
  assert.equal(weeks.at(-1).evidence.until,sources.board.params.end);
  for(const week of weeks)for(const key of ['created','closed']){
    assert.equal(week.evidence[key].reduce((sum,b)=>sum+b.count,0),week[key]);
  }
});
