// Plain choice confirmation; all evidence and refusal text stays textContent.
export function mountPlainChoice(section,card,row,parsed,adapter,decision){
  card.dataset.plainChoice='true';
  const doc=section.ownerDocument;
  const node=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
  const buttons=[...section.querySelectorAll('.decision-choice')],note=section.querySelector('.decision-status');
  let sheet;
  const unsubscribe=adapter.subscribe(row,s=>{
    if(!decision&&!section.isConnected)return;
    if(decision&&s.phase!=='recorded')return;
    card.dataset.decided=String(s.phase==='recorded');
    for(const button of buttons)button.disabled=button.dataset.action==='comment'||s.phase==='recording'||s.phase==='recorded'||s.code==='stale'||s.code==='unknown';
    section.querySelector('.retry-choice')?.remove();
    const text=s.phase==='recorded'?`Recorded: ${s.recorded.option.text} · ${s.recorded.at}`:s.phase==='recording'?'recording...':s.phase==='refused'?s.reason:'Choose an option to record';
    note.textContent=text;note.title=text;
    // Refusals must remain readable even on a phone's clamped card.
    if(s.phase==='refused'||s.phase==='recorded')card.classList.add('unclamped');
    if(s.code==='unknown'){
      note.textContent=note.title='Recording UNKNOWN · '+s.reason;
      const check=node('button','Check again','retry-choice');check.type='button';
      check.addEventListener('click',async()=>{
        if(check.disabled||!check.isConnected)return;
        check.disabled=true;
        try{await adapter.reload(row);}finally{check.disabled=false;}
      });
      section.append(check);
    }else if(s.phase==='refused'){
      const retry=node('button','Retry','retry-choice');retry.type='button';
      retry.addEventListener('click',()=>s.code==='stale'?location.reload():confirm(s.option));section.append(retry);
    }
  });
  // Refreshes replace cards. Release subscriptions after detachment.
  const observer=new MutationObserver(()=>{if(!section.isConnected){unsubscribe();sheet?.remove();observer.disconnect();}});
  observer.observe(doc.body,{childList:true,subtree:true});
  function confirm(option){
    const s=adapter.state(row);if(sheet||s.phase==='recording'||s.phase==='recorded'||s.code==='stale'||s.code==='unknown')return;
    sheet=node('dialog',undefined,'choice-confirm');sheet.setAttribute('aria-label','Record this choice');
    const label=node('p',option.text),submit=node('button','Record this choice'),cancel=node('button','Cancel');
    submit.type=cancel.type='button';
    const close=()=>{sheet?.close();sheet?.remove();sheet=undefined;};
    cancel.addEventListener('click',close);sheet.addEventListener('cancel',event=>{event.preventDefault();close();});
    submit.addEventListener('click',()=>{if(!section.isConnected||!submit.isConnected)return;submit.disabled=true;close();adapter.record(row,option);});
    sheet.append(label,submit,cancel);doc.body.append(sheet);sheet.showModal();
  }
  if(!decision)buttons.forEach((button,index)=>{if(button.dataset.action!=='comment')button.addEventListener('click',()=>confirm({index,text:parsed.choices[index].label}));});
  return ()=>{unsubscribe();sheet?.remove();observer.disconnect();};
}
