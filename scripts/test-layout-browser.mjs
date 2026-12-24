import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {chromium} from 'playwright';
import {PANELS} from '../web/today/layout/model.mjs';
import {demoLayout,layoutSource} from './demo-layout.mjs';
const root=resolve(import.meta.dirname,'../dist');
const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json'};
const server=createServer(async(req,res)=>{try{let path=new URL(req.url,'http://localhost').pathname;if(path.endsWith('/'))path+='index.html';const file=resolve(root,'.'+path);if(!file.startsWith(root+sep))throw Error('outside');res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch({executablePath:process.env.RIKUY_BROWSER_EXECUTABLE||undefined});
let checks=0;
try{
 for(const screen of ['today','metrics'])for(const mode of ['off','valid','absent','unknown panel id','duplicate position','shape mismatch','truncated','read failed']){
  const context=await browser.newContext({viewport:{width:412,height:915}}),page=await context.newPage(),errors=[],reads=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());if(url.origin!==origin){errors.push('nonlocal request');return route.abort();}
   if(mode!=='off'&&url.pathname==='/today/'+(screen==='today'?'layout':'metrics')+'/config.mjs')return route.fulfill({contentType:'text/javascript',body:'export const enabled=true; export const sources='+JSON.stringify(screen==='today'?{today:layoutSource(screen)}:{layout:layoutSource(screen)})+';'});
   if(url.pathname==='/ask'){
    reads.push(route.request().postDataJSON());if(mode==='read failed')return route.fulfill({status:503,body:'synthetic failure'});
    const b=demoLayout(reads.at(-1).params);
    if(mode==='absent')b.rows=[];
    if(mode==='unknown panel id')b.rows[0].panel='unknown';
    if(mode==='duplicate position')b.rows[0].position=b.rows[1].position;
    if(mode==='shape mismatch')delete b.rows[0].version;
    if(mode==='truncated')b.truncated=true;
    b.count=b.rows.length;return route.fulfill({contentType:'application/json',body:JSON.stringify(b)});
   }
   return route.continue();
  });
  await page.goto(origin+'/today/#'+screen);
  const status=screen==='today'?'#today-layout-status':'#metrics-panels>.source-status:first-child';
  await page.waitForFunction(({status,mode})=>document.querySelector(status)?.textContent===(mode==='valid'?'layout: Quipu record':mode==='off'?'Using the standard layout':`layout: built-in (${mode})`),{status,mode});
  const selector=screen==='today'?'#today-layout-panels [data-layout-panel]':'#metrics-panels>[data-panel]';
  const panels=await page.locator(selector).evaluateAll(ns=>ns.map(n=>n.dataset.layoutPanel||n.dataset.panel));
  assert.deepEqual(panels,mode==='valid'?[...PANELS[screen]].reverse():PANELS[screen]);assert.equal(reads.length,mode==='off'?0:1);assert.deepEqual(errors,[]);
  assert.equal(await page.locator('[data-panel="unknown"], [data-layout-panel="unknown"]').count(),0);
  await context.close();checks++;
 }
 console.log(`Layout browser: ${checks} screen/case checks; valid reorder, all fallbacks, unknown panels excluded, nonlocal requests blocked: PASS`);
}finally{await browser.close();server.close();}
