import {split} from '../split.mjs';
import {heldParams,heldDefinition} from '../split-board.mjs';
import {Unknown} from '../knowledge/model.mjs';
import {storedRows} from '../stored-query.mjs';
import {sourceControl,itemTitle,sourceTitle} from '../asks/model.mjs';
const safeInt=(x,min=0)=>Number.isSafeInteger(x)&&x>=min;
const agentName=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(x);
export function decodeHead(body,definition,now=Date.now(),watermark={}){
  // The writer's host is a deployment setting, never part of the shipped query.
  if(typeof definition.host!=='string'||!definition.host)throw new Unknown('Held-work writer host is not configured');
  if(definition.rowCap!==2||definition.maxAgeSeconds!==1800)throw new Unknown('Lifecycle evidence bound changed');
  const rows=storedRows(body,definition,{});
  if(rows.length!==1||typeof rows[0].payload!=='string'||new TextEncoder().encode(rows[0].payload).length>65536)throw new Unknown('No bounded lifecycle head observed');
  const raw=rows[0].payload;
  let head;try{head=JSON.parse(raw);}catch{throw new Unknown('Malformed lifecycle head');}
  if(head?.contract!=='shantytown-owned-work-head/v1'||head.source!==definition.producer||head.host!==definition.host||!safeInt(head.revision,1)||!safeInt(head.state_revision)||typeof head.complete!=='boolean'||!safeInt(head.source_agents,1)||head.source_agents>100||!Array.isArray(head.agents)||head.agents.length>head.source_agents||head.complete&&head.agents.length!==head.source_agents)throw new Unknown('Lifecycle scope or coverage changed');
  if(watermark.revision>head.revision||watermark.revision===head.revision&&watermark.raw!==raw)throw new Unknown('Older or conflicting lifecycle head replay');
  const seen=new Set(),facts=new Set(),versions=new Map(),states=[];
  for(const entry of head.agents){
    if(entry?.contract!=='shantytown-owned-work/v1'||!agentName(entry.agent)||!safeInt(entry.revision,1)||entry.revision>head.state_revision||typeof entry.generation!=='string'||!entry.generation||entry.generation.length>128||!['live','stopped','ceiling','expired'].includes(entry.state)||typeof entry.observed_at!=='number'||!Number.isFinite(entry.observed_at)||entry.observed_at<0||entry.observed_at*1000>now+300000||typeof entry.fact!=='string'||!entry.fact.startsWith(definition.onto+'owned-work-')||!/^[0-9a-f]{64}$/.test(entry.fact.slice((definition.onto+'owned-work-').length))||seen.has(entry.agent)||facts.has(entry.fact))throw new Unknown('Invalid lifecycle observation');
    if((watermark.versions?.get(entry.agent)??-1)>entry.revision)throw new Unknown('Older agent revision replay');
    seen.add(entry.agent);facts.add(entry.fact);versions.set(entry.agent,entry.revision);
    const expired=entry.state==='expired'||now>=entry.observed_at*1000+definition.maxAgeSeconds*1000;
    states.push({...entry,status:expired?'UNKNOWN':entry.state,expired,owner:definition.principalPrefix+entry.agent});
  }
  if(watermark.versions&&[...watermark.versions.keys()].some(agent=>!seen.has(agent))&&head.complete)throw new Unknown('Lifecycle owner coverage disappeared');
  Object.assign(watermark,{revision:head.revision,raw,versions:new Map([...(watermark.versions||[]),...versions])});
  return {headRevision:head.revision,states,complete:head.complete&&states.every(s=>!s.expired),pending:head.source_agents-head.agents.length,unknown:states.filter(s=>s.expired).length};
}
// One-shot job identities (raptor-3f9a1c, and the older eph-merge-*, eph-review-*, ...) finish and stop
// by design. The words are fixed; tests/economics.test.mjs keeps this list and JOB_NAME equal.
export const PLAIN_JOB=/^(?:rex|raptor|trike|brachio|dilo|galli|compy|para|stego|ptera|spino|pachy|ankylo|cory|cerato|mamen|edmo|apato)-[0-9a-f]{6}$/;
export const ephemeralAgent=agent=>/^eph-/.test(agent)||PLAIN_JOB.test(agent);
export const HELD_COLLAPSE_OWNERS=5;
// Owners with stopped, ceiling or expired evidence, split into those holding
// board work (rendered) and the rest (one count line). Expired stays UNKNOWN.
export function heldSummary(view,at=Date.now()){
  const uncertain=s=>s.state==='expired'||at>=s.observed_at*1000+1800000;
  const owners=view.states.filter(s=>s.state==='stopped'||s.state==='ceiling'||s.state==='expired');
  const holders=[],quiet=[];
  for(const owner of owners){const rows=view.rows.filter(row=>row.owner===owner.owner);(rows.length?holders:quiet).push({...owner,rows,uncertain:uncertain(owner)});}
  return {owners:owners.length,holders,quiet:quiet.length,quietEphemeral:quiet.filter(s=>ephemeralAgent(s.agent)).length,unknown:view.pending+view.states.filter(uncertain).length,collapsed:holders.length>HELD_COLLAPSE_OWNERS};
}
export function ownerBatches(view){
  // Expired stop observations remain visible as UNKNOWN, never confirmed stopped.
  const owners=view.states.filter(s=>s.state==='stopped'||s.state==='ceiling'||s.state==='expired').map(s=>s.owner).sort();
  const result=[];
  for(let start=0;start<owners.length;start+=20){const selected=owners.slice(start,start+20),params={};for(let i=0;i<20;i++)params['owner'+i]=selected[i]||'urn:shantytown:no-owner:'+i;result.push({owners:selected,params});}
  return result;
}
export function decodeWork(body,definition,owners){
  if(definition.projection!=='board'||definition.rowCap!==50||definition.maxPages!==2||!Array.isArray(body?.rows)||body.rows.length>50||!safeInt(body.tx)||typeof body.truncated!=='boolean'||body.multi_valued_rows!==0)throw new Unknown('Invalid held-work projection');
  if(body.truncated&&(!body.next_after||body.rows.length!==50||body.next_after.graph!==definition.graph||body.next_after.entity!==body.rows.at(-1).entity))throw new Unknown('Incomplete held-work projection');
  const allowed=new Set(owners),seen=new Set();
  const rows=body.rows.map(row=>{
    const c=row.columns,owner=c?.assignee?.iri,id=typeof row.entity==='string'&&row.entity.startsWith(definition.itemPrefix)?row.entity.slice(definition.itemPrefix.length):'';
    if(!/^aegis-[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(id)||row.graph!==definition.graph||!allowed.has(owner)||row.multi!==false||row.key_plain!==true||!definition.key_in.includes(row.key)||!safeInt(c?.priority)||c.priority>4||typeof c.updated!=='string'||!Number.isFinite(Date.parse(c.updated))||seen.has(id))throw new Unknown('Foreign or malformed held-work projection row');
    seen.add(id);return {id,item:row.entity,owner,priority:c.priority,status:row.key,modified:c.updated};
  });
  return {rows,more:body.truncated,nextAfter:body.next_after,tx:body.tx};
}
export function heldReader({request,endpoint,head,host,work,control,now=()=>Date.now()}){
  const watermark={},scope={...head,host};
  return async(_body,signal)=>{
    const ask=(definition,params={},cap=262144)=>request(endpoint+'/ask',{body:{name:definition.name,params},signal,refresh:definition===control?false:undefined,cap});
    const view=decodeHead(await ask(head,{},131072),scope,now(),watermark);
    sourceControl(await ask(control,{},16384),control);
    if(split){
      const owners=ownerBatches(view).flatMap(batch=>batch.owners);
      if(!owners.length)return {...view,rows:[],more:false,tx:null};
      const def=heldDefinition(work),params=heldParams(owners),seen=new Set();
      const rows=storedRows(await ask(def,params),def,params).map(({item,owner,priority,status,modified})=>{
        const id=item?.startsWith(work.itemPrefix)?item.slice(work.itemPrefix.length):'';
        if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(id)||seen.has(id)||!owners.includes(owner)||
          !work.key_in.includes(status)||! /^[0-4]$/.test(String(priority))||!Number.isFinite(Date.parse(modified)))throw new Unknown('Invalid held work');
        seen.add(id);
        return {id,item,owner,priority:Number(priority),status,modified};
      });
      return {...view,rows,more:false,tx:null};
    }
    // Restart only the projection, once, under the original panel deadline.
    // Never carry a cursor or a row across transactions.
    snapshot: for(let attempt=0;attempt<2;attempt++){
      const rows=[],seen=new Set();let more=false,tx;
      for(const batch of ownerBatches(view)){
        let after;
        for(let page=0;page<work.maxPages;page++){
          const payload={action:'rows',name:work.projection,graph:work.graph,key_in:work.key_in,where:{assignee:batch.owners.map(iri=>({iri}))},columns:work.columns,limit:work.rowCap};
          if(after)payload.after=after;
          signal?.throwIfAborted();
          const part=decodeWork(await request(endpoint+'/projections',{body:payload,signal,cap:262144}),work,batch.owners);
          if(tx!==undefined&&tx!==part.tx)continue snapshot;tx=part.tx;
          for(const row of part.rows){if(seen.has(row.id))throw new Unknown('Conflicting owner work across pages');seen.add(row.id);rows.push(row);}
          if(!part.more)break;
          after=part.nextAfter;if(page===work.maxPages-1)more=true;
        }
      }
      return {...view,rows,more,tx};
    }
    throw new Unknown('Held-work projection changed again; restart required');
  };
}
// Held-work titles: the board projection carries no title, so each row reads it
// through the Needs-you item point read. Cached by item@modified (an edited item is
// re-read, an unchanged one is not), at most `limit` in flight, each timed out.
// A failure is kept for failureTtlMs so refreshes do not hammer the reader, then
// retried; it is never replaced by a stand-in title. At most maxReads point reads
// leave this page; past the cap a row's title is "not loaded", not read.
export const HELD_TITLE_READS=40;
export class TitleNotLoaded extends Error{constructor(){super('title not loaded: the per-page title read cap is reached');this.notLoaded=true;}}
export function heldTitleReader({request,endpoint,definition,limit=4,maxReads=HELD_TITLE_READS,timeoutMs=6000,failureTtlMs=300000,now=()=>Date.now()}){
  const cache=new Map(),queue=[];let active=0,reads=0;
  const pump=()=>{
    while(active<limit&&queue.length){
      const {seed,resolve,reject}=queue.shift();active++;
      const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),timeoutMs);
      Promise.resolve().then(()=>request(new URL('/ask',endpoint).href,{body:{name:definition.name,params:{seed}},cap:16384,signal:ctl.signal}))
        .then(body=>itemTitle(body,definition,seed))
        .catch(error=>{throw new Unknown(ctl.signal.aborted?'the title read timed out':error?.message||'the title read failed');})
        .then(resolve,reject).finally(()=>{clearTimeout(timer);active--;pump();});
    }
  };
  return row=>{
    const key=row.item+'@'+row.modified,hit=cache.get(key);
    if(hit&&!(hit.failedAt!==undefined&&now()-hit.failedAt>=failureTtlMs))return hit.pending;
    if(reads>=maxReads)return Promise.reject(new TitleNotLoaded());
    reads++;
    const entry={pending:new Promise((resolve,reject)=>{queue.push({seed:row.item,resolve,reject});pump();})};
    entry.pending.catch(()=>{entry.failedAt=now();});
    cache.set(key,entry);
    return entry.pending;
  };
}

// Held-work titles in batches: the rows a render asks for in one turn are read
// together, up to HELD_TITLE_BATCH seeds per stored-query call, instead of one
// point read per row. Each seed keeps its own result: a seed with no row is
// missing (never an empty title), and a bad row fails only its own seed. The
// cache, failure hold and per-page cap match heldTitleReader.
export const HELD_TITLE_BATCH=16;
const SEED=/^https:\/\/seeds\.local\/item\/aegis-[a-z0-9]+(?:\.[0-9]+)*$/;
// Unused slots repeat the last seed; the query is DISTINCT, so they add no rows.
export const titleParams=(definition,seeds)=>Object.fromEntries(definition.params.map((p,i)=>[p.name,seeds[Math.min(i,seeds.length-1)]]));
export function batchTitles(body,definition,seeds){
  const rows=storedRows(body,definition,titleParams(definition,seeds)),found=new Map(seeds.map(seed=>[seed,[]]));
  for(const row of rows){
    if(!found.has(row.item))throw new Unknown('Foreign row in the batched title read');
    found.get(row.item).push(row);
  }
  return new Map(seeds.map(seed=>{
    const mine=found.get(seed);
    if(!mine.length)return [seed,new Unknown('the item is missing from the batched title read')];
    if(mine.length>1)return [seed,new Unknown('the source record has more than one title')];
    try{return [seed,sourceTitle(mine[0])];}catch(error){return [seed,error];}
  }));
}
export function heldTitleBatchReader({request,endpoint,definition,maxReads=HELD_TITLE_READS,timeoutMs=6000,failureTtlMs=300000,now=()=>Date.now()}){
  if(definition.params.length!==HELD_TITLE_BATCH)throw new Unknown('Batched title read changed');
  const cache=new Map();let reads=0,waiting=new Map();
  const send=seeds=>{
    const params=titleParams(definition,seeds),ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),timeoutMs);
    return Promise.resolve().then(()=>request(new URL('/ask',endpoint).href,{body:{name:definition.name,params},cap:65536,signal:ctl.signal}))
      .then(body=>batchTitles(body,definition,seeds))
      .catch(error=>{
        const failure=new Unknown(ctl.signal.aborted?'the title read timed out':error?.message||'the title read failed');
        return new Map(seeds.map(seed=>[seed,failure]));
      })
      .finally(()=>clearTimeout(timer));
  };
  const flush=()=>{
    const batch=waiting;waiting=new Map();
    const seeds=[...batch.keys()];
    for(let at=0;at<seeds.length;at+=HELD_TITLE_BATCH){
      const part=seeds.slice(at,at+HELD_TITLE_BATCH);
      send(part).then(results=>{
        for(const seed of part){
          const result=results.get(seed);
          for(const {resolve,reject} of batch.get(seed))result instanceof Error?reject(result):resolve(result);
        }
      });
    }
  };
  return row=>{
    const key=row.item+'@'+row.modified,hit=cache.get(key);
    if(hit&&!(hit.failedAt!==undefined&&now()-hit.failedAt>=failureTtlMs))return hit.pending;
    if(reads>=maxReads)return Promise.reject(new TitleNotLoaded());
    reads++;
    const entry={pending:new Promise((resolve,reject)=>{
      if(!SEED.test(row.item))return reject(new Unknown('Invalid seed'));
      if(!waiting.size)queueMicrotask(flush);
      if(!waiting.has(row.item))waiting.set(row.item,[]);
      waiting.get(row.item).push({resolve,reject});
    })};
    entry.pending.catch(()=>{entry.failedAt=now();});
    cache.set(key,entry);
    return entry.pending;
  };
}
