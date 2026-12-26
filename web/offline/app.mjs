import {config} from './config.mjs';
import {Unsupported} from './protocol.mjs';
import {connect} from './adapters.mjs';
import {requireTransport} from './transport.mjs';
import {mount} from './view.mjs';
import {installCache} from './cache.mjs';
import {attachSnapshot} from './explorer.mjs';
const root=document.getElementById('offline-content'),status=document.getElementById('offline-status'),install=document.getElementById('install-cache');
try{
  if(!config.enabled){status.textContent='Offline decisions are off here. Go back to Today to check your questions.';}
  else{
    const {privacy}=await import('../today/alternate-snapshots.mjs');
    privacy.requireUnrestricted();
    const session=await connect();requireTransport(session.outbox.transport);
    await mount({...session,root,status});
    const dispose=attachSnapshot(document.getElementById('cached-graph'));window.addEventListener('pagehide',dispose,{once:true});
    status.textContent='Ready · This device can save decisions offline.';
    document.getElementById('offline-check').hidden=false;
    document.getElementById('setup').hidden=!config.installCache;
    install.disabled=!config.installCache;
    install.onclick=async()=>{install.disabled=true;try{await installCache(config);status.textContent='Stay connected until your browser finishes setting up offline access.';}catch(error){status.textContent=error.message;install.disabled=false;}};
  }
}catch(error){
  status.textContent=error instanceof Unsupported
    ? 'Offline access is unavailable. Go back to Today while connected.'
    : 'Unavailable · '+error.message;
}
