import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {chromium} from 'playwright';
import {spendDemo} from './demo-spend.mjs';
import {source,params,fixture} from '../tests/spend-fixture.mjs';
const root=resolve(import.meta.dirname,'../dist');
const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json'};
const server=createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/today/demo-spend/')return res.setHeader('Content-Type','text/html').end(await readFile(new URL('./demo-spend.html',import.meta.url)));
 if(path==='/demo-spend.json')return res.setHeader('Content-Type','application/json').end(JSON.stringify(spendDemo()));
 if(path==='/demo-spend.mjs')return res.setHeader('Content-Type','text/javascript').end(await readFile(new URL('../web/today/spend/demo.mjs',import.meta.url)));
 const file=resolve(root,'.'+path+(path.endsWith('/')?'index.html':''));if(!file.startsWith(root+sep))throw Error('outside');
 res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));
 }catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch({executablePath:process.env.RIKUY_BROWSER_EXECUTABLE||undefined});
try{
 const context=await browser.newContext({viewport:{width:412,height:915},timezoneId:"America/New_York"}),page=await context.newPage(),errors=[];let reads=0;
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{if(new URL(route.request().url()).origin!==origin){errors.push('nonlocal request');return route.abort();}return route.continue();});
 await page.goto(origin+'/today/demo-spend/');
 await page.waitForFunction(()=>document.querySelectorAll('main section').length===3);
 const sections=page.locator('main section');assert.match(await sections.nth(0).innerText(),/measured · 2,000 tokens/);assert.match(await sections.nth(1).innerText(),/partial · 2,000 tokens/);assert.match(await sections.nth(1).innerText(),/5 item-attributed \/ 2 unattributed/);assert.match(await sections.nth(2).innerText(),/Unavailable · No usage evidence/);assert.doesNotMatch(await sections.nth(2).innerText(),/0 tokens/);
 await page.goto(origin+'/today/');assert.equal(await page.locator('#spend-panel').isVisible(),false);
 await page.route('**/today/spend/config.mjs',route=>route.fulfill({contentType:'text/javascript',body:'export const enabled=true;export const source='+JSON.stringify(source)+';'}));
 await page.route('**/ask',route=>{reads++;const p=route.request().postDataJSON().params,b=fixture('partial',p);assert.deepEqual(p,params);b.rows[0].model='<img src=x onerror=alert(1)>';return route.fulfill({contentType:'application/json',body:JSON.stringify(b)});});
 await page.reload();await page.locator('#spend-panel').waitFor({state:'visible'});
 for(const [name,value]of Object.entries({...params,start:'2025-12-31T19:00',end:'2026-01-01T19:00'}))await page.locator(`#spend-panel [name="${name}"]`).fill(value);
 await page.locator('#spend-panel button').click();await page.waitForFunction(()=>document.querySelector('[data-spend-result]').textContent.includes('partial · 2,000'));
 assert.equal(reads,1);assert.equal(await page.locator('[data-spend-result] img').count(),0);assert.match(await page.locator('[data-spend-result]').innerText(),/19:00 EST up to but not including .*19:00 EST/);assert.deepEqual(errors,[]);
 await context.close();console.log('Spend browser: three demo states, default off, one bounded read, escaped labels; nonlocal requests blocked: PASS');
}finally{await browser.close();server.close();}
