// Deliberately no fetch handler or sender. Never display payload text.
const MAX_PUSH_BYTES=2048;
function pushTarget(value,origin){
  if(typeof value!=='string'||!value||value.length>1024)return null;
  try{const url=new URL(value,origin);return url.origin===origin&&!url.username&&!url.password&&/^https?:$/.test(url.protocol)?url.href:null;}catch{return null;}
}
function pushNotice(text,origin){
  const generic={title:'Cards need you',options:{data:{url:new URL('./',self.registration.scope).href}}};
  if(typeof text!=='string'||new TextEncoder().encode(text).length>MAX_PUSH_BYTES)return generic;
  try{
    const payload=JSON.parse(text);
    if(payload?.kind==='test')return {title:'Brief notifications are on',options:{data:generic.options.data}};
    if(!payload||!['new-ask','expiring-ask','unheard'].includes(payload.kind)||!Number.isSafeInteger(payload.count)||payload.count<1||payload.count>1000000)return generic;
    const url=pushTarget(payload.url,origin);
    if(!url)return generic;
    return {title:`${payload.count} ${payload.count===1?'card needs':'cards need'} you`,options:{data:{url}}};
  }catch{return generic;}
}
self.addEventListener('push',event=>{
  let text;try{if(event.data&&event.data.arrayBuffer().byteLength<=MAX_PUSH_BYTES)text=event.data.text();}catch{/* malformed data uses the generic notice */}
  const notice=pushNotice(text,self.location.origin);
  event.waitUntil(self.registration.showNotification(notice.title,notice.options));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const url=pushTarget(event.notification.data?.url,self.location.origin);
  if(url)event.waitUntil(self.clients.openWindow(url));
});
