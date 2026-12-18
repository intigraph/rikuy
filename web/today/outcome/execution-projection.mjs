// A factory a deployment may call to build readerConfig.verifiedExecution.
// Nothing in this repository calls it outside tests: home.mjs only uses a
// lookup that the deployment's reader config supplies, and only when
// outcomesEnabled === true. The public build supplies none.
//
// The factory never fetches, signs, writes or touches browser storage. It
// takes one already bounded projection that the deployment read on the same
// origin from separately admitted writer evidence, copies it once, and
// returns a synchronous lookup(receipt). Anything uncertain returns no value:
// the page then shows execution as UNKNOWN. Closure, signatures, delivery
// acknowledgements and settlements are not execution evidence and have no
// field here.
//
// deployment = {
//   readerOrigin,       the page's own origin; the projection must match it
//   graph,              the one committed named graph holding execution results
//   trustedPrincipals,  executor principals admitted to record results
//   maxAgeMs,           optional; projection freshness bound (default 5 min)
// }
// projection = {
//   origin, graph,      must equal the deployment's
//   snapshot,           one read snapshot identifier for every row
//   checkedAt,          UTC time the snapshot was read
//   complete: true, stale: false,
//   rows: [{receipt, item, itemRevision, target, revision, state, at,
//           validUntil, transaction, principal, authenticated: true, source}]
// }
export const EXECUTION_STATES=Object.freeze(['pending','succeeded','failed']);
export const MAX_ROWS=256;
const DEFAULT_MAX_AGE_MS=5*60*1000;

const text=(value,max=512)=>typeof value==='string'&&value.trim()===value&&value.length>0&&value.length<=max;
const revision=n=>Number.isSafeInteger(n)&&n>0;
const instant=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value)&&
  Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,19)===value.slice(0,19);
const iri=value=>{
  if(!text(value,2048))return false;
  try{return ['http:','https:','urn:'].includes(new URL(value).protocol);}catch{return false;}
};
const origin=value=>{
  try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&url.origin===value;}catch{return false;}
};

function admit(row,trusted,checkedAt){
  if(!row||typeof row!=='object')return null;
  const {receipt,item,itemRevision,target,revision:workRevision,state,at,validUntil,transaction,principal,authenticated,source}=row;
  if(!text(receipt)||!iri(item)||!iri(target)||item===target||!revision(itemRevision)||!revision(workRevision)||
     !EXECUTION_STATES.includes(state)||!instant(at)||Date.parse(at)>checkedAt||
     !instant(validUntil)||Date.parse(validUntil)<=Date.parse(at)||!text(transaction)||
     authenticated!==true||!text(principal)||!trusted.has(principal)||!text(source,128))return null;
  return Object.freeze({receipt,item,itemRevision,target,revision:workRevision,state,at,validUntil,transaction,source});
}

// One receipt must name one decision: one item, item revision and target.
// The latest result wins only when it is unique and the work revision never
// moves backwards. Anything else is ambiguous.
function settle(facts){
  const [first]=facts;
  if(facts.some(fact=>fact.item!==first.item||fact.itemRevision!==first.itemRevision||fact.target!==first.target))return null;
  const ordered=[...facts].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  for(let i=1;i<ordered.length;i++){
    const before=ordered[i-1],after=ordered[i];
    if(after.revision<before.revision)return null;
    if(Date.parse(after.at)===Date.parse(before.at)&&(after.transaction!==before.transaction||
       after.state!==before.state||after.revision!==before.revision||after.validUntil!==before.validUntil))return null;
  }
  return ordered.at(-1);
}

export function makeVerifiedExecution(deployment,projection,{now=Date.now}={}){
  try{
    const {readerOrigin,graph,trustedPrincipals,maxAgeMs=DEFAULT_MAX_AGE_MS}=deployment??{};
    if(!origin(readerOrigin)||!iri(graph)||!Array.isArray(trustedPrincipals)||!trustedPrincipals.length||
       !trustedPrincipals.every(value=>text(value))||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<=0||typeof now!=='function')return undefined;
    const {origin:source,graph:scope,snapshot,checkedAt,complete,stale,rows}=projection??{};
    if(source!==readerOrigin||scope!==graph||!text(snapshot)||!instant(checkedAt)||complete!==true||stale!==false||
       !Array.isArray(rows)||rows.length>MAX_ROWS)return undefined;
    const checked=Date.parse(checkedAt),trusted=new Set(trustedPrincipals);
    if(checked>now())return undefined;
    const grouped=new Map();
    for(const row of rows){
      const fact=admit(row,trusted,checked);
      // A row that cannot be verified leaves the whole snapshot uncertain.
      if(!fact)return undefined;
      grouped.set(fact.receipt,[...(grouped.get(fact.receipt)??[]),fact]);
    }
    const settled=new Map();
    for(const [receipt,facts] of grouped){
      const fact=settle(facts);
      if(fact)settled.set(receipt,fact);
    }
    return Object.freeze(function verifiedExecution(receipt){
      if(typeof receipt!=='string')return undefined;
      const fact=settled.get(receipt),at=now();
      if(!fact||!Number.isFinite(at)||at-checked>maxAgeMs||at<checked||at>=Date.parse(fact.validUntil))return undefined;
      return Object.freeze({receipt:fact.receipt,item:fact.item,itemRevision:fact.itemRevision,target:fact.target,
        revision:fact.revision,state:fact.state,at:fact.at,validUntil:fact.validUntil,source:fact.source,
        complete:true,stale:false});
    });
  }catch{return undefined;}
}
