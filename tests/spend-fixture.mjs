import {readFile} from 'node:fs/promises';
import {renderStored} from '../web/today/stored-query.mjs';
export const definition=JSON.parse(await readFile(new URL('../queries/rikuy-work-item-spend-v1.json',import.meta.url)));
export const params={workitem:'https://example.org/item/measured',start:'2026-01-01T00:00:00Z',end:'2026-01-02T00:00:00Z'};
export const source={definition,coverageVerified:true,admission:{registrationTag:'synthetic',readCostReceipt:'synthetic',sha:'a'.repeat(40),runsMs:Array(10).fill(1),rollback:'disable'}};
export function fixture(kind='measured',p=params){
 const rows=kind==='absent'?[]:[{...p,source:'urn:example:source:one',harness:'example-harness',model:'example-model',tokens:'1200',attributed:'3',unattributed:kind==='partial'?'2':'0',other:'1',missingTokens:'0'},{...p,source:'urn:example:source:two',harness:'other-harness',model:'other-model',tokens:'800',attributed:'2',unattributed:'0',other:'0',missingTokens:'0'}];
 return {query:definition.name,sparql:renderStored(definition,p),count:rows.length,rows,truncated:false};
}
