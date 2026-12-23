import {boardRows} from '../split-board.mjs';
import {boardGraphs} from '../projection-metrics.mjs';

const DAY=86400000,WEEK=7*DAY;
const action='https://schema.org/Action';
const dimensions=['created','closed'];
const natural=n=>Number.isSafeInteger(n)&&n>=0;
function requireEvidence(ok){
  if(!ok)throw Error('Incomplete weekly projection');
}
function windowBounds({start,end}){
  const [a,b]=[start,end].map(value=>{
    const t=Date.parse(value);
    requireEvidence(typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)&&
      Number.isFinite(t)&&new Date(t).toISOString().slice(0,19)===value.slice(0,19));
    return t;
  });
  requireEvidence(a<b&&b-a<=63*DAY);
  const monday=Math.floor(a/DAY)*DAY-((new Date(a).getUTCDay()+6)%7)*DAY;
  return {a,b,monday};
}

// Each certificate covers one graph at one transaction. Both columns must
// share that transaction, including the reads of the second graph.
export function weeklyRequests({start,end}){
  windowBounds({start,end});
  return boardGraphs.flatMap(graph=>dimensions.map(column=>({
    action:'aggregate',name:'board_items',graph,max_groups:64,
    group_by:{column,bucket:'day'},since:{column,at:start},until:{column,at:end},
    ...(column==='created'?{certificate:{class:action,unique:['identifier']}}:{})
  })));
}

export function weeklyProjection(parts,params){
  const {a,b,monday}=windowBounds(params);
  requireEvidence(Array.isArray(parts)&&parts.length===boardGraphs.length*2);
  const tx=parts[0]?.tx;
  requireEvidence(natural(tx));
  const rows=emptyWeeks(params,tx);
  for(let i=0;i<parts.length;i++){
    const part=parts[i],column=dimensions[i%2],cert=parts[i-i%2]?.certificate;
    const ids=cert?.unique?.identifier;
    requireEvidence(cert?.scope==='graph'&&cert.class===action&&cert.tx===tx&&
      natural(cert.rows)&&cert.members===cert.rows&&cert.members_without_key===0&&
      cert.rows_without_class===0&&cert.key_not_plain===0&&
      ids?.missing===0&&ids.duplicated===0&&ids.not_plain===0);
    // Aggregates cannot prove cross-graph DISTINCT if the second
    // graph contains Actions, even when the observed dates differ.
    if(i>=2)requireEvidence(cert.members===0);
    requireEvidence(part?.tx===tx&&part.truncated===false&&part.multi_valued_rows===0&&
      natural(part.total)&&part.total<=cert.rows&&Array.isArray(part.groups)&&part.groups.length<=64);
    const days=new Set();
    let sum=0;
    for(const {value,n,plain} of part.groups){
      const day=Date.parse(value+'T00:00:00Z');
      requireEvidence(plain===true&&natural(n)&&n>0&&!days.has(value)&&Number.isFinite(day)&&
        new Date(day).toISOString().slice(0,10)===value&&day+DAY>a&&day<b);
      days.add(value);
      const week=rows[Math.floor((day-monday)/WEEK)];
      week[column]+=n;
      week.evidence[column].push({day:value,count:n});
      sum+=n;
    }
    requireEvidence(sum===part.total);
  }
  return rows;
}

function emptyWeeks(params,tx){
  const {a,b,monday}=windowBounds(params);
  return Array.from({length:Math.ceil((b-monday)/WEEK)},(_,i)=>({
    week_start:new Date(monday+i*WEEK).toISOString(),created:0,closed:0,
    evidence:{tx,start:params.start,end:params.end,
      from:new Date(Math.max(a,monday+i*WEEK)).toISOString(),
      until:new Date(Math.min(b,monday+(i+1)*WEEK)).toISOString(),
      created:[],closed:[]}
  }));
}

export function weeklySplit(body,params){
  const {monday}=windowBounds(params),rows=emptyWeeks(params,null);
  for(const {kind,key,n} of boardRows(body,params,true).groups){
    const week=rows[Math.floor((Date.parse(key+'T00:00:00Z')-monday)/WEEK)];
    week[kind]+=n;
    week.evidence[kind].push({day:key,count:n});
  }
  return rows;
}
