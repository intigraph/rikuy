// Independent of the module graph: an import/boot failure must not strand the
// first screen. No data or success is fabricated by this watchdog.
(() => {
  const stamp=()=>new Date().toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
  const dated=(reason)=>'Unavailable: '+reason+' · '+stamp();
  const settle=(reason,booting=false)=>{
    for(const node of document.querySelectorAll('[data-panel-fallback]')){
      if(booting&&['asks','ask-top','remaining-asks'].includes(node.dataset.panelFallback))continue;
      if(!node.dataset.checked)node.textContent=dated(reason);
    }
    if(!document.getElementById('connection').dataset.checked){
      document.getElementById('connection').textContent=dated(reason);
      document.getElementById('connection').dataset.stale='true';
      document.getElementById('asof').textContent='Checked '+stamp();
    }
    for(const node of document.querySelectorAll('[data-cost-gate]')){
      if(!node.querySelector('time')){const time=document.createElement('time');time.className='source-time';time.textContent='Status checked '+stamp();node.append(time);}
    }
  };
  const timer=setTimeout(()=>settle('no verified response within 4 seconds; reader may still finish',true),4000);
  const bootTimer=setTimeout(()=>settle('brief module did not start'),20000);
  window.addEventListener('pagehide',()=>{clearTimeout(timer);clearTimeout(bootTimer);},{once:true});
  document.getElementById('brief-home-module').addEventListener('error',()=>settle('brief module failed to load'));
})();
