// Plain choice buttons, confirmation sheet and states. All evidence and refusal text stays textContent.
import {questionLabel} from './home-model.mjs';
const when=at=>new Date(at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
const CHANGED={state:'changed',headline:'This card changed',detail:'It was updated after you opened it, so this tap was not recorded. Reload it, read it again, then choose.'};
const refused=detail=>({state:'refused',headline:'Not recorded',detail});
const CLOSED=refused('This question is no longer open for an answer.'),NOT_OFFERED=refused('This option is no longer offered on this card.');
const REFUSALS={
  stale:CHANGED,closed:CLOSED,'unknown-option':NOT_OFFERED,
  'not-ask':refused('This item is not a question you can answer here.'),
  unavailable:refused('The recorder is not available right now.')
};
// A recorder may answer with a bare error code. These ones say that nothing was
// written; every other answer leaves it open whether the choice was recorded.
const ANSWERS={
  stale:CHANGED,conflict:CHANGED,'slot-changed':CHANGED,'not-open-ask':CLOSED,'unknown-option':NOT_OFFERED,
  'rate-limit':refused('Too many choices were sent in the last minute. Wait a minute, then reload.')
};
const own=(map,key)=>Object.hasOwn(map,key)?map[key]:undefined;
// Plain words for each adapter state. `state` is the CSS hook (data-choice-state).
// "waiting" is ready for an adapter that keeps a choice until it can be sent.
export function choiceStatus(s){
  if(s.phase==='recording')return {state:'recording',headline:'Recording: '+s.option.text,detail:'Saving your choice…'};
  if(s.phase==='recorded')return {state:'recorded',headline:'Recorded: '+s.recorded.option.text,detail:when(s.recorded.at)+'. Nothing more to do here.'};
  if(s.phase==='waiting')return {state:'waiting',headline:'Waiting to send: '+s.option.text,detail:s.reason||'Not recorded yet. It is sent when the connection is back.'};
  if(s.phase!=='refused')return {state:'idle',headline:'Choose an option to record'};
  if(s.code==='unknown'){
    const answer=own(ANSWERS,s.answer);
    if(answer)return {...answer,reload:true};
    const why=/timed out|abort/i.test(s.reason)?'No answer came back in time.':/fetch|network|load failed|connection/i.test(s.reason)?'The connection was lost.':'The recorder did not confirm it.';
    return {state:'unconfirmed',headline:'Not sure if this was recorded',detail:why+' Choosing is locked so that it is not recorded twice.'};
  }
  const known=own(REFUSALS,s.code)??refused('The recorder refused this choice.');
  // The source's own words follow, unless they are only a code.
  const reason=/\s/.test(s.reason?.trim()??'')?s.reason:undefined;
  return {...known,reason,reload:s.code==='stale'};
}
export function mountPlainChoice(section,card,row,parsed,adapter,decision){
  card.dataset.plainChoice='true';
  const doc=section.ownerDocument;
  const node=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
  const buttons=[...section.querySelectorAll('.decision-choice')],note=section.querySelector('.decision-status');
  let sheet;
  const say=({state,headline,detail,reason})=>{
    card.dataset.choiceState=state;
    note.replaceChildren(node('strong',headline,'choice-headline'));
    if(detail)note.append(' ',node('span',detail,'choice-detail'));
    if(reason)note.append(' ',node('span',reason,'choice-reason'));
    note.title=note.textContent;
  };
  if(decision){
    const [,headline,at]=/^(.+) · (\d{4}-\d\d-\d\dT[\d:.]+Z)$/s.exec(decision)??[,decision];
    say({state:'recorded',headline,detail:at&&when(at)});
  }
  const locked=s=>['recording','recorded','waiting'].includes(s.phase)||s.code==='stale'||s.code==='unknown';
  const unsubscribe=adapter.subscribe(row,s=>{
    if(!decision&&!section.isConnected)return;
    if(decision&&s.phase!=='recorded')return;
    card.dataset.decided=String(s.phase==='recorded');
    const status=choiceStatus(s),chosen=s.recorded?.option??s.option;
    for(const [i,button] of buttons.entries()){
      button.disabled=button.dataset.action==='comment'||locked(s);
      button.dataset.chosen=String(status.state!=='idle'&&chosen?.index===i&&chosen.text===parsed.choices[i].label);
    }
    section.querySelector('.retry-choice')?.remove();
    say(status);
    if(s.phase!=='refused')return;
    const again=(label,run)=>{const button=node('button',label,'retry-choice');button.type='button';button.addEventListener('click',()=>run(button));section.append(button);};
    if(status.reload)again('Reload',()=>location.reload());
    else if(s.code!=='unknown')again('Retry',()=>confirm(s.option));
    else again('Check again',async check=>{
      if(check.disabled||!check.isConnected)return;
      check.disabled=true;
      try{await adapter.reload(row);}finally{check.disabled=false;}
    });
  });
  // Refreshes replace cards. Release subscriptions after detachment.
  const observer=new MutationObserver(()=>{if(!section.isConnected){unsubscribe();sheet?.remove();observer.disconnect();}});
  observer.observe(doc.body,{childList:true,subtree:true});
  function confirm(option){
    if(sheet||locked(adapter.state(row)))return;
    sheet=node('dialog',undefined,'choice-confirm');
    const part=(tag,text,name)=>{const n=node(tag,text,'choice-'+name);n.id='choice-confirm-'+name;return n;};
    const later=parsed.choices[option.index]?.action==='later';
    const body=node('div',undefined,'choice-sheet'),heading=part('h2','Confirm your choice','heading');
    const question=part('p',questionLabel(row.title),'question'),chosen=part('p',option.text,'option');
    const next=part('p',later?'Next: “Later” is saved and this card locks. The question stays open.':'Next: your answer is saved and this card locks.','next');
    sheet.setAttribute('aria-labelledby',heading.id);
    sheet.setAttribute('aria-describedby',[question,chosen,next].map(n=>n.id).join(' '));
    const actions=node('div',undefined,'choice-buttons'),submit=node('button','Record this choice','choice-submit'),cancel=node('button','Cancel','choice-cancel');
    submit.type=cancel.type='button';
    const close=()=>{sheet?.close();sheet?.remove();sheet=undefined;};
    cancel.addEventListener('click',close);sheet.addEventListener('cancel',event=>{event.preventDefault();close();});
    // The body covers the whole sheet, so a click on the dialog itself is on the backdrop.
    sheet.addEventListener('click',event=>{if(event.target===sheet)close();});
    submit.addEventListener('click',()=>{
      if(!section.isConnected||!submit.isConnected)return;
      submit.disabled=true;close();adapter.record(row,option);
      // The tapped option is now disabled. Keep keyboard focus beside the result.
      note.tabIndex=-1;note.focus?.({preventScroll:true});
    });
    actions.append(submit,cancel);body.append(heading,question,chosen,next,actions);
    sheet.append(body);doc.body.append(sheet);sheet.showModal();
  }
  if(!decision)buttons.forEach((button,index)=>{if(button.dataset.action!=='comment')button.addEventListener('click',()=>confirm({index,text:parsed.choices[index].label}));});
  return ()=>{unsubscribe();sheet?.remove();observer.disconnect();};
}
