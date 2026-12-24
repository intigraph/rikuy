import {localTime} from '../local-time.mjs';
import {layoutLabel} from '../layout/model.mjs';
import {element as el,inspectButton,detailsDialog} from '../evidence.mjs';

function point(week,key,graph=false){
  const label=`${week[key]} ${key} · week starting ${week.week} UTC`;
  const button=inspectButton([graph?'graph':'table',week.week,key].join('-'),graph?undefined:String(week[key]),label,trigger=>{
    const dialog=detailsDialog(trigger,label,'Back to Metrics');
    const proof=week.evidence;
    if(!proof){dialog.append(el('p','Daily evidence UNKNOWN'));return;}
    dialog.append(el('p',`${week.partial?'Partial week':'Full week'} · From ${localTime(proof.from)} to ${localTime(proof.until)} (exclusive)`),
      el('p',`board_items · tx ${proof.tx??'UNKNOWN'} · read window ${localTime(proof.start)} to ${localTime(proof.end)} (exclusive)`,'note'),
      el('p','Partial evidence · aggregates only. Individual item IDs and revisions are unavailable.'),
      el('h3','Certified daily buckets · UTC'));
    const list=el('ul');
    for(const bucket of proof[key])list.append(el('li',`${bucket.day} · ${bucket.count} ${key}`));
    dialog.append(list.children.length?list:el('p','No contributing buckets in the certified interval.'));
  });
  button.title=label;
  return button;
}
const value=m=>m.value===null?'UNKNOWN':Number.isInteger(m.value)?String(m.value):m.value.toFixed(2);
function tile(label,m,key){
  const n=el('dl',undefined,'rk-metric');
  n.dataset.metric=key;
  if(m.value===null)n.dataset.state='unknown';
  n.append(el('dt',label,'k'),el('dd',value(m),'v'),el('dd',m.reason||m.unit,'note'));
  return n;
}
export function renderMetrics(root,view){
  root.replaceChildren();root.append(el('p',layoutLabel(view.layout),'source-status'));
  const panels={};
  const panel=(key,title,kind)=>{const n=el('section',undefined,'brief-panel');n.dataset.panel=key;n.dataset.kind=kind;const h=el('h2',title);h.id='metrics-'+key;n.setAttribute('aria-labelledby',h.id);n.append(h);panels[key]=n;return n;};
  const delivery=panel('delivery','Delivery','tiles'),tiles=el('div',undefined,'tiles');
  for(const [key,label]of [['frequency','Deployment frequency'],['lead','Lead time for changes'],['failure','Change failure rate'],['restore','Time to restore']])tiles.append(tile(label,view[key],key));delivery.append(tiles);
  const throughput=panel('throughput','Created vs closed · UTC weeks','tiles');
  throughput.append(el('p','Created (left) / closed (right) · tap a bar or table count for evidence. 200 per week cap · partial weeks show observed days only.','note'));
  if(!view.weeks?.length)throughput.append(el('p','UNKNOWN · weekly counts aren’t available.','tile unknown'));
  else{
    const chart=el('div',undefined,'metrics-chart');chart.setAttribute('role','group');chart.setAttribute('aria-label','Created and closed counts per UTC week with a 200 per week cap line. Exact values follow in the table.');
    const max=Math.max(200,...view.weeks.flatMap(w=>[w.created,w.closed]));
    const cap=el('div','200 cap','metrics-cap');cap.style.bottom=(200/max*100)+'%';chart.append(cap);chart.style.setProperty('--cap',cap.style.bottom);
    for(const w of view.weeks){const group=el('div',undefined,'metrics-bars');group.dataset.week=w.week.slice(5);
      for(const key of ['created','closed']){
        const target=point(w,key,true);
        const bar=el('div',undefined,'metrics-bar '+key);bar.style.height=(w[key]/max*100)+'%';target.append(bar);group.append(target);
      }chart.append(group);}throughput.append(chart);
    const table=el('table'),caption=el('caption','Weekly counts · created / closed');table.append(caption);const head=el('tr');for(const x of ['Week starting','Created','Closed']){const th=el('th',x);th.scope='col';head.append(th);}const thead=el('thead');thead.append(head);table.append(thead);const body=el('tbody');
    for(const w of view.weeks){const tr=el('tr');tr.append(el('td',w.week+(w.partial?` (${w.days}/7 days)`:'')),...['created','closed'].map(key=>{const cell=el('td');cell.append(point(w,key));return cell;}));body.append(tr);}table.append(body);throughput.append(table);
  }
  const asks=panel('asks','Asks','ask'),card=el('div',undefined,'ask');card.append(tile('Needs you',view.asks,'asks'),el('p','Read-only · decisions remain in Today.','note'));asks.append(card);
  for(const key of view.layout.panels)root.append(panels[key]);
  root.append(el('p','Checked '+localTime(Date.now())+' · each source is checked independently.','source-status'));
}
