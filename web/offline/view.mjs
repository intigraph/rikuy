const localTime=value=>new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
const node=(doc,tag,text)=>{const n=doc.createElement(tag);
  if(tag==='button')n.className='rk-choice';
  if(tag==='article')n.className='rk-ask';
  if(text!==undefined)n.textContent=String(text);return n;};
function answerStatus(state){
  switch(state){
    case 'PENDING': return ['Saved on this device', 'Reconnect or choose “Sync saved answers” to send it.'];
    case 'SUBMITTING': return ['Sending', 'Wait for confirmation before answering again.'];
    case 'CONFLICT': return ['Needs review', 'Compare the versions below and refresh questions before deciding again.'];
    case 'REFUSED': return ['Rejected', 'Check the reason below before trying again.'];
    case 'MERGED': return ['Recorded', 'The service confirmed your answer. This does not confirm that anyone acted on it.'];
    case 'UNCERTAIN': return ['Status unknown', 'Sync saved answers to check this one without signing again.'];
    default: return ['Status unknown', 'Ask for confirmation before answering again.'];
  }
}

export async function mount({root,status,outbox,store,identity,online=()=>navigator.onLine,events=window}){
  const doc=root.ownerDocument;let busy=false;
  // Drafts live only in this view and only while the same revision is present.
  let drafts=new Map();
  const message=s=>{status.textContent=s;};
  const act=fn=>async()=>{if(busy)return;busy=true;try{await fn();}catch(error){message(error.message);}finally{busy=false;await render();}};
  async function render(){
    const fragment=doc.createDocumentFragment(),cached=await store.getSnapshot(),records=await store.list();
    const info=node(doc,'p',`${online()?'Connected':'Offline'} · device ${identity.deviceId} · saved copy ${cached?.tx??'UNAVAILABLE'}`);
    info.className='device';
    const jump=node(doc,'a',records.length+(records.length===1?' saved answer':' saved answers')+' ↓');
    jump.href='#answers';
    fragment.append(info,jump);
    const actions=node(doc,'div');actions.className='sync-actions';
    const refresh=node(doc,'button','Refresh questions');refresh.disabled=!online()||busy;refresh.onclick=act(async()=>{await outbox.refresh();message('Saved questions are up to date.');});actions.append(refresh);
    const merge=node(doc,'button','Sync saved answers');merge.disabled=!online()||busy;merge.onclick=act(async()=>{await outbox.flush();message('Check each answer below to see what was recorded.');});actions.append(merge);fragment.append(actions);
    const asks=node(doc,'section');asks.append(node(doc,'h2','Saved questions'),
      node(doc,'p','Answers stay on this device until they sync. Saving alone does not authorize action.'));
    if(!cached)asks.append(node(doc,'p','No saved questions yet — connect and choose “Refresh questions”.'));
    const current=new Map();
    for(const ask of cached?.asks??[]){
      const article=node(doc,'article');article.dataset.ask=ask.id;article.append(node(doc,'h3',ask.summary),node(doc,'p',`${ask.id} · version ${ask.revision} · saved copy ${cached.tx} · expires ${localTime(ask.expiresAt)}`));
      const label=node(doc,'label','Note (sent with your signed answer)'),note=node(doc,'textarea');note.maxLength=8192;label.append(note);
      const editor=node(doc,'details'),summary=node(doc,'summary','Add a note (optional)');
      const preview=node(doc,'p');preview.className='note-preview';
      const key=JSON.stringify([ask.id,ask.revision]);
      const previous=drafts.get(key);
      note.value=previous?.note.value??'';
      editor.open=previous?.editor.open??false;
      current.set(key,{note,editor});
      const showNote=()=>{
        summary.textContent=note.value?'Edit note':'Add a note (optional)';
        preview.textContent=note.value?'Note to send with your answer: '+note.value:'';
      };
      showNote();
      note.addEventListener('input',showNote);
      editor.append(summary,label);article.append(editor,preview);
      for(const choice of ask.choices){
        const button=node(doc,'button',choice);button.dataset.choice=choice;button.disabled=busy;
        button.onclick=act(async()=>{
          const submitted=note.value;
          await outbox.decide(ask.id,choice,submitted);
          if(drafts.get(key)?.note.value===submitted)drafts.delete(key);
          message('Saved on this device — reconnect or choose “Sync saved answers” to send it.');
        });
        article.append(button);
      }
      asks.append(article);
    }fragment.append(asks);
    const queue=node(doc,'section');queue.id='answers';queue.tabIndex=-1;queue.append(node(doc,'h2','Your answers'));
    if(!records.length)queue.append(node(doc,'p','No saved answers yet.'));
    for(const record of records.sort((a,b)=>a.sequence-b.sequence)){
      const state=record.state==='MERGED'&&!record.receipt?'UNKNOWN':record.state;
      const [label,next]=answerStatus(state);
      const article=node(doc,'article');article.dataset.state=state;article.append(node(doc,'h3',`${label} · ${record.envelope.choice}`),node(doc,'p',record.cachedAsk.summary),node(doc,'p',next),node(doc,'p',`Version ${record.envelope.askRevision} · saved copy ${record.envelope.snapshotTx} · device time ${localTime(record.envelope.deviceTime)} (unverified)`));
      if(record.reason)article.append(node(doc,'p',record.reason));
      if(record.state==='CONFLICT'){
        article.append(node(doc,'h4','Version you signed'),node(doc,'pre',JSON.stringify(record.cachedAsk,null,2)),node(doc,'h4','Latest version'),node(doc,'pre',record.current?JSON.stringify(record.current,null,2):'No current version available.'));
      }
      if(state==='MERGED')article.append(node(doc,'p',`Confirmed ${localTime(record.receipt.mergedAt)} · transaction ${record.receipt.transactionTx} · reported time ${localTime(record.receipt.validTime)} (unverified)`));
      queue.append(article);
    }fragment.append(queue);root.replaceChildren(fragment);drafts=current;
  }
  const reconnect=act(async()=>{if(online()){await outbox.flush();message('Back online — check each answer below to see what was recorded.');}}),offline=()=>{message('You’re offline — you can still read saved questions and check your answers.');render();};
  events.addEventListener('online',reconnect);events.addEventListener('offline',offline);await render();
  if(online()){await outbox.flush();await render();}
  return {render,dispose(){events.removeEventListener('online',reconnect);events.removeEventListener('offline',offline);}};
}
