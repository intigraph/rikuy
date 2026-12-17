import {disposition} from '../../deck/evidence.mjs';
import {isChoiceReceipt} from '../ask-choice-adapter.mjs';
import {isWriterChoice} from '../asks/model.mjs';
import {RECORD_GRAPH} from '../record-reader.mjs';

const decisions=new WeakSet();
const revision=n=>Number.isSafeInteger(n)&&n>0;
const instant=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value)&&
  Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,19)===value.slice(0,19);

function decision(row,choice,at,source,target,reference,checked){
  if(!revision(row.revision)||!instant(at)||Date.parse(at)>checked||!Number.isFinite(checked)||!choice?.trim())return null;
  const value=Object.freeze({item:row.item,title:row.title,revision:row.revision,choice,at,source,target,reference,checked});
  decisions.add(value);
  return value;
}

// The writer excerpt identifies the observed Ask revision, not the revision
// submitted by the operator. Never transfer a link across a revision change.
export function plainDecision(row,proof,checked){
  const target=row.kind==='ask'&&row.unblocks!==row.item?row.unblocks:undefined;
  if(proof?.item!==row.item)return null;
  if(isWriterChoice(proof)&&proof.revision===row.revision)
    return decision(row,proof.choice,proof.at,'Plain recorded · writer comment',target,null,checked);
  if(isChoiceReceipt(proof)&&proof.itemRevision===row.revision)
    return decision(row,proof.option.text,proof.at,'Plain recorded · choice receipt',target,proof.record,checked);
  return null;
}

export function signedDecision(row,answers,request,boundary,checked){
  try{
    const {answer}=disposition(answers,request,boundary);
    if(!answer||answer.seed!==row.item||request.itemRevision!==row.revision||
       (request.settlement&&request.settlement.target!==row.unblocks))return null;
    const target=answer.action==='choose'?request.settlement?.target:undefined;
    return decision(row,answer.optionLabel??'Later',new Date(answer.recordedAt*1000).toISOString(),
      'Verified signed · Deck',target,answer.receiptIri,checked);
  }catch{return null;}
}

export function latest(values){
  let best=null,ambiguous=false;
  for(const value of values){
    if(!decisions.has(value))continue;
    if(!best||Date.parse(value.at)>Date.parse(best.at)){best=value;ambiguous=false;}
    else if(Date.parse(value.at)===Date.parse(best.at)){
      if(value.item!==best.item||value.choice!==best.choice||value.target!==best.target||
         (value.reference&&best.reference&&value.reference!==best.reference))ambiguous=true;
      else if(value.checked>best.checked)best=value;
    }
  }
  return ambiguous?null:best;
}

// Only a separately admitted synchronous projection of verified writer
// evidence may supply execution. No transport or default provider here.
export function execution(value,lookup,now){
  if(!decisions.has(value)||!value.target||!value.reference||typeof lookup!=='function')return null;
  try{
    const fact=lookup(value.reference);
    if(fact?.receipt!==value.reference||fact.item!==value.item||fact.itemRevision!==value.revision||
       fact.target!==value.target||!revision(fact.revision)||fact.complete!==true||fact.stale!==false||
       !['pending','succeeded','failed'].includes(fact.state)||!instant(fact.at)||Date.parse(fact.at)>now||
       !instant(fact.validUntil)||Date.parse(fact.validUntil)<=now||typeof fact.source!=='string'||
       !fact.source.trim()||fact.source.length>128)return null;
    return {state:fact.state,source:fact.source,revision:fact.revision,at:fact.at,validUntil:fact.validUntil};
  }catch{return null;}
}

export function workOwner(record,target){
  if(record?.iri!==target||record.asOf?.stale!==false||record.raw?.scope!==RECORD_GRAPH)return null;
  const facts=record.raw.facts?.filter(f=>['schema:agent','https://schema.org/agent'].includes(f.predicate));
  if(facts?.length!==1||![true,'true'].includes(facts[0].resource))return null;
  const owner=facts[0].value;
  return typeof owner==='string'&&/^https:\/\/[^\s<>"{}|^\x60\\]+$/.test(owner)&&owner!==target?owner:null;
}
