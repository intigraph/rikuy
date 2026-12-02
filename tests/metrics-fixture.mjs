export const layoutRows=(screen,panels)=>panels.map((panel,position)=>({layout:'https://example.test/layout/'+screen,slot:'https://example.test/slot/'+panel,screen,version:'1',validFrom:'2020-01-01T00:00:00Z',validUntil:'2100-01-01T00:00:00Z',panel,position:String(position)}));
import {QUERIES,ROW_LIMITS} from '../web/today/metrics/model.mjs';
export const params={start:'2026-11-01T00:00:00Z',end:'2026-11-08T00:00:00Z',repository:'example/service'};
export const sources=Object.fromEntries(Object.entries(QUERIES).map(([key,name])=>[key,{
  definition:{name,template:'SELECT ?synthetic WHERE { VALUES ?synthetic { "'+key+'" } }',params:[],rowCap:ROW_LIMITS[key]+1},
  params:{},coverageVerified:true,
  admission:{registrationTag:'synthetic-only',sha:'a'.repeat(40),runsMs:Array(10).fill(1),rollback:'disable reader'}
}]));
// Synthetic definitions have no parameters. Window fields are supplied to the
// model separately below; real deployment definitions render their own params.
for(const key of ['deployments','restore','steps','delivered']){
  sources[key].params={...params};
  sources[key].definition.params=Object.keys(params).map(name=>({name,type:'text'}));
}
sources.board.fields={day:'day',created:'created',closed:'closed'};
export const data={
  deployments:[{outcome:'succeeded',deployments:'14'},{outcome:'failed',deployments:'1'},{outcome:'rolledback',deployments:'1'}],
  steps:[{change:'https://example.test/change/1',opened:'2026-11-02T00:00:00Z',merged:'2026-11-02T01:00:00Z'}],
  delivered:[{change:'https://example.test/change/1',mergedAt:'2026-11-02T01:00:00Z',deployedAt:'2026-11-02T02:00:00Z'}],
  restore:[{firstFailedAt:'2026-11-03T00:00:00Z',restoredAt:'2026-11-03T00:30:00Z',failedAttempts:'2'}],
  board:Array.from({length:7},(_,i)=>({day:'2026-11-'+String(i+2).padStart(2,'0'),created:'40',closed:'30'})),
  asks:[{item:'https://example.test/ask/1',gate:'human'},{item:'https://example.test/ask/1',gate:'decision'},{item:'https://example.test/ask/2',gate:'human'}],
  layout:layoutRows('metrics',['asks','delivery','throughput'])
};
export const results=Object.fromEntries(Object.entries(data).map(([key,rows])=>[key,{query:QUERIES[key],sparql:sources[key].definition.template,rows,count:rows.length,truncated:false}]));
