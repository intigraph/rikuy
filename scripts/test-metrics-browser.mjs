import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {chromium} from 'playwright';
import {sources,results} from '../tests/metrics-fixture.mjs';
import {weeklyRequests} from '../web/today/metrics/weekly.mjs';
import {QUERIES} from '../web/today/metrics/model.mjs';
const root=resolve(import.meta.dirname,'../dist');
const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json'};
const server=createServer(async(req,res)=>{try{let path=new URL(req.url,'http://localhost').pathname;if(path.endsWith('/'))path+='index.html';const file=resolve(root,'.'+path);if(!file.startsWith(root+sep))throw Error('outside');res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({headless:process.env.RIKUY_BROWSER_HEADED!=='1',executablePath:process.env.RIKUY_BROWSER_EXECUTABLE||undefined});
try{
  for(const width of [320,390,412])for(const mode of ['off','synthetic','missing-merge','invalid-layout','missing-week-column','weekly-overflow']){
    const context=await browser.newContext({hasTouch:true,viewport:{width,height:width===390?844:915},reducedMotion:'reduce'}),page=await context.newPage(),failures=[],reads=[];
    page.on('pageerror',error=>failures.push(error.message));
    page.on('console',msg=>{if(msg.type()==='error')failures.push(msg.text());});
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin){failures.push('nonlocal request');return route.abort();}
      if(mode!=='off'&&url.pathname==='/today/metrics/config.mjs')return route.fulfill({contentType:'text/javascript',body:`export const enabled=true; export const sources=${JSON.stringify(sources)};`});
      if(url.pathname==='/projections'){
        const {graph,group_by}=route.request().postDataJSON();
        const index=weeklyRequests(sources.board.params).findIndex(p=>p.graph===graph&&p.group_by.column===group_by.column);
        const body=structuredClone(results.board[index]);
        reads.push('board_items');
        if(mode==='synthetic'&&index===0)body.total-=body.groups.pop().n;
        if(mode==='missing-week-column')delete body.groups;
        if(mode==='weekly-overflow')body.groups=Array(65).fill(body.groups[0]);
        return route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
      }
      if(url.pathname==='/ask'){
        const {name}=route.request().postDataJSON();reads.push(name);const key=Object.keys(QUERIES).find(k=>QUERIES[k]===name);const body=structuredClone(results[key]);
        if(mode==='missing-merge'&&['steps','delivered'].includes(key)){body.rows=[];body.count=0;}
        if(mode==='invalid-layout'&&key==='layout')body.rows=[{layout:'{"version":1,"panels":["unknown"]}'}];
        return route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
      }
      return route.continue();
    });
    await page.goto(origin+'/today/#metrics');
    await page.waitForFunction(()=>document.querySelector('#tab-metrics').getAttribute('aria-selected')==='true'&&document.querySelectorAll('[data-metric]').length===5);
    if(mode!=='off')await page.waitForFunction(()=>document.querySelector('[data-metric=frequency] .v').textContent==='2');
    assert.equal(await page.locator('#v-metrics').isVisible(),true);
    assert.equal(await page.locator('#metrics-panels [data-kind=tiles]').count(),2);
    assert.ok(await page.locator('#metrics-panels dl.rk-metric[data-metric] > dt + dd.v').count()>0);
    assert.equal(await page.locator('#metrics-panels [data-kind=ask]').count(),1);
    if(mode==='off'){
      assert.deepEqual(reads,[]);assert.equal(await page.locator('[data-metric=lead] .v').textContent(),'UNKNOWN');assert.equal(await page.locator('.metrics-chart').count(),0);
    }else{
      assert.equal(reads.length,10);assert.equal(await page.locator('[data-metric=lead] .v').textContent(),mode==='missing-merge'?'UNKNOWN':'2');
      assert.equal(await page.locator('[data-metric=failure] .v').textContent(),'12.50');assert.equal(await page.locator('[data-metric=restore] .v').textContent(),'30');assert.equal(await page.locator('[data-metric=asks] .v').textContent(),'2');
      if(['missing-week-column','weekly-overflow'].includes(mode)){assert.equal(await page.locator('.metrics-chart').count(),0);assert.match(await page.locator('[data-panel=throughput]').textContent(),/UNKNOWN/);}else{
      assert.equal(await page.locator('.metrics-bars').count(),9);
      assert.equal(await page.locator('.metrics-cap').textContent(),'200 cap');assert.match(await page.locator('#metrics-panels table').textContent(),/280210/);
      assert.deepEqual(await page.locator('#metrics-panels [data-panel]').evaluateAll(nodes=>nodes.map(n=>n.dataset.panel)),mode==='invalid-layout'?['delivery','throughput','asks']:['asks','delivery','throughput']);
      if(mode==='synthetic'){
        const zero=page.locator('.metrics-bars').last().locator('button').first();
        await zero.tap();
        const proof=page.locator('dialog[open]');
        assert.match(await proof.textContent(),/0 created · week starting .*Partial week.*tx 42.*revisions are unavailable.*No contributing buckets/s);
        assert.ok(await proof.evaluate(n=>n.scrollWidth<=n.clientWidth));
        await page.keyboard.press('Escape');
        await page.waitForFunction(()=>!document.querySelector('dialog'));
        assert.ok(await zero.evaluate(n=>n===document.activeElement));
        const closed=page.locator('#metrics-panels tbody button').nth(1);
        await closed.press('Enter');
        assert.match(await proof.textContent(),/210 closed · week starting .*Full week.*Certified daily buckets.*210 closed/s);
        await proof.locator('button').tap();
        assert.equal(reads.length,10);
      }
      const cap=await page.locator('.metrics-cap').evaluate(n=>parseFloat(n.style.bottom));assert.ok(Math.abs(cap-200/280*100)<0.01,'cap uses full data range, not clipped at 200');
      }
    }
    const measured=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,animations:document.getAnimations().length,clipped:[...document.querySelectorAll('#metrics-panels *')].filter(n=>{const r=n.getBoundingClientRect();return r.width&&(r.right>innerWidth+1||r.left<0);}).map(n=>n.tagName)}));
    assert.equal(measured.overflow,false,`${width} ${mode}: page overflow`);assert.deepEqual(measured.clipped,[],`${width} ${mode}: panel overflow`);assert.equal(measured.animations,0);assert.deepEqual(failures,[]);
    await context.close();
  }
  console.log('Metrics browser: 320/390/412px, six synthetic outputs, missing merges, record/fallback order, 200 cap, reduced motion, no nonlocal requests: PASS');
}finally{await browser.close();server.close();}
