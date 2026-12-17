import {validateEndpoint} from '../feed.mjs';
import {requireLimited} from '../page-reads.mjs';
import {QUERY,unavailable,validateSpend} from './model.mjs';
import {renderStored} from '../stored-query.mjs';
// Reads go through the page limiter; the deadline runs from when the read is sent.
export async function readSpend({enabled=false,source,workitem,start,end,origin=globalThis.location?.origin,request}={}){
  if(!enabled)return unavailable('Reader off');
  requireLimited(request,'Spend');
  const def=source?.definition,a=source?.admission;
  if(def?.name!==QUERY||def.rowCap!==65||source?.coverageVerified!==true||!a?.registrationTag||!a?.readCostReceipt||!a?.rollback||!/^[a-f0-9]{40}$/.test(a.sha)||a.runsMs?.length!==10||a.runsMs.some(n=>!Number.isFinite(n)||n<0))return unavailable('Not admitted');
  const params={workitem,start,end};
  try{
    if(validateEndpoint(origin,globalThis.location?.origin)!==globalThis.location?.origin)throw Error('Same-origin reader required');
    if(typeof workitem!=='string'||! /^(https?:\/\/|urn:)/.test(workitem)||workitem.length>512)throw Error('Invalid work item IRI');
    for(const v of [start,end])if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(v)||new Date(v).toISOString().replace('.000','')!==v)throw Error('Invalid UTC window');
    if(Date.parse(end)<=Date.parse(start)||Date.parse(end)-Date.parse(start)>86400000)throw Error('Window must be positive and at most one day');
    renderStored(def,params);
  }catch(error){return unavailable(error.message);}
  try{
    const body=await request(new URL('/ask',origin).href,{body:{name:QUERY,params},cap:65536,deadlineMs:5000});
    return validateSpend(body,def,params);
  }catch(error){return unavailable(error?.abortCause==='deadline'?'Query timed out':'Query read failed');}
}
