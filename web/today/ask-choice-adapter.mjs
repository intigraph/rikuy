import {requestBatchKind} from './request-batch.mjs';
const receipts=new WeakSet();
export const isChoiceReceipt=value=>receipts.has(value);
// Optional deployment transport. No configuration means no choice writer.
export function makeAskChoiceAdapter({endpoint}, {readerOrigin, onRecorded, fetcher=fetch, timeoutMs=10000, now=()=>new Date().toISOString(), reload=()=>{}}={}) {
  const url=new URL(endpoint),origin=new URL(readerOrigin).origin;
  if(!['http:','https:'].includes(url.protocol)||url.origin!==origin||url.username||url.password||url.hash)throw Error('Choice endpoint must share the reader origin');
  const states=new Map();
  const state=row=>{
    // A write advances the revision. Keep its pending state and verified
    // receipt across that refresh. A lost reply can also mean the write
    // succeeded. Only a definite refusal expires on a revision change.
    const key=row.item;
    const current=states.get(key);
    if(current?.phase==='refused'&&current.code!=='unknown'&&current.revision!==row.revision)states.delete(key);
    if(!states.has(key))states.set(key,{phase:'idle',listeners:new Set()});
    return states.get(key);
  };
  const notify=s=>{for(const listener of s.listeners)listener(s);};
  return {
    state, reload,
    subscribe(row,listener){const s=state(row);s.listeners.add(listener);listener(s);return ()=>s.listeners.delete(listener);},
    async record(row,option){
      const s=state(row);
      if(s.phase==='recording'||s.phase==='recorded'||s.code==='stale'||s.code==='unknown')return;
      if(typeof row.item!=='string'||!Number.isSafeInteger(row.revision)||row.revision<1||!Number.isSafeInteger(option.index)||option.index<0||typeof option.text!=='string')throw Error('Invalid choice');
      s.phase='recording';s.revision=row.revision;s.option={...option};notify(s);
      const controller=new AbortController();let timer;
      try{
        const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Choice recording timed out'));},timeoutMs);});
        const result=await Promise.race([(async()=>{
          const response=await fetcher(url.href,{method:'POST',credentials:'same-origin',redirect:'error',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify({item:row.item,itemRevision:row.revision,option,clientTime:now()})});
          const reader=response.body.getReader(),chunks=[];let bytes=0;
          try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>16384)throw Error('Choice response exceeds its budget');chunks.push(value);}}
          finally{await reader.cancel().catch(()=>{});}
          const data=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.length;}
          const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
          if(response.status===200){
            const r=body.recorded;
            if(r?.item!==row.item||r.itemRevision!==row.revision||r.option?.index!==option.index||r.option?.text!==option.text||!/^\d{4}-\d\d-\d\dT/.test(r.at)||!Number.isFinite(Date.parse(r.at))||typeof r.by!=='string'||!/^https?:|^urn:/.test(r.by)||typeof r.record!=='string'||!r.record)throw Error('Choice receipt did not verify');
            Object.freeze(r.option);
            receipts.add(Object.freeze(r));
            return {phase:'recorded',recorded:r};
          }
          if(response.status>=400&&['stale','closed','not-ask','unknown-option','unavailable'].includes(body.refused)&&typeof body.reason==='string')return {phase:'refused',code:body.refused,reason:body.reason};
          // Keep a bare error code for the reader. It does not change the state.
          throw Object.assign(Error('Choice response did not verify'),{answer:response.status>=400&&typeof body.error==='string'?body.error:undefined});
        })(),deadline]);
        Object.assign(s,result);
      }catch(error){Object.assign(s,{phase:'refused',code:'unknown',reason:error.message||'Choice recording unavailable',answer:error.answer});}
      finally{clearTimeout(timer);notify(s);}
      if(s.phase==='recorded')onRecorded?.(row,s.recorded);
      if(s.code==='stale')await reload(row);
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
