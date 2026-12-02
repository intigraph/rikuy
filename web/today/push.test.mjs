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
