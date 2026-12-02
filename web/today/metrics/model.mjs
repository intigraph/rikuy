import {storedRows} from '../stored-query.mjs';
export const PANELS=Object.freeze(['delivery','throughput','asks']);
export const QUERIES=Object.freeze({deployments:'camayoc_dora_deployments',steps:'camayoc_dora_change_steps',delivered:'camayoc_dora_change_deployed',restore:'camayoc_dora_time_to_restore',board:'seeds_board_metrics_v1',asks:'daily_brief_asks_v6',layout:'rikuy_metrics_layout_v1'});
export const ROW_LIMITS=Object.freeze({deployments:3,steps:100,delivered:100,restore:100,board:31,asks:400,layout:1});
const unknown=reason=>({value:null,reason});
const known=(value,unit)=>({value,unit});
const count=v=>{if(!/^(0|[1-9][0-9]*)$/.test(String(v))||!Number.isSafeInteger(Number(v)))throw Error('Invalid count');return Number(v);};
const instant=v=>{if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(v)||!Number.isFinite(Date.parse(v)))throw Error('Missing UTC timestamp');const t=Date.parse(v);if(new Date(t).toISOString().slice(0,19)!==v.slice(0,19))throw Error('Invalid calendar timestamp');return t;};
const median=values=>{const a=[...values].sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
export function panelOrder(record){
  if(record?.version!==1||!Array.isArray(record.panels)||record.panels.length!==PANELS.length||new Set(record.panels).size!==PANELS.length||record.panels.some(p=>!PANELS.includes(p)))return {panels:[...PANELS],fallback:true};
  return {panels:[...record.panels],fallback:false};
}
export function deploymentMetrics(rows,params){
  const start=instant(params.start),end=instant(params.end),days=(end-start)/86400000;
  if(days<=0||days>31)throw Error('Window must be at most 31 days');
  if(!rows.length)return {frequency:unknown('No deployment source rows'),failure:unknown('No deployment source rows')};
  const counts={succeeded:0,failed:0,rolledback:0},seen=new Set();
  for(const r of rows){if(!Object.hasOwn(counts,r.outcome)||seen.has(r.outcome))throw Error('Invalid or duplicate outcome');seen.add(r.outcome);counts[r.outcome]=count(r.deployments);}
  const total=Object.values(counts).reduce((a,b)=>a+b,0);
  if(!Number.isSafeInteger(total))throw Error('Count overflow');
  return {frequency:known(counts.succeeded/days,'deploys/day'),failure:total?known(100*(counts.failed+counts.rolledback)/total,'%'):unknown('No deployments in the verified window')};
}
export function leadTime(steps,delivered,params){
  if(!steps.length)return unknown('No merge source to measure from yet');
  const start=instant(params.start),end=instant(params.end),byChange=new Map(),seen=new Set(),durations=[];
  for(const r of delivered){if(typeof r.change!=='string'||byChange.has(r.change))throw Error('Ambiguous delivery');byChange.set(r.change,r);}
  for(const r of steps){
    if(typeof r.change!=='string'||seen.has(r.change))throw Error('Ambiguous change');seen.add(r.change);
    if(r.opened==='none')return unknown('Opening source is missing');
    const opened=instant(r.opened),merged=instant(r.merged),d=byChange.get(r.change);
    if(merged<start||merged>=end||opened>merged)throw Error('Change outside lifecycle window');
    if(!d||d.deployedAt==='none')return unknown('Commit-linked deployment source is missing');
    if(instant(d.mergedAt)!==merged)throw Error('Merge sources disagree');
    const deployed=instant(d.deployedAt);if(deployed<merged)throw Error('Deployment precedes merge');
    durations.push((deployed-opened)/3600000);
  }
  if(byChange.size!==seen.size)throw Error('Delivery population differs');
  return known(median(durations),'hours · median');
}
export function restoreTime(rows,params){
  if(!rows.length)return unknown('No observed failure streaks');
  const start=instant(params.start),end=instant(params.end),seen=new Set(),durations=[];
  for(const r of rows){
    const failed=instant(r.firstFailedAt);if(failed<start||failed>=end||count(r.failedAttempts)<1||seen.has(r.restoredAt))throw Error('Invalid failure streak');seen.add(r.restoredAt);
    if(r.restoredAt==='open')return unknown('A failure streak remains open');
    const restored=instant(r.restoredAt);if(restored<=failed)throw Error('Invalid restore order');durations.push((restored-failed)/60000);
  }
  return known(median(durations),'minutes · median');
}
// Board field bindings are deployment data: do not guess the live query schema.
// Missing day buckets stay UNKNOWN; only explicit complete seven-day cohorts
// become weekly points. UTC Monday weeks; partial edge weeks are labelled.
export function weeklyRows(rows,fields){
  if(!fields||!['day','created','closed'].every(k=>typeof fields[k]==='string'))throw Error('Board field bindings not admitted');
  const days=new Map(),weeks=new Map();
  for(const row of rows){
    const day=row[fields.day];if(typeof day!=='string'||!/^\d{4}-\d\d-\d\d$/.test(day))throw Error('Invalid day');
    const at=instant(day+'T00:00:00Z');if(new Date(at).toISOString().slice(0,10)!==day||days.has(day))throw Error('Duplicate or invalid day');
    days.set(day,{at,created:count(row[fields.created]),closed:count(row[fields.closed])});
  }
  if(days.size>31)throw Error('Board window overflow');
  for(const d of days.values()){
    const at=d.at-((new Date(d.at).getUTCDay()+6)%7)*86400000,key=new Date(at).toISOString().slice(0,10);
    const w=weeks.get(key)||{week:key,created:0,closed:0,days:0};w.created+=d.created;w.closed+=d.closed;w.days++;weeks.set(key,w);
  }
  return [...weeks.values()].sort((a,b)=>a.week.localeCompare(b.week)).map(w=>({...w,partial:w.days!==7}));
}
export function askCount(rows){
  const ids=new Set();for(const r of rows){if(typeof r.item!=='string'||!r.item)throw Error('Missing Ask identity');ids.add(r.item);}return known(ids.size,'active Asks');
}
// Exact template identity, row/byte/deadline bounds and coverage are required
// before a decoder sees any rows. Every panel fails independently.
export function decodeSource(key,body,source){
  if(source?.definition?.name!==QUERIES[key]||source.coverageVerified!==true||!Number.isSafeInteger(source.definition.rowCap)||source.definition.rowCap<2||source.definition.rowCap>ROW_LIMITS[key]+1)throw Error('Source coverage or definition not admitted');
  return storedRows(body,source.definition,source.params);
}
export function metricsView(results={},sources={}){
  const out={frequency:unknown('Reader not admitted'),lead:unknown('No merge source to measure from yet'),failure:unknown('Reader not admitted'),restore:unknown('Reader not admitted'),weeks:null,asks:unknown('Reader not admitted'),layout:panelOrder(null),errors:{}};
  const rows=key=>decodeSource(key,results[key],sources[key]);
  const attempt=(key,fn)=>{try{fn();}catch{out.errors[key]='Source read or validation failed';}};
  attempt('deployments',()=>Object.assign(out,deploymentMetrics(rows('deployments'),sources.deployments.params)));
  attempt('lead',()=>{out.lead=leadTime(rows('steps'),rows('delivered'),sources.steps.params);if(sources.steps.params.repository!==sources.delivered.params.repository||sources.steps.params.start!==sources.delivered.params.start||sources.steps.params.end!==sources.delivered.params.end)throw Error('Lead windows differ');});
  if(out.errors.lead)out.lead=unknown('Merge and deployment sources did not verify');
  attempt('restore',()=>{out.restore=restoreTime(rows('restore'),sources.restore.params);});
  attempt('board',()=>{out.weeks=weeklyRows(rows('board'),sources.board.fields);});
  attempt('asks',()=>{out.asks=askCount(rows('asks'));});
  attempt('layout',()=>{const r=rows('layout');if(r.length!==1||typeof r[0].layout!=='string')throw Error('Missing layout');out.layout=panelOrder(JSON.parse(r[0].layout));});
  return out;
}
