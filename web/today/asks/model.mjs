import {abortReason} from '../feed.mjs';
import {askChoices as offered,firstParagraph} from '../ask-choices.mjs';
import {compareRank,queryRows,validatePanel,Unknown,item as sourceItem} from '../knowledge/model.mjs';
// Needs-you (aegis-zmk, Stiwi bsf8 rule 2): EVERY open ASK seed, query-derived.
// An ASK is an explicit ask, a seed with a human-gate label, or an ASK title. No page cut:
// a seed past an arbitrary twentieth was a seed Stiwi never saw.
const TITLE='ASK Stiwi';
export const MAX_UNLABELLED=25;
const text=v=>typeof v==='string'?v.trim():'';
// The item query selects the newest writer comment before we parse it.
// A bad or clipped comment must never reveal an older choice or unlock a card.
const writerChoices=new WeakSet();
export const isWriterChoice=value=>writerChoices.has(value);
// An empty list after OPTIONS and a potentially clipped excerpt must
// remain distinguishable from a source with no OPTIONS field.
function excerpt(value){
  if(typeof value!=='string')return '';
  if(value.length>=280)return value;
  return value.trim()||value;
}
export function choiceEvidence(row){
  const choices={options:excerpt(row.options),rec:firstParagraph(row.rec)};
  if(!row.decided)return choices;
  choices.decision='Decided · details unavailable';
  const body=row.decision;
  if(typeof body!=='string'||body.length>512)return choices;
  const match=/^DECISION \(([^,()]+), via [\w.-]+ Today, (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z)\): option (\d+): (.+)$/.exec(body);
  if(!match)return choices;
  const [,actor,at,index,option]=match;
  const time=Date.parse(at);
  if(actor!==TITLE.slice(4)||!option.trim()||!Number.isSafeInteger(Number(index))||
     !Number.isFinite(time)||new Date(time).toISOString().slice(0,19)!==at.slice(0,19))return choices;
  choices.writerChoice=Object.freeze({item:row.item,revision:Number(row.revision),choice:option.trim(),at});
  writerChoices.add(choices.writerChoice);
  choices.decision=`Decided: ${option.trim()} · ${at}`;
  return choices;
}
// The writer records a decision but never closes its item, so the status cannot
// say that an Ask was answered. Only a readable decision, checked at this exact
// revision, for an option that the card still offers, ends the wait. Later keeps
// the question open. Everything else stays pending.
function confirmed(row){
  const proof=row.writerChoice;
  return isWriterChoice(proof)&&proof.item===row.item&&proof.revision===row.revision&&
    offered(row).choices.some(({action,label})=>action==='choose'&&label===proof.choice);
}
function cards(facts){
  const seeds=new Map();
  for(const r of facts){
    let entry=seeds.get(r.item);
    if(!entry){entry={...r,gates:[],options:'',rec:''};seeds.set(r.item,entry);}
    for(const key of ['kind','unblocks','default','expires','askMetadata'])if(entry[key]!==r[key])throw new Unknown('Conflicting Ask metadata');
    entry.gates.push(r.gate);entry.options||=excerpt(r.options);entry.rec||=firstParagraph(r.rec);
  }
  return [...seeds.values()].sort((a,b)=>a.priority-b.priority||compareRank(a,b)||a.id.localeCompare(b.id));
}
export function titleItems(body,definition){
  return queryRows(body,definition).map(r=>{
    if(typeof r.item!=='string'||!/^https:\/\/seeds\.local\/item\/aegis-[a-z0-9]+(?:\.[0-9]+)*$/.test(r.item)||!String(r.title).startsWith(TITLE))throw new Unknown('Foreign titled ask');
    return r.item;
  });
}
const expand=(definition,seed)=>{
  if(!/^https:\/\/seeds\.local\/item\/aegis-[a-z0-9]+(?:\.[0-9]+)*$/.test(seed))throw new Unknown('Invalid seed');
  return {...definition,params:[],template:definition.template.replaceAll('{seed}',seed)};
};
// body: {asks, titles, items:[{seed, body}], unlabelled} from asksReader.
export function asks(body,definition,now=Date.now()){
  const labelled=validatePanel('asks',queryRows(body.asks,definition.asks),now);
  const have=new Set(labelled.map(r=>r.item)),extra=[];
  const batchRows=body.batchBody?queryRows(body.batchBody,definition.items):null;
  const items=batchRows?body.unlabelled.slice(0,MAX_UNLABELLED).map(seed=>({seed,rows:batchRows.filter(r=>r.item===seed)})):body.items;
  for(const {seed,body:one,rows:batched} of items){
    const rows=(batched||queryRows(one,expand(definition.item,seed))).map(r=>({...r,gate:'ask-title'}));
    if(rows.length!==1||rows[0].item!==seed)throw new Unknown('Titled ask point read changed');
    extra.push(...validatePanel('asks',rows,now));
  }
  const rows=cards([...labelled,...extra]);
  const details=new Map(batchRows?.map(r=>[r.item,r]));
  for(const row of rows){
    const detail=details.get(row.item)??row;
    row.answerChecked=details.has(row.item)&&Number(detail.revision)===row.revision;
    if(detail.decided&&Number(detail.revision)===row.revision)Object.assign(row,choiceEvidence(detail));
    else delete row.decision;
  }
  for(const seed of body.unlabelled.slice(0,MAX_UNLABELLED))if(!have.has(seed)&&!rows.some(r=>r.item===seed))throw new Unknown('Titled ask missing from Needs-you');
  // The list queries stop one row short of their validation caps. At
  // exactly LIMIT there is no evidence that the last match was returned.
  const incomplete=body.unlabelled.length>MAX_UNLABELLED||
    body.asks.rows.length===definition.asks.rowCap-1||
    (body.titleCount!==undefined&&body.titleCount===definition.titles.rowCap-1);
  // rows are pending. Decided Asks stay readable, and an edit to one is read again.
  const pending=[],decided=[];
  for(const row of rows)(confirmed(row)?decided:pending).push(row);
  return {rows:pending,decided,feedItems:rows.map(row=>row.item),incomplete,facts:labelled.length+extra.length};
}
// OPTIONS/REC excerpts for one Ask, read on demand when its card is opened: the
// list query (daily_brief_asks_v6) no longer extracts them for every row.
export function askChoices(body,definition,seed){
  const rows=queryRows(body,expand(definition,seed));
  if(rows.length!==1||rows[0].item!==seed)throw new Unknown('Ask choices point read changed');
  return choiceEvidence(rows[0]);
}
// Title for one seed through the same bounded point read (daily_brief_ask_item_v5,
// LIMIT 2 by IRI). A missing or blank schema:name is an error, never a stand-in.
export function itemTitle(body,definition,seed){
  const rows=queryRows(body,expand(definition,seed));
  if(rows.length!==1||rows[0].item!==seed)throw new Unknown('item point read changed');
  return sourceTitle(rows[0]);
}
// The same title rule for a point read and a batched read.
export function sourceTitle(row){
  const title=text(row.title);
  if(!title)throw new Unknown('the source record has no title');
  if(title.length>500)throw new Unknown('the source title exceeds its bound');
  return title;
}
// Cached by item and revision, so an edited Ask is re-read and an unchanged one is not.
export function askChoicesReader({request,endpoint,definition,timeoutMs=6000}){
  const cache=new Map();
  return (seed,revision)=>{
    const key=seed+'@'+revision;
    if(!cache.has(key)){
      const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),timeoutMs);
      const pending=Promise.resolve().then(()=>request(new URL('/ask',endpoint).href,{body:{name:definition.name,params:{seed}},cap:16384,signal:ctl.signal}))
        .then(body=>askChoices(body,definition,seed))
        .finally(()=>clearTimeout(timer));
      pending.catch(()=>cache.delete(key));
      cache.set(key,pending);
    }
    return cache.get(key);
  };
}
export function later(body,definition,now=Date.now()){
  return queryRows(body,definition).map(r=>{
    const row=sourceItem(r,now);row.priority=Number(row.priority);
    if(!Number.isInteger(row.priority)||row.priority<0||row.priority>4)throw new Unknown('Invalid later item');
    return row;
  });
}
export function sourceControl(body,definition){
  const rows=queryRows(body,definition);
  if(rows.length!==1||rows[0].item!=='https://seeds.local/item/aegis-blh.1'||!Number.isSafeInteger(Number(rows[0].revision))||Number(rows[0].revision)<1)throw new Unknown('Populated Seeds control missing');
}
export function asksReader({request,endpoint,control,definitions,batch=batchChoicesReader({request,endpoint,definition:definitions.items}),onCycle=()=>{}}){
  return async(_body,signal,refresh=false)=>{
    const read=async(path,options,cap)=>{
      if(signal.aborted)throw new Unknown('Read cycle cancelled');
      const ctl=new AbortController(),abort=()=>ctl.abort(signal.reason);signal.addEventListener('abort',abort,{once:true});
      const timer=setTimeout(()=>ctl.abort(abortReason('deadline')),6000);
      try{return await request(new URL(path,endpoint).href,{...options,cap,refresh,signal:ctl.signal});}
      finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
    };
    sourceControl(await read('/ask',{body:{name:control.name,params:{}}},16384),control);
    onCycle();
    // Independent after source control. Both still use the page queue.
    const [asksBody,titlesBody]=await Promise.all([
      read('/ask',{body:{name:definitions.asks.name,params:{}}},262144),
      read('/ask',{body:{name:definitions.titles.name,params:{}}},65536)
    ]);
    const labelled=new Set((asksBody.rows||[]).map(r=>r.item));
    const unlabelled=titleItems(titlesBody,definitions.titles).filter(seed=>!labelled.has(seed));
    batch.refresh();
    // A failed batch leaves labelled cards visible with UNKNOWN choices.
    let found;try{found=await batch.rows(refresh);}catch{found=null;}
    return {asks:asksBody,items:[],unlabelled,titleCount:titlesBody.rows.length,batchBody:found?.response};
  };
}

// One batch per reader cycle; rejected/missing evidence never triggers point reads.
export function batchChoicesReader({request,endpoint,definition,timeoutMs=6000}){
  let pending;
  const load=(refresh=false)=>{
    if(!pending){
      const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(abortReason('deadline')),timeoutMs);
      pending=Promise.resolve().then(()=>request(new URL('/ask',endpoint).href,{body:{name:definition.name,params:{}},cap:262144,refresh,signal:ctl.signal}))
        .then(body=>{
          const rows=queryRows(body,definition),found=new Map();
          for(const row of rows){
            if(typeof row.item!=='string'||!/^https:\/\/seeds\.local\/item\/aegis-[a-z0-9]+(?:\.[0-9]+)*$/.test(row.item)||found.has(row.item)||!Number.isSafeInteger(Number(row.revision))||Number(row.revision)<1)throw new Unknown('Ambiguous Ask batch');
            if(typeof row.options!=='string'||row.options.length>280||typeof row.rec!=='string'||row.rec.length>240)throw new Unknown('Invalid Ask excerpts');
            found.set(row.item,row);
          }
          found.response=body;
          return found;
        }).finally(()=>clearTimeout(timer));
    }
    return pending;
  };
  const read=async(seed,revision)=>{
    const row=(await load()).get(seed);
    if(!row||Number(row.revision)!==Number(revision))throw new Unknown('Ask batch item missing or changed');
    return choiceEvidence(row);
  };
  read.rows=load;
  read.refresh=()=>{pending=undefined;};
  return read;
}

export function batchRequestReader({request,endpoint,definition,timeoutMs=6000}){
  let pending;
  const read=()=>{
    if(!pending){
      const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(abortReason('deadline')),timeoutMs);
      pending=Promise.resolve().then(()=>request(new URL('/ask',endpoint).href,{body:{name:definition.name,params:{}},cap:262144,signal:ctl.signal}))
        .then(body=>({graph:definition.graph,rows:queryRows(body,definition)})).finally(()=>clearTimeout(timer));
    }
    return pending;
  };
  read.refresh=()=>{pending=undefined;};
  return read;
}
