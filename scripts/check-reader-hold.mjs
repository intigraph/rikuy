// Offline 24-hour reader hold check over one exported Prometheus range
// response. It makes no request. PASS needs an unbroken run of 4/4
// observations; a probe error, a gap or stale data is UNKNOWN, never a pass.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

export const EXPECTED=4,MIN_OBSERVATIONS=96,WINDOW_S=86400,MAX_AGE_S=1200;
const PREFIX='brief_reader_';
const FIELDS={probe_success:'success',probe_timestamp_seconds:'observedAt',live_sources:'live',expected_sources:'expected',unavailable_panels:'unavailable'};
const iso=s=>new Date(s*1000).toISOString();

// One row per scrape instant, oldest first.
export function scrapes(response){
  const data=response?.data;
  if(response?.status!=='success'||data?.resultType!=='matrix'||!Array.isArray(data.result))throw Error('expected a successful Prometheus range response');
  if(response.warnings?.length)throw Error('the range response carries warnings and may be partial');
  const rows=new Map(),seen=new Set();
  for(const series of data.result){
    const name=series.metric?.__name__??'',field=name.startsWith(PREFIX)&&FIELDS[name.slice(PREFIX.length)];
    if(!field)continue;
    if(seen.has(field))throw Error(`more than one ${name} series; export exactly one probe`);
    seen.add(field);
    for(const [at,value] of series.values){
      const number=value===''?NaN:Number(value);
      if(!Number.isFinite(at)||!Number.isFinite(number))throw Error(`unreadable ${name} sample`);
      if(!rows.has(at))rows.set(at,{at});
      rows.get(at)[field]=number;
    }
  }
  return [...rows.values()].sort((a,b)=>a.at-b.at);
}

const complete=r=>r.success===1&&[r.live,r.expected,r.unavailable].every(Number.isInteger);

// Scrapes repeat one probe attempt until the next. Collapse them to a single
// observation: ok, below, or unknown. Zeros seen before the completed result of
// the same attempt are in flight; a zero after it, or with no result, is a failure.
export function observations(rows){
  const groups=new Map();
  for(const row of rows){
    if(!Number.isFinite(row.observedAt))continue;
    if(!groups.has(row.observedAt))groups.set(row.observedAt,[]);
    groups.get(row.observedAt).push(row);
  }
  return [...groups].sort(([a],[b])=>a-b).map(([at,group])=>{
    const first=group.findIndex(complete),unknown=(reason,inFlight=0)=>({at,state:'unknown',reason,inFlight});
    if(first<0)return unknown(group.every(r=>r.success===0)?'probe reported no completed result':'incomplete probe metrics');
    const lead=group.slice(0,first),done=group.slice(first),value=done[0];
    if(lead.some(r=>r.success!==0))return unknown('incomplete probe metrics');
    if(done.some(r=>!complete(r)||['live','expected','unavailable'].some(k=>r[k]!==value[k])))return unknown('result changed after completion');
    const ok=value.expected===EXPECTED&&value.live===EXPECTED&&value.unavailable===0;
    return {at,state:ok?'ok':'below',reason:ok?null:`${value.live}/${value.expected} live, ${value.unavailable} Unavailable`,inFlight:lead.length};
  });
}

// Any break restarts the window, so only the trailing clean run can pass.
export function evaluateHold(response,now){
  if(!Number.isFinite(now))throw Error('evaluation time is required');
  const rows=scrapes(response),all=observations(rows);
  let run=[],lastBreak=null,previous=null;
  for(const o of all){
    if(previous&&o.at-previous.at>MAX_AGE_S){lastBreak={at:o.at,state:'unknown',reason:`no observation for ${o.at-previous.at} s`};run=[];}
    if(o.state==='ok')run.push(o);
    else {lastBreak={at:o.at,state:o.state,reason:o.reason};run=[];}
    previous=o;
  }
  const lastScrape=rows.at(-1)?.at??null,elapsed=run.length?Math.max(0,Math.min(now,lastScrape)-run[0].at):0;
  const inFlight=run.reduce((n,o)=>n+o.inFlight,0);
  const result={verdict:'UNKNOWN',reason:'',observations:all.length,below:all.filter(o=>o.state==='below').length,unknown:all.filter(o=>o.state==='unknown').length,
    run:{count:run.length,elapsedSeconds:Math.floor(elapsed),from:run.length?iso(run[0].at):null,to:run.length?iso(run.at(-1).at):null,inFlightScrapes:inFlight},
    lastBreak:lastBreak&&{...lastBreak,at:iso(lastBreak.at)}};
  const say=(verdict,reason)=>({...result,verdict,reason});
  if(!all.length)return say('UNKNOWN','no reader observations in the export');
  if(all.at(-1).at>now||lastScrape>now)return say('UNKNOWN','the export is newer than the evaluation time');
  if(now-all.at(-1).at>=MAX_AGE_S)return say('UNKNOWN',`the last observation is ${Math.floor(now-all.at(-1).at)} s old`);
  if(run.length<MIN_OBSERVATIONS||elapsed<WINDOW_S)return say(lastBreak?.state==='below'?'FAIL':'UNKNOWN',
    `clean run has ${run.length} of ${MIN_OBSERVATIONS} observations over ${(elapsed/3600).toFixed(2)} of 24 h`+(lastBreak?`; last break: ${lastBreak.reason}`:''));
  if(inFlight)return say('UNKNOWN',`${inFlight} in-flight zero scrapes in the clean run; the probe must publish completed results only`);
  return say('PASS',`${run.length} consecutive ${EXPECTED}/${EXPECTED} observations with 0 Unavailable`);
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const [file,flag,at]=process.argv.slice(2);
    if(!file||![3,5].includes(process.argv.length)||(flag&&flag!=='--at'))throw Error('usage: node scripts/check-reader-hold.mjs <range.json> [--at <RFC 3339 time>]');
    const result=evaluateHold(JSON.parse(await readFile(file,'utf8')),(flag?Date.parse(at):Date.now())/1000);
    console.log(JSON.stringify(result,null,2));
    process.exitCode={PASS:0,FAIL:1,UNKNOWN:2}[result.verdict];
  }catch(error){console.error(`UNKNOWN: ${error.message}`);process.exitCode=2;}
}
