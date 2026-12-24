import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {chromium} from 'playwright';
const root=resolve('dist');
const server=createServer(async(req,res)=>{
  try{
    let path=new URL(req.url,'http://localhost').pathname;if(path.endsWith('/'))path+='index.html';
    const file=resolve(root,'.'+path);if(!file.startsWith(root+sep))throw Error();
    res.setHeader('Content-Type',/\.m?js$/.test(file)?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(await readFile(file));
  }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`,blocked=[];
let browser;
try{
  browser=await chromium.launch({headless:true,executablePath:process.env.RIKUY_BROWSER_EXECUTABLE||undefined,args:['--no-sandbox']});
  const context=await browser.newContext({permissions:['notifications']});
  await context.route('**/*',route=>{if(new URL(route.request().url()).origin!==origin){blocked.push(route.request().url());return route.abort();}return route.continue();});
  const page=await context.newPage();
  await page.goto(origin+'/today/');
  await page.waitForFunction(()=>document.querySelector('#connection').textContent.includes('Live updates are off on this site'));
  assert.equal(await page.locator('#notification-settings').isVisible(),false);
  const key=Buffer.concat([Buffer.from([4]),Buffer.alloc(64,1)]).toString('base64url');
  await page.evaluate(async key=>{
    window.permissionCalls=0;window.subscriptionCalls=0;
    const request=Notification.requestPermission.bind(Notification);
    Notification.requestPermission=()=>{window.permissionCalls++;return request();};
    PushManager.prototype.subscribe=async function(options){
      if(!options.userVisibleOnly||options.applicationServerKey.length!==65)throw Error('bad subscription options');
      window.subscriptionCalls++;return {toJSON:()=>({endpoint:'https://push.example/synthetic',keys:{auth:'synthetic'}})};
    };
    const {notificationSettings}=await import('./push.mjs');
    notificationSettings(document.querySelector('#notification-settings'),{notificationsEnabled:true,pushVapidPublicKey:key});
  },key);
  assert.equal(await page.evaluate(()=>window.permissionCalls),0);
  await page.locator('#notification-settings summary').click();
  await page.getByRole('button',{name:'Enable notifications',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#notification-settings textarea').value.includes('synthetic'));
  assert.equal(await page.evaluate(()=>window.permissionCalls),1);
  assert.equal(await page.evaluate(()=>window.subscriptionCalls),1);
  assert.deepEqual(blocked,[]);
  console.log('Push browser: default hidden, no prompt before tap, Chromium permission grant, local worker activation and synthetic packet export passed.');
  await context.close();
}finally{await browser?.close();await new Promise(r=>server.close(r));}
