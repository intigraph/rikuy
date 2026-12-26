// Read-cost evidence for one stored query. The receipt is the JSON that
// scripts/admission/reader-packet.mjs prints from ten measured runs. A sentence,
// a pointer to an approval or a failed packet is not a measurement.
export const PACKET_SCHEMA='rikuy-reader-packet/v1',RUNS=10,BUDGET_SECONDS=1;
// The reasons that reader-packet.mjs writes, as a cause the page can put in plain words.
const CAUSES=[
  ['answer',/^sample \d+ returned (HTTP .+|no status)$/],
  ['incomplete',/^sample \d+ is not a complete response$/],
  ['duration',/^sample \d+ has no valid duration$/],
  ['runs',/^\d+ runs recorded; exactly \d+ are required$/],
  ['changed',/^timings belong to a different query template$/]
];
// These do not explain a failure: the timing itself, or a detail that nobody wrote down.
const BESIDE=/^((p50|max) \S+ s is not under \S+ s|.+ not recorded|rollback names no way to undo the registration)$/;
// Why a measurement that ran has failed, or null when there is no such measurement.
// 'slow' needs ten valid runs over the budget and no other cause; FAIL alone is not enough.
export function readCostFailure(receipt,name){
  if(receipt?.schema!==PACKET_SCHEMA||receipt.kind!=='measured'||!Array.isArray(receipt.readers))return null;
  const rows=receipt.readers.filter(row=>row?.name===name);
  if(rows.length!==1||rows[0].state!=='FAIL')return null;
  const {runs,p50Seconds:p50,maxSeconds:max,reasons=[]}=rows[0];
  if(!Array.isArray(reasons)||!reasons.every(reason=>typeof reason==='string'))return 'unknown';
  const cause=CAUSES.find(([,pattern])=>reasons.some(reason=>pattern.test(reason)));
  if(cause)return cause[0];
  const timed=runs===RUNS&&[p50,max].every(n=>Number.isFinite(n)&&n>0)&&p50<=max;
  return timed&&max>=BUDGET_SECONDS&&reasons.every(reason=>BESIDE.test(reason))?'slow':'unknown';
}
export function readCostPasses(receipt,name){
  if(receipt?.schema!==PACKET_SCHEMA||receipt.kind!=='measured'||!Array.isArray(receipt.readers))return false;
  // Only this query's own row counts: another reader's result says nothing about it.
  const rows=receipt.readers.filter(row=>row?.name===name);
  if(rows.length!==1)return false;
  const {state,runs,p50Seconds:p50,maxSeconds:max}=rows[0];
  return state==='PASS'&&runs===RUNS&&[p50,max].every(n=>Number.isFinite(n)&&n>0&&n<BUDGET_SECONDS)&&p50<=max;
}
