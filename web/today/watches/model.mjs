import {WATCHES,watchDefinition,watchParams} from '../knowledge/watches.mjs';
import {readCostFailure,readCostPasses} from '../read-cost.mjs';
// The admitted deadline is the read's own: it runs from when the read is sent,
// so queueing behind sibling reads or a refresh never cancels it.
const canonical=watchDefinition(WATCHES[0]);
// Shown to the reader as they are. Trying again cannot help with any of them.
const off='This check is switched off for now because ';
export const SPEED_OFF=Object.freeze({
  slow:off+'it was too slow, and it is being made faster',
  answer:off+'its last test did not get a proper answer',
  incomplete:off+'its last test got an incomplete answer',
  duration:off+'its last test did not record the time properly',
  runs:off+'its last test had too many runs',
  changed:off+'its last test was for a different version of it',
  unknown:off+'its last check failed',
  unproven:'This check is off because its speed has not been proven'
});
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
    const receipt=admission?.readCostReceipt;
    if(!readCostPasses(receipt,canonical.name))throw Error(SPEED_OFF[readCostFailure(receipt,canonical.name)??'unproven']);
    if(admission?.enabled!==true||admission.scope!=='default ROOT'||admission.windowDays!==30||admission.capBytes!==262144||admission.deadlineMs!==6000||admission.registrationSHA!==REGISTRATION_SHA)throw Error('Semweb registration / read-cost admission pending');
    if(!await registered)throw Error('Watch query does not match its registration');
    if(JSON.stringify(definition)!==JSON.stringify(canonical)||body.name!==canonical.name||Object.keys(body).sort().join(',')!=='name,params')throw Error('Unadmitted watch query');
    const params=body.params,keys=Object.keys(params??{}).sort().join(',');
    if(keys!=='end,start'||typeof params.start!=='string'||typeof params.end!=='string'||!Number.isFinite(Date.parse(params.end))||JSON.stringify(params)!==JSON.stringify(watchParams(Date.parse(params.end)))||Math.abs(now()-Date.parse(params.end))>6000)throw Error('Watch window changed or expired');
    return request(endpoint+'/ask',{body,signal,cap:262144,deadlineMs:admission.deadlineMs});
  };
}
