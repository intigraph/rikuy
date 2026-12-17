import {readFile} from 'node:fs/promises';
import {sources as metrics,results} from './metrics-fixture.mjs';
import {layoutRows} from './layout-fixture.mjs';
import {weeklyRequests} from '../web/today/metrics/weekly.mjs';
import {renderStored} from '../web/today/stored-query.mjs';
import {WATCHES,watchDefinition,expandedWatch} from '../web/today/knowledge/watches.mjs';

const load=async path=>JSON.parse(await readFile(new URL(path+'.json',import.meta.url)));
export const layout=await load('../queries/rikuy-layout-v1');
const files=['asks/control','asks/query','asks/titles','asks/items','asks/requests','later/query','priorities/query',
  'pace/query','held/head','held/titles','recently-deferred/query'];
const defs=await Promise.all(files.map(file=>load('../web/today/'+file)));
export const sources={...metrics,asks:{...metrics.asks,definition:defs.find(d=>d.name==='daily_brief_asks_v6')}};
export const panels=['needs-you','overview','changes','other-decisions','deferred','watches','later','held','spend'];
const head=defs.find(d=>d.name==='daily_brief_held_head_v1'),watch=watchDefinition(WATCHES[0]);
const work=await load('../web/today/held/work');
const graph=work.graph,id=graph.split('/').at(-1)+'-fixture',item=work.itemPrefix+id;
const modified=new Date(Date.now()-60000).toISOString();
const agent={agent:'worker',state:'stopped',revision:1,contract:'shantytown-owned-work/v1',generation:'generation-1',
  observed_at:Math.floor(Date.parse(modified)/1000),fact:head.onto+'owned-work-'+(1).toString().padStart(64,'0')};
const rowsByName={
  rikuy_layout_v1:layoutRows('today',panels),
  daily_brief_watch_semweb_v1:[{run:head.onto+'run',episode:head.onto+'episode',checked:modified,runDate:modified.slice(0,10)}],
  daily_brief_source_control_v3:[{item:defs.find(d=>d.name==='daily_brief_source_control_v3').template.match(/<([^>]+\/item\/[^>]+)>/)[1],revision:1}],
  daily_brief_priorities_v4:[{kind:'item',item,id,title:'Synthetic priority',priority:0,status:'open',revision:1,modified}],
  daily_brief_held_head_v1:[{payload:JSON.stringify({contract:'shantytown-owned-work-head/v1',source:head.producer,host:head.host,
    revision:1,state_revision:1,complete:true,source_agents:1,agents:[agent]})}],
  daily_brief_held_titles_v1:[{item,title:'Synthetic held title'}]
};

export function projection(body){
  const snapshot={tx:42,truncated:false,multi_valued_rows:0};
  const row={graph,entity:item,key:'open',key_plain:true,multi:false};
  if(body.name==='board')return {...snapshot,rows:[{...row,columns:{assignee:{iri:head.principalPrefix+agent.agent},priority:0,updated:modified}}]};
  if(body.graph){
    const index=weeklyRequests(sources.board.params).findIndex(p=>p.graph===body.graph&&p.group_by.column===body.group_by.column);
    return results.board[index];
  }
  if(body.action==='rows')return {...snapshot,rows:[{...row,columns:{identifier:id,title:'Synthetic priority',priority:0,created:modified},
    plain:{identifier:true,title:true,priority:false,created:false}}]};
  const groups=body.group_by==='key'?[{graph,value:'open',plain:true,n:1}]:[];
  return {...snapshot,groups,total:groups.length};
}

export function answer({name,params}){
  const metric=Object.values(results).find(r=>r.query===name);
  if(metric&&!params.screen&&name!=='daily_brief_asks_v6')return metric;
  const def=[...defs,layout,watch].find(d=>d.name===name);
  if(!def)throw Error('Unexpected startup query '+name);
  const rows=rowsByName[name]??[];
  const sparql=def===watch?expandedWatch(def,params):renderStored(def,params);
  return {query:name,sparql,rows,count:rows.length,truncated:false};
}
