import {requestBatchKind} from './request-batch.mjs';
import {isWriterChoice} from './asks/model.mjs';
import {ChoiceStore} from './ask-choice-store.mjs';
const receipts=new WeakSet();
export const isChoiceReceipt=value=>receipts.has(value);
const PAUSES=[5,15,30,60,120,300].map(seconds=>seconds*1000),STORE_MS=5000;
const uniqueId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
const usable=record=>record&&['id','item','title','wire'].every(key=>typeof record[key]==='string')&&Number.isSafeInteger(record.revision)&&
  typeof record.option?.text==='string'&&Array.isArray(record.options)&&['waiting','changed','closed'].includes(record.state);

// Optional deployment transport. No configuration means no choice writer.
// A confirmed choice is stored on the phone first and sent after that. The same
// bytes are sent again until a verified receipt arrives, or until the service
// says that the card has changed (409) or takes no such answer (422).
//
// Phases: idle, saving, unsaved, sending, waiting, changed, closed, recorded.
export function makeAskChoiceAdapter({endpoint}, {readerOrigin, onRecorded, fetcher=fetch, timeoutMs=10000, now=()=>new Date().toISOString(), reload=()=>{}, openStore=()=>ChoiceStore.open()}={}) {
  const url=new URL(endpoint),origin=new URL(readerOrigin).origin;
  if(!['http:','https:'].includes(url.protocol)||url.origin!==origin||url.username||url.password||url.hash)throw Error('Choice endpoint must share the reader origin');
  const states=new Map(),watchers=new Set();
  // Keyed by item, not revision: a write advances the revision of its own card.
  const state=({item})=>{
    if(!states.has(item))states.set(item,{phase:'idle',tries:0,nextAt:0,holdUntil:0,startedAt:0,listeners:new Set()});
    return states.get(item);
  };
  const tell=()=>{for(const watcher of [...watchers])watcher();};
  const notify=s=>{for(const listener of [...s.listeners])listener(s);tell();};

  let opened;
  const store=()=>{
    if(!opened){
      let timer;
      const late=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('The storage did not answer.')),STORE_MS);});
      opened=Promise.race([Promise.resolve().then(openStore),late]).finally(()=>clearTimeout(timer));
      opened.catch(()=>{opened=undefined;});
    }
    return opened;
  };
  const keep=async(work)=>{
    try{return await work(await store());}
    catch(error){opened=undefined;throw error;} // A browser can close an idle connection. Open it again next time.
  };

  async function answer(response){
    const reader=response.body.getReader(),chunks=[];let bytes=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>16384)throw Error('Choice response exceeds its budget');chunks.push(value);}}
    finally{await reader.cancel().catch(()=>{});}
    const data=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.length;}
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
  }
  function receipt(body,{item,revision,option}){
    const r=body?.recorded;
    if(r?.item!==item||r.itemRevision!==revision||r.option?.index!==option.index||r.option?.text!==option.text||!/^\d{4}-\d\d-\d\dT/.test(r.at)||!Number.isFinite(Date.parse(r.at))||typeof r.by!=='string'||!/^https?:|^urn:/.test(r.by)||typeof r.record!=='string'||!r.record)throw Error('Choice receipt did not verify');
    Object.freeze(r.option);
    receipts.add(Object.freeze(r));
    return r;
  }
  // One attempt. Never throws: every outcome that proves nothing keeps waiting.
  async function post(record){
    const controller=new AbortController();let timer,late=false,status;
    const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{late=true;controller.abort();reject(Error('Choice recording timed out'));},timeoutMs);});
    try{
      return await Promise.race([(async()=>{
        const response=await fetcher(url.href,{method:'POST',credentials:'same-origin',redirect:'error',headers:{'Content-Type':'application/json'},signal:controller.signal,body:record.wire});
        status=response.status;
        if(status===200)return {recorded:receipt(await answer(response),record)};
        if(status===409)return {state:'changed',reason:''};
        if(status===422){
          const code=(await answer(response).catch(()=>null))?.error;
          return {state:'closed',reason:code==='unknown-option'?'The card no longer offers this option.':'The card is closed.'};
        }
        const pause=Number(response.headers.get('Retry-After'));
        const why=status===401||status===403?'The service is not allowed to record it now':status===429?'The service is busy':status>=500?'The service could not confirm it':'The service did not accept it';
        return {state:'waiting',reason:`${why} (${status}).`,hold:pause>0?Math.min(pause,600)*1000:0};
      })(),deadline]);
    }catch{
      return {state:'waiting',reason:late?'The service did not answer in time.':status===200?'The receipt from the service could not be verified.':
        globalThis.navigator?.onLine===false?'This phone is offline.':'The service could not be reached.'};
    }finally{clearTimeout(timer);}
  }

  async function attempt(s){
    if(!s.record||!['sending','waiting'].includes(s.phase))return;
    s.inflight=true;s.startedAt=Date.now();
    let result;
    try{
      const kept=await keep(db=>db.change(s.record.id,{attempts:s.record.attempts+1}));
      if(kept)s.record=kept;
      result=!kept?{gone:true}:kept.state==='waiting'?await post(kept):kept;
    }catch{result={state:'waiting',reason:'The saved choice could not be read on this phone.'};}
    s.inflight=false;
    const {record}=s,row=s.row?.revision===record.revision?s.row:{item:record.item,revision:record.revision,title:record.title};
    if(result.recorded){
      s.record=undefined;s.phase='recorded';s.recorded=result.recorded;notify(s);
      // If this fails, the next page sends the same bytes and gets the same receipt.
      await keep(db=>db.remove(record.id)).catch(()=>{});
      onRecorded?.(row,s.recorded);
      return;
    }
    // Another tab finished this choice. The card shows what was recorded.
    if(result.gone){s.record=undefined;s.phase='idle';notify(s);await reload(row);return;}
    if(await conclude(s))return;
    s.phase=result.state;s.reason=result.reason;
    if(result.state==='waiting'){
      s.nextAt=Date.now()+Math.max(PAUSES[Math.min(s.tries++,PAUSES.length-1)],result.hold||0);
      s.holdUntil=Date.now()+(result.hold||0);
    }
    s.record=await keep(db=>db.change(record.id,{state:result.state,reason:result.reason})).catch(()=>null)??s.record;
    notify(s);
    if(result.state==='changed')await reload(row);
  }
  // The card shows a recorded decision. If it is this choice, a reply was lost
  // and nothing is left to send. If it is another one, this choice is over.
  async function conclude(s){
    const {record,evidence}=s;
    if(!record||!evidence||evidence.revision<=record.revision)return false;
    if(evidence.choice===record.option.text.trim()){
      s.record=undefined;s.phase='idle';notify(s);
      await keep(db=>db.remove(record.id)).catch(()=>{});
    }else{
      if(s.phase==='closed')return true;
      s.phase='closed';s.reason=`Another choice is recorded: “${evidence.choice}”.`;notify(s);
      await keep(db=>db.change(record.id,{state:'closed',reason:s.reason})).catch(()=>{});
    }
    return true;
  }

  // One request at a time, in the order that the choices were made.
  let pumping,timer,started=false;
  const pump=()=>pumping??=(async()=>{
    await null; // Assign pumping before the loop can end.
    try{for(let s;(s=[...states.values()].find(entry=>entry.due));){s.due=false;await attempt(s);}}
    finally{pumping=undefined;schedule();}
  })();
  const waiting=()=>[...states.values()].filter(s=>s.phase==='waiting'&&!s.inflight);
  function schedule(){
    clearTimeout(timer);
    const next=Math.min(...waiting().map(s=>s.nextAt));
    if(started&&Number.isFinite(next))timer=setTimeout(()=>{
      for(const s of waiting())if(s.nextAt<=Date.now())s.due=true;
      pump();
    },Math.max(0,next-Date.now()));
  }
  async function load(){
    const records=(await keep(db=>db.list())).filter(usable).sort((a,b)=>a.savedAt<b.savedAt?-1:a.savedAt>b.savedAt?1:0);
    for(const record of records){
      const s=state(record);
      if(s.record||s.phase!=='idle')continue;
      Object.assign(s,{record,phase:record.state,reason:record.reason});
      if(!await conclude(s))notify(s);
    }
  }
  async function wake(fresh=false){
    if(fresh)for(const s of states.values())s.tries=0;
    await load().catch(()=>{}); // Without storage nothing is waiting here. Confirming a choice says so.
    const at=Date.now();
    for(const s of waiting())if(at>=s.holdUntil&&at-s.startedAt>=2000)s.due=true;
    await pump();
  }

  return {
    state, reload,
    subscribe(row,listener){
      const s=state(row);s.row=row;s.listeners.add(listener);listener(s);tell();
      return ()=>{if(s.listeners.delete(listener))tell();};
    },
    // The card can show this phase before the card is admitted for a new choice.
    holds:row=>['saving','sending','waiting','closed','recorded'].includes(state(row).phase),
    // Every choice that this phone still keeps, and whether a card shows it.
    saved:()=>[...states.values()].filter(s=>s.record&&s.phase!=='saving').map(s=>({state:s,row:{item:s.record.item},shown:s.listeners.size>0})),
    watch(listener){watchers.add(listener);listener();return ()=>watchers.delete(listener);},
    async record(row,option,options=[]){
      const s=state(row);
      if(!['idle','unsaved','changed'].includes(s.phase))return;
      if(typeof row.item!=='string'||!Number.isSafeInteger(row.revision)||row.revision<1||!Number.isSafeInteger(option.index)||option.index<0||typeof option.text!=='string')throw Error('Invalid choice');
      const id=uniqueId(),savedAt=now(),picked={index:option.index,text:option.text};
      Object.assign(s,{phase:'saving',row,option:picked,evidence:undefined,tries:0,holdUntil:0});notify(s);
      const record={id,item:row.item,revision:row.revision,title:String(row.title??''),option:picked,options:[...options],savedAt,
        wire:JSON.stringify({item:row.item,itemRevision:row.revision,option:picked,clientTime:savedAt,choiceId:id}),state:'waiting',reason:'',attempts:0};
      try{s.record=await keep(db=>db.insert(record));}
      catch(error){Object.assign(s,{phase:'unsaved',reason:String(error?.message||'')});notify(s);return;}
      s.phase='sending';s.due=true;notify(s);
      await pump();
    },
    async retry(row){
      const s=state(row);
      if(s.phase!=='waiting')return;
      s.phase='sending';if(!s.inflight)s.due=true;notify(s);
      await pump();
    },
    // Only a choice that is no longer sent can be removed.
    async discard(row){
      const s=state(row),{record}=s;
      if(!record||!['changed','closed'].includes(s.phase))return;
      await keep(db=>db.remove(record.id));
      if(s.record===record){s.record=undefined;s.phase='idle';notify(s);}
    },
    // proof is the decision that the card reads back for this item.
    async settle(row,proof){
      if(!isWriterChoice(proof)||proof.item!==row.item)return;
      const s=state(row);s.evidence=proof; // The saved choice can load after its card.
      if(!s.inflight&&['waiting','changed','closed'].includes(s.phase))await conclude(s);
    },
    // Sends what an earlier visit left, then again on each sign of a connection.
    start(page=globalThis){
      if(started)return;started=true;
      page.addEventListener('online',()=>wake(true));
      page.addEventListener('pageshow',event=>{if(event.persisted)wake();});
      page.document.addEventListener('visibilitychange',()=>{if(!page.document.hidden)wake();});
      return wake();
    }
  };
}

// Absence is established only by a complete, validated request batch. An
// unreadable manifest is UNKNOWN, never permission for an unsigned choice.
export function hasCuratedRequest(batch,row){
  if(!Array.isArray(batch?.rows))throw Error('Curated request coverage UNKNOWN');
  let found=false;
  for(const entry of batch.rows){
    if(typeof entry?.requestId!=='string'||!entry.requestId.trim())throw Error('Curated request coverage UNKNOWN');
    const kind=requestBatchKind(entry,row.item);
    if(kind==='ignore')continue;
    try{
      if(typeof entry.manifest!=='string'||entry.manifest.length>16384)throw Error('Curated request coverage UNKNOWN');
      const request=JSON.parse(entry.manifest);
      if(typeof request.seed!=='string'||!request.seed)throw Error('Curated request coverage UNKNOWN');
      if(request.seed===row.item)found=true;
      else if(kind==='ask')throw Error('Curated request coverage UNKNOWN');
    }catch{if(kind==='ask')throw Error('Curated request coverage UNKNOWN');}
  }
  return found;
}
