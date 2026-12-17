import { GRAPH, ROW_QUERY, STATS_QUERY, validateRows, validateStats, validatePage, integer } from '../legacy/model.mjs';

export const LIVE_COALESCE_MS=12000;
export class ProtocolError extends Error {}
export function validateEndpoint(endpoint, pageOrigin) {
  let url;
  try { url=new URL(endpoint); } catch { throw new ProtocolError('Brief endpoint is invalid'); }
  if(!['http:','https:'].includes(url.protocol) || url.username || url.password
      || url.pathname!=='/' || url.search || url.hash)
    throw new ProtocolError('Brief endpoint must be a plain web origin');
  if(pageOrigin && new URL(pageOrigin).protocol==='https:' && url.protocol!=='https:')
    throw new ProtocolError('Secure brief connection required');
  return url.origin;
}
export class TransportError extends Error {
  constructor(message, retryAfter = 0) { super(message); this.retryAfter=retryAfter; }
}
function retryAfterMs(response) {
  const raw=response.headers.get('retry-after');
  if(!raw)return 0;
  if(/^\d+$/.test(raw))return Number(raw)*1000;
  return Math.max(0,Date.parse(raw)-Date.now())||0;
}

const READ_PATHS=['/ask','/projections','/query'];
const isQuipuRead=(url,init)=>init.method==='POST' &&
  READ_PATHS.includes(new URL(url,globalThis.location?.origin).pathname);

// Per-page admission for Quipu reads. At most `limit` reads are in flight; the
// rest wait in priority order (lower first), FIFO within a priority. A slot is
// held until the response body is consumed, and released while a 429 waits.
export function readLimiter({limit=4}={}) {
  const queue=[];let active=0,seq=0,peak=0;
  const pump=()=>{
    while(active<limit&&queue.length){active++;peak=Math.max(peak,active);queue.shift().grant();}
  };
  const acquire=(priority=0,signal)=>new Promise((resolve,reject)=>{
    if(signal?.aborted)return reject(signal.reason);
    const entry={priority,order:seq++};
    const onAbort=()=>{const at=queue.indexOf(entry);if(at>=0){queue.splice(at,1);reject(signal.reason);}};
    entry.grant=()=>{
      signal?.removeEventListener('abort',onAbort);let released=false;
      resolve(()=>{if(released)return;released=true;active--;pump();});
    };
    signal?.addEventListener('abort',onAbort,{once:true});
    const at=queue.findIndex(other=>other.priority>priority);
    queue.splice(at<0?queue.length:at,0,entry);
    pump();
  });
  return {acquire,get active(){return active;},get queued(){return queue.length;},get peak(){return peak;}};
}

// Every abort carries its cause, so a cancelled read can be told apart from a
// deadline: 'deadline' (the read's own budget), 'superseded' (its result is no
// longer wanted), 'navigation' (the page or tab went away).
export const ABORT_CAUSES=Object.freeze(['deadline','superseded','navigation']);
export function abortReason(cause){
  const error=new Error('Read aborted: '+cause);error.name='AbortError';error.cause=cause;return error;
}
export const abortCause=reason=>ABORT_CAUSES.includes(reason?.cause)?reason.cause:'unspecified';

// A shed read retries once. Reads shed together are spread over a second so
// they do not meet Quipu's admission again at the same moment. The retry goes
// ahead of reads that have not been sent yet, and neither the Retry-After wait
// nor that slot wait spends the read's own deadline.
export const RETRY_JITTER_MS=1000;
export const RETRY_PRIORITY=-Infinity;
async function fetchRead(fetcher,url,slot,init) {
  const read=isQuipuRead(url,init);
  if(read&&slot.limited)await slot.take();
  slot.arm();slot.sent=true;
  const response=await fetcher(url,init);
  if(response.status!==429 || !read)return response;

  response.body?.cancel().catch(()=>{});
  slot.pause();slot.give();
  const delay=Math.min(5000,retryAfterMs(response))+Math.floor(Math.random()*(RETRY_JITTER_MS+1));
  const {signal}=init;
  signal.throwIfAborted();
  await new Promise((resolve,reject)=>{
    const abort=()=>{clearTimeout(timer);reject(signal.reason);};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},delay);
    signal.addEventListener('abort',abort,{once:true});
  });
  signal.throwIfAborted();
  if(slot.limited)await slot.take(RETRY_PRIORITY);
  slot.arm();
  return fetcher(url,init);
}

export const READ_TIMEOUT_MS=8000;
// The deadline runs from the moment the read is sent, not while it waits for a
// limiter slot: queueing behind sibling reads never spends a read's budget.
export async function readJSON(url, {body, cap, signal, fetcher=fetch, limiter, priority=0, deadlineMs=READ_TIMEOUT_MS, onAbort, onBytes, onSend}={}) {
  const controller=new AbortController(), budget=Math.min(READ_TIMEOUT_MS,deadlineMs);let timer=null;
  const abort=()=>controller.abort(signal.reason); signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted)abort();
  let release=null,spent=0,armedAt=0,announced=false;
  const slot={limited:Boolean(limiter),sent:false,
    take:async(rank=priority)=>{if(limiter)release=await limiter.acquire(rank,controller.signal);},
    give:()=>{release?.();release=null;},
    arm:()=>{
      if(timer!==null)return;
      if(!announced){announced=true;onSend?.();}
      armedAt=Date.now();
      timer=setTimeout(()=>controller.abort(abortReason('deadline')),Math.max(0,budget-spent));
    },
    pause:()=>{if(timer===null)return;clearTimeout(timer);timer=null;spent+=Date.now()-armedAt;}
  };
  try {
    const response=await fetchRead(fetcher,url,slot,{method:body===undefined?'GET':'POST', credentials:'omit',
      signal:controller.signal, headers:{'Content-Type':'application/json','X-Quipu-Client':'daily-brief',
        'X-Quipu-Task':'aegis-imi'}, ...(body===undefined?{}:{body:JSON.stringify(body)})});
    if(!response.ok) {
      if([408,429,500,502,503,504].includes(response.status)) {
        const after=retryAfterMs(response);
        throw new TransportError('Brief connection interrupted',Number.isFinite(after)?after:0);
      }
      throw new ProtocolError('Brief reader unavailable (HTTP '+response.status+')');
    }
    const reader=response.body.getReader(), chunks=[];let bytes=0;
    try {
      for(;;) {const {done,value}=await reader.read();if(done)break;bytes+=value.length;
        if(bytes>cap) throw new ProtocolError('Brief response exceeds its budget');chunks.push(value);}
    } finally {await reader.cancel().catch(()=>{});}
    onBytes?.(bytes);
    const all=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.length;}
    try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));}
    catch {throw new ProtocolError('Brief response is malformed');}
  } catch(error) {
    if(error instanceof ProtocolError || error instanceof TransportError)throw error;
    const interrupted=new TransportError('Brief connection interrupted');
    if(controller.signal.aborted){interrupted.abortCause=abortCause(controller.signal.reason);onAbort?.(interrupted.abortCause,slot.sent);}
    throw interrupted;
  } finally {
    clearTimeout(timer);signal?.removeEventListener('abort',abort);
    // Let the browser process cancellation before admitting a replacement.
    if(release&&slot.sent&&controller.signal.aborted)setTimeout(slot.give,0);
    else slot.give();
  }
}

export class BriefClient {
  constructor({config,inventory,definitions,render,status,request=readJSON,
    eventSource=globalThis.EventSource,pageOrigin=globalThis.location?.origin,now=()=>Date.now(),
    schedule=(fn,ms)=>globalThis.setTimeout(fn,ms),cancel=timer=>globalThis.clearTimeout(timer),random=Math.random}) {
    Object.assign(this,{config,inventory,definitions,render,status,request,eventSource,pageOrigin,now,schedule,cancel,random});
    this.state=null;this.timer=null;this.stream=null;this.alive=false;this.busy=false;
    this.failures=0;this.lastRefresh=-Infinity;this.lastPoll=-Infinity;this.generation=0;
  }
  url(path,params={}) {
    const url=new URL(path,this.config.endpoint);
    for(const [k,v]of Object.entries(params))url.searchParams.set(k,String(v));
    return url.href;
  }
  read(path,options={}) {return this.request(this.url(path),{cap:this.config.bodyBytes,...options});}
  changes(since) {
    const wait=this.config.pollMs-(this.now()-this.lastPoll);
    if(wait>0)throw new TransportError('Brief reader is cooling down',wait);
    this.lastPoll=this.now();
    return this.request(this.url('/changes',{since,limit:1,capture:'new_values',graph:GRAPH}),{cap:this.config.feedBytes});
  }
  async snapshot() {
    const ask=async name=>{
      const body=await this.read('/ask',{body:{name,params:{}}});
      if(body.query!==name || body.sparql!==this.definitions[name].template)
        throw new ProtocolError('Brief query definition changed');
      return body;
    };
    const rows=validateRows(await ask(ROW_QUERY));
    let stats=null;
    try {stats=validateStats(await ask(STATS_QUERY),this.now());} catch { /* Rows-first: explicit UNKNOWN stats is a valid view. */ }
    return {rows,stats};
  }
  start() {
    this.desired=true;
    if(this.starting)return this.starting.then(()=>this.desired?this.start():undefined);
    if(this.alive)return Promise.resolve();
    this.starting=this.bootstrap().finally(()=>{this.starting=null;});
    return this.starting;
  }
  async bootstrap() {
    if(this.alive || !this.config.enabled)return this.status('Live connection pending');
    if(this.config.graph!==GRAPH || !this.config.registration || !this.config.boundedSeed)
      return this.status('Live brief not yet verified');
    this.alive=true;const generation=++this.generation;
    try {
      validateEndpoint(this.config.endpoint,this.pageOrigin);
      if(!this.state) {
        const registry=await this.read('/graphs');
        const matches=registry.graphs?.filter(g=>g.iri===GRAPH) || [];
        if(matches.length!==1 || matches[0].class!=='committed' || integer(matches[0].g)===0
            || JSON.stringify(matches[0].creation)!==JSON.stringify(this.config.registration))
          throw new ProtocolError('Brief graph coverage changed');
        // Only the explicitly registered tiny seed is allowed this genesis read.
        const page=await this.changes(0);validatePage(page,0);
        const view=await this.snapshot();
        if(!this.alive || generation!==this.generation)return;
        // A watermark is used ONLY after the separate source/served proof is accepted.
        const cursor=this.config.watermarkBootstrap ? integer(page.watermark_tx) : integer(page.next_tx);
        this.commit(view,cursor);
      }
      this.connect();
    } catch(error) {this.handle(error);}
  }
  commit(view,cursor) {
    const next=Object.freeze({graph:GRAPH,registration:this.config.registration,cursor,
      view,appliedAt:this.now()});
    try {this.render(next);} // A failed render must replay from the old applied cursor.
    catch {throw new TransportError('Brief could not render');}
    this.state=next;this.lastRefresh=this.now();this.failures=0;
    this.status('Live · refreshed '+new Date(next.appliedAt).toLocaleTimeString());
  }
  closeStream(){if(this.stream){this.stream.close();this.stream=null;}}
  later(delay,callback){this.cancel(this.timer);this.timer=this.schedule(()=>{this.timer=null;if(this.alive)callback();},delay);}
  connect() {
    if(!this.alive || this.busy)return;
    if(this.config.transport!=='sse' || !this.eventSource)return this.poll();
    this.closeStream();
    // Every reconnect is a NEW object: never let native Last-Event-ID outrun applied state.
    const stream=new this.eventSource(this.url('/changes/stream',{since:this.state.cursor,graph:GRAPH}),{withCredentials:false});
    this.stream=stream;
    stream.addEventListener('quipu.changes',event=>{
      if(this.stream!==stream || !this.alive)return;
      this.closeStream(); // Coalesce further commits into the next bounded snapshot.
      if(new TextEncoder().encode(event.data).length>this.config.feedBytes)return this.handle(new ProtocolError('Brief frame exceeds its budget'));
      let page;try{page=JSON.parse(event.data);validatePage(page,this.state.cursor,event.lastEventId);}
      catch{return this.handle(new ProtocolError('Brief stream scope/cursor changed'));}
      const wait=Math.max(0,this.config.refreshMs-(this.now()-this.lastRefresh));
      this.later(wait,()=>this.apply(page,event.lastEventId));
    });
    stream.onerror=()=>{if(this.stream!==stream)return;this.closeStream();this.handle(new TransportError('Live connection interrupted'));};
  }
  async apply(page,eventId) {
    if(!this.alive || this.busy)return;
    this.busy=true;const generation=this.generation;
    try {
      const checked=validatePage(page,this.state.cursor,eventId);
      if(checked.changed) {
        const view=await this.snapshot();
        if(!this.alive || generation!==this.generation)return;
        this.commit(view,checked.next);
      }
      this.busy=false;this.connect();
    } catch(error) {this.busy=false;this.handle(error);}
    finally{this.busy=false;}
  }
  async poll() {
    if(!this.alive || this.busy)return;
    const wait=this.config.pollMs-(this.now()-this.lastPoll);
    if(wait>0)return this.later(wait,()=>this.poll());
    this.busy=true;const generation=this.generation;
    try {
      const page=await this.changes(this.state.cursor), checked=validatePage(page,this.state.cursor);
      if(checked.changed) {
        const view=await this.snapshot();
        if(!this.alive || generation!==this.generation)return;
        this.commit(view,checked.next);
      }
      this.busy=false;this.later(this.config.pollMs,()=>this.poll());
    } catch(error) {this.busy=false;this.handle(error);}
    finally{this.busy=false;}
  }
  handle(error) {
    this.closeStream();
    if(!this.alive)return;
    this.status((this.state?'Stale · ':'Unavailable · ')+error.message);
    if(!(error instanceof TransportError)) {this.alive=false;this.cancel(this.timer);return;}
    const base=Math.min(60000,15000*2**Math.min(this.failures++,2));
    const delay=Math.max(Math.min(60000,base+Math.floor(this.random()*1000)),error.retryAfter);
    this.later(delay,()=>this.state?this.connect():this.restart());
  }
  restart(){this.alive=false;return this.start();}
  pause(){this.desired=false;this.alive=false;this.generation++;this.closeStream();this.cancel(this.timer);this.status('Paused while this tab is hidden');}
}
