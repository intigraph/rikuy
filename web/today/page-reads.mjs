// One admission queue per page. Every Today entry point that reads /ask,
// /projections or /query (home panels, board stats, held titles, deploys,
// semweb, metrics, layout, spend) takes this request, so the page never has
// more than four Quipu reads in flight. Identical reads that are already in
// flight are coalesced: a second caller waits for the same answer.
import {readJSON,readLimiter,abortReason,abortCause,TransportError} from './feed.mjs';

const LIMITED=Symbol.for('rikuy.today.page-read');
export const PAGE_READ_LIMIT=4;

// Readers refuse a transport that bypasses the page limiter.
export function requireLimited(request,who){
  if(typeof request!=='function'||request[LIMITED]!==true)throw Error(`${who} reads require the page read limiter`);
  return request;
}

const queryName=(url,body)=>typeof body?.name==='string'?body.name:new URL(url,'http://page.invalid').pathname;
const keyOf=(url,{body,cap,deadlineMs})=>body===undefined?null:JSON.stringify([String(url),body,cap??null,deadlineMs??null]);

export function createPageReads({limit=PAGE_READ_LIMIT,read=readJSON,clock=()=>globalThis.performance?.now()??Date.now()}={}){
  const limiter=readLimiter({limit}),inflight=new Map(),started=clock();
  const log={issued:[],coalesced:[],aborts:[]};
  const totals={issued:0,coalesced:0,aborts:0};
  function record(kind,event){
    totals[kind]++;
    if(log[kind].length===128)log[kind].shift();
    log[kind].push({...event,at:Math.round(clock()-started)});
  }
  function request(url,options={}){
    const {signal,...rest}=options,key=keyOf(url,options),query=queryName(url,options.body);
    let entry=key&&inflight.get(key);
    if(entry){entry.shared=true;record('coalesced',{query});}
    else{
      const controller=new AbortController();
      entry={controller,waiters:0,shared:false};
      record('issued',{query});
      entry.promise=read(url,{priority:1,...rest,limiter,signal:controller.signal,
        onAbort:(cause,sent)=>record('aborts',{query,cause,sent})});
      entry.promise.catch(()=>{}).finally(()=>{if(key&&inflight.get(key)===entry)inflight.delete(key);});
      if(key)inflight.set(key,entry);
    }
    entry.waiters++;
    const shared=entry;
    return new Promise((resolve,reject)=>{
      let settled=false;
      const leave=()=>{if(settled)return false;settled=true;shared.waiters--;signal?.removeEventListener('abort',detach);return true;};
      // A caller that gives up detaches. The shared read is cancelled only when
      // no caller still wants it, and then with the last caller's own cause.
      const detach=()=>{
        if(!leave())return;
        const cause=abortCause(signal.reason),error=new TransportError('Brief connection interrupted');error.abortCause=cause;reject(error);
        if(shared.waiters===0){if(key&&inflight.get(key)===shared)inflight.delete(key);shared.controller.abort(abortReason(cause==='unspecified'?'superseded':cause));}
      };
      if(signal?.aborted)return detach();
      signal?.addEventListener('abort',detach,{once:true});
      shared.promise.then(value=>{if(leave())resolve(shared.shared?structuredClone(value):value);},error=>{if(leave())reject(error);});
    });
  }
  request[LIMITED]=true;
  // Navigation ends every read this page still has open.
  const abortAll=(cause='navigation')=>{for(const entry of [...inflight.values()])entry.controller.abort(abortReason(cause));inflight.clear();};
  const stats=()=>({limit,totals:{...totals},peak:limiter.peak,active:limiter.active,queued:limiter.queued,
    issued:log.issued.map(r=>({...r})),coalesced:log.coalesced.map(r=>({...r})),aborts:log.aborts.map(r=>({...r}))});
  return {request,limiter,abortAll,stats};
}

let page;
// The page-wide instance. Every module on the page imports the same one.
export function pageReads(){return page??=createPageReads();}
