// Local enrollment only. The operator registers this packet separately.
export function vapidKey(value){
  if(typeof value!=='string'||!/^[A-Za-z0-9_-]{87}$/.test(value))throw new Error('Notifications need a valid deployment public key.');
  const bytes=Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')+'='),c=>c.charCodeAt(0));
  if(bytes.length!==65||bytes[0]!==4)throw new Error('Notifications need an uncompressed P-256 public key.');
  return bytes;
}
export async function subscribeForPush(config,{Notification,navigator}){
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
  const subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey});
  return JSON.stringify(subscription.toJSON(),null,2);
}
export function notificationSettings(root,config,env=globalThis){
  if(config.notificationsEnabled!==true)return;
  root.hidden=false;
  const button=root.querySelector('[data-enable]'),status=root.querySelector('[role=status]'),packet=root.querySelector('textarea'),copy=root.querySelector('[data-copy]');
  button.addEventListener('click',async()=>{
    button.disabled=true;status.textContent='Requesting notifications…';
    try{packet.value=await subscribeForPush(config,env);packet.hidden=false;copy.hidden=false;status.textContent='Subscription ready. Copy this packet for your operator to register.';button.textContent='Export subscription again';}
    catch(error){status.textContent=error.message;}
    finally{button.disabled=false;}
  });
  copy.addEventListener('click',async()=>{
    try{await env.navigator.clipboard.writeText(packet.value);status.textContent='Subscription packet copied.';}
    catch{packet.focus();packet.select();status.textContent='Select and copy the subscription packet.';}
  });
}
