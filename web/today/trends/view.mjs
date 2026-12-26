import {localTime} from '../local-time.mjs';
import {observations,comparison,duration,dayState,riskOwners} from './model.mjs';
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

function inspect(trigger,point,key,label,read,current,context=[]){
  const dialog=detailsDialog(trigger,label+' · '+point.day+' UTC');
  const metric=point[key];
  const status=el('p',point.stale?'STALE · last successful read':point.daily?'Daily snapshot':'Selected day','note');
  status.setAttribute('role','status');
  if(current&&metric&&!point.daily){
    dialog.dataset.source='asks';
    dialog.dataset.checked=String(point.at);
  }
  dialog.append(status,el('p',definitions[key][1]),...context);
  if(!metric){dialog.append(el('p','UNKNOWN · No verified sample for this day.'));return;}
  dialog.append(el('p',(metric.partial?'Partial · ':'')+format(key,metric.value)),
    el('p','Needs you · '+sources+' · checked '+localTime(point.at),'note'));
  if(metric.partial)dialog.append(el('p','Incomplete coverage. Additional contributors UNKNOWN.'));
  if(!metric.rows.length&&!metric.partial)dialog.append(el('p','No matching records.'));
  for(const row of metric.rows){
    const card=evidenceRow(row,read,'asks');
    card.append(el('p',row.status+(row.due?' · due '+row.due:'')));
    dialog.append(card);
  }
}

const states=[['partial','partial'],['stale','stale'],['missing','no sample']];
const sources='daily_brief_asks_v6 + daily_brief_ask_titles_v2 + daily_brief_ask_items_v4';
const clock=at=>localTime(at);

// Today's value, or the word for why there is none. A partial or stale number
// always carries its word, so it is never read as a verified total.
function headline(point,key){
  const state=dayState(point,key),metric=point[key];
  const value=el('b',metric?format(key,metric.value):'UNKNOWN','trend-value');
  value.dataset.state=state;
  const word=state==='missing'?'no sample':state==='partial'||state==='stale'?state:
    key==='age'&&!metric.rows.length?'none waiting':'';
  return word?[value,' ',el('span',word,'trend-word')]:[value];
}

function movement(key,{delta,gap},visitAt){
  const since=visitAt==null?'last 24 hours':'since last visit';
  if(delta==null)return 'Change UNKNOWN · '+gap;
  return (delta?(delta>0?'Up ':'Down ')+format(key,Math.abs(delta)):'Unchanged')+' · '+since;
}

function chart(days,key,read,visitAt){
  const title=definitions[key][0],root=el('section');
  const peak=Math.max(...days.map(p=>p[key]?.value??0));
  const heading=el('h4'),plot=el('div',undefined,'trend-days'),today=days.at(-1);
  const known=days.filter(p=>['complete','zero'].includes(dayState(p,key))).length;
  const summary=movement(key,comparison(days,key,visitAt),visitAt)+' · '+known+'/7 complete';
  // Keep the comparison and its contributing day on the same snapshot.
  const current=inspectButton('trend-current-'+key,'',title,
    trigger=>inspect(trigger,today,key,title,read,true,comparisonNotes(days,key,visitAt)));
  const label=el('span',title+' ','trend-label');
  label.append(...headline(today,key));
  current.setAttribute('aria-label',label.textContent+' · '+summary+' · Inspect '+today.day+' UTC');
  current.append(label,el('span',summary,'note'));
  heading.append(current);
  root.append(heading,plot);
  for(const point of days){
    const metric=point[key],value=metric?.value;
    const words=[...(point.stale?['stale']:[]),...(metric?.partial?['partial']:[])];
    const label=title+' · '+point.day+' UTC · '+(metric?words.map(w=>(w==='stale'?'STALE':'Partial')+' ').join('')+format(key,value):'No sample · UNKNOWN');
    const button=inspectButton('trend-'+key+'-'+point.day,'',label,
      trigger=>inspect(trigger,point,key,title,read,point===days.at(-1)));
    button.dataset.state=dayState(point,key);
    const bar=el('span',undefined,'trend-bar');
    if(value==null)bar.hidden=true;
    else bar.style.height=(value?Math.max(2,24*value/peak):1)+'px';
    button.append(...words.map(w=>el('span',w,'trend-word')),el('span',value==null?'?':format(key,value)),bar,el('span',point.day.slice(5)));
    plot.append(button);
  }
  return root;
}

// The full evidence line for each chart, kept behind the disclosure.
function evidence(days,key,visitAt){
  const [title,definition]=definitions[key];
  return [el('h5',title),el('p',definition,'note'),...comparisonNotes(days,key,visitAt)];
}

function comparisonNotes(days,key,visitAt){
  const {delta,gap,from,to}=comparison(days,key,visitAt);
  const baseline=visitAt==null?'Last visit UNKNOWN · Last 24 hours':
    'Since last visit '+(Number.isSafeInteger(visitAt)&&days.some(p=>p.at===visitAt)?localTime(visitAt):'');
  const count=state=>days.filter(p=>dayState(p,key)===state).length;
  const coverage=[(count('complete')+count('zero'))+'/7 complete',
    ...states.filter(([s])=>count(s)).map(([s,name])=>count(s)+' '+name)].join(' · ');
  const result=delta==null?'UNKNOWN ('+gap+')':(delta>0?'+':'')+format(key,delta);
  const nodes=[el('p',coverage+' · '+baseline+' '+result,'note')];
  if(from!=null)nodes.push(el('p','Checks '+localTime(from)+' and '+localTime(to)+' · '+duration(to-from)+' apart','note'));
  return nodes;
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

function inspectOwners(trigger,found,read){
  const {at,owners,rows,state,partial}=found;
  const dialog=detailsDialog(trigger,'Risk owners · '+rows.length+(rows.length===1?' item':' items'));
  dialog.dataset.source='asks';
  dialog.dataset.checked=String(at);
  const status=el('p',state==='stale'?'STALE · last successful read':'Current read','note');
  status.setAttribute('role','status');
  dialog.append(status,el('p',definitions.risk[1]+' Owners are the recorded assignees.'),
    el('p','Needs you · '+sources+' · checked '+localTime(at),'note'));
  if(partial)dialog.append(el('p','Incomplete coverage. Additional items and owners UNKNOWN.'));
  if(!rows.length&&!partial)dialog.append(el('p','No matching records.'));
  for(const owner of owners)for(const row of owner.rows){
    const card=evidenceRow(row,read,'asks');
    card.querySelector('h3').after(el('p',(owner.kind==='named'?'Owner ':'')+owner.name+' · '+row.status+(row.due?' · due '+row.due:'')));
    dialog.append(card);
  }
}

// One line of owners below the risk chart. It uses the current read, which can
// be newer than today's daily sample, so it always shows its own check time.
function ownerLine(found,read){
  const {state,owners,at,partial}=found,root=el('div',undefined,'trend-owners');
  root.dataset.state=state;
  if(state==='missing'){
    root.append(el('b','Risk owners'),' ',el('span','UNKNOWN · no verified read'));
    return root;
  }
  const names=owners.slice(0,3).map(o=>o.name+' ('+o.rows.length+')'),more=owners.length-names.length;
  if(more)names.push(more+(more===1?' more owner':' more owners'));
  const text=names.join(' · ')||(partial?'UNKNOWN':'none, nothing at risk');
  const words=[...(state==='stale'?['stale']:[]),...(partial?['partial']:[]),'checked '+clock(at)].join(' · ');
  const button=inspectButton('risk-owners','','risk owners · '+text+' · '+words,trigger=>inspectOwners(trigger,found,read));
  button.append(el('b','Risk owners'),' ',el('span',text),el('span',words,'note'));
  root.append(button);
  return root;
}

export function trendPanel(series,visitAt){
  const observe=observations(series);
  return (root,view,at,stale,read,now=Date.now())=>{
    if(!root)return;
    const days=observe(view,at,stale,now);
    const latest=days.findLast(p=>p.at!=null);
    const focus=root.contains(document.activeElement)&&document.activeElement.dataset.inspect;
    const more=el('details'),summary=el('summary','Key, coverage and check times');
    more.open=!!root.querySelector('details')?.open;
    summary.dataset.inspect='trend-evidence';
    more.append(summary,legend(),
      el('p','Updated '+(latest?localTime(latest.at):'UNKNOWN')+' · '+(days.some(p=>p.daily)?'Daily snapshots · today uses a page read if missing':'This page only'),'note'),
      ...evidence(days,'age',visitAt),...evidence(days,'risk',visitAt));
    const charts=el('div',undefined,'trend-charts');
    charts.append(chart(days,'age',read,visitAt),chart(days,'risk',read,visitAt));
    root.replaceChildren(el('h3','Change and risk'),
      // UTC is said once, so the line stays whole on a phone with wide system fonts.
      el('p',days[0].day+' to '+days[6].day.slice(5)+' UTC'+(latest?' · last check '+clock(latest.at):' · last check UNKNOWN'),'note'),
      charts,ownerLine(riskOwners(view,at,stale,now),read),more);
    if(focus)root.querySelector('[data-inspect="'+focus+'"]')?.focus({preventScroll:true});
  };
}
