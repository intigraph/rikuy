import {readJSON,validateEndpoint} from '../feed.mjs';
import {QUERIES,ROW_LIMITS,metricsView,weeklyWindow} from './model.mjs';
import {weeklyRequests} from './weekly.mjs';
// One bounded batch per admitted source, on explicit page load. No polling,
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
    const board=key==='board';
    if(board&&(receipt.registrationTag!=='brief-rikuy'||source.definition.projection!=='board_items'||source.definition.rowCap!==11||receipt.runsMs.some(n=>n>=2000)))return;
    const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),board?2000:5000);
    try{
      const read=(path,body)=>request(new URL(path,endpoint).href,{body,cap:131072,signal:ctl.signal});
      results[key]=board
        ?await Promise.all(weeklyRequests(source.params).map(body=>read('/projections',body)))
        :await read('/ask',{name:QUERIES[key],params:source.params});
    }
    catch{/* The corresponding panel remains UNKNOWN. */}
    finally{clearTimeout(timer);ctl.abort();}
  }));
  return metricsView(results,sources);
}
