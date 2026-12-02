import {readFile} from 'node:fs/promises';
import {PANELS} from '../web/today/layout/model.mjs';
import {renderStored} from '../web/today/stored-query.mjs';
const definition=JSON.parse(await readFile(new URL('../queries/rikuy-layout-v1.json',import.meta.url)));
export const layoutSource=screen=>({definition,params:{screen,at:new Date().toISOString()},coverageVerified:true,admission:{registrationTag:'synthetic-demo-only',sha:'0'.repeat(40),runsMs:Array(10).fill(0),rollback:'disable demo'}});
export function demoLayout(params){
  if(!Object.hasOwn(PANELS,params?.screen))throw Error('Unknown demo screen');
  const rows=[...PANELS[params.screen]].reverse().map((panel,position)=>({layout:'urn:example:layout:'+params.screen,screen:params.screen,version:'1',validFrom:'2000-01-01T00:00:00Z',validUntil:'2100-01-01T00:00:00Z',slot:'urn:example:slot:'+position,panel,position:String(position)}));
  return {query:definition.name,sparql:renderStored(definition,params),rows,count:rows.length,truncated:false};
}
