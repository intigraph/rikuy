const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const value=m=>m.value===null?'UNKNOWN':Number.isInteger(m.value)?String(m.value):m.value.toFixed(2);
function tile(label,m,key){const n=el('div',undefined,'tile'+(m.value===null?' unknown':''));n.dataset.metric=key;n.append(el('div',value(m),'v'),el('div',label,'k'),el('p',m.reason||m.unit,'note'));return n;}
export function renderMetrics(root,view){
  root.replaceChildren();root.append(el('p',view.layout.fallback?'Layout: built-in fallback · no valid layout record.':'Layout: verified record.','source-status'));
  const panels={};
  const panel=(key,title,kind)=>{const n=el('section',undefined,'brief-panel');n.dataset.panel=key;n.dataset.kind=kind;const h=el('h2',title);h.id='metrics-'+key;n.setAttribute('aria-labelledby',h.id);n.append(h);panels[key]=n;return n;};
  const delivery=panel('delivery','Delivery','tiles'),tiles=el('div',undefined,'tiles');
  for(const [key,label]of [['frequency','Deployment frequency'],['lead','Lead time for changes'],['failure','Change failure rate'],['restore','Time to restore']])tiles.append(tile(label,view[key],key));delivery.append(tiles);
  const throughput=panel('throughput','Created vs closed · UTC weeks','tiles');
  throughput.append(el('p','200 per week cap · partial weeks show observed days only.','note'));
  if(!view.weeks?.length)throughput.append(el('p','UNKNOWN · no verified weekly source.','tile unknown'));
  else{
    const chart=el('div',undefined,'metrics-chart');chart.setAttribute('role','img');chart.setAttribute('aria-label','Created and closed counts per UTC week with a 200 per week cap line. Exact values follow in the table.');
    const max=Math.max(200,...view.weeks.flatMap(w=>[w.created,w.closed]));
    const cap=el('div','200 cap','metrics-cap');cap.style.bottom=(200/max*100)+'%';chart.append(cap);
    for(const w of view.weeks){const group=el('div',undefined,'metrics-bars');for(const key of ['created','closed']){const bar=el('div',undefined,'metrics-bar '+key);bar.style.height=(w[key]/max*100)+'%';bar.title=`${w.week}: ${w[key]} ${key}`;group.append(bar);}chart.append(group);}throughput.append(chart);
    const table=el('table'),caption=el('caption','Weekly counts · created / closed');table.append(caption);const head=el('tr');for(const x of ['Week starting','Created','Closed']){const th=el('th',x);th.scope='col';head.append(th);}const thead=el('thead');thead.append(head);table.append(thead);const body=el('tbody');
    for(const w of view.weeks){const tr=el('tr');tr.append(el('td',w.week+(w.partial?` (${w.days}/7 days)`:'')),el('td',String(w.created)),el('td',String(w.closed)));body.append(tr);}table.append(body);throughput.append(table);
  }
  const asks=panel('asks','Asks','ask'),card=el('div',undefined,'ask');card.append(tile('Needs you',view.asks,'asks'),el('p','Read-only · decisions remain in Today.','note'));asks.append(card);
  for(const key of view.layout.panels)root.append(panels[key]);
  root.append(el('p','Checked '+new Date().toISOString()+' · each source is checked independently.','source-status'));
}
