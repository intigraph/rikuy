import {storedRows} from '../stored-query.mjs';
export const QUERY='rikuy_work_item_spend_v1';
export const unavailable=reason=>({state:'Unavailable',reason});
const count=v=>/^(0|[1-9][0-9]*)$/.test(String(v))&&Number.isSafeInteger(Number(v));
export function validateSpend(body,definition,params){
  try{
    if(body?.partial===true||body?.complete===false||body?.truncated!==false)throw Error('Partial query response');
    const rows=storedRows(body,definition,params);
    if(rows.length>=64)throw Error('Query row boundary reached');
    if(!rows.length)throw Error('No usage evidence');
    const seen=new Set();let tokens=0,attributed=0,unattributed=0,other=0;
    const groups=rows.map(r=>{
      if(String(r.missingTokens)!=='0')throw Error('Missing token evidence');
      if(r.workitem!==params.workitem||r.start!==params.start||r.end!==params.end||!r.source||!r.harness||!r.model||!['tokens','attributed','unattributed','other'].every(k=>count(r[k])))throw Error('Invalid coverage or source window');
      const key=JSON.stringify([r.source,r.harness,r.model]);if(seen.has(key))throw Error('Duplicate usage group');seen.add(key);
      for(const k of ['source','harness','model'])if(typeof r[k]!=='string'||r[k].length>512)throw Error('Invalid source label');
      tokens+=Number(r.tokens);attributed+=Number(r.attributed);unattributed+=Number(r.unattributed);other+=Number(r.other);
      return {source:r.source,harness:r.harness,model:r.model,tokens:Number(r.tokens)};
    });
    if(![tokens,attributed,unattributed,other,attributed+unattributed+other].every(Number.isSafeInteger))throw Error('Usage count overflow');
    if(attributed===0)throw Error('No item-attributed requests');
    // Price only a complete projection: every disjoint group cites one catalogue.
    const priced=rows.every(r=>typeof r.catalogue==='string'&&r.catalogue.length>0&&r.catalogue.length<=512&&r.catalogue===rows[0].catalogue&&typeof r.usd==='string'&&/^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(r.usd)&&Number.isFinite(Number(r.usd)));
    const usd=priced?rows.reduce((sum,r)=>sum+Number(r.usd),0):null;
    return {state:unattributed?'partial':'measured',tokens,groups,coverage:{attributed,unattributed,other},window:{start:params.start,end:params.end},usd:Number.isFinite(usd)?usd:null,catalogue:priced?rows[0].catalogue:null};
  }catch(error){return unavailable(error.message);}
}
