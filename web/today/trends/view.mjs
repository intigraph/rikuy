import {observations,comparison,duration,dayState} from './model.mjs';
import {element as el,inspectButton,detailsDialog} from '../evidence.mjs';
import {evidenceRow} from '../counts.mjs';

const definitions={
  age:['Oldest unanswered decision','Open items with a matching answer check and no recorded decision. Age from creation in hours.'],
  risk:['At-risk work','Needs you items marked blocked or past due. Date-only deadlines use midnight UTC.']
};
function format(key,value){
  if(value==null)return 'UNKNOWN';
  if(key==='risk')return String(value);
  return (value!==0&&Math.abs(value)<0.1?(value<0?'−':'')+'<0.1':Number(value.toFixed(1)))+' h';
}

function inspect(trigger,point,key,label,read,current){
  const dialog=detailsDialog(trigger,label+' · '+point.day+' UTC');
  const metric=point[key];
  const status=el('p',point.stale?'STALE · last successful read':point.daily?'Daily snapshot':'Selected day','note');
  status.setAttribute('role','status');
  if(current&&metric&&!point.daily){
    dialog.dataset.source='asks';
    dialog.dataset.checked=String(point.at);
  }
  dialog.append(status,el('p',definitions[key][1]));
  if(!metric){dialog.append(el('p','UNKNOWN · No verified sample for this day.'));return;}
  dialog.append(el('p',(metric.partial?'Partial · ':'')+format(key,metric.value)),
    el('p','Needs you · daily_brief_asks_v6 + daily_brief_ask_titles_v2 + daily_brief_ask_items_v4 · checked '+new Date(point.at).toISOString(),'note'));
  if(metric.partial)dialog.append(el('p','Incomplete coverage. Additional contributors UNKNOWN.'));
  if(!metric.rows.length&&!metric.partial)dialog.append(el('p','No matching records.'));
  for(const row of metric.rows){
    const card=evidenceRow(row,read,'asks');
    card.append(el('p',row.status+(row.due?' · due '+row.due:'')));
    dialog.append(card);
  }
}

const states=[['partial','partial'],['stale','stale'],['missing','no sample']];

function chart(days,key,read,visitAt){
  const [title,definition]=definitions[key],root=el('section');
  const peak=Math.max(...days.map(p=>p[key]?.value??0));
  const {delta,gap,from,to}=comparison(days,key,visitAt);
  const baseline=visitAt==null?'Last visit UNKNOWN · Last 24 hours':
    'Since last visit '+(Number.isSafeInteger(visitAt)&&days.some(p=>p.at===visitAt)?new Date(visitAt).toISOString():'');
  const plot=el('div',undefined,'trend-days');
  const count=state=>days.filter(p=>dayState(p,key)===state).length;
  const coverage=[(count('complete')+count('zero'))+'/7 complete',
    ...states.filter(([s])=>count(s)).map(([s,name])=>count(s)+' '+name)].join(' · ');
  const result=delta==null?'UNKNOWN ('+gap+')':(delta>0?'+':'')+format(key,delta);
  root.append(el('h4',title),el('p',definition,'note'),plot,
    el('p',coverage+' · '+baseline+' '+result,'note'));
  if(from!=null)root.append(el('p','Checks '+new Date(from).toISOString()+' and '+new Date(to).toISOString()+' · '+duration(to-from)+' apart','note'));
  for(const point of days){
    const metric=point[key],value=metric?.value;
    const state=(point.stale?'STALE ':'')+(metric?.partial?'Partial ':'');
    const label=title+' · '+point.day+' UTC · '+(metric?state+format(key,value):'No sample · UNKNOWN');
    const button=inspectButton('trend-'+key+'-'+point.day,'',label,
      trigger=>inspect(trigger,point,key,title,read,point===days.at(-1)));
    button.dataset.state=dayState(point,key);
    const bar=el('span',undefined,'trend-bar');
    if(value!=null)bar.style.height=(value?Math.max(2,32*value/peak):1)+'px';
    button.append(el('span',state+(value==null?'?':format(key,value))),bar,el('span',point.day.slice(5)));
    plot.append(button);
  }
  return root;
}

function legend(){
  const key=el('p',undefined,'note trend-key');
  for(const [state,name] of [['complete','complete'],['zero','zero'],['partial','partial'],['stale','stale'],['missing','? no sample']]){
    const item=el('span',undefined);
    item.dataset.state=state;
    item.append(el('i',undefined,'trend-swatch'),name);
    key.append(item);
  }
  return key;
}

export function trendPanel(series,visitAt){
  const observe=observations(series);
  return (root,view,at,stale,read,now=Date.now())=>{
    if(!root)return;
    const days=observe(view,at,stale,now);
    const latest=days.findLast(p=>p.at!=null);
    const focus=root.contains(document.activeElement)&&document.activeElement.dataset.inspect;
    root.replaceChildren(el('h3','Needs you · seven UTC days'),
      el('p','Updated '+(latest?new Date(latest.at).toISOString():'UNKNOWN')+' · '+(days.some(p=>p.daily)?'Daily snapshots · today uses a page read if missing':'This page only'),'note'),
      legend(),chart(days,'age',read,visitAt),chart(days,'risk',read,visitAt));
    if(focus)root.querySelector('[data-inspect="'+focus+'"]')?.focus({preventScroll:true});
  };
}
