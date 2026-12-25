// Read-cost evidence for one stored query. The receipt is the JSON that
// scripts/admission/reader-packet.mjs prints from ten measured runs. A sentence,
// a pointer to an approval or a failed packet is not a measurement.
export const PACKET_SCHEMA='rikuy-reader-packet/v1',RUNS=10,BUDGET_SECONDS=1;
export function readCostPasses(receipt,name){
  if(receipt?.schema!==PACKET_SCHEMA||receipt.kind!=='measured'||!Array.isArray(receipt.readers))return false;
  // Only this query's own row counts: another reader's result says nothing about it.
  const rows=receipt.readers.filter(row=>row?.name===name);
  if(rows.length!==1)return false;
  const {state,runs,p50Seconds:p50,maxSeconds:max}=rows[0];
  return state==='PASS'&&runs===RUNS&&[p50,max].every(n=>Number.isFinite(n)&&n>0&&n<BUDGET_SECONDS)&&p50<=max;
}
