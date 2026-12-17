import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {notificationSettings,subscribeForPush} from './push.mjs';
const key=Buffer.concat([Buffer.from([4]),Buffer.alloc(64,1)]).toString('base64url');
const config={notificationsEnabled:true,pushVapidPublicKey:key};
function settings(){
  const nodes=Object.fromEntries(['[data-enable]','[role=status]','textarea','[data-copy]'].map(k=>[k,{hidden:true,addEventListener(type,fn){this[type]=fn;}}]));
  return {hidden:true,querySelector:k=>nodes[k]};
}
test('disabled settings stay hidden and never touch browser APIs',()=>{
  const root=settings();notificationSettings(root,{},{});assert.equal(root.hidden,true);assert.equal(root.querySelector('[data-enable]').click,undefined);
});
test('permission is requested only on a tap; granted subscription is exported locally',async()=>{
  let permission=0,subscribed=0,registered=0;
  const env={Notification:{requestPermission(){permission++;return Promise.resolve('granted');}},navigator:{serviceWorker:{async register(url,options){registered++;assert.equal(url.pathname.endsWith('/today/push-sw.js'),true);assert.equal(options.scope,'./');return {active:{},pushManager:{async subscribe(options){subscribed++;assert.equal(options.userVisibleOnly,true);assert.equal(options.applicationServerKey.length,65);return {toJSON:()=>({endpoint:'https://push.example/subscription',keys:{auth:'synthetic'}})};}}};}}}};
  const root=settings();notificationSettings(root,config,env);assert.equal(permission,0);assert.equal(registered,0);
  await root.querySelector('[data-enable]').click();assert.equal(permission,1);assert.equal(subscribed,1);assert.equal(JSON.parse(root.querySelector('textarea').value).keys.auth,'synthetic');
});
test('denied permission and invalid config cannot subscribe',async()=>{
  await assert.rejects(subscribeForPush(config,{Notification:{requestPermission:async()=>'denied'},navigator:{serviceWorker:{}}}),/permission was not granted/);
  await assert.rejects(subscribeForPush({...config,pushVapidPublicKey:'bad'},{}),/public key/);
  await assert.rejects(subscribeForPush({},{}),/not enabled/);
});
async function worker(){
  const handlers={},shown=[],opened=[];
  const self={location:{origin:'https://brief.example'},registration:{scope:'https://brief.example/today/',showNotification:async(title,options)=>shown.push({title,options})},clients:{openWindow:async url=>opened.push(url)},addEventListener:(type,fn)=>handlers[type]=fn};
  vm.runInNewContext(await readFile(new URL('./push-sw.js',import.meta.url),'utf8'),{self,URL,TextEncoder});
  return {shown,opened,async push(text){let done;handlers.push({data:{text:()=>text,arrayBuffer:()=>new TextEncoder().encode(text).buffer},waitUntil:p=>done=p});await done;return shown.at(-1);},async click(url){let done;handlers.notificationclick({notification:{data:{url},close(){}},waitUntil:p=>done=p});await done;}};
}
for(const kind of ['new-ask','expiring-ask','unheard'])test(`${kind} shows count only and opens same-origin target`,async()=>{
  const w=await worker(),notice=await w.push(JSON.stringify({kind,count:2,url:'/today/',question:'secret',name:'secret',option:'secret'}));
  assert.equal(notice.title,'2 cards need you');assert.equal(notice.options.body,undefined);assert.equal(JSON.stringify(notice).includes('secret'),false);
  await w.click(notice.options.data.url);assert.deepEqual(w.opened,['https://brief.example/today/']);
});
test('oversized, malformed, unknown and invalid payloads show generic notice',async()=>{
  const w=await worker();
  for(const text of ['x'.repeat(2049),'not JSON','null',JSON.stringify({kind:'unknown',count:2,url:'/today/'}),JSON.stringify({kind:'new-ask',count:-2,url:'/today/'}),JSON.stringify({kind:'unheard',count:2,url:'https://other.example/'})])assert.equal((await w.push(text)).title,'Cards need you');
});
test('click handler independently refuses foreign and unsafe URLs',async()=>{
  const w=await worker();for(const url of ['https://other.example/','//other.example/','javascript:alert(1)','https://user@brief.example/'])await w.click(url);assert.deepEqual(w.opened,[]);
});
test('automatic enrollment stays same-origin, opt-in only and revocable',async()=>{
  const nodes=new Map(),calls=[];
  const root={querySelector(selector){
    if(!nodes.has(selector))nodes.set(selector,{hidden:true,addEventListener(type,fn){this[type]=fn;}});
    return nodes.get(selector);
  }};
  const subscription={toJSON:()=>({endpoint:'https://push.example/test'}),unsubscribe:async()=>calls.push('unsubscribe')};
  const worker={active:{},pushManager:{subscribe:async()=>subscription,getSubscription:async()=>subscription}};
  const env={Notification:{requestPermission:async()=>{calls.push('permission');return 'granted';}},
    navigator:{serviceWorker:{register:async()=>worker,getRegistration:async()=>worker}},
    fetch:async(path,init)=>{calls.push([path,init.method,init.redirect]);return {status:204};}};
  notificationSettings(root,{...config,pushRegistrationEnabled:true},env);
  assert.deepEqual(calls,[]);
  await nodes.get('[data-enable]').click();
  assert.equal(nodes.get('textarea').hidden,true);
  assert.match(nodes.get('[role=status]').textContent,/Registered/);
  await nodes.get('[data-disable]').click();
  assert.deepEqual(calls,['permission',['/today/push/subscriptions','POST','error'],['/today/push/subscriptions','DELETE','error'],'unsubscribe']);
});
test('test notification never shows supplied text',async()=>{
  const notice=await (await worker()).push(JSON.stringify({kind:'test',title:'private'}));
  assert.deepEqual([notice.title,notice.options.data.url],['Brief notifications are on','https://brief.example/today/']);
});
test('Today has its own install identity, scope and entry point',async()=>{
  const base=new URL('https://brief.example/today/');
  const manifest=JSON.parse(await readFile(new URL('./manifest.webmanifest',import.meta.url)));
  for(const k of ['id','scope','start_url'])assert.equal(new URL(manifest[k],base).href,base.href);
  assert.equal(manifest.display,'standalone');
  assert.match(await readFile(new URL('./home.html',import.meta.url),'utf8'),/rel="manifest" href=".\/manifest.webmanifest"/);
});
for(const [statuses,expected] of [
  [[410,204],['permission','post1','drop1','post2']],
  [[410,410],['permission','post1','drop1','post2','drop2']],
  [[502],['permission','post1']],
  [[429],['permission','post1']]
])test('enrollment handles '+statuses.join(' then ')+' within one tap',async()=>{
  const root=settings(),disable={addEventListener(){}},select=root.querySelector;
  root.querySelector=k=>k==='[data-disable]'?disable:select(k)??{};
  const calls=[];
  let n=0;
  const pushManager={subscribe:async()=>{
    const id=++n;
    return {toJSON:()=>({id}),unsubscribe:async()=>{calls.push('drop'+id);return true;}};
  }};
  notificationSettings(root,{...config,pushRegistrationEnabled:true},{
    Notification:{requestPermission:async()=>{calls.push('permission');return 'granted';}},
    navigator:{serviceWorker:{register:async()=>({active:{},pushManager})}},
    fetch:async(_,init)=>{calls.push('post'+JSON.parse(init.body).id);return {status:statuses[n-1]};}
  });
  await select('[data-enable]').click();
  assert.deepEqual(calls,expected);
  assert.equal(select('[role=status]').textContent.startsWith('Registered'),statuses.at(-1)===204);
});
