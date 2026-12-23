import {readSelection} from '../deck/handoff.mjs';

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
const itemIri=value=>typeof value==='string'&&/^https:\/\/[^\s/?#]+\/item\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value);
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

export function makeControlledAsks(config){
  const designated=new Map();
  if(config!==undefined){
    // A source that cannot be identified cannot be redacted. Refuse the whole
    // configuration, so the page starts no reader. Never echo an entry.
    if(!Array.isArray(config)||config.some(entry=>!itemIri(entry?.item)))throw Error('Controlled Ask configuration is invalid');
    for(const entry of config)designated.set(entry.item,designation(designated.has(entry.item)?{}:entry));
  }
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
    if(!rows.some(row=>get(row?.item)))return rows;
    // Panel arrays also carry coverage flags as named properties.
    const result=Object.assign([],rows);
    for(const [index,row] of rows.entries())result[index]=project(row);
    return result;
  };
  return Object.freeze({
    get,
    byId:id=>[...designated].find(([item])=>idOf(item)===id)?.[1],
    view(value){
      if(!designated.size||!value)return value;
      if(Array.isArray(value))return projectRows(value);
      if(!Array.isArray(value.rows))return value;
      const rows=projectRows(value.rows);
      return rows===value.rows?value:{...value,rows};
    },
    // A designated record is not readable from Today. Another record may link to
    // it, so its name is replaced there and in the raw technical details.
    reader(read){
      if(!designated.size)return read;
      const wrapped=async entity=>{
        if(get(entity))throw Error('This record is private on Today');
        return redactLinks(await read(entity),get);
      };
      wrapped.withheld=item=>!!get(item);
      return wrapped;
    }
  });
}

const edgeRule=(edge,get)=>get(edge?.object)??get(edge?.subject)??get(edge?.value)??get(edge?.iri);
const relabel=(edges,get)=>edges.map(edge=>{const rule=edgeRule(edge,get);return rule?{...edge,label:rule.label}:edge;});
function redactLinks(record,get){
  if(!Array.isArray(record?.links))return record;
  const result={...record,links:relabel(record.links,get)};
  if(record.raw){
    result.raw={...record.raw};
    for(const key of ['facts','rows'])if(Array.isArray(record.raw[key]))result.raw[key]=relabel(record.raw[key],get);
  }
  return result;
}

// Why this exact row may not be offered for signing now, or null if it may be.
// Every unreadable, partial or changed input is a refusal.
export function heldReason(row,stale,now=Date.now()){
  const rule=row.controlled,expires=Date.parse(row.expires);
  if(row.decision)return 'Decision recorded · open the Deck for its receipt';
  if(rule.held)return 'Held · this decision is not open for signing';
  if(stale)return 'Held · the latest source read is STALE';
  if(row.revision!==rule.revision)return 'Held · the source changed after this card was approved for display';
  if(row.kind!=='ask'||row.askMetadata||!row.unblocks)return 'Held · Ask metadata is missing or incomplete';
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
  if(!deps?.handoff)throw Object.assign(Error('Signed handoff required'),{controlledReason:'Held · signing is not admitted on this deployment'});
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
