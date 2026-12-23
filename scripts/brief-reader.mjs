// Server only. Mount behind the brief's access controls, outside static assets.
import {readFileSync} from 'node:fs';
import {renderStored} from '../web/today/stored-query.mjs';
import {explicitDataset} from '../web/today/split.mjs';
import {boardDefinition,heldDefinition} from '../web/today/split-board.mjs';
import {sourceControl} from '../web/today/asks/model.mjs';
import {recordQueries} from '../web/today/record-reader.mjs';
import {activityParams,paceParams} from '../web/today/pace/model.mjs';
import {readerDefinitions,renderReaderQuery,NATIVE_PROVENANCE_NS} from '../web/deck/reader.mjs';

const load=file=>JSON.parse(readFileSync(new URL('../web/'+file+'.json',import.meta.url)));
const control=load('today/asks/control'),work=load('today/held/work');
const files=['asks/query','asks/titles','asks/item','asks/items','asks/requests',
  'changes/query','held/head','held/titles','later/query','priorities/query',
  'recently-deferred/query','pace/query','pace/closes','pace/merges','pace/releases'];
const counts=boardDefinition(),weekly=boardDefinition(true),held=heldDefinition(work);
const definitions=[control,counts,weekly,held,...files.map(file=>load('today/'+file))];
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
function check(ok){if(!ok)throw Error('Reader evidence UNKNOWN');}

async function json(message,cap,signal){
  check(/^application\/json(?:;|$)/i.test(message.headers.get('content-type')));
  const stream=message.body.getReader(),chunks=[];
  let size=0;
  const abort=()=>{void stream.cancel().catch(()=>{});};
  signal.throwIfAborted();
  signal.addEventListener('abort',abort,{once:true});
  try{
    for(;;){
      const {value,done}=await stream.read();
      signal.throwIfAborted();
      if(done)break;
      size+=value.length;
      check(size<=cap);
      chunks.push(value);
    }
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
  }finally{signal.removeEventListener('abort',abort);void stream.cancel().catch(()=>{});}
}

function render(def,params,now){
  check(exact(params,def.params.map(p=>p.name)));
  if(def.graphPrefix||def.graphs){
    const end=def.kind?Date.parse(params.until):Date.parse(params.since)+86400000;
    check(Math.abs(now-end)<=300000);
    const expected=(def.kind?activityParams:paceParams)(end,def);
    check(Object.keys(expected).every(k=>params[k]===expected[k]));
  }else for(const [key,value] of Object.entries(params)){
    check(typeof value==='string');
    if(def===held){
      check(value.startsWith(work.principalPrefix)&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(value.slice(work.principalPrefix.length)));
    }else if(key.startsWith('seed')){
      check(value.startsWith(work.itemPrefix)&&/^[a-zA-Z0-9._-]{1,128}$/.test(value.slice(work.itemPrefix.length)));
    }else check(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)&&Number.isFinite(Date.parse(value)));
  }
  if(params.start){
    const days=def===weekly?63:def===counts?31:def.name.includes('changes')?1:7;
    const span=Date.parse(params.end)-Date.parse(params.start);
    check(span>0&&span<=days*86400000);
  }
  const query=renderStored(explicitDataset(def,params),params);
  check(def===counts||def===weekly||query.includes('GRAPH <'+def.graph+'>')||def.headIRI||def.graphPrefix||def.graphs);
  return query;
}

export function briefReader({mode='legacy',origin,token,boundary,knowledge=load('knowledge/query-definitions'),fetcher=fetch,now=Date.now}={}){
  if(mode==='legacy')return null;
  check(mode==='split'&&new URL(origin).protocol==='https:'&&new URL(origin).origin===origin&&typeof token==='string'&&/^\S+$/.test(token));
  const catalog=new Map(definitions.map(d=>[d.name,d]));
  for(const panel of ['next','asks','dependencies','epics','closes','coverage']){
    const def=knowledge[panel];
    check(def.name==='daily_brief_'+panel+'_v2'&&def.graph===knowledge.coverage.graph);
    catalog.set(def.name,def);
  }
  const deck=boundary?readerDefinitions(boundary,NATIVE_PROVENANCE_NS):{};
  return async request=>{
    const signal=AbortSignal.any([request.signal,AbortSignal.timeout(6000)]);
    const headers={'Cache-Control':'no-store'};
    let status=400;
    try{
      const url=new URL(request.url);
      check(request.method==='POST'&&!url.search&&['/query','/ask'].includes(url.pathname));
      const body=await json(request,16384,signal);
      let query,def,cap;
      if(url.pathname==='/query'){
        check(exact(body,['query'])&&typeof body.query==='string');
        const entity=[...body.query.matchAll(/<([^>]+)>/g)].find(m=>m[1].startsWith(work.itemPrefix))?.[1];
        const index=recordQueries(entity).indexOf(body.query);
        check(index>=0);
        query=body.query;cap=index?26:100;
      }else{
        check(exact(body,['name','params'])&&object(body.params));
        def=catalog.get(body.name);
        if(def){
          query=render(def,body.params,now());
          cap=def.rowCap-1;
          if(def.graphPrefix&&!def.kind||def.name.includes('recently_deferred'))cap++;
        }else{
          def=[deck.item,deck.request].find(d=>d?.name===body.name);
          check(def&&exact(body.params,Object.keys(def.params)));
          if(def===deck.item)check(body.params.seed.startsWith(boundary.itemPrefix));
          check(Object.values(body.params).every(v=>!String(v).includes('$')));
          query=renderReaderQuery(def,body.params);
          cap=def.cap-1;
        }
      }
      status=502;
      async function select(query,limit){
        const response=await fetcher(origin+'/query',{method:'POST',redirect:'error',credentials:'omit',cache:'no-store',signal,
          headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','X-Quipu-Client':'daily-brief'},
          body:JSON.stringify({query})});
        check(response.status===200&&!response.redirected);
        const data=await json(response,262144,signal);
        check(data.truncated===false&&Array.isArray(data.rows)&&data.rows.every(object)&&data.rows.length===data.count&&data.count<=limit);
        check(!data.error&&!data.partial&&!data.refused&&!data.unknown&&!data.incomplete);
        for(const key of ['complete','ok','success'])check(!(key in data)||data[key]===true);
        for(const key of ['warnings','errors'])check(!(key in data)||Array.isArray(data[key])&&!data[key].length);
        for(const key of ['status','state'])check(!(key in data)||['OK','COMPLETE'].includes(data[key]));
        return {rows:data.rows,count:data.count,truncated:false};
      }
      const result=await select(query,cap);
      if(def)Object.assign(result,{query:def.name,sparql:query});
      if(def===control)sourceControl(result,control);
      // A graph-existence marker in pace is not evidence of a populated source.
      if(!result.count||def?.kind&&result.rows.every(r=>r.record==='coverage')){
        check(def!==counts&&def!==weekly&&!def?.headIRI&&def!==knowledge.coverage&&!def?.cap);
        const graph=def?.graphPrefix?body.params.monthNow:def?.graph;
        if(graph&&graph!==control.graph){
          const proof=await select('SELECT ?s WHERE { GRAPH <'+graph+'> { ?s ?p ?o } } LIMIT 1',1);
          check(proof.count===1&&proof.rows[0].s);
        }else{
          const proof=await select(control.template,1);
          sourceControl({...proof,query:control.name,sparql:control.template},control);
        }
      }
      const text=JSON.stringify(result);
      check(!text.includes(token)&&Buffer.byteLength(text)<=262144&&!signal.aborted);
      return new Response(text,{headers:{...headers,'Content-Type':'application/json'}});
    }catch{return Response.json({error:'UNKNOWN'},{status,headers});}
  };
}
