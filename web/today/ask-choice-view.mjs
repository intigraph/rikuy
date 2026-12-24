// Plain choice buttons, confirmation sheet and states. All evidence and refusal text stays textContent.
import {questionLabel} from './home-model.mjs';
import {execution,plainDecision} from './outcome/model.mjs';
const element=doc=>(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const when=at=>new Date(at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
// Plain words for each adapter phase. `state` is the CSS hook (data-choice-state).
export function choiceStatus(s){
  const text=(s.record?.option??s.option)?.text;
  // An attempt without an answer can still have reached the service.
  const maybe=s.record?.attempts>1?' An earlier try may have been recorded. Open the record to check.':'';
  switch(s.phase){
    case 'saving':return {state:'recording',headline:'Saving: '+text,detail:'Saving on this phone…'};
    case 'sending':return {state:'recording',headline:'Sending: '+text,detail:'Saved on this phone, not recorded yet.'};
    case 'recorded':return {state:'recorded',headline:'Recorded: '+s.recorded.option.text,detail:when(s.recorded.at)+(s.recorded.option.text==='Later'?'. The question stays open.':'. Nothing more to do here.')};
    case 'waiting':return {state:'waiting',headline:'Waiting to send: '+text,detail:'Saved on this phone, not recorded yet. It will be sent again.',reason:s.reason};
    case 'changed':return {state:'changed',headline:'This card changed',detail:`You chose “${text}” before the change. That choice is not sent again.`};
    case 'closed':return {state:'refused',headline:'Not sent again: '+text,detail:s.reason+maybe};
    case 'unsaved':return {state:'refused',headline:'Not saved: '+text,detail:'This phone could not save your choice, so nothing was sent.',reason:s.reason};
    default:return {state:'idle',headline:'Choose an option to record'};
  }
}
// Execution evidence for the choice that this page has a receipt for. A missing,
// late, expired or mismatched result gives null, and so does a missing lookup.
export function provenExecution(row,s,lookup,now=Date.now()){
  return s.phase==='recorded'&&s.recorded?execution(plainDecision(row,s.recorded,now),lookup,now):null;
}
const UNPROVEN='Not known. A recorded choice is not proof of the work.';
// `fact` comes only from provenExecution. “Later” asks for no work.
function carriedOut(option,fact){
  if(option==='Later')return [];
  const proof=fact&&` ${when(fact.at)}. Proof: ${fact.source}`;
  return [['Carried out',!fact?UNPROVEN:fact.state==='succeeded'?'Yes.'+proof:fact.state==='failed'?'No, it failed.'+proof:'Not finished.'+proof]];
}
// What is known about each step, as [step, words]. The local save, the send,
// the receipt and the work are separate facts, and none is read from another.
export function choiceSteps(s,fact=null){
  const tries=s.record?.attempts??0,times=tries===1?'1 try':tries+' tries';
  const steps=(phone,sending,recorded)=>[['On this phone',phone],['Sending',sending],['Recorded',recorded],
    ...(s.record?.option??s.option)?.text==='Later'?[]:[['Carried out','Not known yet']]];
  switch(s.phase){
    case 'saving':return steps('Saving now','Not yet','Not yet');
    case 'unsaved':return [['On this phone','Not saved'],['Sending','Nothing was sent']];
    case 'sending':return steps('Saved',tries?`Trying again now, after ${times}`:'In progress','No receipt yet');
    case 'waiting':return steps('Saved',tries?times+' so far':'Not sent yet','No receipt yet');
    case 'changed':case 'closed':return steps('Saved',tries?'Stopped after '+times:'Stopped','No receipt for this choice');
    case 'recorded':return [['On this phone','Nothing left to send'],['Recorded','Yes, with a receipt from the service'],...carriedOut(s.recorded.option.text,fact)];
    default:return [];
  }
}
// The steps stay outside the live status, so that they are not announced each time.
function stepList(doc){
  const node=element(doc),root=node('div',undefined,'choice-saved');let shown='[]';
  root.setAttribute('role','list');root.setAttribute('aria-label','What is known about this choice');root.hidden=true;
  return {root,paint(steps){
    const key=JSON.stringify(steps);if(key===shown)return;shown=key;
    root.replaceChildren(...steps.map(([step,words])=>{
      const line=node('div',undefined,'choice-reason');line.setAttribute('role','listitem');
      line.append(node('strong',step),' ',node('span',words));return line;
    }));
    root.hidden=!steps.length;
  }};
}
// An unchanged status is not announced again.
const spoken=new WeakMap();
function say(note,status){
  const key=JSON.stringify(status);if(spoken.get(note)===key)return;spoken.set(note,key);
  const node=element(note.ownerDocument);
  note.replaceChildren(node('strong',status.headline,'choice-headline'));
  if(status.detail)note.append(' ',node('span',status.detail,'choice-detail'));
  if(status.reason)note.append(' ',node('span',status.reason,'choice-reason'));
  note.title=note.textContent;
}
// A status that stands on its own, not in a card's main status line.
function saySaved(note,status){note.dataset.choiceState=status.state;say(note,status);}
// The buttons for one saved choice. They are rebuilt only when they differ, so
// that a tap on Retry keeps its focus while the choice is sent.
function controls(root,adapter,row,compare){
  const node=element(root.ownerDocument);let shown;
  const button=(label,action)=>{
    const b=node('button',label,'retry-choice');b.type='button';
    b.addEventListener('click',()=>{if(b.getAttribute('aria-disabled')!=='true')action();});
    return b;
  };
  const drop=label=>button(label,()=>adapter.discard(row).catch(()=>{}));
  return s=>{
    const newer=compare&&row.revision>s.record?.revision;
    const kind=s.phase==='sending'&&shown==='waiting'?shown:s.phase==='changed'&&newer?'compare':s.phase;
    if(kind!==shown){
      shown=kind;
      root.replaceChildren(...(
        kind==='waiting'?[button('Retry',()=>adapter.retry(row)),node('p','Retry sends this same choice now.')]:
        kind==='unsaved'&&compare?[button('Retry',()=>compare.again(s.option))]:
        kind==='closed'?[drop('Remove from this phone')]:
        kind==='changed'?[...(compare?[node('p','Reading the new card…'),button('Check again',()=>adapter.reload(row))]:[]),drop('Drop my choice')]:
        kind==='compare'?[...compare.changes(s.record,button),drop('Drop my choice')]:[]));
    }
    root.hidden=!root.childElementCount;
    if(kind==='waiting')root.firstChild.setAttribute('aria-disabled',String(s.phase==='sending'));
  };
}
// The item whose answer the reader just confirmed. Its card brings the result
// into view until the result settles or the reader scrolls, taps or types. It is
// kept here because a refresh can replace the card before the answer arrives.
let followed;
const unfollow=()=>{followed=undefined;};
function follow(doc,item){
  followed=item;
  for(const type of ['pointerdown','wheel','touchmove','keydown'])doc.addEventListener(type,unfollow,{once:true,capture:true,passive:true});
}
// Scrolls only as far as needed, and never moves focus. The top wins if the
// status and its buttons do not fit together. Without a layout there is no view.
function reveal(first,last){
  if(!first.getBoundingClientRect)return;
  const view=first.ownerDocument.defaultView,edge=12,top=first.getBoundingClientRect().top-edge;
  const below=last.getBoundingClientRect().bottom+edge-view.document.documentElement.clientHeight;
  const by=Math.min(top,Math.max(below,0));
  if(Math.abs(by)>=1)view.scrollTo({top:view.scrollY+by,behavior:view.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
export function mountPlainChoice(section,card,row,parsed,adapter,{decision,admitted=true,release=()=>{},verifiedExecution}={}){
  card.dataset.plainChoice='true';
  const doc=section.ownerDocument,node=element(doc);
  const buttons=[...section.querySelectorAll('.decision-choice')],note=section.querySelector('.decision-status');
  const extra=decision&&node('p',undefined,'saved-status'),saved=node('div',undefined,'choice-saved'),known=stepList(doc);
  saved.hidden=true;section.append(...(extra?[extra]:[]),saved,known.root);
  const labels=parsed.choices.filter(choice=>choice.action==='choose').map(choice=>choice.label);
  const open=s=>admitted&&!decision&&(['idle','unsaved'].includes(s.phase)||s.phase==='changed'&&row.revision>s.record.revision);
  const record=option=>adapter.record(row,option,labels);
  // Shows the old and the new card once. Nothing is sent without a new answer.
  function changes(old,button){
    const same=old.title===row.title&&JSON.stringify(old.options)===JSON.stringify(labels),index=parsed.choices.findIndex(choice=>choice.action!=='comment'&&choice.label===old.option.text);
    const list=node('dl');
    for(const [when,title,options] of [['The card you answered',old.title,old.options],['The card now',row.title,labels]])
      list.append(node('dt',when),node('dd',questionLabel(title)+(options.length?' · '+options.join(' / '):'')));
    return [
      ...(same?[node('p','The question and the options are the same. Another part of the record changed.')]:[list]),
      index<0?node('p',`“${old.option.text}” is no longer an option. Choose again above.`):button(`Record “${old.option.text}” on the new card`,()=>record({index,text:old.option.text}))
    ];
  }
  const paint=controls(saved,adapter,row,!decision&&{changes,again:record});
  let sheet,held=!admitted&&!decision;
  const show=status=>{card.dataset.choiceState=status.state;say(note,status);};
  if(decision){
    const [,headline,at]=/^(.+) · (\d{4}-\d\d-\d\dT[\d:.]+Z)$/s.exec(decision)??[,decision];
    show({state:'recorded',headline,detail:at&&when(at)});
  }
  // A result expires, and its reader can withdraw it sooner. Read it again by then.
  let expiry;
  const steps=s=>{
    clearTimeout(expiry);
    if(decision&&s.phase==='idle'){known.paint(carriedOut(/^Decided: Later · /.test(decision)?'Later':undefined));return;}
    const fact=provenExecution(row,s,verifiedExecution);
    if(fact)expiry=setTimeout(()=>steps(s),Math.max(1,Math.min(60000,Date.parse(fact.validUntil)-Date.now()+1)));
    known.paint(choiceSteps(s,fact));
  };
  // Runs after the card is painted and, on a new card, placed in the page. The
  // phase is read now: it can change before the card is told, and so painted.
  const track=({phase})=>{
    if(followed===row.item)requestAnimationFrame(()=>{
      if(followed!==row.item||!section.isConnected)return;
      if(!['saving','sending'].includes(phase))unfollow();
      reveal(note,[known.root,saved].find(part=>!part.hidden)??note);
    });
  };
  const unsubscribe=adapter.subscribe(row,s=>{
    track(s);
    if(decision){
      if(s.phase==='recorded')show(choiceStatus(s));
      extra.hidden=['idle','recorded'].includes(s.phase);
      if(!extra.hidden)saySaved(extra,choiceStatus(s));
      paint(s);steps(s);return;
    }
    if(held&&!adapter.holds(row)){held=false;release();return;}
    card.dataset.decided=String(s.phase==='recorded');
    const free=open(s),chosen=s.recorded?.option??s.record?.option??s.option;
    for(const [i,button] of buttons.entries()){
      button.disabled=button.dataset.action==='comment'||!free;
      button.dataset.chosen=String(!free&&s.phase!=='idle'&&chosen?.index===i&&chosen.text===parsed.choices[i].label);
    }
    show(choiceStatus(s));
    paint(s);steps(s);
  });
  // Refreshes replace cards. Release subscriptions after detachment.
  const observer=new MutationObserver(()=>{if(!section.isConnected){unsubscribe();clearTimeout(expiry);sheet?.remove();observer.disconnect();}});
  observer.observe(doc.body,{childList:true,subtree:true});
  function confirm(option){
    if(sheet||!open(adapter.state(row)))return;
    sheet=node('dialog',undefined,'choice-confirm');
    const part=(tag,text,name)=>{const n=node(tag,text,'choice-'+name);n.id='choice-confirm-'+name;return n;};
    const later=parsed.choices[option.index]?.action==='later';
    const body=node('div',undefined,'choice-sheet'),heading=part('h2','Confirm your choice','heading');
    const question=part('p',questionLabel(row.title),'question'),chosen=part('p',option.text,'option');
    const next=part('p','Next: '+(later?'“Later”':'your answer')+' is saved on this phone, then sent. This card says “Recorded” only after the service confirms it. Until then it waits here with Retry, and you cannot change it.'+(later?' The question stays open.':''),'next');
    sheet.setAttribute('aria-labelledby',heading.id);
    sheet.setAttribute('aria-describedby',[question,chosen,next].map(n=>n.id).join(' '));
    const actions=node('div',undefined,'choice-buttons'),submit=node('button','Save and send','choice-submit'),cancel=node('button','Cancel','choice-cancel');
    submit.type=cancel.type='button';
    const close=()=>{sheet?.close();sheet?.remove();sheet=undefined;};
    cancel.addEventListener('click',close);sheet.addEventListener('cancel',event=>{event.preventDefault();close();});
    // The body covers the whole sheet, so a click on the dialog itself is on the backdrop.
    sheet.addEventListener('click',event=>{if(event.target===sheet)close();});
    submit.addEventListener('click',()=>{
      if(!section.isConnected||!submit.isConnected)return;
      submit.disabled=true;close();follow(doc,row.item);record(option);
      // The tapped option is now disabled. Keep keyboard focus beside the result.
      note.tabIndex=-1;note.focus?.({preventScroll:true});
    });
    actions.append(submit,cancel);body.append(heading,question,chosen,next,actions);
    sheet.append(body);doc.body.append(sheet);sheet.showModal();
  }
  if(!decision)buttons.forEach((button,index)=>{if(button.dataset.action!=='comment')button.addEventListener('click',()=>confirm({index,text:parsed.choices[index].label}));});
  return ()=>{unsubscribe();clearTimeout(expiry);sheet?.remove();observer.disconnect();};
}
// Saved choices without a card on the page: the list cannot be read, or the
// card is gone. They must stay visible until they are recorded or removed.
export function mountSavedChoices(before,adapter){
  const node=element(before.ownerDocument),root=node('section',undefined,'saved-choices'),shown=new Map();
  root.setAttribute('aria-label','Choices saved on this phone');root.hidden=true;before.before(root);
  const stop=adapter.watch(()=>{
    const saved=adapter.saved().filter(entry=>!entry.shown);
    for(const [record,entry] of shown)if(!saved.some(({state})=>state.record.id===record)){entry.box.remove();shown.delete(record);}
    for(const {state,row} of saved){
      let entry=shown.get(state.record.id);
      if(!entry){
        const box=node('article'),text=node('p',undefined,'saved-status'),actions=node('div',undefined,'choice-saved');
        const known=stepList(before.ownerDocument);
        text.setAttribute('role','status');box.append(node('p',questionLabel(state.record.title),'q'),text,actions,known.root);root.append(box);
        entry={box,text,known,paint:controls(actions,adapter,row)};shown.set(state.record.id,entry);
      }
      saySaved(entry.text,choiceStatus(state));entry.paint(state);entry.known.paint(choiceSteps(state));
    }
    root.hidden=!shown.size;
  });
  return ()=>{stop();root.remove();};
}
