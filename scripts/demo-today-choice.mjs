// Synthetic plain-choice flow; the demo server owns the mock receipt endpoint.
import {renderAsks,setAskChoiceAdapter} from '/today/home-view.mjs';
import {makeAskChoiceAdapter,hasCuratedRequest} from '/today/ask-choice-adapter.mjs';
const row={id:'sample-choice',item:'https://example.test/item/sample-choice',revision:3,title:'Choose the next step (Verify / Wait / Stop)',status:'open',priority:1,created:'2026-12-01T00:00:00Z',gates:['ask-type'],options:'',rec:''};
const render=()=>{renderAsks({rows:[row],incomplete:false},null,Date.now());document.getElementById('asks-status').textContent='1 ordinary Ask · synthetic demo';};
const choices=makeAskChoiceAdapter({endpoint:location.origin+'/demo-choice'},{readerOrigin:location.origin,reload:render});
setAskChoiceAdapter(choices,async card=>hasCuratedRequest({rows:[]},card));
render();
choices.start();
window.demoChoiceRendered=true;
