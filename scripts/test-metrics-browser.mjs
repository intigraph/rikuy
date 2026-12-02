import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {chromium} from 'playwright';
import {sources,results,layoutRows} from '../tests/metrics-fixture.mjs';
import {QUERIES} from '../web/today/metrics/model.mjs';
const root=resolve(import.meta.dirname,'../dist');
const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json'};
const server=createServer(async(req,res)=>{try{let path=new URL(req.url,'http://localhost').pathname;if(path.endsWith('/'))path+='index.html';const file=resolve(root,'.'+path);if(!file.startsWith(root+sep))throw Error('outside');res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({executablePath:process.env.RIKUY_BROWSER_EXECUTABLE||undefined});
try{
  for(const width of [320,412])for(const mode of ['off','synthetic','missing-merge','invalid-layout']){
    const context=await browser.newContext({viewport:{width,height:915},reducedMotion:'reduce'}),page=await context.newPage(),failures=[],reads=[];
    page.on('pageerror',error=>failures.push(error.message));
    page.on('console',msg=>{if(msg.type()==='error')failures.push(msg.text());});
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin){failures.push('nonlocal request');return route.abort();}
      if(mode!=='off'&&url.pathname==='/today/metrics/config.mjs')return route.fulfill({contentType:'text/javascript',body:`export const enabled=true; export const sources=${JSON.stringify(sources)};`});
      if(mode!=='off'&&url.pathname==='/today/reader-config.mjs')return route.fulfill({contentType:'text/javascript',body:`export const enabled=false; export const layoutEnabled=true; export const layoutSource=${JSON.stringify({...sources.layout,definition:{...sources.layout.definition,name:'rikuy_today_layout_v1'}})};`});
      if(url.pathname==='/ask'){
        const {name}=route.request().postDataJSON();reads.push(name);
        if(name==='rikuy_today_layout_v1'){
          const body={...results.layout,query:name,rows:layoutRows('today',['today','metrics','next','pace','board','log','explore']),count:7};
          if(mode==='invalid-layout')body.rows[0].panel='unknown';
          return route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
        }
        const key=Object.keys(QUERIES).find(k=>QUERIES[k]===name);const body=structuredClone(results[key]);
        if(mode==='missing-merge'&&['steps','delivered'].includes(key)){body.rows=[];body.count=0;}
        if(mode==='invalid-layout'&&key==='layout')body.rows[0].panel='unknown';
        return route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
      }
      return route.continue();
    });
    await page.goto(origin+'/today/#metrics');
    await page.waitForFunction(()=>document.querySelector('#tab-metrics').getAttribute('aria-selected')==='true'&&document.querySelectorAll('[data-metric]').length===5);
    if(mode!=='off')await page.waitForFunction(()=>document.querySelector('[data-metric=frequency] .v').textContent==='2');
    assert.equal(await page.locator('#v-metrics').isVisible(),true);
    assert.equal(await page.locator('#metrics-panels [data-kind=tiles]').count(),2);
    assert.equal(await page.locator('#metrics-panels [data-kind=ask]').count(),1);
    if(mode==='off'){
      assert.deepEqual(reads,[]);assert.equal(await page.locator('[data-metric=lead] .v').textContent(),'UNKNOWN');assert.equal(await page.locator('.metrics-chart').count(),0);
    }else{
      assert.equal(reads.length,8);
      assert.deepEqual(await page.locator('.tabs [data-v]').evaluateAll(nodes=>nodes.map(n=>n.dataset.v)),mode==='invalid-layout'?['today','next','metrics','pace','board','log','explore']:['today','metrics','next','pace','board','log','explore']);
      assert.equal(await page.locator('#layout-status').textContent(),mode==='invalid-layout'?'layout: built-in (unknown panel id)':'layout: Quipu record');
      assert.equal(await page.locator('#metrics-panels .source-status').first().textContent(),mode==='invalid-layout'?'layout: built-in (unknown panel id)':'layout: Quipu record');assert.equal(await page.locator('[data-metric=lead] .v').textContent(),mode==='missing-merge'?'UNKNOWN':'2');
      assert.equal(await page.locator('[data-metric=failure] .v').textContent(),'12.50');assert.equal(await page.locator('[data-metric=restore] .v').textContent(),'30');assert.equal(await page.locator('[data-metric=asks] .v').textContent(),'2');
      assert.equal(await page.locator('.metrics-cap').textContent(),'200 cap');assert.match(await page.locator('#metrics-panels table').textContent(),/280210/);
      assert.deepEqual(await page.locator('#metrics-panels [data-panel]').evaluateAll(nodes=>nodes.map(n=>n.dataset.panel)),mode==='invalid-layout'?['delivery','throughput','asks']:['asks','delivery','throughput']);
      const cap=await page.locator('.metrics-cap').evaluate(n=>parseFloat(n.style.bottom));assert.ok(Math.abs(cap-200/280*100)<0.01,'cap uses full data range, not clipped at 200');
    }
    await page.locator('#tab-today').focus();await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator(mode==='off'||mode==='invalid-layout'?'#tab-next':'#tab-metrics').getAttribute('aria-selected'),'true');
    await page.locator('#tab-metrics').click();
    const measured=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,animations:document.getAnimations().length,clipped:[...document.querySelectorAll('#metrics-panels *')].filter(n=>{const r=n.getBoundingClientRect();return r.width&&(r.right>innerWidth+1||r.left<0);}).map(n=>n.tagName)}));
    assert.equal(measured.overflow,false,`${width} ${mode}: page overflow`);assert.deepEqual(measured.clipped,[],`${width} ${mode}: panel overflow`);assert.equal(measured.animations,0);assert.deepEqual(failures,[]);
    await context.close();
  }
  console.log('Metrics browser: 320/412px, six synthetic outputs, missing merges, record/fallback order, 200 cap, reduced motion, no nonlocal requests: PASS');
}finally{await browser.close();server.close();}
