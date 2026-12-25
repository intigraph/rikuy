import {WATCHES,watchDefinition,watchParams} from '../knowledge/watches.mjs';
import {readCostPasses} from '../read-cost.mjs';
// The admitted deadline is the read's own: it runs from when the read is sent,
// so queueing behind sibling reads or a refresh never cancels it.
const canonical=watchDefinition(WATCHES[0]);
// The registry load request that registers this query, and the SHA-256 of its bytes.
export const REGISTRATION=Object.freeze({
  file:'tests/fixtures/watch-semweb-v2-registration.json',
  sha256:'1350352a91fd52101426eea997beb8ba8dd7eeda5871e28de496df89d11dc1b0',
});
export const REGISTRATION_SHA=REGISTRATION.sha256;
// Hash the definition that would be sent, so an edited query cannot pass under the
// recorded SHA. No digest (an insecure page) means no proof, so it is refused.
export async function matchesRegistration(definition){
  try{
    const {name,description,template,params}=definition;
    const payload=JSON.stringify({action:'load',name,description,template,params},null,2)+'\n';
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload));
    return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('')===REGISTRATION_SHA;
  }catch{return false;}
}
export function semwebReader({request,endpoint,definition,admission,now=()=>Date.now()}){
  const registered=matchesRegistration(definition);
  return async(body,signal)=>{
    if(admission?.enabled!==true||admission.scope!=='default ROOT'||admission.windowDays!==30||admission.capBytes!==262144||admission.deadlineMs!==6000||admission.registrationSHA!==REGISTRATION_SHA)throw Error('Semweb registration / read-cost admission pending');
    if(!readCostPasses(admission.readCostReceipt,canonical.name))throw Error('Watch read-cost evidence is missing or failed');
    if(!await registered)throw Error('Watch query does not match its registration');
    if(JSON.stringify(definition)!==JSON.stringify(canonical)||body.name!==canonical.name||Object.keys(body).sort().join(',')!=='name,params')throw Error('Unadmitted watch query');
    const params=body.params,keys=Object.keys(params??{}).sort().join(',');
    if(keys!=='end,start'||typeof params.start!=='string'||typeof params.end!=='string'||!Number.isFinite(Date.parse(params.end))||JSON.stringify(params)!==JSON.stringify(watchParams(Date.parse(params.end)))||Math.abs(now()-Date.parse(params.end))>6000)throw Error('Watch window changed or expired');
    return request(endpoint+'/ask',{body,signal,cap:262144,deadlineMs:admission.deadlineMs});
  };
}
