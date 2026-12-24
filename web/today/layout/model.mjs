// Screen vocabulary is local: records can reorder existing panels, never mint UI.
export const PANELS=Object.freeze({today:Object.freeze(['needs-you','overview','changes','other-decisions','deferred','watches','later','held','spend']),metrics:Object.freeze(['delivery','throughput','asks'])});
export const QUERY='rikuy_layout_v1';
export const fallback=(screen,reason)=>({panels:[...PANELS[screen]],fallback:true,reason});
export const layoutLabel=view=>view.reason==='reader off'?'Using the standard layout':view.fallback?`layout: built-in (${view.reason})`:'layout: Quipu record';
const scalar=v=>v&&typeof v==='object'&&'value' in v?v.value:v;
const integer=v=>/^(0|[1-9][0-9]*)$/.test(String(v))&&Number.isSafeInteger(Number(v));
const instant=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,19)===v.slice(0,19);
export function validateLayout(body,screen,now=Date.now()){
  const fail=reason=>fallback(screen,reason),known=PANELS[screen];
  if(!known)throw Error('Unknown screen');
  if(body===undefined)return fail('read failed');
  if(body?.truncated===true||body?.rows?.length>=32)return fail('truncated');
  if(!Array.isArray(body?.rows)||body.count!==body.rows.length||body.truncated!==false)return fail('shape mismatch');
  if(!body.rows.length)return fail('absent');
  const rows=body.rows.map(row=>Object.fromEntries(Object.entries(row??{}).map(([k,v])=>[k,scalar(v)])));
  const first=rows[0],positions=new Set(),ids=new Set(),slots=new Set();
  for(const row of rows){
    if(typeof row.layout!=='string'||! /^(https?:\/\/|urn:)/.test(row.layout)||typeof row.slot!=='string'||! /^(https?:\/\/|urn:)/.test(row.slot)||row.screen!==screen||!integer(row.version)||Number(row.version)<1||!integer(row.position)||!instant(row.validFrom)||!instant(row.validUntil)||Date.parse(row.validFrom)>=Date.parse(row.validUntil)||row.width!==undefined&&!['full','half','third'].includes(row.width))return fail('shape mismatch');
    if(['layout','screen','version','validFrom','validUntil'].some(k=>row[k]!==first[k]))return fail('shape mismatch');
    if(!known.includes(row.panel))return fail('unknown panel id');
    if(positions.has(Number(row.position)))return fail('duplicate position');
    if(ids.has(row.panel)||slots.has(row.slot))return fail('shape mismatch');
    positions.add(Number(row.position));ids.add(row.panel);slots.add(row.slot);
  }
  if(rows.length!==known.length)return fail('shape mismatch');
  if(now<Date.parse(first.validFrom)||now>=Date.parse(first.validUntil))return fail('inactive');
  return {panels:rows.sort((a,b)=>Number(a.position)-Number(b.position)).map(r=>r.panel),fallback:false};
}
