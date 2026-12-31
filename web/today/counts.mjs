import {localTime} from './local-time.mjs';
import {element as el,detailsDialog,inspectButton} from './evidence.mjs';

const sources={
  asks:'daily_brief_asks_v6 + daily_brief_ask_titles_v2',
  priorities:'daily_brief_priorities_v4',
  deploys:'daily_brief_deploys_v1',
  changes:'daily_brief_changes_v1',
  later:'daily_brief_later_v1'
};

function coverage(view){
  if(view.moreThan20)return 'Partial · 20+ active items. Only the selected 20 are available.';
  if(view.partial)return `Partial · ${view.atLeast}+ events. Counts cover only the latest ${view.rows.length}.`;
  if(view.atLimit)return 'Partial · latest 20 returned. More may exist.';
  if(view.incomplete||view.hasMore)return 'Partial · coverage incomplete. Additional items UNKNOWN.';
  return 'Coverage limited to this validated read.';
}

export function evidenceRow(row,read,source){
  const card=el('article');
  if(source==='deploys'){
    card.append(el('h3',(row.service||'Service UNKNOWN')+' · '+row.outcome),
      el('p',row.event),el('p',localTime(row.occurredAt)),
      el('p',`Artifact ${row.artifact||'UNKNOWN'} · environment ${row.environment||'UNKNOWN'} · revision UNKNOWN`,'note'));
    return card;
  }
  card.append(el('h3',row.title),el('p',`${row.id} · revision ${row.revision??'UNKNOWN'}`));
  if(source==='changes')card.append(el('p','Closed '+localTime(row.closed)));
  else card.append(el('p',`Created ${localTime(row.created)} · updated ${localTime(row.modified)}`));
  if(source==='asks'&&row.decision)card.append(el('p',row.decision));
  if(source==='asks'&&row.askMetadata==='incomplete')card.append(el('p','Ask metadata incomplete','unavailable'));
  if(read&&!read.withheld?.('https://seeds.local/item/'+row.id)&&/^aegis-[a-z0-9]+(?:\.[0-9]+)*$/.test(row.id)){
    const open=inspectButton('record-'+row.id,'Open record','record for '+row.id,async trigger=>{
      const dialog=detailsDialog(trigger,row.id,'Back to evidence');
      const root=el('section');
      dialog.append(el('p','Separate record read · may differ from the selected revision.','note'),root);
      try{
        const {mountRecord}=await import('./record-view.mjs');
        if(dialog.open)await mountRecord(root,{read}).open('https://seeds.local/item/'+row.id,row.title);
      }catch{root.textContent='Record unavailable';}
    });
    card.append(open);
  }
  return card;
}

export function countControls(source,view,at,stale,read){
  return (key,text,label,rows=view.rows||view,badge)=>{
    const show=trigger=>{
      const dialog=detailsDialog(trigger,label+' · '+rows.length+(source==='deploys'?' events':' items')+' returned');
      dialog.dataset.source=source;
      dialog.dataset.checked=String(at);
      const status=el('p',stale?'STALE · last successful read':'Selected snapshot','note');
      status.setAttribute('role','status');
      dialog.append(status,el('p',sources[source]+' · checked '+(Number.isFinite(at)?localTime(at):'UNKNOWN'),'note'),
        el('p',coverage(view)));
      if(view.since)dialog.append(el('p','Since '+view.since+(view.until?' until '+view.until+' (exclusive)':'')));
      for(const row of rows)dialog.append(evidenceRow(row,read,source));
      if(!rows.length)dialog.append(el('p','No matching rows in this read.'));
    };
    // The badge is a pointer shortcut. Keep the tab itself and its keyboard
    // behavior intact, with an equivalent native button inside the panel.
    if(badge)badge.onclick=event=>{
      event.stopPropagation();
      show(badge.closest('[role=tab]')||badge);
    };
    return inspectButton(key,text,label,show);
  };
}

export function refreshNotice(checked,reasons){
  const dialog=document.querySelector('dialog.evidence[data-source]');
  if(!dialog)return;
  const {source}=dialog.dataset;
  if(String(checked[source])!==dialog.dataset.checked||reasons[source]){
    dialog.querySelector('[role=status]').textContent='STALE · selected snapshot retained. '+(reasons[source]?'Live read failed.':'A newer read is available in the brief.');
  }
}
