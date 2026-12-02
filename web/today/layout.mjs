import {storedRows} from './stored-query.mjs';
import {readJSON,validateEndpoint} from './feed.mjs';
export const BUILT_INS=Object.freeze({metrics:Object.freeze(['delivery','throughput','asks']),today:Object.freeze(['today','next','metrics','pace','board','log','explore'])});
export const layoutFallback=(screen,reason)=>({panels:[...BUILT_INS[screen]],fallback:true,reason});
export const layoutLabel=view=>view.fallback?`layout: built-in (${view.reason})`:'layout: Quipu record';
const timestamp=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,19)===value.slice(0,19);
// Reject the entire record before moving any DOM nodes. Width is advisory data;
// only the known local panel IDs can ever become rendered content.
export function panelOrder(rows,screen='metrics',now=Date.now()){
  const fail=reason=>layoutFallback(screen,reason),panels=BUILT_INS[screen];
  if(!Array.isArray(rows)||!rows.length)return fail('absent');
  if(rows.length>=32)return fail('truncated');
  const first=rows[0],positions=new Set(),ids=new Set();
  for(const row of rows){
    if(!row||typeof row.layout!=='string'||!row.layout||row.screen!==screen||String(row.version)!=='1'||typeof row.slot!=='string'||!row.slot||!timestamp(row.validFrom)||!timestamp(row.validUntil)||Date.parse(row.validFrom)>=Date.parse(row.validUntil)||! /^(0|[1-9][0-9]*)$/.test(String(row.position))||!Number.isSafeInteger(Number(row.position))||row.width!==undefined&&!['full','half','third'].includes(row.width))return fail('shape mismatch');
    if(['layout','screen','version','validFrom','validUntil'].some(key=>row[key]!==first[key]))return fail('shape mismatch');
    if(!panels.includes(row.panel))return fail('unknown panel id');
    if(positions.has(Number(row.position)))return fail('duplicate position');
    if(ids.has(row.panel)||rows.some(other=>other!==row&&other.slot===row.slot))return fail('shape mismatch');
    positions.add(Number(row.position));ids.add(row.panel);
  }
  if(Date.parse(first.validFrom)>now||Date.parse(first.validUntil)<=now)return fail('inactive');
  if(ids.size!==panels.length)return fail('shape mismatch');
  return {panels:[...rows].sort((a,b)=>Number(a.position)-Number(b.position)).map(row=>row.panel),fallback:false};
}
export function decodeLayout(body,source,screen,now=Date.now()){
  if(body===undefined)return layoutFallback(screen,'read failed');
  if(body?.truncated===true||Array.isArray(body?.rows)&&body.rows.length>=32)return layoutFallback(screen,'truncated');
  try{
    if(source?.definition?.name!==`rikuy_${screen}_layout_v1`||source.coverageVerified!==true||source.definition.rowCap!==32)throw Error('unadmitted');
    return panelOrder(storedRows(body,source.definition,source.params),screen,now);
  }catch{return layoutFallback(screen,'shape mismatch');}
}
export async function readLayout({enabled=false,source,screen='today',origin,request=readJSON}={}){
  if(!enabled)return layoutFallback(screen,'reader off');
  const receipt=source?.admission;
  if(source?.definition?.name!==`rikuy_${screen}_layout_v1`||source.definition.rowCap!==32||source.coverageVerified!==true||!receipt?.registrationTag||!/^[0-9a-f]{40}$/.test(receipt.sha)||!Array.isArray(receipt.runsMs)||receipt.runsMs.length!==10||receipt.runsMs.some(n=>!Number.isFinite(n)||n<0)||!receipt.rollback)return layoutFallback(screen,'not admitted');
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),5000);
  try{
    const endpoint=validateEndpoint(origin,globalThis.location?.origin);
    if(endpoint!==globalThis.location?.origin)throw Error('origin');
    return decodeLayout(await request(new URL('/ask',endpoint).href,{body:{name:source.definition.name,params:source.params},cap:131072,signal:ctl.signal}),source,screen);
  }catch{return layoutFallback(screen,'read failed');}finally{clearTimeout(timer);}
}
export function applyTabLayout(nav,status,view){
  const nodes=new Map([...nav.querySelectorAll('[data-v]')].map(node=>[node.dataset.v,node]));
  for(const id of view.panels)nav.append(nodes.get(id));
  status.textContent=layoutLabel(view);
}
