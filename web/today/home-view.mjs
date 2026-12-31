import {MAX_UNLABELLED} from './asks/model.mjs';
import {localTime} from './local-time.mjs';
import {trendPanel} from './trends/view.mjs';
let renderTrends=trendPanel();
export function configureTrends({dailyTrends,previousVisitAt}){
  renderTrends=trendPanel(dailyTrends,previousVisitAt);
}
import {countControls} from './counts.mjs';
import {decisionView,questionLabel,deploymentGroups,deploymentLines,deployTotal,deployScope} from './home-model.mjs';
import {DeckRefusal,showReason} from '../deck/reason.mjs';
import {mountAskDecision} from './ask-decisions.mjs';
import {mountPlainChoice,mountSavedChoices} from './ask-choice-view.mjs';
import {askChoices} from './ask-choices.mjs';
import {choiceReads} from './ask-choice-reads.mjs';
import {NOT_ADMITTED} from './ask-decision-adapter.mjs';
import {heldSummary} from './held/model.mjs';
import {groupAsks} from './controlled-asks.mjs';
import {mountControlledAsk} from './controlled-ask-view.mjs';
// Presentation only. Decoded source data stays textContent, including titles.
export const $=id=>document.getElementById(id);
export const el=(tag,text,cls)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;};
export const stamp=localTime;
export function mark(node){node.dataset.checked='true';return node;}
// Citations open the shipped read definition; they never execute a query.
export function cite(node,href,label='How this was counted'){
  const link=el('a',label,'query-citation');link.href=href;node.append(document.createTextNode(' · '),link);
}
export function unavailable(node,reason,at=Date.now()){
  mark(node).replaceChildren(el('p','Unavailable: '+reason,'unavailable'),el('time','Checked '+stamp(at),'source-time'));
}
let plainChoiceAdapter,plainChoiceCheck,disposeSaved,outcome;
export function setOutcome(panel){outcome=panel;}
export function setAskChoiceAdapter(adapter,check){
  plainChoiceAdapter=adapter;plainChoiceCheck=check;
  disposeSaved?.();disposeSaved=adapter&&$('ask-top')?mountSavedChoices($('ask-top'),adapter):undefined;
}
let explorerPromise,recordReader,recordPanel,recordRoot,askDecisionAdapter,askChoicesReader,cardReads,requestBatch;
const decisionCards=new Map();
let controlledAsks;
export function setControlledAsks(value){controlledAsks=value;decisionCards.clear();}
export function setAskDecisionAdapter(adapter){if(adapter!==askDecisionAdapter)decisionCards.clear();askDecisionAdapter=adapter;}
export function setAskChoicesReader(read,requests){requestBatch=requests;askChoicesReader=read;cardReads=read?choiceReads(read):undefined;}
// Today supplies one revision-checked batch for OPTIONS/REC. Missing evidence
// keeps the existing UNKNOWN choices state and Retry control on the card.
const decisionReason=()=>askDecisionAdapter?'Checking signing admission…':NOT_ADMITTED.signer;
// Every Needs-you card is a decision card. Choices render disabled with the
// visible reason until an admitted adapter mounts the signed Deck controls.
// On a phone the question and its Why lines are line-clamped, and the signing
// reason is one line (look.css). The More toggle on the meta line expands all
// three in place, so a long reason can be read on a touch screen where a title
// tooltip never appears. It also shows the status and item ID, which look.css
// puts away on every phone card, so a phone always offers it. Elsewhere it
// shows only when something is clipped.
function clampToggle(card){
  const button=el('button','More','clamp-more');button.type='button';button.hidden=true;button.setAttribute('aria-expanded','false');
  button.addEventListener('click',()=>{const open=card.classList.toggle('unclamped');button.textContent=open?'Less':'More';button.setAttribute('aria-expanded',String(open));});
  return button;
}
function checkClamp(card){
  const button=card.querySelector('.clamp-more');if(!button)return;
  button.hidden=!card.classList.contains('unclamped')&&!(globalThis.matchMedia?.('(max-width:600px)').matches||[...card.querySelectorAll('.q,.decision-why')].some(n=>n.scrollHeight>n.clientHeight+1)||[...card.querySelectorAll('.decision-status')].some(n=>n.scrollWidth>n.clientWidth+1));
}
let clampWatch;
function watchClamps(){
  const check=()=>document.querySelectorAll('.ask').forEach(checkClamp);
  requestAnimationFrame(check);
  if(!clampWatch){clampWatch=true;addEventListener('resize',check);document.fonts?.ready.then(check);}
}
// An option can carry its own mark: "Merge it (recommended)", "Recommended: merge it",
// "Merge it, recommended". Other uses of the word are not a mark.
const saysRecommended=label=>/\(recommended\)|^recommended\s*[:—–-]|[,;:·—–]\s*recommended\W*$/i.test(label);
// A plain card already marks the option, so its reason does not say it again,
// and a reason that is only the option's own name says nothing.
function plainReasons({why,choices}){
  const marked=choices.find(choice=>choice.recommended),bare=text=>text.toLowerCase().replace(/\W+$/,'');
  return !marked?why:why.filter(line=>bare(line)!==bare('Recommended: '+marked.label)).map(line=>line.replace(/^Recommended: /,'Reason: '));
}
function decisionCard(card,row){
  const section=el('section',undefined,'ask-decide');section.dataset.item=row.id;
  const checkPlain=plainChoiceAdapter&&plainChoiceCheck;
  const startReason=()=>checkPlain?'Checking whether you can choose here…':decisionReason();
  const readOptions=cardReads&&!row.options&&!row.rec&&!row.decision;
  let plain=false,disposePlain,admissionFailed=false,optionsReady,readNumber=0;
  let choices=row.options||row.rec||row.decision?{state:'read',options:row.options||'',rec:row.rec||'',decision:row.decision,writerChoice:row.writerChoice}:{state:'none'};
  if(checkPlain)card.dataset.plainChoice='true';
  const draw=reason=>{
    disposePlain?.();
    if(checkPlain)card.dataset.choiceState=admissionFailed?'unchecked':'checking';
    const parsed=askChoices({title:row.title,...(choices.state==='read'?{options:choices.options,rec:choices.rec}:{})});
    // Only a plain card groups its buttons; a card for signing keeps its layout.
    const plainCard=checkPlain&&card.dataset.plainChoice==='true';
    const why=el('div',undefined,'decision-why');for(const line of plainCard?plainReasons(parsed):parsed.why)why.append(el('p',line,'decision-context'));
    // A reply default is a consequence, not a recommendation excerpt.
    if(row.default)why.append(el('p','If unanswered: '+row.default,'decision-context reply-default'));
    const group=el('div',undefined,'decision-actions');group.setAttribute('role','group');group.setAttribute('aria-label','Choices: '+questionLabel(row.title));
    const note=el('p',reason,'decision-status');note.title=reason;note.id='decision-reason-'+row.id;note.setAttribute('role','status');
    let secondary,commentNote;
    if(plainCard&&parsed.choices.length){
      secondary=el('div',undefined,'decision-secondary');secondary.setAttribute('role','group');secondary.setAttribute('aria-label','Other actions');
      commentNote=el('p','Comment is off. This card records only a choice.','comment-note');commentNote.id='comment-reason-'+row.id;
    }
    for(const choice of parsed.choices){
      const button=el('button',choice.label,'decision-choice'+(choice.recommended?' recommended':''));button.type='button';button.disabled=true;button.dataset.choice=choice.id;button.dataset.action=choice.action;
      button.setAttribute('aria-describedby',commentNote&&choice.action==='comment'?commentNote.id+' '+note.id:note.id);
      if(choice.recommended&&!(plainCard&&saysRecommended(choice.label))){button.append(el('span',' · Recommended','rec-badge'));}
      (choice.action==='choose'?group:secondary??group).append(button);
    }
    if(secondary){secondary.append(commentNote);group.append(secondary);}
    // Only the static signing notice can share the final action row.
    if(row.kind==='ask'&&!checkPlain&&!choices.decision&&parsed.choices.length&&reason===NOT_ADMITTED.signer){
      note.textContent=note.title='Signing is off here · no key registered';
      group.append(note);
      section.replaceChildren(why,group);
    }else section.replaceChildren(why,group,note);
    if(section.isConnected)requestAnimationFrame(()=>checkClamp(card));
    if(choices.state==='loading'&&!admissionFailed)section.append(el('p','Reading recorded options…','note'));
    if(choices.state==='failed'&&!checkPlain){
      const retry=el('button','Retry','retry-choices');retry.type='button';retry.addEventListener('click',()=>load());
      const failed=el('p','Recorded options could not be read; showing '+(parsed.source==='title'?'the title choices':'Yes / No')+'. ','note');failed.append(retry);section.append(failed);
    }
    section.dataset.reason=reason;
    if(choices.decision){
      card.dataset.decided='true';card.classList.add('unclamped');
      note.textContent=note.title=choices.decision;
      if(plainChoiceAdapter){
        plainChoiceAdapter.settle(row,choices.writerChoice);
        disposePlain=mountPlainChoice(section,card,row,parsed,plainChoiceAdapter,{decision:choices.decision});
      }
    }else if(parsed.source==='unknown'){
      card.classList.add('unclamped');
      note.textContent=note.title='The options could not be read in full, so none are shown. Refresh before deciding.';
      const refresh=el('button','Refresh','retry-choices');refresh.type='button';
      refresh.addEventListener('click',()=>location.reload());
      section.append(refresh);
    }else if(plain||checkPlain&&plainChoiceAdapter.holds(row)){
      // A choice that this phone holds shows at once. Only an admitted card with
      // its options read accepts a new one, so check again when it is let go.
      const pending=choices.state==='loading'||choices.state==='failed';
      if(pending&&!plainChoiceAdapter.holds(row)){
        note.textContent=note.title='Checking whether this is already decided…';
      }else disposePlain=mountPlainChoice(section,card,row,parsed,plainChoiceAdapter,{admitted:plain&&!pending,release:admit});
    }
  };
  // A late options read must preserve the admission failure and its Retry control.
  const redraw=()=>{if(!section.dataset.mounted&&(!admissionFailed||choices.decision))draw(section.dataset.reason);};
  function load(retry=true){
    const number=++readNumber;
    if(retry)askChoicesReader.refresh?.();
    optionsReady=new Promise(resolve=>{
      const done=found=>{
        resolve();
        if(number!==readNumber)return;
        choices=found;
        if(section.isConnected)redraw();
      };
      choices=retry?cardReads.retry(row,done):cardReads.request(row,done);
      if(choices.state!=='loading')resolve();
    });
    if(retry)redraw();
  }
  if(readOptions)load(false);
  draw(startReason());
  card.append(section);
  if(choices.decision)return;
  let attempt=0;
  const fail=reason=>{
    admissionFailed=true;draw(reason);
    const retry=el('button','Check again','retry-admission');retry.type='button';
    retry.addEventListener('click',()=>{
      if(!retry.isConnected||retry.disabled)return;
      retry.disabled=true;
      admit();
    },{once:true});
    section.append(retry);
  };
  async function admit(){
    const current=++attempt;
    admissionFailed=false;delete card.dataset.signing;draw(startReason());
    let actions,timer,waitingForOptions=false,checkingPlain=false;
    // Coverage, options and signing race the same deadline, even when a reader ignores abort.
    const timeout=Error('Signing admission timed out');
    const deadline=new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(timeout),6000);
    });
    const bounded=read=>Promise.race([deadline,Promise.resolve().then(read)]);
    try{
      if(current>1){
        requestBatch?.refresh();
        // Inline options describe the first render. Recheck the revision
        // and any recorded decision before offering plain choices on retry.
        if(cardReads)load();
      }
      if(checkPlain){
        checkingPlain=true;
        const curated=await bounded(()=>plainChoiceCheck(row));
        if(current!==attempt||!section.isConnected||choices.decision)return;
        if(typeof curated!=='boolean')throw Error('Request coverage UNKNOWN');
        checkingPlain=false;card.dataset.plainChoice=String(!curated);
        if(curated===false){
          if(row.askMetadata==='incomplete'){draw('Decision unavailable · Ask metadata incomplete');return;}
          if(!['open','in_progress','blocked','deferred'].includes(row.status)){draw('Decision unavailable · item is not open for choices');return;}
          if(optionsReady&&!plainChoiceAdapter.holds(row)){
            waitingForOptions=true;
            await bounded(()=>optionsReady);
            if(current!==attempt||!section.isConnected||choices.decision)return;
            waitingForOptions=false;
            if(choices.state!=='read'){fail('Could not check whether this is already decided. The read failed.');return;}
          }
          plain=true;draw('Choose an option to record');return;
        }
      }
      if(!askDecisionAdapter){fail(NOT_ADMITTED.signer);return;}
      actions=el('section',undefined,'ask-signing');actions.hidden=true;card.append(actions);
      const signed=await bounded(()=>mountAskDecision(actions,row,askDecisionAdapter,(answers,request,boundary)=>{
        if(current===attempt&&actions.isConnected&&!choices.decision)outcome?.signed(row,answers,request,boundary);
      }));
      if(current!==attempt||!section.isConnected||choices.decision){actions.remove();return;}
      disposePlain?.();section.dataset.mounted='true';section.hidden=true;actions.hidden=false;
      if(signed){
        card.dataset.signedAnswer=signed.state;
        if(signed.state==='ANSWERED')card.dataset.decided='true';
        outcome?.status(row,signed.status);
        if(signed.preparing)card.dataset.signing='preparing';
      }
    }catch(error){
      actions?.remove();
      if(current!==attempt||!section.isConnected||choices.decision)return;
      if(waitingForOptions)fail('Could not check whether this is already decided. The read took too long.');
      else if(checkingPlain)fail('Could not check this question, so choosing is off. The check '+(error===timeout?'took too long.':'failed.'));
      else if(error===timeout)fail('We couldn’t check signing in time');
      else if(error?.reason===NOT_ADMITTED.ask)draw(error.reason);
      else if(typeof error?.reason==='string'){
        fail(error.reason);
        if(error.code==='preparing')card.dataset.signing='preparing';
      }
      else if(error instanceof DeckRefusal){const status=el('p');showReason(status,error.code,error);fail(status.textContent||error.message);}
      else fail('We couldn’t verify this decision ('+(error?.constructor?.name||typeof error)+')');
    }finally{clearTimeout(timer);}
  }
  if(checkPlain||askDecisionAdapter)admit();
}
export const controls=(source,view,at,stale)=>countControls(source,view,at,stale,recordReader);
export function setRecordReader(read){recordReader=read;}
export async function openRecord(id,title){
  if(!/^aegis-[a-z0-9]+(?:\.[0-9]+)*$/.test(id))throw Error('Invalid record selection');
  if(!recordReader)return openExplorer(id,title);
  show('explore',false,false);
  const legacy=$('quipu-explorer');legacy.hidden=true;
  if(!recordRoot){recordRoot=el('section');recordRoot.id='readable-record';legacy.before(recordRoot);}
  recordRoot.hidden=false;
  if(!recordPanel){const {mountRecord}=await import('./record-view.mjs');recordPanel=mountRecord(recordRoot,{read:recordReader});}
  return recordPanel.open('https://seeds.local/item/'+id,title);
}
export function openExplorer(id,title){
  show('explore',false,false);
  if(recordRoot)recordRoot.hidden=true;$('quipu-explorer').hidden=false;
  if(!explorerPromise){
    const root=$('quipu-explorer');
    const deadline=setTimeout(()=>{const status=root.querySelector('[role=status]');if(root.dataset.ready!=='true'){
      if(status)status.textContent='Unavailable: snapshot verification exceeded 4 seconds · '+stamp(Date.now());
      else unavailable(root,'snapshot module did not respond within 4 seconds');
    }},4000);
    explorerPromise=import('./explorer.js').then(m=>m.attachExplorer(root,{controlled:controlledAsks})).finally(()=>clearTimeout(deadline));
    explorerPromise.catch(()=>{unavailable(root,'bundled snapshot could not be verified');explorerPromise=undefined;});
  }
  return explorerPromise.then(api=>id?api.openItem(id,title):api).catch(()=>{});
}
export function recordButton(id,title){
  const button=el('button','Open record','record-link');button.type='button';
  const rule=controlledAsks?.byId(id);
  if(rule){button.textContent='Record private';button.disabled=true;button.setAttribute('aria-label','Record private: '+rule.label+' '+id);return button;}
  button.setAttribute('aria-label','Open record: '+title);button.addEventListener('click',()=>openRecord(id,title).catch(()=>unavailable($('readable-record')||$('quipu-explorer'),'record view could not be loaded')));return button;
}
export function show(view,focus=false,load=true){
  const tabs=[...document.querySelectorAll('.tabs [role=tab]')];
  if(!tabs.some(tab=>tab.dataset.v===view))view='today';
  for(const tab of tabs){const selected=tab.dataset.v===view;tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;$('v-'+tab.dataset.v).hidden=!selected;if(selected&&focus)tab.focus();}
  if(load&&view==='explore'&&!explorerPromise)openExplorer();
}
export function tabs(){
  const list=[...document.querySelectorAll('.tabs [role=tab]')];
  for(const [index,tab] of list.entries()){
    tab.addEventListener('click',()=>{show(tab.dataset.v);history.replaceState(null,'','#'+tab.dataset.v);});
    tab.addEventListener('keydown',event=>{const step=event.key==='ArrowRight'?1:event.key==='ArrowLeft'?-1:0;if(step){event.preventDefault();show(list[(index+step+list.length)%list.length].dataset.v,true);}});
  }
  // Today is the landing view. An explicit deep link can select another view.
  show(location.hash.slice(1)||'today');
  window.briefShow=show;
}
const age=(at,now=Date.now())=>{const ms=now-Date.parse(at);if(!Number.isFinite(ms))return 'age unknown';const d=Math.floor(ms/86400000);return d>=1?d+(d===1?' day':' days'):Math.max(0,Math.floor(ms/3600000))+' h';};
// The reply-by time, short enough to share a phone line with the priority. The
// year shows only when it is not this one. Cards are kept between reads, so each
// render says again whether the time has passed.
function setDeadline(part,expires){
  const passed=Number.isFinite(Date.parse(expires))&&Date.parse(expires)<=Date.now();
  part.textContent=(passed?'Reply-by passed ':'Reply by ')+stamp(expires);
  part.title=stamp(expires);part.dataset.passed=String(passed);
}
export function renderAsks(view,reason,at,stale){
  const decided=view?.decided??[];
  outcome?.refresh(view&&{...view,rows:[...view.rows,...decided]},at,stale);
  // A decided Ask has no card, so end a choice that this phone still keeps for it.
  for(const row of decided)plainChoiceAdapter?.settle(row,row.writerChoice);
  renderTrends($("trends"),view,at,stale,recordReader);
  const root=$('asks'),top=$('ask-top'),opened=new Set(root.dataset.openIds?JSON.parse(root.dataset.openIds):[]);
  for(const [key,{card}] of decisionCards)if(!card.isConnected)decisionCards.delete(key);
  mark(root).replaceChildren();mark(top).replaceChildren();
  $('ask-count').hidden=!view;$('ask-count').textContent=view?String(view.rows.length):'';
  $('h-asks').textContent='Needs you';
  if(view===undefined&&!stale){
    top.textContent=root.textContent=mark($('asks-status')).textContent='Loading asks…';
    return;
  }
  if(!view){unavailable(top,reason,at);unavailable(root,reason,at);mark($('asks-status')).textContent='Live asks · count unavailable';if($('ask-order'))$('ask-order').textContent='';$('ask-rest-count').textContent='';$('h-remaining').textContent='Other decisions';return;}
  const decisions=decisionView(view);
  const inspect=controls('asks',view,at,stale);
  mark($('asks-status')).replaceChildren(inspect('asks',decisions.total+(decisions.total===1?' ask':' asks'),'All asks',view.rows,$('ask-count')),` · questions and work waiting for you${view.incomplete?' · coverage incomplete':''} · checked ${stamp(at)}`);
  if(decided.length)$('asks-status').firstChild.after(' · ',inspect('decided',decided.length+' decided','Decided asks',decided));
  const left=decisions.remaining.length;
  if(decisions.featured.length){
    const featured=inspect('featured','1 featured','Featured asks',decisions.featured);
    $('asks-status').firstChild.after(' · ',featured);
    if(left){
      const jump=el('a',left+' more ↓');jump.href='#remaining-decisions';
      jump.setAttribute('aria-label',left+' more '+(left===1?'decision':'decisions'));
      featured.after(' · ',jump);
    }
  }
  if(view.incomplete)$('asks-status').append(` · Counts cover shown asks only. Limits are 400 gate facts, 300 title matches and ${MAX_UNLABELLED} title-only asks. Additional asks UNKNOWN.`);
  cite($('asks-status'),'./asks/query.json');
  cite($('asks-status'),'./asks/titles.json','Where titles come from');
  // The ordering rule is stated where the order is shown (decisionView).
  let order=$('ask-order');
  if(!order){order=el('p',undefined,'ask-order');order.id='ask-order';order.tabIndex=0;top.before(order);}
  order.textContent=`Order: priority first (P0 highest), then oldest first. Ties use rank (lowest first, unknown last), then item ID. We feature the highest-ranked direct question first. All other questions and work follow in priority order.`+
    (view.rows.some(row=>row.controlled?.group)?' In the remaining list, related private decisions stay together at the position of the first group member.':'');
  const cardFor=(row,index)=>{
    // A controlled card is checked again on every source read, never kept.
    const key=JSON.stringify(row.controlled?[row,at,!!stale]:row),cached=decisionCards.get(row.item||row.id);
    // A card that waits for its request is drawn again after each new source read,
    // so the link appears by itself. It is left alone while it holds the focus.
    const waiting=cached?.card.dataset.signing==='preparing'&&cached.at!==at&&!cached.card.contains(document.activeElement);
    if(cached?.key===key&&!waiting){
      cached.card.querySelector('.q').textContent=(index===undefined?'':(index+1)+'. ')+questionLabel(row.title);
      const deadline=cached.card.querySelector('.ask-meta [data-field=expires]');if(deadline)setDeadline(deadline,row.expires);
      return cached.card;
    }
    const card=el('article',undefined,'ask');card.dataset.item=row.id;
    card.append(el('div',(index===undefined?'':(index+1)+'. ')+questionLabel(row.title),'q'));
    // Priority, age and owner sit on the card itself, with Open record on the same line.
    const meta=el('div',undefined,'meta ask-meta');
    for(const[label,value]of [['priority','P'+row.priority],['age','age '+(row.created?age(row.created):'unknown')],['owner',row.owner?.split('/').at(-1)||'unassigned'],['status',row.status],['id',row.id]]){const part=el('span',value);part.dataset.field=label;part.title=value;meta.append(part);}
    if(row.expires){const part=el('span');part.dataset.field='expires';setDeadline(part,row.expires);meta.firstChild.after(part);}
    if(row.rankLabel){
      const rank=el('span',row.rankLabel);
      rank.dataset.field='rank';
      meta.append(rank);
    }
    if(row.controlled){
      card.append(meta);card.dataset.controlled='true';
      card.setAttribute('aria-label',row.title+' '+row.id);
      decisionCards.set(row.item,{key,card});
      mountControlledAsk(card,row,{adapter:askDecisionAdapter,stale:!!stale,refresh:()=>requestBatch?.refresh()});
      return card;
    }
    meta.append(clampToggle(card),recordButton(row.id,row.title));
    card.append(meta);
    if(row.askMetadata==='incomplete')card.append(el('p','Ask metadata incomplete · Open record to check the linked work, default and reply-by date. Refresh after correction.','unavailable ask-metadata-incomplete'));
    const details=el('details',undefined,'ask-details');details.open=opened.has(row.id);
    details.append(el('summary',row.kind==='ask'?'Reply details':'Recorded options and linked work'));
    const choices=el('div',undefined,'ask-choices');details.append(choices);
    const showChoices=({options,rec})=>{
      choices.replaceChildren();
      if(options)choices.append(el('p','OPTIONS: '+options.split(/\bREC:/i)[0].trim(),'options'));
      if(rec)choices.append(el('p','REC: '+rec,'rec'));
      if(!options&&!rec)choices.append(el('p','Choices have not been recorded.','note'));
    };
    // The list query carries no OPTIONS/REC; they are read per Ask when its card opens.
    let loading=false;
    const loadChoices=()=>{
      if(loading||!askChoicesReader||row.options||row.rec)return;
      loading=true;choices.replaceChildren(el('p','Reading choices…','note'));
      askChoicesReader(row.item,row.revision).then(showChoices,()=>{loading=false;choices.replaceChildren(el('p','Choices unavailable · the item read did not verify. Close and reopen to retry.','unavailable'));});
    };
    if(row.options||row.rec||!askChoicesReader)showChoices(row);
    let work;
    if(row.kind==='ask'){
      const metadata=el('dl',undefined,'ask-metadata');
      const reply=el('time',row.expires?stamp(row.expires):'No date recorded');
      if(Number.isFinite(Date.parse(row.expires)))reply.dateTime=row.expires;
      const deadline=el('dd');deadline.append(reply);
      metadata.append(el('dt','If unanswered'),el('dd',row.default??'Nothing recorded'),el('dt','Reply by'),deadline);
      details.append(metadata);
      if(row.unblocks){
        const linked=row.unblocks.split('/').at(-1);
        work=recordButton(linked,'Work awaiting this decision');
        work.classList.add('waiting-work');
        if(!work.disabled){
          work.textContent='Linked work: '+linked;
          work.setAttribute('aria-label',work.textContent);
        }
      }else details.append(el('p','No linked work. The question is the task.'));
    }
    details.addEventListener('toggle',()=>{details.open?opened.add(row.id):opened.delete(row.id);root.dataset.openIds=JSON.stringify([...opened]);if(details.open)loadChoices();});
    if(details.open)loadChoices();
    decisionCard(card,row);
    if(work)card.append(work);
    card.append(details);
    decisionCards.set(row.item||row.id,{key,card,at});
    return card;
  };
  // The featured question can belong to a group continued in the list.
  const groups=new Map(groupAsks(view.rows).filter(g=>g.key).map(g=>[g.key,g]));
  let position=0;
  const place=(parent,rows,numbered)=>{
    for(const group of groupAsks(rows)){
      const cards=group.rows.map(row=>cardFor(row,numbered?position++:undefined));
      if(!group.key){parent.append(...cards);continue;}
      const whole=groups.get(group.key),box=el('section',undefined,'ask-group'),label=whole.label||'Related private decisions';
      box.setAttribute('role','group');box.setAttribute('aria-label',label);
      box.append(el('h3',label),el('p',whole.rows.length+(whole.rows.length===1?' decision':' separate decisions')+' in this group · an answer to one never answers another','note'),...cards);
      parent.append(box);
    }
  };
  place(top,decisions.featured,true);place(root,decisions.remaining,false);
  watchClamps();
  // The heading opens the evidence for the same rows as the jump link.
  const partial=!!view.incomplete;
  const leftText=left?left+(left===1?' other decision':' other decisions'):'No other decisions'+(partial?' in this partial read':'');
  $('h-remaining').replaceChildren(inspect('remaining',leftText,'Other decisions',decisions.remaining));
  const rest=$('ask-rest-count');rest.replaceChildren();
  if(!decisions.total)top.append(el('p',partial?'No asks in this partial read. More may be waiting on you.':
    stale?'Nothing was waiting on you at the last successful read.':'Nothing is waiting on you in the verified board.','empty'));
  if(!left||decisions.featured.length)return;
  const link=el('a',`Go to the ${left===1?'decision':'decisions'} ↓`);link.href='#remaining-decisions';
  const note=el('p','No featured questions. ','note');note.append(link);top.append(note);
}

export function renderLater(rows,reason,at,stale){
  const root=$('later');root.replaceChildren();
  if(!rows){unavailable(root,reason,at);mark($('later-status')).textContent='Later · unavailable';return;}
  mark($('later-status')).replaceChildren(controls('later',rows,at,stale)('later',rows.length+(rows.length===1?' item':' items'),'Later'),' answered later · checked '+stamp(at));
  cite($('later-status'),'./later/query.json');
  if(!rows.length){root.append(el('p','Nothing marked later (label stiwi-later).','empty'));return;}
  for(const row of rows){const card=el('article',undefined,'ask later');card.append(el('div',row.title,'q'),el('div',[row.id,'P'+row.priority,row.status,'age '+(row.created?age(row.created):'unknown')].join(' · '),'meta'),recordButton(row.id,row.title));root.append(card);}
}
export function renderPriorities(rows,reason,at,stale){
  const badge=$('p0-count');if(badge){badge.hidden=!rows;badge.textContent=rows?(rows.moreThan20?'20+':rows.length)+' P0':'';}
  const root=$('prio');root.replaceChildren();
  mark($('priorities-status')).textContent=rows?`${rows.moreThan20?'Showing 20; more than 20 active P0 items. Bounded selection, ranked within this view.':rows.length+' active P0 items'} · checked ${stamp(at)}`:'Live priorities · count unavailable';
  if(rows){
    const status=$('priorities-status');
    status.replaceChildren(controls('priorities',rows,at,stale)('next',status.textContent,'Active P0 work',rows,badge));
    cite(status,'./priorities/query.json');
  }
  if(!rows||!rows.length){const tr=el('tr'),td=el('td',rows?'No urgent items found.':'Unavailable: '+reason+' · checked '+stamp(at),'empty');td.colSpan=4;tr.append(td);root.append(tr);return;}
  for(const [i,row] of rows.entries()){
    const tr=el('tr'),title=el('td');title.append(el('span','P'+row.priority,'pill p0'),el('div',row.title,'title'),el('div',row.id+' · revision '+row.revision+' · '+stamp(row.modified),'next'),recordButton(row.id,row.title));
    if(row.rankLabel)title.append(el('div',row.rankLabel,'next'));
    tr.append(el('td',String(i+1),'rank'),title,el('td',row.owner?.split('/').at(-1)||'unassigned','who'),el('td',row.status.replaceAll('_',' ')));root.append(tr);
  }
}
export function deployRows(root,rows){
  root.replaceChildren();
  for(const row of rows){const line=el('div',undefined,'deploy-row');line.append(el('span',undefined,'dot '+row.outcome),el('span',(row.service||'Service not recorded')+' · '+row.outcome,'service'),el('time',stamp(row.occurredAt,{clockOnly:true}),'when'));root.append(line);}
}

// A short deterministic overview of the SAME validated panel reads. No new
// request, headline curator, inferred incident or yesterday baseline.
const OVERVIEW_PRIORITIES=3;
export function renderOverview(state,reasons,checked){
  const root=$('overview-panels');mark(root).replaceChildren();
  const panel=heading=>{const box=el('section',undefined,'brief-panel');box.append(el('h2',heading));root.append(box);return box;};
  const work=panel('Priority work');
  if(state.priorities){
    const rows=state.priorities,shown=rows.slice(0,OVERVIEW_PRIORITIES),total=rows.moreThan20?'more than 20':String(rows.length);
    const inspect=controls('priorities',rows,checked.priorities,reasons.priorities);
    const count=el('p',undefined,'brief-count');
    if(shown.length<rows.length||rows.moreThan20)count.append(inspect('shown','Showing '+shown.length,'Featured P0 work',shown),' of ');
    count.append(inspect('priorities',total+' active P0 items','Active P0 work'));
    work.append(count);
    const list=el('ul',undefined,'brief-priorities');
    for(const row of shown){
      const item=el('li');
      item.append(el('div',row.title.replace(/^EPIC(?:\s*\([^)]*\))?\s*:\s*/i,''),'title'),el('div',[row.id,row.owner?.split('/').at(-1)||'unassigned',row.status.replaceAll('_',' ')].join(' · '),'meta'),recordButton(row.id,row.title));
      if(row.rankLabel)item.append(el('div',row.rankLabel,'meta'));
      list.append(item);
    }
    work.append(list);
    if(shown.length<rows.length||rows.moreThan20){
      const rest=el('a',`All ${total} in Next →`,'brief-rest');rest.href='#next';
      rest.addEventListener('click',event=>{event.preventDefault();show('next',true);history.replaceState(null,'','#next');});
      const line=el('p',undefined,'brief-rest-line');line.append(rest);work.append(line);
    }
    if(!rows.length)work.append(el('p','No active P0 work in this read.','note'));
  }else work.append(el('p','Unavailable: '+(reasons.priorities||'no verified priority read yet'),'note'));
  const deploys=panel('Deployments · last 24 hours');
  if(!state.deploys)deploys.append(el('p','Unavailable: '+(reasons.deploys||'no verified deployment read yet'),'note'));
  else{
    const counts=state.deploys.counts,summary=el('div',undefined,'outcome-counts');
    const view=state.deploys,inspect=controls('deploys',view,checked.deploys,reasons.deploys);
    if(view.partial)deploys.append(inspect('events',`${deployTotal(view)} deploy events in 24 h · counts ${deployScope(view)}`,'Deployment events'));
    const outcomes=[['succeeded','applied','applied'],['rolledback','rolled back','rollback'],['failed','failed',counts.failed?'failed':'note']];
    const outcome=(key,label,rows,kind,n,scope='Deployments')=>inspect(key,n+' '+label,scope+' · '+label,rows.filter(r=>r.outcome===kind));
    for(const [kind,label,cls] of outcomes){
      const button=outcome(kind,label,view.rows,kind,counts[kind]);
      button.classList.add(cls);
      summary.append(button);
    }
    deploys.append(summary);
    const list=el('ul');
    for(const line of deploymentLines(deploymentGroups(view))){
      const rows=view.rows.filter(row=>line.services.includes(row.service));
      const key='services-'+JSON.stringify(line.services);
      const item=el('li'),name=line.label;
      item.append(inspect(key,name,name+' deployments',rows),' — ');
      let separator='';
      for(const [kind,label] of outcomes)if(line.counts[kind]){
        item.append(separator,outcome(key+kind,label,rows,kind,line.counts[kind],name));
        separator=', ';
      }
      if(line.problem)item.className='deployment-problem';
      list.append(item);
    }
    deploys.append(list);
  }
  for(const box of root.children){
    const source=el('p',box===work?'Priority list':'Deployment history','provenance');
    cite(source,box===work?'./priorities/query.json':'./pace/query.json');box.append(source);
  }
}
// Held-work titles. The board projection carries no title, so each visible row
// reads it through the item point read. Rows inside a closed holder group are not
// read until the group is opened; the reader caps reads per page.
let heldTitles,heldOpen=false;
export function setHeldTitleReader(read){heldTitles=read;}
// The real title, "title not loaded" past the read cap, or "title unavailable" with
// the reason; never a stand-in title.
function showHeldTitle(node,button,row){
  const failed=(text,cls)=>{node.textContent=text;node.className='held-title '+cls;};
  const rule=controlledAsks?.get(row.item)??controlledAsks?.byId(row.id);
  if(rule){node.textContent=rule.label;node.className='held-title';return;}
  if(!heldTitles)return failed('title unavailable: no title reader is configured','missing');
  node.textContent='title loading…';
  heldTitles(row).then(title=>{
    if(controlledAsks?.references(title))return failed('title unavailable · private reference','missing');
    node.textContent=title;node.className='held-title';button.setAttribute('aria-label','Open record: '+title);},
    error=>error?.notLoaded?failed('title not loaded (open to load)','not-loaded'):failed('title unavailable: '+(error?.message||'the title read failed'),'missing'));
}
// Held work for owners with stopped, ceiling or expired lifecycle evidence.
// Only owners holding work get a card; the rest collapse into one count line.
export function renderHeldPanel(root,status,view,checkedAt,at=Date.now()){
  mark(root).replaceChildren();
  const sum=heldSummary(view,at),items=sum.holders.reduce((n,h)=>n+h.rows.length,0),pending=[];
  mark(status).textContent=`${sum.holders.length} of ${sum.owners} owners with stopped or UNKNOWN evidence hold work${sum.unknown?' · UNKNOWN coverage: '+sum.unknown+' owners have missing or expired evidence':!view.complete?' · UNKNOWN: writer coverage is incomplete':''} · board tx ${view.tx??'not read'} · checked ${stamp(checkedAt)}`;
  cite(status,'./held/head.json','Owner query');cite(status,'./held/work.json','Work query');
  if(!sum.owners)root.append(el('p',view.complete&&!sum.unknown?'No stopped owners in the verified writer scope.':'Stopped-owner coverage is UNKNOWN; an empty result cannot establish that every owner is live.','note'));
  const cards=sum.collapsed?el('details',undefined,'held-owners'):root;
  if(sum.collapsed){cards.append(el('summary',`Show ${sum.holders.length} owners holding ${items} items`));root.append(cards);}
  for(const owner of sum.holders){
    const card=el('article',undefined,'ask'),label=owner.uncertain?'UNKNOWN · last recorded '+owner.state:owner.state==='ceiling'?'ceiling-stopped':'stopped';
    card.append(el('h3',owner.agent+' · '+label));
    for(const row of owner.rows){
      const line=el('p'),title=el('span','title not loaded','held-title'),button=recordButton(row.id,row.id);
      line.append(el('span',`${row.id} · P${row.priority} · ${row.status} · `),title,el('span',`${row.modified?' · updated '+stamp(row.modified):''} `),button);card.append(line);
      pending.push(()=>showHeldTitle(title,button,row));
    }
    const proof=el('details');proof.append(el('summary','Owner evidence'),el('p',`Observed ${stamp(owner.observed_at*1000)} · lifecycle revision ${owner.revision} · ${owner.fact}`,'meta'));card.append(proof);cards.append(card);
  }
  if(sum.quiet)root.append(el('p',`${sum.quiet} other ${sum.quiet===1?'owner shows':'owners show'} no owned work ${view.more?'within this bounded selection':'in the verified board read'}${sum.quietEphemeral?` (${sum.quietEphemeral} ephemeral job ${sum.quietEphemeral===1?'identity':'identities'})`:''}.`,'note held-quiet'));
  if(view.more)root.append(el('p','More owned work exists beyond this bounded selection.','note'));
  root.append(el('p','Reassignment stays with the lead. Owner evidence expires after 30 minutes.','note'));
  // A collapsed group reads no titles until it is opened; the open state survives a refresh.
  const load=()=>{for(const start of pending.splice(0))start();};
  if(!sum.collapsed)return load();
  cards.open=heldOpen;
  cards.addEventListener('toggle',()=>{heldOpen=cards.open;if(cards.open)load();});
  if(cards.open)load();
}

export function renderChanges(view,reason,at,stale){
  const root=$('recent-closes'),source=$('changes-status');
  if(!view){unavailable(root,reason,at);mark(source).textContent='Recent closes · unavailable';return;}
  mark(root).replaceChildren();
  const inspect=controls('changes',view,at,stale);
  mark(source).replaceChildren(inspect('changes',view.rows.length+' recent closes returned','Recent closes'),' · last 24 hours · checked '+stamp(at));
  cite(source,'./changes/query.json');
  const list=rows=>{const ul=el('ul',undefined,'pts');for(const row of rows){const li=el('li'),title=el('strong',row.title);li.dataset.item=row.id;li.append(title,el('time',' · '+stamp(Date.parse(row.closed))));if(row.reason)li.append(el('p',row.reason));li.append(recordButton(row.id,row.title));ul.append(li);}return ul;};
  if(!view.rows.length)root.append(el('p','No recent closes returned for this 24-hour window.','note'));
  else root.append(list(view.rows.slice(0,3)));
  if(view.rows.length>3){
    const more=el('details'),rest=view.rows.slice(3);
    more.append(el('summary','Show remaining closes'),list(rest));
    root.append(inspect('more-changes',rest.length+' more recent closes','Remaining closes',rest),more);
  }
  if(view.atLimit)root.append(el('p','Showing the latest 20; more may exist.','note'));
  root.append(el('p','A recorded close is not proof that a change was deployed or accepted.','note'));
}
