import {enabled,source} from './config.mjs';
import {readSpend} from './reader.mjs';
import {renderSpend} from './view.mjs';
import {pageReads} from '../page-reads.mjs';
export function mountSpend(panel,options={enabled,source,request:pageReads().request}){
  panel.hidden=!options.enabled;
  const form=panel.querySelector('form'),output=panel.querySelector('[data-spend-result]');
  let busy=false;
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;busy=true;
    const button=form.querySelector('button');button.disabled=true;
    try{
      const values=Object.fromEntries(new FormData(form));
      for(const key of ['start','end']){
        const date=new Date(values[key]);
        // A spring-forward gap must not silently move the requested window.
        if(!Number.isFinite(date.getTime())||date.getHours()!==Number(values[key].slice(11,13))||
           date.getMinutes()!==Number(values[key].slice(14,16))){
          renderSpend(output,{state:'Unavailable',reason:'Choose a valid local time.'});return;
        }
        values[key]=date.toISOString().replace('.000Z','Z');
      }
      renderSpend(output,await readSpend({...options,...values}));
    }
    finally{busy=false;button.disabled=false;}
  });
}
const panel=globalThis.document?.getElementById('spend-panel');if(panel)mountSpend(panel);
