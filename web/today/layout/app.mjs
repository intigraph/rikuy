import * as config from './config.mjs';
import {readLayout} from './reader.mjs';
import {layoutLabel} from './model.mjs';
import {pageReads} from '../page-reads.mjs';
export function applyLayout(root,view){
  if(view.fallback)return;
  // Resolve the complete population before moving any existing nodes.
  const nodes=view.panels.map(id=>root.querySelector(`[data-layout-panel="${id}"]`));
  if(nodes.some(n=>!n)||nodes.length!==root.querySelectorAll('[data-layout-panel]').length)throw Error('Screen population changed');
  root.replaceChildren(...nodes);
}
const root=globalThis.document?.getElementById('today-layout-panels');
if(root)readLayout({...config,source:config.sources.today,screen:'today',request:pageReads().request}).then(view=>{
  applyLayout(root,view);document.getElementById('today-layout-status').textContent=layoutLabel(view);
});
