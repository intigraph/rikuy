// Only deployments with explicit registration enabled send a subscription to this origin.
export function vapidKey(value){
  if(typeof value!=='string'||!/^[A-Za-z0-9_-]{87}$/.test(value))throw new Error('Notifications need a valid deployment public key.');
  const bytes=Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')+'='),c=>c.charCodeAt(0));
  if(bytes.length!==65||bytes[0]!==4)throw new Error('Notifications need an uncompressed P-256 public key.');
  return bytes;
}
async function prepareSubscription(config,{Notification,navigator}){
  if(config.notificationsEnabled!==true)throw new Error('Notifications are not enabled on this deployment.');
  const applicationServerKey=vapidKey(config.pushVapidPublicKey);
  if(!Notification||!navigator.serviceWorker)throw new Error('Notifications are unavailable in this browser.');
  // Call directly from the tap, before any asynchronous worker setup.
  if(await Notification.requestPermission()!=='granted')throw new Error('Notifications remain off: permission was not granted.');
  const registration=await navigator.serviceWorker.register(new URL('./push-sw.js',import.meta.url),{scope:'./'});
  // ready can refer to another scope; wait for this exact registration instead.
  if(!registration.active){
    const worker=registration.installing||registration.waiting;
    if(!worker)throw new Error('Notification worker is unavailable.');
    await new Promise((resolve,reject)=>{
      const check=()=>{if(worker.state==='activated'){worker.removeEventListener('statechange',check);resolve();}else if(worker.state==='redundant'){worker.removeEventListener('statechange',check);reject(new Error('Notification worker could not activate.'));}};
      worker.addEventListener('statechange',check);check();
    });
  }
  return ()=>registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey});
}
export async function subscribeForPush(config,env){
  const subscribe=await prepareSubscription(config,env);
  const subscription=await subscribe();
  return JSON.stringify(subscription.toJSON(),null,2);
}
export function notificationSettings(root,config,env=globalThis){
  if(config.notificationsEnabled!==true)return;
  root.hidden=false;
  const button=root.querySelector('[data-enable]'),status=root.querySelector('[role=status]'),packet=root.querySelector('textarea'),copy=root.querySelector('[data-copy]');
  const automatic=config.pushRegistrationEnabled===true;
  const disable=root.querySelector('[data-disable]');
  const label=root.querySelector('[data-packet]');
  if(label)label.hidden=automatic;
  if(automatic){
    root.querySelector('[data-manual]').hidden=true;
    root.querySelector('p').textContent='Enable to register this browser with Brief and receive a test notification. Lock-screen notices show counts only.';
  }
  async function register(method,body){
    const response=await env.fetch('/today/push/subscriptions',{method,body,
      headers:{'Content-Type':'application/json'},credentials:'same-origin',
      redirect:'error',signal:AbortSignal.timeout(20000)});
    if(method==='POST'&&response.status===410)return false;
    if(response.status!==204)throw new Error('Registration failed. Try again when Brief is connected.');
    return true;
  }
  if(automatic)disable.addEventListener('click',async()=>{
    button.disabled=disable.disabled=true;
    try{
      const worker=await env.navigator.serviceWorker.getRegistration(new URL('./',import.meta.url));
      const sub=await worker?.pushManager.getSubscription();
      if(sub){await register('DELETE',JSON.stringify(sub.toJSON()));await sub.unsubscribe();}
      status.textContent='Notifications off.';
      button.textContent='Enable notifications';
      disable.hidden=true;
    }catch{status.textContent='Could not turn off notifications. Retry or block them in browser settings.';}
    finally{button.disabled=disable.disabled=false;}
  });
  if(automatic&&env.Notification?.permission==='granted'){
    disable.hidden=false;
    button.textContent='Register and send a test';
    status.textContent='Browser permission granted. Send a test to confirm delivery.';
  }
  button.addEventListener('click',async()=>{
    button.disabled=true;status.textContent='Requesting notifications…';
    try{
      if(automatic){
        const subscribe=await prepareSubscription(config,env);
        disable.hidden=false;
        disable.disabled=true;
        // A provider-confirmed expired endpoint cannot receive a test. Replace
        // it once without prompting again. Never replay an uncertain send.
        for(let attempt=0;attempt<2;attempt++){
          const sub=await subscribe();
          if(await register('POST',JSON.stringify(sub.toJSON())))break;
          await sub.unsubscribe();
          if(attempt===1)throw new Error('Push subscription expired. Try enabling notifications again.');
        }
        status.textContent='Registered. Check for a test notification from Brief.';
        button.textContent='Send another test';
        return;
      }
      packet.value=await subscribeForPush(config,env);packet.hidden=false;copy.hidden=false;status.textContent='Subscription ready. Copy this packet for your operator to register.';button.textContent='Export subscription again';}
    catch(error){status.textContent=error.message;}
    finally{button.disabled=false;if(disable)disable.disabled=false;}
  });
  copy.addEventListener('click',async()=>{
    try{await env.navigator.clipboard.writeText(packet.value);status.textContent='Subscription packet copied.';}
    catch{packet.focus();packet.select();status.textContent='Select and copy the subscription packet.';}
  });
}
