import {validateEndpoint} from '../feed.mjs';
import {requireLimited} from '../page-reads.mjs';
import {renderStored} from '../stored-query.mjs';
import {QUERY,fallback,validateLayout} from './model.mjs';
// One admitted, same-origin stored-query read through the page limiter. No
// registration or query fallback. The deadline runs from when the read is sent.
export async function readLayout({enabled=false,source,screen,origin=globalThis.location?.origin,request,now=()=>Date.now()}={}){
  if(!enabled)return fallback(screen,'reader off');
  requireLimited(request,'Layout');
  const receipt=source?.admission,def=source?.definition;
  if(def?.name!==QUERY||def.rowCap!==33||source.coverageVerified!==true||!receipt?.registrationTag||!/^[a-f0-9]{40}$/.test(receipt.sha)||!Array.isArray(receipt.runsMs)||receipt.runsMs.length!==10||receipt.runsMs.some(n=>!Number.isFinite(n)||n<0)||!receipt.rollback)return fallback(screen,'not admitted');
  let params,expected;
  try{params={screen,at:new Date(now()).toISOString()};expected=renderStored(def,params);if(validateEndpoint(origin,globalThis.location?.origin)!==globalThis.location?.origin)throw Error();}catch{return fallback(screen,'shape mismatch');}
  try{
    const body=await request(new URL('/ask',origin).href,{body:{name:QUERY,params},cap:65536,deadlineMs:5000});
    if(body?.query!==QUERY||body.sparql!==expected)return fallback(screen,'shape mismatch');
    return validateLayout(body,screen,now());
  }catch{return fallback(screen,'read failed');}
}
