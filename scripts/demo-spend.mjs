import {fixture,definition,params} from '../tests/spend-fixture.mjs';
import {validateSpend} from '../web/today/spend/model.mjs';
// Only serialized synthetic views are served; production activation is unchanged.
export const spendDemo=()=>['measured','partial','absent'].map(kind=>{const p={...params,workitem:'https://example.org/item/'+kind};return {item:p.workitem,view:validateSpend(fixture(kind,p),definition,p)};});
