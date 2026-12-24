import {questionLabel} from './home-model.mjs';
// Plain choice confirmation; all evidence and refusal text stays textContent.
const element=doc=>(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const say=(node,text)=>{if(node.textContent!==text)node.textContent=node.title=text;}; // An unchanged status is not announced again.
function status(s){
  const text=(s.record?.option??s.option)?.text,mine=`“${text}”`;
  // An attempt without an answer can still have reached the service.
  const maybe=s.record?.attempts>1?' An earlier try may have been recorded. Open the record to check.':'';
  switch(s.phase){
    case 'saving':return 'Saving on this phone…';
    case 'unsaved':return `This phone could not save ${mine}, so nothing was sent. ${s.reason}`;
    case 'sending':return `Saved on this phone, sending: ${text}`;
    case 'waiting':return `Saved on this phone, not recorded yet: ${text}. ${s.reason?s.reason+' ':''}It will be sent again.`;
    case 'changed':return `This card changed after you chose ${mine}. That choice is not sent again.`;
    case 'closed':return `${mine} is not sent again. ${s.reason}${maybe}`;
    case 'recorded':return `Recorded: ${s.recorded.option.text} · ${s.recorded.at}`;
    default:return 'Choose an option to record';
  }
}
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
        kind==='waiting'?[button('Retry',()=>adapter.retry(row))]:
        kind==='unsaved'&&compare?[button('Retry',()=>compare.again(s.option))]:
        kind==='closed'?[drop('Remove from this phone')]:
        kind==='changed'?[...(compare?[node('p','Reading the new card…'),button('Check again',()=>adapter.reload(row))]:[]),drop('Drop my choice')]:
        kind==='compare'?[...compare.changes(s.record,button),drop('Drop my choice')]:[]));
    }
    root.hidden=!root.childElementCount;
    if(kind==='waiting')root.firstChild.setAttribute('aria-disabled',String(s.phase==='sending'));
  };
}
export function mountPlainChoice(section,card,row,parsed,adapter,{decision,admitted=true,release=()=>{}}={}){
  card.dataset.plainChoice='true';
  const doc=section.ownerDocument,node=element(doc);
  const buttons=[...section.querySelectorAll('.decision-choice')],note=section.querySelector('.decision-status');
  const extra=decision&&node('p',undefined,'saved-status'),saved=node('div',undefined,'choice-saved');
  saved.hidden=true;section.append(...(extra?[extra]:[]),saved);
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
  const unsubscribe=adapter.subscribe(row,s=>{
    if(decision){
      if(s.phase==='recorded')say(note,status(s));
      extra.hidden=['idle','recorded'].includes(s.phase);
      if(!extra.hidden)say(extra,status(s));
      paint(s);return;
    }
    if(held&&!adapter.holds(row)){held=false;release();return;}
    card.dataset.decided=String(s.phase==='recorded');
    for(const button of buttons)button.disabled=button.dataset.action==='comment'||!open(s);
    say(note,status(s));
    // The status must remain readable even on a phone's clamped card.
    if(s.phase!=='idle')card.classList.add('unclamped');
    paint(s);
  });
  // Refreshes replace cards. Release subscriptions after detachment.
  const observer=new MutationObserver(()=>{if(!section.isConnected){unsubscribe();sheet?.remove();observer.disconnect();}});
  observer.observe(doc.body,{childList:true,subtree:true});
  function confirm(option){
    if(sheet||!open(adapter.state(row)))return;
    sheet=node('dialog',undefined,'choice-confirm');sheet.setAttribute('aria-label','Record this choice');
    const label=node('p',option.text),submit=node('button','Record this choice'),cancel=node('button','Cancel');
    submit.type=cancel.type='button';
    const close=()=>{sheet?.close();sheet?.remove();sheet=undefined;};
    cancel.addEventListener('click',close);sheet.addEventListener('cancel',event=>{event.preventDefault();close();});
    submit.addEventListener('click',()=>{if(!section.isConnected||!submit.isConnected)return;submit.disabled=true;close();record(option);});
    sheet.append(label,submit,cancel);doc.body.append(sheet);sheet.showModal();
  }
  if(!decision)buttons.forEach((button,index)=>{if(button.dataset.action!=='comment')button.addEventListener('click',()=>confirm({index,text:parsed.choices[index].label}));});
  return ()=>{unsubscribe();sheet?.remove();observer.disconnect();};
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
        text.setAttribute('role','status');box.append(node('p',questionLabel(state.record.title),'q'),text,actions);root.append(box);
        entry={box,text,paint:controls(actions,adapter,row)};shown.set(state.record.id,entry);
      }
      say(entry.text,status(state));entry.paint(state);
    }
    root.hidden=!shown.size;
  });
  return ()=>{stop();root.remove();};
}
