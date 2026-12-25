import {BUDGET_SECONDS,PACKET_SCHEMA,RUNS} from '../web/today/read-cost.mjs';
// Invented packet rows in the shape reader-packet.mjs prints. They exercise the
// gate only and are not measurements of any query.
export const readCostPacket=(...names)=>({schema:PACKET_SCHEMA,kind:'measured',state:'PASS',
  readers:names.map(name=>({name,state:'PASS',runs:RUNS,p50Seconds:BUDGET_SECONDS/100,maxSeconds:BUDGET_SECONDS/50}))});
