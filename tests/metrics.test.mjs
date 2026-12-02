import test from 'node:test';
import assert from 'node:assert/strict';
import {deploymentMetrics,leadTime,restoreTime,weeklyRows,metricsView,QUERIES} from '../web/today/metrics/model.mjs';
import {readMetrics} from '../web/today/metrics/reader.mjs';
import {params,sources,results,data,layoutRows} from './metrics-fixture.mjs';
test('six outputs equal synthetic stored-query inputs, with record order',()=>{
  const v=metricsView(results,sources);
  assert.deepEqual(v.errors,{});
  assert.equal(v.frequency.value,2);assert.equal(v.lead.value,2);assert.equal(v.failure.value,12.5);assert.equal(v.restore.value,30);assert.equal(v.asks.value,2);
  assert.deepEqual(v.weeks,[{week:'2026-11-02',created:280,closed:210,days:7,partial:false}]);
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
test('Metrics typed unknown panels fall back without rendering their IDs',()=>{
  const rows=layoutRows('metrics',['delivery','throughput','unknown']);
  const view=metricsView({...results,layout:{...results.layout,rows}},sources);
  assert.equal(view.layout.reason,'unknown panel id');
  assert.deepEqual(view.layout.panels,['delivery','throughput','asks']);
});
test('weekly aggregation labels partial weeks and never invents missing days',()=>{
  const fields=sources.board.fields;
  assert.deepEqual(weeklyRows(data.board.slice(0,2),fields),[{week:'2026-11-02',created:80,closed:60,days:2,partial:true}]);
  assert.throws(()=>weeklyRows([...data.board,data.board[0]],fields));
  assert.throws(()=>weeklyRows([{day:'2026-02-31',created:1,closed:1}],fields));
  assert.throws(()=>weeklyRows(data.board,null));
});
test('public config never calls transport; incomplete admission never calls transport',async()=>{
  let reads=0;const request=async()=>{reads++;throw Error('unexpected read');};
  await readMetrics({request});assert.equal(reads,0);
  const previous=globalThis.location;globalThis.location={origin:'https://example.test'};
  try{
    await readMetrics({enabled:true,origin:'https://example.test',sources:{asks:{...sources.asks,admission:null}},request});assert.equal(reads,0);
    await assert.rejects(readMetrics({enabled:true,origin:'https://other.test',request}));
    const v=await readMetrics({enabled:true,origin:'https://example.test',sources,request:async(url,options)=>{
      reads++;assert.equal(url,'https://example.test/ask');assert.equal(options.cap,131072);assert.ok(options.signal);return results[Object.keys(QUERIES).find(k=>QUERIES[k]===options.body.name)];
    }});
    assert.equal(reads,7);assert.equal(v.asks.value,2);assert.equal(v.lead.value,2);
  }finally{globalThis.location=previous;}
});
