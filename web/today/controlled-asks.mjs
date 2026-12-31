import {snapshotPrivacy} from './snapshot-privacy.mjs';
import {readSelection} from '../deck/handoff.mjs';
import {ANSWER_LIMIT,signedWords} from './signed-answers.mjs';

// Opt-in projection for sources a deployment designates as controlled. It
// redacts them before any panel holds the row and says whether one exact
// revision may be offered to the existing signed path. It grants nothing: it
// has no writer, no signer and no plain choice. Labels here are public text.
//
// controlledAsks = [{
//   item,        exact item IRI
//   revision,    the only item revision that may be offered for signing
//   label,       optional public stand-in for the title
//   group,       optional key; related cards are shown together
//   groupLabel,  optional public heading for the group
//   held         optional; true keeps the card visible with no signing link
// }]
export const PRIVATE_LABEL='Private decision';
const fields=new Set(['item','revision','label','group','groupLabel','held']);
// An allow list: a column added to a query later stays private by default.
const visible=['item','id','revision','modified','created','closed','due','status','priority','rank','rankLabel','owner',
  'kind','unblocks','expires','askMetadata','answerChecked','deferredAt','deferredBy','graph'];
const text=(value,max)=>value===undefined||(typeof value==='string'&&!!value.trim()&&value.length<=max);
const idOf=item=>item.split('/').at(-1);

function designation(entry){
  const valid=Object.keys(entry).every(key=>fields.has(key))&&
    Number.isSafeInteger(entry.revision)&&entry.revision>0&&
    text(entry.label,80)&&text(entry.group,80)&&text(entry.groupLabel,80)&&
    (entry.held===undefined||typeof entry.held==='boolean');
  // A recognizable source with a bad designation stays private and held.
  if(!valid)return Object.freeze({revision:null,label:PRIVATE_LABEL,group:null,groupLabel:null,held:true});
  return Object.freeze({revision:entry.revision,label:entry.label?.trim()??PRIVATE_LABEL,
    group:entry.group??null,groupLabel:entry.groupLabel?.trim()??null,held:entry.held===true});
}

export function makeControlledAsks(config=[],quoteSources=[]){
  const privacy=snapshotPrivacy(config,quoteSources);
  const designated=new Map();
  for(const entry of config)designated.set(entry.item,designation(designated.has(entry.item)?{}:entry));
  const active=designated.size||quoteSources.length;
  const get=item=>designated.get(item);
  const project=row=>{
    const rule=get(row?.item);
    if(!rule)return row;
    const result={};
    for(const key of visible)if(Object.hasOwn(row,key))result[key]=row[key];
    result.title=rule.label;
    // Whether an answer exists is needed for age and signing. Its text is not.
    if(row.decision||row.decided)result.decision='Decision recorded';
    result.controlled={...rule,featured:row.kind==='ask'||/^ASK Stiwi\b/i.test(row.title)};
    return result;
  };
  const projectRows=rows=>{
    if(!active||!rows.some(row=>get(row?.item)||privacy.references(row)))return rows;
    // Panel arrays also carry coverage flags as named properties.
    const result=[];
    for(const row of rows){
      if(get(row?.item))result.push(project(row));
      else if(!privacy.references(row))result.push(row);
    }
    for(const [key,value] of Object.entries(rows))
      if(!/^\d+$/.test(key)&&!privacy.references(value))result[key]=value;
    return result;
  };
  return Object.freeze({
    get,
    references:privacy.references,
    byId:id=>[...designated].find(([item])=>idOf(item)===id)?.[1],
    view(value){
      if(!active||!value)return value;
      if(Array.isArray(value))return projectRows(value);
      if(!Array.isArray(value.rows))return value;
      const rows=projectRows(value.rows),decided=value.decided&&projectRows(value.decided);
      return rows===value.rows&&decided===value.decided?value:{...value,rows,...(decided&&{decided})};
    },
    // Block designated records before reading. Withhold quoted material
    // before the readable view or technical details can retain it.
    reader(read){
      if(!active)return read;
      const wrapped=async entity=>{
        if(privacy.references(entity))throw Error('This record is private on Today');
        const record=await read(entity);
        return privacy.references(record)?privateRecord(entity,record,get,privacy):record;
      };
      wrapped.withheld=privacy.references;
      return wrapped;
    }
  });
}

// A link can explain a quotation anywhere in the record, including an
// unlabelled literal or a raw comment. Do not carry the original record along.
function privateRecord(iri,record,get,privacy){
  const links=[];
  for(const edge of record.links??[]){
    const rule=get(edge.iri)??get(edge.object)??get(edge.subject);
    if(rule)links.push({iri:edge.iri,label:rule.label,relation:'Private reference'});
    else if(!privacy.references(edge))links.push(edge);
  }
  return {iri,title:'Private reference',links,comments:[],coverage:'UNKNOWN · private references withheld'};
}

// Why this exact row may not be offered for signing now, or null if it may be.
// Every unreadable, partial or changed input is a refusal.
export function heldReason(row,stale,now=Date.now()){
  const rule=row.controlled,expires=Date.parse(row.expires);
  if(row.decision)return 'Decision recorded · open the Deck for its receipt';
  if(rule.held)return 'Held · this decision is not open for signing';
  if(stale)return 'Held · the latest source read is STALE';
  if(row.revision!==rule.revision)return 'Held · the source changed after this card was approved for display';
  if(row.kind!=='ask'||row.askMetadata)return 'Held · Ask metadata is missing or incomplete';
  if(!['open','in_progress'].includes(row.status))return 'Held · the source is not open for a decision';
  if(!Number.isFinite(expires))return 'Held · the reply-by time is UNKNOWN';
  if(expires<=now)return 'Expired · the reply-by time has passed';
  if(row.answerChecked!==true)return 'Held · an earlier answer could not be ruled out';
  return null;
}

// Use the existing adapter, but accept only its handoff to the signing Deck.
// Signing inside the card would print the private question on Today.
export const handoffOnly=adapter=>async row=>{
  const deps=await adapter(row);
  if(deps?.signed&&!deps.handoff)throw Object.assign(Error('Already signed'),{controlledReason:signedWords(deps.signed)?.state==='HISTORY'?
    'Held · a signed answer exists for an earlier version of this question'+(deps.preparing?' · the new request is being prepared':''):'Decision recorded · open the Deck for its receipt'});
  if(!deps?.handoff)throw Object.assign(Error('Signed handoff required'),{controlledReason:'Held · signing is off on this site'});
  return {handoff:deps.handoff};
};

// The moment a verified link stops being valid, or null when the request
// outlives the Ask and so does not match it.
export function linkExpiry(href,row){
  const request=readSelection(href).expiresAt*1000;
  return request<=Date.parse(row.expires)?request:null;
}

// Codes only. A refusal's own text can quote the request.
export function refusalText(error){
  if(typeof error?.controlledReason==='string')return error.controlledReason;
  if(error?.code==='answer-unknown')return 'Held · an earlier answer could not be ruled out';
  if(error?.code==='answer-limit')return `Held · answer UNKNOWN: the answers read together are over the limit of ${ANSWER_LIMIT.rows} rows or ${ANSWER_LIMIT.bytes/1024} KB`;
  if(error?.code==='preparing')return 'Being prepared · this version has no signing request yet';
  if(error?.code==='expired')return 'Expired · the signing request has ended';
  if(['changed','superseded'].includes(error?.code))return 'Held · the signing request does not match this source revision';
  return 'Held · no verified signing request for this source revision';
}

// Keep related cards together at the place of their first member. The order of
// groups and of ungrouped cards does not change.
export function groupAsks(rows){
  const result=[],groups=new Map();
  for(const row of rows){
    const key=row.controlled?.group;
    if(!key){result.push({rows:[row]});continue;}
    if(!groups.has(key)){
      const entry={key,rows:[]};
      groups.set(key,entry);result.push(entry);
    }
    const entry=groups.get(key);
    entry.rows.push(row);entry.label??=row.controlled.groupLabel;
  }
  return result;
}
