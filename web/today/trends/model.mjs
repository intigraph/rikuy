import {GRAPH,item} from '../knowledge/model.mjs';

const HOUR=3600000,DAY=24*HOUR;
const date=at=>new Date(at).toISOString().slice(0,10);

function instant(value){
  if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value))return NaN;
  const ms=Date.parse(value);
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,19)===value.slice(0,19)?ms:NaN;
}

// Only decoded Needs you reads enter this model. Retain the evidence for
// contributors, never the options, decision text or full board.
function sample(view,at){
  if(!Array.isArray(view?.rows)||view.rows.length>425||typeof view.incomplete!=='boolean')return;
  const ids=new Set(),age={rows:[],partial:view.incomplete||view.facts>=400},
    risk={rows:[],partial:age.partial};
  let earliest=Infinity;
  for(const row of view.rows){
    const {id,title,revision,modified,status,created,due}=item(row,at);
    if(ids.has(id)||!['open','blocked','in_progress','hooked','deferred'].includes(status)||
       !(instant(modified)<=at))return;
    ids.add(id);
    const proof={id,title,revision,modified,created,status,due,owner:row.owner};
    const deadline=instant(due?.length===10?due+'T00:00:00Z':due);
    if(status==='blocked'||deadline<at)risk.rows.push(proof);
    else if(due!=null&&!Number.isFinite(deadline))risk.partial=true;

    if(status!=='open')continue;
    if(row.answerChecked!==true){age.partial=true;continue;}
    if(row.decision||row.decided)continue;
    const start=instant(created);
    if(!(start<=at)){age.partial=true;continue;}
    if(start<earliest){earliest=start;age.rows=[];}
    if(start===earliest)age.rows.push(proof);
  }
  risk.value=risk.rows.length;
  age.value=age.rows.length?(at-earliest)/3600000:0;
  for(const metric of [age,risk])if(metric.partial&&!metric.rows.length)metric.value=null;
  return {at,age,risk};
}

const scope='needs-you/v1';
function requireValid(ok){
  if(!ok)throw new Error('Invalid daily trend evidence');
}
function fields(value,names){
  requireValid(value&&Object.keys(value).length===names.length&&names.every(k=>Object.hasOwn(value,k)));
}
function checkedTime(at,now){
  requireValid(Number.isSafeInteger(at)&&at>=0&&at<=now&&date(at)>=date(now-6*DAY));
}

// Deployment calls this once per fresh decoded read, at its actual check time.
export function captureDaily(view,at,now=Date.now()){
  checkedTime(at,now);
  requireValid(Array.isArray(view?.rows)&&!view.stale&&Number.isInteger(view.facts)&&view.facts>=view.rows.length&&view.facts<=425);
  for(const row of view.rows){
    requireValid(typeof row.answerChecked==='boolean'&&Number.isSafeInteger(row.revision));
    validateDates(row);
  }
  const point=sample(view,at);
  requireValid(point);
  const oldest=new Set(point.age.rows);
  const rows=[...new Set([...oldest,...point.risk.rows])].map(row=>({
    id:row.id,revision:row.revision,modified:row.modified,status:row.status,
    created:row.created??null,due:row.due??null,oldest:oldest.has(row)
  }));
  const result={at,rows,agePartial:point.age.partial,riskPartial:point.risk.partial};
  decodeDaily(result,now);
  return result;
}

function validateDates({created,modified,due}){
  requireValid(typeof modified==='string'&&modified.length<=35&&
    (created==null||created.length<=35&&instant(created)<=instant(modified))&&
    (due==null||typeof due==='string'&&due.length<=35&&Number.isFinite(instant(due.length===10?due+'T00:00:00Z':due))));
}

function decodeDaily(entry,now){
  fields(entry,['at','rows','agePartial','riskPartial']);
  const {at,rows,agePartial,riskPartial}=entry;
  checkedTime(at,now);
  requireValid(Array.isArray(rows)&&rows.length<=425&&typeof agePartial==='boolean'&&typeof riskPartial==='boolean');
  const contributors=rows.map(row=>{
    fields(row,['id','revision','modified','status','created','due','oldest']);
    const {id,revision,modified,created,due,oldest}=row;
    requireValid(typeof id==='string'&&id.length<=128&&Number.isSafeInteger(revision)&&
      typeof oldest==='boolean'&&created!==undefined&&due!==undefined);
    validateDates({created,modified,due});
    return {...row,item:new URL('/item/'+id,GRAPH).href,title:id,answerChecked:oldest};
  });
  // Recompute values from contributors only. Coverage is attested by the
  // producer over the full read, including checks on non-contributing rows.
  const point=sample({rows:contributors,incomplete:false},at);
  requireValid(point&&point.age.rows.length===rows.filter(r=>r.oldest).length&&
    new Set([...point.age.rows,...point.risk.rows]).size===rows.length);
  for(const [metric,partial] of [[point.age,agePartial],[point.risk,riskPartial]]){
    metric.partial=partial;
    if(!metric.rows.length)metric.value=partial?null:0;
  }
  return {...point,daily:true};
}

export function dailySeries(samples,now=Date.now()){
  decodeSeries(samples,now);
  return {version:1,scope,samples};
}

function decodeSeries(samples,now){
  requireValid(Array.isArray(samples)&&samples.length<=7);
  const seen=new Map();
  for(const entry of samples){
    const point=decodeDaily(entry,now),day=date(point.at);
    requireValid(!seen.has(day));
    seen.set(day,point);
  }
  return seen;
}

function restore(series,now){
  if(series==null)return new Map();
  try{
    fields(series,['version','scope','samples']);
    requireValid(series.version===1&&series.scope===scope);
    return decodeSeries(series.samples,now);
  }catch{return new Map();}
}

// Scheduled observations stay anchored to their capture times. Page reads
// can fill today when the deployment has no observation for it.
export function observations(series){
  let history;
  return (view,at,stale,now=Date.now())=>{
    history??=restore(series,now);
    const days=Array.from({length:7},(_,i)=>date(now-(6-i)*DAY));
    for(const key of history.keys())if(!days.includes(key))history.delete(key);
    const last=history.get(days[6]);
    if(!last?.daily&&view&&Number.isSafeInteger(at)&&at<=now&&at>=now-DAY&&date(at)===days[6]&&(!last||last.at<at)){
      let point;
      try{point=sample(view,at);}catch{/* Invalid evidence leaves a gap. */}
      if(point)history.set(days[6],point);
      else history.delete(days[6]);
    }
    const latest=history.get(days[6]);
    if(latest&&!latest.daily&&latest.at===at)latest.stale=!!stale;
    return days.map(day=>({day,...history.get(day)}));
  };
}

export const duration=ms=>Math.floor(ms/HOUR)+' h '+Math.floor(ms%HOUR/60000)+' min';

// Real captures are never exactly a day apart. Use the complete sample
// nearest to 24 hours earlier, within an hour. It can fall two UTC dates back
// when checks straddle midnight. Without one, return the sample that explains why.
function dayEarlier(days,key){
  const current=days.at(-1),miss=p=>Math.abs(current.at-p.at-DAY);
  const near=days.slice(0,-1).filter(p=>miss(p)<=HOUR).sort((a,b)=>miss(a)-miss(b));
  return near.find(p=>['complete','zero'].includes(dayState(p,key)))??near[0]??days.at(-2);
}

// A change needs two fresh, complete samples. Otherwise name the first gap
// so the reader can tell a missing sample from stale or partial evidence.
// Both check times are returned whenever two samples were considered.
export function comparison(days,key,visitAt){
  const current=days.at(-1);
  const before=visitAt==null?dayEarlier(days,key):days.find(p=>p.at===visitAt);
  if(!before)return {gap:'no sample at last visit'};
  const checks=before.at<current.at?{from:before.at,to:current.at}:{};
  return {...checks,...outcome(before,current,key,visitAt)};
}

function outcome(before,current,key,visitAt){
  for(const p of [before,current]){
    if(!p[key])return {gap:'no sample '+p.day};
    if(p.stale)return {gap:p.day+' stale'};
    if(p[key].partial||p[key].value==null)return {gap:p.day+' partial'};
  }
  if(!(before.at<current.at))return {gap:'last visit not before latest sample'};
  const apart=current.at-before.at;
  if(visitAt==null&&Math.abs(apart-DAY)>HOUR)
    return {gap:'samples '+duration(apart)+' apart, '+(apart<DAY?'under 23 h':'over 25 h')};
  return {delta:current[key].value-before[key].value};
}

export const change=(days,key,visitAt)=>comparison(days,key,visitAt).delta??null;
export const changeGap=(days,key,visitAt)=>comparison(days,key,visitAt).gap??null;

// Each day is exactly one of these, so zero never stands in for a gap.
export function dayState(point,key){
  const metric=point[key];
  if(!metric)return 'missing';
  if(point.stale)return 'stale';
  if(metric.partial)return 'partial';
  return metric.value===0?'zero':'complete';
}

// Who holds the at-risk work. Daily samples carry no owner, so only the current
// read can answer, at its own check time. An owner the source did not record is
// unassigned; one that cannot be read is UNKNOWN. Neither is a person.
export function riskOwners(view,at,stale,now=Date.now()){
  let point;
  if(view&&Number.isSafeInteger(at)&&at<=now)try{point=sample(view,at);}catch{/* Invalid evidence names no owner. */}
  if(!point)return {state:'missing'};
  const {risk}=point,groups=new Map();
  for(const row of risk.rows){
    const last=typeof row.owner==='string'?row.owner.trim().split('/').at(-1):'';
    const kind=row.owner==null?'none':last?'named':'unknown';
    const key=kind==='named'?'named '+row.owner.trim():kind;
    if(!groups.has(key))groups.set(key,{kind,name:{none:'unassigned',unknown:'owner UNKNOWN'}[kind]??last,rows:[]});
    groups.get(key).rows.push(row);
  }
  // Work without a known owner comes first, then the owner holding most of it.
  const order=['none','unknown','named'];
  const owners=[...groups.values()].sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind)||b.rows.length-a.rows.length||a.name.localeCompare(b.name));
  return {at,partial:risk.partial,owners,rows:owners.flatMap(o=>o.rows),
    state:dayState({risk,stale:!!stale||at<now-DAY},'risk')};
}
