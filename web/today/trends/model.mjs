import {item} from '../knowledge/model.mjs';

const DAY=86400000;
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
    const proof={id,title,revision,modified,created,status,due};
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

// Latest observation per UTC day in this page only. Never roll a retained
// read forward to the refresh time, even across midnight.
export function observations(){
  const history=new Map();
  return (view,at,stale,now=Date.now())=>{
    const days=Array.from({length:7},(_,i)=>date(now-(6-i)*DAY));
    for(const key of history.keys())if(!days.includes(key))history.delete(key);
    const last=history.get(days[6]);
    if(view&&Number.isSafeInteger(at)&&at<=now&&at>=now-DAY&&date(at)===days[6]&&(!last||last.at<at)){
      let point;
      try{point=sample(view,at);}catch{/* Invalid evidence leaves a gap. */}
      if(point)history.set(days[6],point);
      else history.delete(days[6]);
    }
    const latest=history.get(days[6]);
    if(latest&&latest.at===at)latest.stale=!!stale;
    return days.map(day=>({day,...history.get(day)}));
  };
}

export function change(days,key){
  const [before,current]=days.slice(-2);
  if(current.at-before.at!==DAY||[before,current].some(p=>p.stale||p[key]?.partial))return null;
  return current[key].value-before[key].value;
}
