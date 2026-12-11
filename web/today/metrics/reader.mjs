import {readJSON,validateEndpoint} from '../feed.mjs';
import {QUERIES,ROW_LIMITS,metricsView,weeklyWindow} from './model.mjs';
// One bounded read per admitted source, on explicit page load. No polling,
// registry writes, arbitrary endpoint or query-text fallback.
export async function readMetrics({enabled=false,sources={},origin,request=readJSON,now=new Date()}={}){
  if(!enabled){const view=metricsView();view.layout.reason='reader off';return view;}
  const endpoint=validateEndpoint(origin,globalThis.location?.origin);
  if(endpoint!==globalThis.location?.origin)throw Error('Metrics requires same-origin transport');
  sources={...sources,board:sources.board?{...sources.board,params:weeklyWindow(now)}:undefined};
  const results={};
  await Promise.all(Object.keys(QUERIES).map(async key=>{
    const source=sources[key],receipt=source?.admission;
    if(source?.definition?.name!==QUERIES[key]||source.coverageVerified!==true||!Number.isSafeInteger(source.definition.rowCap)||source.definition.rowCap<2||source.definition.rowCap>ROW_LIMITS[key]+1||!receipt||!receipt.registrationTag||!/^[0-9a-f]{40}$/.test(receipt.sha)||!Array.isArray(receipt.runsMs)||receipt.runsMs.length!==10||receipt.runsMs.some(n=>!Number.isFinite(n)||n<0)||!receipt.rollback)return;
    const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),5000);
    try{results[key]=await request(new URL('/ask',endpoint).href,{body:{name:QUERIES[key],params:source.params},cap:131072,signal:ctl.signal});}
    catch{/* The corresponding panel remains UNKNOWN. */}
    finally{clearTimeout(timer);}
  }));
  return metricsView(results,sources);
}
