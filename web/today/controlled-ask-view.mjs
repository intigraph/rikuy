import {mountAskDecision} from './ask-decisions.mjs';
import {element as el} from './evidence.mjs';
import {handoffOnly,heldReason,linkExpiry,refusalText} from './controlled-asks.mjs';

const TIMEOUT=6000,MAX_TIMER=2147483647;

// The decision area of one controlled card: a status and, only while a fresh
// request verifies, the existing Deck link. No choices are ever drawn here.
export function mountControlledAsk(card,row,{adapter,stale,refresh}){
  const section=el('section',undefined,'controlled-decide'),status=el('p',undefined,'controlled-status'),area=el('div');
  status.setAttribute('role','status');
  section.append(status,area);card.append(section);
  let attempt=0,expiryTimer;
  const hold=(reason,retry=false)=>{
    clearTimeout(expiryTimer);
    status.textContent=reason;
    if(!retry){area.replaceChildren();return;}
    let button=area.querySelector('button');
    if(!button){
      button=el('button','Check again','retry-admission');
      button.type='button';
      button.setAttribute('aria-label','Check again: '+row.title+' '+row.id);
      area.append(button);
    }
    // Keep the focused button mounted. The one-shot listener is rearmed only on refusal.
    button.setAttribute('aria-disabled','false');
    button.addEventListener('click',()=>{
      button.setAttribute('aria-disabled','true');
      refresh?.();admit();
    },{once:true});
  };
  async function admit(){
    const current=++attempt,blocked=heldReason(row,stale);
    if(blocked)return hold(blocked);
    if(!adapter)return hold('Held · signing is not admitted on this deployment');
    status.textContent='Checking for a signed request…';
    const pending=el('div');let timer;
    try{
      await Promise.race([
        mountAskDecision(pending,row,handoffOnly(adapter)),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(Error('timeout'),{controlledReason:'Held · signing check UNKNOWN, it timed out'})),TIMEOUT);})
      ]);
      if(current!==attempt)return;
      const link=pending.querySelector('a'),end=linkExpiry(link.href,row);
      if(end===null)return hold(refusalText({code:'changed'}));
      const lapsed=()=>heldReason(row,stale)??(end<=Date.now()?refusalText({code:'expired'}):null);
      const check=event=>{
        const reason=lapsed();
        if(reason){event?.preventDefault();hold(reason);return;}
        // A suspended phone can fire timers late, so a tap checks again too.
        clearTimeout(expiryTimer);
        expiryTimer=setTimeout(()=>{if(card.isConnected)check();},Math.min(MAX_TIMER,end-Date.now()));
      };
      check();
      if(lapsed())return;
      link.setAttribute('aria-label','Sign on the Deck: '+row.title+' '+row.id);
      link.addEventListener('click',check);link.addEventListener('auxclick',check);
      status.textContent='Ready · this signs one decision only';
      area.replaceChildren(pending);
    }catch(error){
      if(current===attempt)hold(refusalText(error),true);
    }finally{clearTimeout(timer);}
  }
  admit();
}
