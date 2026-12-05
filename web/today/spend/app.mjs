import {enabled,source} from './config.mjs';
import {readSpend} from './reader.mjs';
import {renderSpend} from './view.mjs';
export function mountSpend(panel,options={enabled,source}){
  panel.hidden=!options.enabled;
  const form=panel.querySelector('form'),output=panel.querySelector('[data-spend-result]');
  let busy=false;
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;busy=true;
    const button=form.querySelector('button');button.disabled=true;
    try{const values=Object.fromEntries(new FormData(form));renderSpend(output,await readSpend({...options,...values}));}
    finally{busy=false;button.disabled=false;}
  });
}
const panel=globalThis.document?.getElementById('spend-panel');if(panel)mountSpend(panel);
