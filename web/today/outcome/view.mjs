import {localTime} from '../local-time.mjs';
import {execution,latest,plainDecision,signedDecision,statusDecision,workOwner} from './model.mjs';

// A single page-local selection. Rebuild from the existing Ask batch and
// admitted Deck reads after reload. Never persist a receipt or a selection.
export function mountOutcome(root,{read,lookup,now=Date.now}={}){
  const node=(tag,text)=>{
    const el=root.ownerDocument.createElement(tag);
    el.textContent=text;
    return el;
  };
  const summary=node('summary','Last decision · UNKNOWN'),body=node('div','Coverage UNKNOWN');
  root.replaceChildren(summary,body);
  let selected,view,stale=true,timer,previous,candidates=[];
  const button=(label,action)=>{
    const control=node('button',label);
    control.type='button';
    control.addEventListener('click',action);
    return control;
  };

  function inspect(target,receipt,trigger){
    const back=button('Back to receipt',()=>{
      body.replaceChildren(receipt);
      trigger.focus();
    });
    const panel=node('div','Reading record…');
    body.replaceChildren(back,panel);
    back.focus();
    async function show(iri,work){
      const area=node('div','Reading record…');
      panel.replaceChildren(area);
      try{
        const record=await read(iri);
        if(record?.iri!==iri||record.asOf?.stale!==false||!record.asOf.at||!record.title)throw Error();
        area.replaceChildren(node('h3',record.title),
          node('p','Status · '+(record.status||'UNKNOWN')),
          node('p','Record checked · '+localTime(record.asOf.at)),node('p',record.coverage||'Coverage UNKNOWN'));
        if(work){
          const owner=workOwner(record,target);
          if(owner)area.append(button('Open owner · '+(record.owner||owner),()=>{back.focus();show(owner,false);}));
          else area.append(node('p','Owner · UNKNOWN'));
        }
      }catch{area.textContent='Record UNKNOWN · unavailable or stale';}
    }
    show(target,true);
  }

  function paint(){
    clearTimeout(timer);
    const value=selected;
    const current=value&&!stale&&view?.rows.some(row=>row.item===value.item&&row.revision===value.revision&&
      (!value.target||row.unblocks===value.target)&&(value.reference||row.writerChoice?.at===value.at));
    const fact=current&&!view.incomplete?execution(value,lookup,now()):null;
    if(fact)timer=setTimeout(paint,Math.min(2147483647,Date.parse(fact.validUntil)-now()+1));
    const coverage=!view?'UNKNOWN':view.incomplete?'Partial · incomplete Ask list':'Partial · available receipts only';
    const key=JSON.stringify([value,current,coverage,fact]);
    if(key===previous)return;
    previous=key;
    summary.textContent='Last decision · '+(value?value.choice+' · Execution '+(fact?.state??'UNKNOWN'):'UNKNOWN');
    const receipt=node('div','');
    body.replaceChildren(receipt);
    if(value){
      receipt.append(node('h3',value.title),node('p',value.source+' · '+value.choice),
        node('p','Recorded '+localTime(value.at)),node('p','Ask revision '+value.revision+' · '+(current?'Checked ':'STALE · last checked ')+localTime(value.checked)));
      receipt.append(node('strong','Execution · '+(fact?.state??'UNKNOWN')));
      if(fact)receipt.append(node('p',fact.source+' · work revision '+fact.revision+' · '+localTime(fact.at)+' · complete · valid until '+localTime(fact.validUntil)));
      else receipt.append(node('p','No current verified execution evidence.'));
      if(current&&value.target&&read){
        const open=button('Open resulting work · '+value.target.split('/').at(-1),()=>inspect(value.target,receipt,open));
        receipt.append(open);
      }else receipt.append(node('p','Work and owner · UNKNOWN'));
    }else receipt.append(node('p','No unique verified receipt available. Execution UNKNOWN.'));
    receipt.append(node('p','Coverage · '+coverage));
  }

  function observe(value){
    if(!value)return;
    selected=latest([selected,value,...candidates]);
    paint();
  }
  root.addEventListener('toggle',()=>{if(root.open)paint();});
  return {
    refresh(snapshot,at,reason){
      view=snapshot;
      stale=!!reason||!snapshot;
      candidates=(snapshot?.rows??[]).map(row=>plainDecision(row,row.writerChoice,at)).filter(Boolean);
      selected=latest([selected,...candidates]);
      paint();
    },
    recorded(row,proof){observe(plainDecision(row,proof,now()));},
    status(row,value){observe(statusDecision(row,value,now()));},
    signed(row,answers,request,boundary){observe(signedDecision(row,answers,request,boundary,now()));}
  };
}
