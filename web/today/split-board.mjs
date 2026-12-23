import {SEEDS} from './record-reader.mjs';
import {storedRows} from './stored-query.mjs';
import {boardGraphs} from './projection-metrics.mjs';

const prefixes=`PREFIX s: <https://schema.org/> PREFIX seed: <${SEEDS}>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>`;
const statuses=['open','hooked','in_progress','blocked','deferred'];
const literals=values=>values.map(v=>JSON.stringify(v)).join(' ');
function requireProof(ok){if(!ok)throw Error('Board coverage UNKNOWN');}
function count(n){
  requireProof(/^(0|[1-9]\d*)$/.test(String(n))&&Number.isSafeInteger(Number(n)));
  return Number(n);
}

// One SELECT per panel. Count joined rows too so a multi-valued field
// cannot silently increase a group total. Empty graphs need a summary row.
export function boardDefinition(weekly=false){
  const arms=[];
  for(const graph of boardGraphs){
    const g='<'+graph+'>';
    arms.push(`{ SELECT (${g} AS ?g) ("coverage" AS ?kind)
      (COUNT(DISTINCT ?item) AS ?members) (COUNT(DISTINCT ?id) AS ?ids)
      (COUNT(*) AS ?joined) (COUNT(?ok) AS ?valid)
      WHERE { GRAPH ${g} {
        { ?item a s:Action } UNION { ?item seed:status ?state FILTER NOT EXISTS { ?item a s:Action } }
        OPTIONAL { ?item s:identifier ?id }
        OPTIONAL { ?item s:name ?title }
        OPTIONAL { ?item seed:priority ?p }
        OPTIONAL { ?item seed:status ?status }
        OPTIONAL { ?item s:dateCreated ?created }
        OPTIONAL { ?item s:endTime ?closed }
        BIND(IF(EXISTS { ?item a s:Action } && datatype(?id)=xsd:string &&
          datatype(?title)=xsd:string && datatype(?status)=xsd:string &&
          datatype(?p)=xsd:integer && ?p>=0 && ?p<=4 &&
          datatype(?created)=xsd:dateTime && STRENDS(STR(?created),"Z") &&
          (!BOUND(?closed) || (datatype(?closed)=xsd:dateTime && STRENDS(STR(?closed),"Z"))),
          1,1/0) AS ?ok)
      } } }`);
    if(!weekly)arms.push(`{ SELECT (${g} AS ?g) ("active" AS ?kind) ?key (COUNT(*) AS ?n)
      WHERE { GRAPH ${g} { VALUES ?key { ${literals(statuses)} } ?item a s:Action ; seed:status ?key } }
      GROUP BY ?key }`);
    for(const kind of ['created','closed']){
      const priority=!weekly&&kind==='closed';
      arms.push(`{ SELECT (${g} AS ?g) ("${kind}" AS ?kind) ?key ${priority?'?priority':''} (COUNT(*) AS ?n)
        WHERE { GRAPH ${g} {
          ?item a s:Action ; s:${kind==='created'?'dateCreated':'endTime'} ?at .
          ${priority?'?item seed:priority ?priority .':''}
          ${weekly?'':'FILTER NOT EXISTS { ?item s:keywords "inbox" }'}
          FILTER(?at>=xsd:dateTime('{start}') && ?at<xsd:dateTime('{end}'))
          BIND(SUBSTR(STR(?at),1,10) AS ?key)
        } } GROUP BY ?key ${priority?'?priority':''} }`);
    }
  }
  return {name:weekly?'brief_weekly_split_v1':'brief_counts_split_v1',rowCap:401,
    params:['start','end'].map(name=>({name,type:'text'})),
    template:prefixes+' SELECT * WHERE { '+arms.join('\nUNION ')+' FILTER(?kind="coverage" || BOUND(?n)) } LIMIT 401'};
}

export function boardRows(body,window,weekly){
  const rows=storedRows(body,boardDefinition(weekly),window);
  const members=new Map(),seen=new Set(),totals=new Map();
  for(const row of rows){
    requireProof(boardGraphs.includes(row.g));
    if(row.kind!=='coverage')continue;
    const n=count(row.members);
    requireProof(!members.has(row.g)&&[row.valid,row.ids,row.joined].every(v=>count(v)===n));
    members.set(row.g,n);
  }
  requireProof(members.size===2&&members.get(boardGraphs[0])>0);
  if(weekly)requireProof(members.get(boardGraphs[1])===0);
  const groups=rows.filter(r=>r.kind!=='coverage');
  for(const row of groups){
    const {g,kind,key}=row;
    if(kind==='active')requireProof(!weekly&&statuses.includes(key));
    else{
      const day=Date.parse(key+'T00:00:00Z');
      requireProof(['created','closed'].includes(kind)&&day<Date.parse(window.end)&&day+86400000>Date.parse(window.start)
        &&new Date(day).toISOString().slice(0,10)===key);
    }
    if(kind==='closed'&&!weekly)requireProof(count(row.priority)<=4);
    else requireProof(row.priority==null);
    const id=JSON.stringify([g,kind,key,String(row.priority)]);
    requireProof(!seen.has(id));seen.add(id);
    row.n=count(row.n);
    const total=(totals.get(g+kind)??0)+row.n;
    requireProof(row.n>0&&total<=members.get(g));totals.set(g+kind,total);
  }
  return {groups,population:[...members.values()].reduce((a,b)=>a+b)};
}

export async function readBoard(request,window,now,signal){
  const body=await request({name:boardDefinition().name,params:window},signal);
  const {groups,population}=boardRows(body,window,false);
  const days=new Map(),active={},totals={active:0,created:0,closed:0};
  for(let at=Date.parse(window.start);at<Date.parse(window.end);at+=86400000){
    const day=new Date(at).toISOString().slice(0,10);
    days.set(day,{day,created:0,closed:0,closed_p0:0,closed_p1:0});
  }
  for(const {kind,key,n,priority} of groups){
    totals[kind]+=n;
    if(kind==='active')active[key]=(active[key]??0)+n;
    else{
      const day=days.get(key);day[kind]+=n;
      if(kind==='closed'&&Number(priority)<2)day['closed_p'+priority]+=n;
    }
  }
  return {tx:null,window,active,active_total:totals.active,created_total:totals.created,closed_total:totals.closed,
    daily_work:[...days.values()],validity_rows:population,checkedAt:now};
}

const owners=Array.from({length:100},(_,i)=>({name:'owner'+i,type:'iri'}));
export function heldParams(values){
  requireProof(values.length>0&&values.length<=owners.length);
  return Object.fromEntries(owners.map(({name},i)=>[name,values[i]??values[0]]));
}
export function heldDefinition(work){
  return {name:'brief_held_split_v1',graph:work.graph,params:owners,rowCap:101,
    template:`${prefixes} SELECT DISTINCT ?item ?owner ?priority ?status ?modified WHERE {
      GRAPH <${work.graph}> {
        VALUES ?owner { ${owners.map(p=>'<{'+p.name+'}>').join(' ')} }
        VALUES ?status { ${literals(work.key_in)} }
        ?item s:agent ?owner ; seed:status ?status .
        OPTIONAL { ?item seed:priority ?priority }
        OPTIONAL { ?item s:dateModified ?modified }
      }
    } ORDER BY ?item LIMIT 101`};
}
