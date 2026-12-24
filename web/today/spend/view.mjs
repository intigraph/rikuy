import {localTime} from '../local-time.mjs';
export function renderSpend(root,view){
  const doc=root.ownerDocument;root.replaceChildren();
  const line=text=>{const p=doc.createElement('p');p.textContent=text;root.append(p);};
  line(view.state==='Unavailable'?`Unavailable · ${view.reason}`:`${view.state} · ${view.tokens.toLocaleString('en-US')} tokens`);
  if(view.state==='Unavailable')return;
  line(`COVERAGE · ${view.coverage.attributed} item-attributed / ${view.coverage.unattributed} unattributed requests · ${view.coverage.other} attributed elsewhere (same sources)`);
  line(`From ${localTime(view.window.start)} up to but not including ${localTime(view.window.end)}`);
  for(const g of view.groups)line(`${g.harness} / ${g.model} · ${g.tokens.toLocaleString('en-US')} tokens · ${g.source}`);
  if(view.usd!==null)line(`USD ${view.usd.toFixed(6)} · price catalogue ${view.catalogue}`);
}
