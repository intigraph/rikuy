export function renderSpend(root,view){
  const doc=root.ownerDocument;root.replaceChildren();
  const line=text=>{const p=doc.createElement('p');p.textContent=text;root.append(p);};
  line(view.state==='Unavailable'?`Unavailable · ${view.reason}`:`${view.state} · ${view.tokens.toLocaleString('en-US')} tokens`);
  if(view.state==='Unavailable')return;
  line(`COVERAGE · ${view.coverage.attributed} item-attributed / ${view.coverage.unattributed} unattributed requests · ${view.coverage.other} attributed elsewhere (same sources)`);
  line(`Source window · ${view.window.start} → ${view.window.end} (end exclusive)`);
  for(const g of view.groups)line(`${g.harness} / ${g.model} · ${g.tokens.toLocaleString('en-US')} tokens · ${g.source}`);
  if(view.usd!==null)line(`USD ${view.usd.toFixed(6)} · price catalogue ${view.catalogue}`);
}
