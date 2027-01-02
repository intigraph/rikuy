import {checkRecords} from './check-records.mjs';
import {checkWatches} from './check-watches.mjs';
import {checkEvidence} from './check-evidence.mjs';
// Exercise the published module graph: HTML/watchdog success alone is insufficient.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {chromium} from 'playwright';
const root=resolve('dist');
const server=createServer(async(req,res)=>{
  try {
    let name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(name==='/favicon.ico'){res.writeHead(204);res.end();return;}
    if(name==='/today/demo-held/'||name==='/demo-today-held.mjs'){res.setHeader('Content-Type',name.endsWith('.mjs')?'text/javascript':'text/html');res.end(await readFile(resolve('scripts',name.endsWith('.mjs')?'demo-today-held.mjs':'demo-today-held.html')));return;}
    if(name==='/today/demo-asks/'||name==='/demo-today-asks.mjs'){res.setHeader('Content-Type',name.endsWith('.mjs')?'text/javascript':'text/html');res.end(await readFile(resolve('scripts',name.endsWith('.mjs')?'demo-today-asks.mjs':'demo-today-asks.html')));return;}
    if(name.endsWith('/'))name+='index.html';
    const file=resolve(root,'.'+name);
    if(!file.startsWith(root+sep))throw new Error('outside static root');
    const body=await readFile(file);
    res.setHeader('Content-Type',/\.m?js$/.test(file)?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.json')?'application/json':'text/html');
    res.end(body);
  } catch {res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`;
let browser;
async function slowDeploys(stalled){
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage(),remote=[];
  try{
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin){remote.push(url.href);return route.abort();}
      if(url.pathname==='/today/reader-config.mjs')return route.fulfill({
        contentType:'text/javascript',body:'export const enabled=true,readerOrigin=location.origin;'
      });
      if(route.request().method()==='POST')return route.fulfill({status:503});
      return route.continue();
    });
    await page.clock.install({time:new Date('2026-10-21T03:00:00Z')});
    await page.clock.pauseAt(new Date('2026-10-21T03:01:00Z'));
    await page.addInitScript(()=>{
      const fetchLocal=window.fetch;
      window.fetch=(url,init)=>{
        if(init?.body && JSON.parse(init.body).name==='daily_brief_deploys_v1'){
          window.deploySignal=init.signal;
          window.deployParams=JSON.parse(init.body).params;
          return new Promise((resolve,reject)=>{
            window.finishDeploys=resolve;
            init.signal.addEventListener('abort',()=>reject(init.signal.reason));
          });
        }
        return fetchLocal(url,init);
      };
    });
    await page.goto(origin+'/today/');
    await page.waitForFunction(()=>!!window.deploySignal,null,{polling:50,timeout:5000});
    await page.clock.runFor(6080);
    assert.equal(await page.evaluate(()=>window.deploySignal.aborted),false,'deploys still awaiting headers at 6080 ms');
    const source=page.locator('#pace-src');
    if(stalled){
      await page.clock.runFor(1920);
      assert.equal(await page.evaluate(()=>window.deploySignal.aborted),true);
      assert.match(await source.textContent(),/Unavailable: Brief connection interrupted/);
    }else{
      await page.evaluate(async()=>{
        const {renderStored}=await import('/today/stored-query.mjs');
        const def=await (await fetch('/today/pace/query.json')).json();
        window.finishDeploys(Response.json({query:def.name,sparql:renderStored(def,window.deployParams),rows:[],count:0,truncated:false}));
      });
      await page.clock.runFor(5920);
      assert.match(await source.textContent(),/Deployments · /);
    }
    assert.deepEqual(remote,[]);
  }finally{await context.close();}
}
// Real concurrent startup at 390x844: home, board stats, semweb, held titles,
// deploys, metrics and layout all mount together. Every Quipu read answers
// after a synthetic delay; the page must never hold more than four in flight,
// abort none, and a live feed going up during startup must add no reads.
async function concurrentStartup({feed,load=false,changeAt=0,recovery=false}){
  const {HELD_HOST,answer,projection,layout,sources,panels}=await import('../tests/today-startup-fixture.mjs');
  const {REGISTRATION_SHA}=await import('../web/today/watches/model.mjs');
  const {readCostPacket}=await import('../tests/read-cost-fixture.mjs');
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
  const page=await context.newPage(),remote=[],reads=[],failed=[],errors=[];let inFlight=0,peak=0;
  page.on('pageerror',e=>errors.push(e.message));
  page.on('requestfailed',r=>failed.push(`${new URL(r.url()).pathname} ${r.failure()?.errorText}`));
  let start,last=0,pages=0,statsReads=0;
  const pageCount=changeAt?8:12;
  const extra=changeAt?changeAt-1:0;
  page.on('requestfinished',request=>{
    if(request.method()==='POST')last=Date.now()-start;
  });
  let caughtUp=false,watermarks=0;
  // Metrics waits 1500 ms of page time for home to send the Ask list. The control
  // reply below is held for as long as this host needs, so page time stands still
  // until that list is sent. page-reads.test.mjs checks the window itself.
  try{
    if(!recovery){
      const now=Date.now();
      await page.clock.install({time:now-1000});
      await page.clock.pauseAt(now);
    }
    await page.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==origin){remote.push(url.href);return route.abort();}
      if(url.pathname==='/today/reader-config.mjs')return route.fulfill({contentType:'text/javascript',
        body:`export const enabled=true,readerOrigin=location.origin,liveFeed=${feed},heldTitleBatch=true,heldHost='${HELD_HOST}';`});
      if(url.pathname==='/today/metrics/config.mjs')return route.fulfill({contentType:'text/javascript',body:`export const enabled=true;export const sources=${JSON.stringify(sources)};`});
      if(url.pathname==='/today/layout/config.mjs')return route.fulfill({contentType:'text/javascript',body:`export const enabled=true;export const sources=${JSON.stringify({today:{definition:layout,coverageVerified:true,admission:sources.asks.admission}})};`});
      if(url.pathname==='/today/watches/admission.json')return route.fulfill({contentType:'application/json',body:JSON.stringify({enabled:true,scope:'default ROOT',windowDays:30,capBytes:262144,deadlineMs:6000,registrationSHA:REGISTRATION_SHA,readCostReceipt:readCostPacket('daily_brief_watch_semweb_v1')})});
      if(url.pathname==='/today/recently-deferred/coverage.json')return route.fulfill({json:{contract:'seeds-deferral-coverage/v1',since:'2026-01-01T00:00:00Z',installationReceipt:'synthetic'}});
      if(url.pathname==='/changes'){
        watermarks++;
        return route.fulfill({json:{records:[],watermark_tx:10,source:{log_epoch:'synthetic'}}});
      }
      if(request.method()==='POST'&&/^\/(ask|projections|query)$/.test(url.pathname)){
        const body=request.postDataJSON();reads.push(body);
        inFlight++;peak=Math.max(peak,inFlight);
        try{
          if(feed&&body.name==='daily_brief_priorities_v4'){
            await page.evaluate(()=>window.openFeed());
            await page.waitForFunction(()=>window.subscribed&&document.querySelector('#connection').textContent.includes('live updates on'),null,{timeout:3000});
            caughtUp=true;
          }
          if(!recovery&&body.name==='daily_brief_asks_v6')await page.clock.resume();
          // Release the shared control once asks, deferred and held have all joined
          // and Metrics, which starts all its reads together, is waiting for the list.
          if(body.name==='daily_brief_source_control_v3'){
            await page.evaluate(async()=>{window.startupReads=(await import('/today/page-reads.mjs')).pageReads();});
            await page.waitForFunction(({name,metrics})=>{
              const {issued,coalesced}=window.startupReads.stats();
              return coalesced.filter(event=>event.query===name).length===2&&(!metrics||issued.some(event=>event.query===metrics));
            },{name:body.name,metrics:recovery?null:sources.deployments.definition.name},{timeout:3500});
          }
          const stats=body.name==='board_items'&&!body.graph;
          const changed=stats&&changeAt&&++statsReads>=changeAt;
          await new Promise(r=>setTimeout(r,load&&stats?340:100));
          const json=url.pathname==='/projections'?projection(body):answer(body);
          if(changed)json.tx++;
          if(load&&stats&&body.action==='rows'){
            pages++;
            const row=json.rows[0],offset=Number(body.after?.entity.split('-').at(-1)??0);
            json.rows=Array.from({length:changeAt?1000:1},(_,i)=>{
              const suffix='-'+(offset+i+1);
              return {...row,entity:row.entity+suffix,columns:{...row.columns,identifier:row.columns.identifier+suffix}};
            });
            if(offset+json.rows.length<pageCount*json.rows.length){
              const {graph,entity}=json.rows.at(-1);
              json.truncated=true;json.next_after={graph,entity};
            }
          }
          await route.fulfill({json});
        }finally{inFlight--;}
        return;
      }
      return route.continue();
    });
    await page.addInitScript(()=>{
      window.WebSocket=class{
        constructor(){this.readyState=0;window.openFeed=()=>{this.readyState=1;this.onopen();};}
        send(message){const frame=JSON.parse(message);window.subscribed=frame.op==='subscribe'&&frame.since===10;}
        close(){}
      };
    });
    if(recovery)await page.addInitScript(()=>{
      const real=window.fetch;
      let first=true;
      window.fetch=(url,init)=>{
        if(first&&typeof init?.body==='string'&&JSON.parse(init.body).name==='daily_brief_watch_semweb_v1'){
          first=false;
          return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}));
        }
        return real(url,init);
      };
    });
    start=Date.now();await page.goto(origin+'/today/'+(recovery?'':'#metrics'));
    if(recovery){
      const retry=page.getByRole('button',{name:'Check Semweb again'});
      await retry.waitFor({timeout:12000});
      assert.match(await page.locator('#watches-status').innerText(),/exceeded six seconds/);
      await retry.evaluate(button=>{button.click();button.click();});
      await page.waitForFunction(()=>document.querySelector('#watches-status').innerText.includes('Last successful'));
      assert.equal(reads.filter(b=>b.name==='daily_brief_watch_semweb_v1').length,1);
      const deployments=()=>reads.filter(b=>b.name==='camayoc_dora_deployments').length;
      assert.equal(deployments(),0);
      await page.locator('#tab-metrics').tap();
      await page.waitForFunction(()=>document.querySelector('[data-metric="asks"] .v').textContent==='0');
      await page.locator('#tab-today').tap();
      await page.locator('#tab-metrics').tap();
      await page.waitForTimeout(200);
      assert.equal(deployments(),1);
      assert.deepEqual(remote,[]);assert.deepEqual(errors,[]);
      return;
    }
    await page.waitForFunction(()=>window.startupReads?.stats().issued.some(event=>event.query==='daily_brief_asks_v6'));
    await page.waitForTimeout(12000);
    if(load)assert.equal(pages,pageCount+Math.floor(extra/2));
    if(changeAt){
      assert.match(await page.locator('#board-src').textContent(),/8000 items checked · version 43/);
      assert.equal(await page.locator('.metrics-chart').count(),1);
    }
    assert.equal(await page.locator('[data-metric="asks"] .v').textContent(),'0');
    assert.equal(watermarks,Number(feed));
    assert.equal(caughtUp,feed,'feed subscribed and went live before priorities settled');
    assert.match(await page.locator('#connection').textContent(),/4\/4 live sources available/);
    assert.match(await page.locator('#held-work').textContent(),/Synthetic held title/);
    assert.equal(inFlight,0);
    const stats=await page.evaluate(async()=>(await import('/today/page-reads.mjs')).pageReads().stats());
    const measured=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,panels:[...document.querySelectorAll('[data-layout-panel]')].map(n=>n.dataset.layoutPanel)}));
    assert.deepEqual(measured.panels,panels);
    const expected=['daily_brief_source_control_v3','daily_brief_asks_v6','daily_brief_ask_titles_v2','daily_brief_ask_items_v4',
      'daily_brief_priorities_v4','daily_brief_deploys_v1','daily_brief_watch_semweb_v1','daily_brief_later_v1',
      'daily_brief_recently_deferred_v1','daily_brief_held_head_v1','board','daily_brief_held_titles_v1','rikuy_layout_v1',
      ...Object.entries(sources).filter(([key])=>key!=='board'&&key!=='asks').map(([,source])=>source.definition.name),
      ...Array(load?pageCount+7+extra:8).fill('board_items')];
    assert.deepEqual(reads.map(r=>r.name).sort(),expected.sort(),'all home and metrics reads, including dependent batches');
    for(const weekly of [true,false]){
      const board=reads.filter(r=>r.name==='board_items'&&Boolean(r.graph)===weekly);
      assert.equal(new Set(board.map(r=>JSON.stringify(r))).size,load&&!weekly?pageCount+3:4,'distinct projection requests per board reader');
    }
    assert.ok(peak<=4,`peak in flight ${peak}`);
    assert.equal(stats.peak,4);
    assert.equal(stats.active+stats.queued,0);
    assert.deepEqual(failed,[],'no read is aborted');
    assert.deepEqual(stats.aborts,[]);
    assert.deepEqual(remote,[]);
    assert.deepEqual(errors,[]);
    assert.equal(measured.overflow,false,'no horizontal overflow at 390x844');
    assert.ok(reads.length<38);
    assert.ok(stats.coalesced.some(event=>event.query==='daily_brief_asks_v6'));
    return {reads:reads.length,coalesced:stats.totals.coalesced,peak,last};
  }finally{await context.close();}
}
async function loadToday({breakDependency=false}={}){
  const context=await browser.newContext(),page=await context.newPage();
  const failures=[],live=[];
  page.on('pageerror',e=>failures.push(e.message));
  page.on('console',m=>{if(m.type()==='error')failures.push(m.text());});
  page.on('response',r=>{if(r.status()>=400)failures.push(`HTTP ${r.status()} ${new URL(r.url()).pathname}`);});
  page.on('requestfailed',r=>failures.push(`request failed ${new URL(r.url()).pathname}`));
  await page.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin||/^\/(ask|query|changes|feed|projections)(\/|$)/.test(u.pathname)){
      live.push(u.pathname);return route.abort();
    }
    if(breakDependency&&u.pathname==='/legacy/model.mjs')return route.fulfill({status:404,body:'missing dependency'});
    return route.continue();
  });
  try {
    await page.goto(origin);
    await page.waitForURL('**/today/');
    // Only home.mjs can render this reason. The independent watchdog cannot.
    await page.waitForFunction(()=>document.querySelector('#connection')?.textContent.includes('Live updates are off on this site'),{},{timeout:5000});
    await page.setViewportSize({width:390,height:844});
    const count=await page.evaluate(async()=>{
      const {renderAsks}=await import('./home-view.mjs');
      const {asks}=await import('./asks/model.mjs');
      const def=await fetch('./asks/query.json').then(r=>r.json());
      const gates=['desk','needs-stiwi','decision-needed','blocked:human'];
      const rows=Array.from({length:44},(_,i)=>{
        const id='aegis-q'+i,rank=i===0?'-2':i===1?'-10':i===2?'invalid':String(i);
        return gates.slice(0,i<12?1:i<22?2:i<34?3:4).map(gate=>({
          item:'https://seeds.local/item/'+id,id,title:'Question '+i,rank,gate,
          priority:1,status:'open',revision:1,modified:'2026-01-01T00:00:00Z'
        }));
      }).flat();
      const body={query:def.name,sparql:def.template,count:rows.length,rows,truncated:false};
      const view=asks({asks:body,items:[],unlabelled:[]},{asks:def});
      renderAsks(view,null,Date.now());
      return view.facts;
    });
    assert.equal(count,108);
    assert.equal(await page.locator('#asks .ask').count(),44);
    assert.deepEqual(await page.locator('#asks [data-field=rank]:visible').allTextContents(),
      ['Rank -10','Rank -2','Rank unknown']);
    await page.getByRole('tab',{name:'Next',exact:true}).click();
    assert.equal(await page.locator('#v-next').isVisible(),true,'module-installed tab handler must change the panel');
    assert.equal(await page.locator('#v-today').isVisible(),false);
    assert.deepEqual(failures,[],'all built module imports must load without browser errors');
    assert.deepEqual(live,[],'default readers must remain off');
  } finally {await context.close();}
}
async function signingHandoff(){
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true}),page=await context.newPage(),blocked=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{if(new URL(route.request().url()).origin!==origin){blocked.push(route.request().url());return route.abort();}return route.continue();});
  try{
    await page.goto(origin+'/today/');
    await page.waitForFunction(()=>document.querySelector('#connection')?.textContent.includes('Live updates are off on this site'));
    const url=await page.evaluate(async()=>{
      const {setAskDecisionAdapter,renderAsks}=await import('/today/home-view.mjs');
      const {makeAskDecisionAdapter}=await import('/today/ask-decision-adapter.mjs');
      const {requestPublication,revisionIri}=await import('/deck/model.mjs');
      const boundary={requestGraph:'https://example.test/requests',answerGraph:'https://example.test/answers',itemGraph:'https://seeds.local/project/aegis',itemPrefix:'https://seeds.local/item/',revisionPredicate:'urn:revision',statusPredicate:'urn:status',openStatus:'urn:open'};
      const ask={id:'https://example.test/request/1',revision:3,seed:boundary.itemPrefix+'aegis-fixture',itemRevision:7,title:'Synthetic choice',options:['Yes','No'],actions:['choose'],expiresAt:2000000000,settlement:{target:boundary.itemPrefix+'aegis-linked',targetRevision:4}};
      const requestRow={graph:boundary.requestGraph,requestId:ask.id,currentRevision:ask.revision,revisionIri:revisionIri(ask),manifest:requestPublication(ask,boundary).datums[1].o.value,complete:true};
      const identity={signer:'dGVzdA',audience:'synthetic-store',origin:'https://sign.example.test',rpId:'sign.example.test',actor:'fixture'};
      let reads=0;const adapter=makeAskDecisionAdapter({availabilityNote:'Signing window <img src=x onerror=alert(1)>',identity,boundary,environment:{secure:true,origin:'https://today.example.test'},readRequest:async()=>{reads++;return {requestRow};}});
      const row={id:'aegis-fixture',kind:'ask',item:ask.seed,revision:7,title:ask.title,options:'Yes | No',priority:1,status:'open',created:'2026-11-01T00:00:00Z',gates:['ask-type'],unblocks:ask.settlement.target,expires:new Date(ask.expiresAt*1000).toISOString()};
      row.expires='2000-01-01T00:00:00Z';
      window.handoffFixture={boundary,identity,requestRow,ask};
      setAskDecisionAdapter(adapter);renderAsks({rows:[row],incomplete:false},null,Date.now());
      await new Promise(resolve=>setTimeout(resolve,0));
      for(let i=0;i<12;i++)renderAsks({rows:[row],incomplete:false},null,Date.now());
      await new Promise(resolve=>setTimeout(resolve,0));
      if(reads!==1)throw Error('Expected one handoff read, got '+reads);
      return document.querySelector('.ask-signing a')?.href;
    });
    const link=page.getByRole('link',{name:'Sign on the Deck'});
    await link.waitFor();assert.equal(await link.getAttribute('href'),url);
    assert.equal(page.url(),origin+'/today/','render must not navigate');
    const box=await link.boundingBox();
    assert.ok(box.x>=0 && box.x+box.width<=390,'Deck link fits the phone screen');
    await link.evaluate(anchor=>anchor.addEventListener('click',event=>{
      event.preventDefault();
      window.tappedDeckUrl=anchor.href;
    },{once:true}));
    await link.tap();
    const tapped=await page.evaluate(()=>window.tappedDeckUrl);
    assert.equal(tapped,url);
    const destination=new URL(tapped);
    assert.equal(destination.origin+destination.pathname,'https://sign.example.test/deck/');
    const expected=await page.evaluate(()=>window.handoffFixture.ask);
    assert.deepEqual(Object.fromEntries(destination.searchParams),{
      request:'https://example.test/request/1',revision:'3',seed:expected.seed,
      itemRevision:'7',target:expected.settlement.target,targetRevision:'4',expiresAt:'2000000000'
    });
    assert.match(await link.locator('..').textContent(),/Signing window <img src=x onerror=alert\(1\)>/);
    assert.equal(await link.locator('..').locator('img').count(),0);
    await page.evaluate(async()=>{
      const view=await import('/today/home-view.mjs');
      const {DeckRefusal}=await import('/deck/reason.mjs');
      const row={id:'synthetic-refusal',kind:'ask',item:'https://example.test/item/refusal',revision:1,title:'Synthetic refusal?',priority:1,status:'open',unblocks:'https://example.test/item/target'};
      for(const error of [new DeckRefusal('expired'),new DeckRefusal('changed',{reason:'request is for item revision 7, item is at 99'}),new TypeError('unknown')]){
        view.setAskDecisionAdapter(async()=>{throw error;});
        view.renderAsks({rows:[row],incomplete:false},null,Date.now());
        await new Promise(resolve=>setTimeout(resolve,0));
        const text=document.querySelector('.decision-status').textContent;
        if(error instanceof DeckRefusal){
          if(text.includes('evidence is missing')||!text.includes(error.reason||'expired'))throw Error('Lost typed refusal: '+text);
        }else if(!text.includes('TypeError'))throw Error('Missing unknown error class');
      }
    });
    await page.evaluate(async url=>{
      const {mountDeck}=await import('/deck/selected.mjs');
      const f=window.handoffFixture,root=document.createElement('main');document.body.append(root);root.id='selected-test';
      window.selectionSeen=null;
      const config={enabled:true,boundary:f.boundary,identity:f.identity,writer:{identity:f.identity,store:{get:async()=>null}},read:async selection=>{window.selectionSeen=selection;return {complete:true,requestRow:f.requestRow,rows:[],freshItem:{graph:f.boundary.itemGraph,seed:f.ask.seed,revision:7,status:f.boundary.openStatus}};}};
      let idleReads=0;
      await mountDeck(root,{...config,read:async()=>{idleReads++;throw Error('must not read');}},location.origin+'/deck/');
      if(idleReads!==0 || !root.textContent.startsWith('No decision selected') || root.textContent.includes('UNKNOWN') || root.querySelector('button')) throw Error('invalid empty selection state');
      await mountDeck(root,{enabled:false},location.origin+'/deck/');
      if(!root.textContent.includes('Preview')) throw Error('preview changed');
      await mountDeck(root,config,url);
      window.validSelectionText=root.textContent;
      const expiresAt=window.selectionSeen.expiresAt;
      await mountDeck(root,{...config,now:()=>expiresAt},url);
      if(!root.querySelector('[data-reason="expired"]')||root.querySelector('button'))throw Error('Expired selection must refuse signing');
      await mountDeck(root,{...config,read:async()=>({complete:false,requestRow:f.requestRow})},url);
      if(!root.textContent.includes('UNKNOWN')) throw Error('selected evidence failure must remain UNKNOWN');
      const tampered=new URL(url);tampered.searchParams.set('itemRevision','99');
      await mountDeck(root,config,tampered.href);
    },tapped);
    assert.match(await page.evaluate(()=>window.validSelectionText),/Synthetic choice/);
    assert.match(await page.locator('#selected-test').textContent(),/work behind this decision changed/);
    assert.equal(await page.locator('#selected-test [role=status]').getAttribute('data-reason'),'changed');
    assert.equal(await page.locator('#selected-test button').count(),0);
    assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
    console.log('PASS phone tap on exact-request handoff card, no navigation on render, exact selection, expiry and wrong revision refusal');
  }finally{await context.close();}
}
// Verified answers on Brief cards. No card here can sign, send or open a real record.
async function signedAnswerCards(){
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true}),page=await context.newPage(),blocked=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const fixtures=Object.fromEntries(await Promise.all(['deck-fixture','signed-answers-fixture','signed-answers-query'].map(async name=>['/tests/'+name+'.mjs',(await readFile(new URL('../tests/'+name+'.mjs',import.meta.url),'utf8')).replaceAll('../web/','/')])));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin){blocked.push(url.href);return route.abort();}
    if(fixtures[url.pathname])return route.fulfill({contentType:'text/javascript',body:fixtures[url.pathname]});
    return route.continue();
  });
  try{
    await page.goto(origin+'/today/');
    await page.waitForFunction(()=>document.querySelector('#connection')?.textContent.includes('Live updates are off on this site'));
    await page.evaluate(async()=>{
      const f=await import('/tests/deck-fixture.mjs'),{answerService,decide,requestRow}=await import('/tests/signed-answers-fixture.mjs');
      const {setAskDecisionAdapter,renderAsks}=await import('/today/home-view.mjs');
      const {makeAskDecisionAdapter}=await import('/today/ask-decision-adapter.mjs');
      const asks={},requests={},rows=[];
      for(const [name,change] of Object.entries({answered:{},later:{action:'later'},history:{revision:8},renewed:{revision:8,renew:true},open:{none:true},fresh:{none:true},conflict:{second:true},unsigned:{unsigned:true},unproven:{action:'later',unproven:true},missing:{missing:true}})){
        const ask={...f.ask,id:'https://example.test/request/'+name,seed:f.boundary.itemPrefix+name,title:'Synthetic '+name+' question?'},revision=change.revision??7;
        const decisions=change.none?[]:[await decide(ask,{operation:String(rows.length),...(change.action?{action:change.action}:{})})];
        if(change.second)decisions.push(await decide(ask,{operation:'c',optionLabel:'No'}));
        if(change.unsigned)delete decisions[0].row.attestation;
        if(change.unproven)decisions[0].response.verified=false;
        if(!change.missing)asks[ask.seed]={revision,decisions};
        requests[ask.seed]=change.renew?{...ask,revision:4,itemRevision:8}:ask;
        // No linked work: the answer names the Ask itself.
        rows.push({id:name,kind:'ask',item:ask.seed,revision,title:ask.title,options:'Yes | No',priority:1,status:'open',created:'2026-11-01T00:00:00Z',gates:['ask-type'],expires:'2033-01-01T00:00:00Z'});
      }
      const service=answerService(asks);
      window.answerReads=()=>service.calls.filter(call=>call.path==='/ask').map(call=>Object.keys(call.body.params).length-3);
      setAskDecisionAdapter(makeAskDecisionAdapter({identity:f.who,boundary:f.boundary,environment:{secure:true,origin:'https://today.example.test'},
        readRequest:async row=>row.id==='fresh'&&!window.published?{complete:true,requestRow:null,rows:[]}:{requestRow:requestRow(requests[row.item])},
        readAnswers:service.read}));
      window.drawAsks=at=>renderAsks({rows,incomplete:false},null,at);
      drawAsks(1);
    });
    const card=name=>page.locator(`.ask[data-item="${name}"]`);
    for(const [name,state,text] of [['answered','ANSWERED',/Answered: Yes[^]*does not show that the task is closed/],['later','LATER',/Saved for later[^]*stays open/],['history','HISTORY',/Earlier answer: Yes[^]*for version 7\.[^]*now at version 8, so this answer is history/]]){
      await page.locator(`.ask[data-item="${name}"][data-signed-answer="${state}"]`).waitFor();
      const area=card(name).locator('.ask-signing'),box=await area.boundingBox();
      assert.match(await area.innerText(),text);
      assert.match(await card(name).locator('.ask-details').textContent(),/No linked work\. The question is the task\./);
      assert.equal(await card(name).locator('.waiting-work').count(),0);
      assert.equal(await area.locator('a,button').count(),0,name+' offers no second signature');
      assert.ok(box.x>=0&&box.x+box.width<=390,name+' fits the phone screen');
      assert.equal(await card(name).getAttribute('data-decided'),state==='ANSWERED'?'true':null);
    }
    await card('open').getByRole('link',{name:'Sign on the Deck'}).waitFor();
    const renewed=card('renewed').locator('.ask-signing');
    await renewed.getByText('Earlier answer: Yes').waitFor();
    assert.equal(await renewed.getByRole('link',{name:'Sign on the Deck'}).count(),1,'a new request sits beside the earlier answer');
    for(const name of ['conflict','unsigned','unproven','missing']){
      await card(name).getByText(/^Answer UNKNOWN/).waitFor();
      assert.equal(await card(name).locator('.ask-signing').count(),0,name+' offers no link');
      assert.equal(await card(name).locator('.decision-choice:enabled').count(),0);
    }
    assert.deepEqual(await page.evaluate(()=>window.answerReads()),[11],'the cards share one read, with the control');
    // Missing request: a pending state beside the other cards, then its link by itself.
    const fresh=card('fresh'),pending='Being prepared · version 7 of this question has no signing request yet';
    await fresh.getByText(pending).waitFor();
    assert.equal(await fresh.getAttribute('data-signing'),'preparing');
    assert.equal(await fresh.getAttribute('data-signed-answer'),null);
    assert.equal(await fresh.locator('.decision-choice:enabled').count(),0);
    assert.match(await card('history').locator('.ask-signing').innerText(),/Being prepared · version 8/);
    await page.evaluate(()=>{window.published=true;drawAsks(1);});
    assert.equal(await fresh.getByText(pending).count(),1,'the same source read keeps the card');
    await page.evaluate(()=>drawAsks(2));
    await fresh.getByRole('link',{name:'Sign on the Deck'}).waitFor();
    assert.equal(await fresh.getAttribute('data-signing'),null);
    if(process.env.RIKUY_ANSWER_SHOT)await card('history').screenshot({path:process.env.RIKUY_ANSWER_SHOT.replace('.png','-history.png')});
    const again=card('missing').getByRole('button',{name:'Check again'});
    const before=await page.evaluate(()=>window.answerReads().length);
    await again.tap();
    await page.waitForFunction(count=>window.answerReads().length===count+1,before);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no horizontal scroll at phone width');
    if(process.env.RIKUY_ANSWER_SHOT)await card('answered').screenshot({path:process.env.RIKUY_ANSWER_SHOT});
    assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
    console.log('PASS Brief cards at 390x844: answered, later, earlier version, unanswered, being prepared and UNKNOWN from synthetic receipts');
  }finally{await context.close();}
}
async function demoDecisionCards(){
  const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),failures=[],live=[];
  page.on('pageerror',e=>failures.push(e.message));
  await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==origin){live.push(u.href);return route.abort();}return route.continue();});
  try{
    await page.goto(origin+'/today/demo-asks/');
    await page.waitForFunction(()=>window.demoAsksRendered&&document.querySelectorAll('.ask-decide .recommended').length===3);
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(()=>window.demoChoiceReads),3,'one point read per card; a re-render reuses the seed@revision cache');
    const cards=await page.locator('.ask').evaluateAll(nodes=>nodes.map(card=>({
      id:card.dataset.item,choose:card.querySelectorAll('.ask-decide [data-action=choose]').length,
      controls:card.querySelectorAll('.ask-decide button').length,enabled:card.querySelectorAll('.ask-decide button:not(:disabled)').length,
      rec:[...card.querySelectorAll('.ask-decide .recommended')].map(b=>b.dataset.choice),reason:card.querySelector('.ask-decide .decision-status')?.textContent,
      fields:Object.fromEntries([...card.querySelectorAll(':scope > .ask-meta [data-field]')].map(n=>[n.dataset.field,n.checkVisibility()?n.textContent:''])),
      record:card.querySelector(':scope > .ask-meta .record-link')?.checkVisibility(),hiddenMeta:card.querySelectorAll('details .meta').length,
      decideBeforeDetails:!!card.querySelector(':scope > .ask-decide ~ details')})));
    assert.equal(cards.length,3);
    for(const card of cards){
      assert.ok(card.choose>=2,card.id+' has at least two choices');assert.equal(card.rec.length,1,card.id+' marks exactly one REC');
      assert.equal(card.enabled,0,card.id+' choices are disabled under the public config');
      assert.match(card.reason,/^Signing is off here/);
      assert.match(card.fields.priority,/^P[0-4]$/,card.id+' shows priority on the card');assert.match(card.fields.age,/^age \d+ (days?|h)$/,card.id+' shows age');
      assert.ok(card.fields.owner,card.id+' shows owner');assert.equal(card.record,true,card.id+' Open record sits on the metadata line');
      assert.equal(card.hiddenMeta,0,card.id+' metadata is not behind the disclosure');assert.ok(card.decideBeforeDetails,card.id+' choices render inline before the disclosure');
    }
    assert.equal(cards[0].fields.owner,'demo-owner');assert.equal(cards[0].fields.priority,'P0');
    assert.match(await page.locator('#ask-order').textContent(),/^Order: priority first \(P0 highest\), then oldest first\./,'ordering rule stated in the panel header');
    assert.deepEqual(cards.map(c=>c.rec[0]),['choose-1-verify-the-source','choose-2-after-review','choose-1-yes']);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no horizontal scroll at phone width');
    // Runner and phone fonts are wider than ours; widen every glyph without depending on which fonts are installed.
    const wide=await page.addStyleTag({content:'html{font-size:125%!important}*{letter-spacing:.08em!important}'});await page.waitForTimeout(60);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no horizontal scroll at phone width with wider text');
    await wide.evaluate(n=>n.remove());
    const overview=await page.evaluate(()=>{const [work,deploys]=document.querySelectorAll('#overview-panels>.brief-panel');return {count:work.querySelector('.brief-count').textContent,rows:[...work.querySelectorAll('.brief-priorities li')].map(li=>({meta:li.querySelector('.meta').textContent,open:li.querySelectorAll('.record-link').length})),rest:work.querySelector('.brief-rest')?.textContent,applied:Number(deploys.querySelector('.applied').textContent.split(' ')[0]),lines:[...deploys.querySelectorAll('li')].map(li=>li.textContent)};});
    assert.equal(overview.count,`Showing ${overview.rows.length} of 7 active P0 items`,'the count states what the panel shows');
    assert.equal(overview.rest,'All 7 in Next →');
    for(const row of overview.rows){assert.match(row.meta,/^\S+ · \S+ · /,'each P0 row names its id and owner');assert.equal(row.open,1,'each P0 row opens its record');}
    assert.equal(overview.lines.reduce((n,l)=>n+Number(/(\d+) applied/.exec(l)?.[1]||0),0),overview.applied,'the deploy breakdown sums to the headline');
    assert.match(overview.lines.at(-1),/^\d+ other services? — /);
    // A busy day: 101 well-formed rows (the query's LIMIT) decode through the shipped
    // decoder into a LIVE lower bound, not Unavailable; the counts say they are partial.
    const busy=await page.evaluate(async()=>{
      const [{deploys},{renderStored},view]=await Promise.all([import('/today/pace/model.mjs'),import('/today/stored-query.mjs'),import('/today/home-view.mjs')]);
      const definition=await (await fetch('/today/pace/query.json')).json(),now=Date.parse('2026-11-28T20:00:00Z');
      const params={monthNow:definition.graphPrefix+'2026-11',monthPrev:definition.graphPrefix+'2026-10',since:'2026-11-27T20:00:00Z'};
      const rows=Array.from({length:101},(_,i)=>({e:'http://aegis.gastown.local/ontology/deployment-event-busy'+i,t:new Date(now-60000*(i+1)).toISOString().replace(/\.\d{3}Z$/,'Z'),outcome:'succeeded',service:'http://aegis.gastown.local/ontology/svc'+(i%4)}));
      const decoded=deploys({query:definition.name,sparql:renderStored(definition,params),rows,count:101,truncated:false},definition,now,params);
      view.renderOverview({priorities:[],deploys:decoded},{},{});
      const panel=document.querySelectorAll('#overview-panels>.brief-panel')[1];
      return {text:panel.textContent,applied:panel.querySelector('.applied').textContent};
    });
    assert(!busy.text.includes('Unavailable'),'an overflowing deploy window is not Unavailable');
    assert.match(busy.text,/100\+ deploy events in 24 h · counts of the latest 100/);
    assert.equal(busy.applied,'100 applied');
    assert.deepEqual(failures,[]);assert.deepEqual(live,[]);
    console.log(`PASS demo decision cards: ${cards.length} cards, ${cards.reduce((n,c)=>n+c.controls,0)} decision controls (${cards.map(c=>c.choose).join('/')} choices + Later + Comment), REC marked once each, all disabled with the stated reason`);
  }finally{await context.close();}
}
async function demoHeldTitles(){
  const context=await browser.newContext({viewport:{width:412,height:915}}),page=await context.newPage(),failures=[],live=[];
  page.on('pageerror',e=>failures.push(e.message));
  await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==origin){live.push(u.href);return route.abort();}return route.continue();});
  // Settled once no row is still unstarted ("title not loaded") or in flight.
  const settled=()=>page.waitForFunction(()=>![...document.querySelectorAll('.held-title')].some(n=>n.textContent==='title loading…'||n.textContent==='title not loaded'));
  const titles=()=>page.locator('.held-title').allTextContents();
  try{
    await page.goto(origin+'/today/demo-held/');
    await page.waitForFunction(()=>window.demoHeldRendered);
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(()=>document.querySelector('#held-work details.held-owners').open),false);
    assert.equal(await page.evaluate(()=>window.demoTitleReads),0,'a collapsed holder group makes no title reads');
    await page.locator('#held-work details.held-owners > summary').click();
    await settled();
    let shown=await titles();
    assert.equal(shown.length,13);assert.equal(await page.evaluate(()=>window.demoTitleReads),13,'opening the group reads each visible row once');
    assert.equal(shown.filter(t=>t.startsWith('title unavailable')).length,1,shown.join(' / '));assert.equal(shown.at(-1),'title unavailable: the source record has no title');
    assert.ok(shown.slice(0,-1).every(t=>/^[A-Z][a-z]+ the /.test(t)),'every other row shows its real title');
    await page.evaluate(()=>window.demoHeldRender());await settled();
    assert.equal(await page.evaluate(()=>document.querySelector('#held-work details.held-owners').open),true,'a refresh keeps the group open');
    assert.deepEqual(await titles(),shown);assert.equal(await page.evaluate(()=>window.demoTitleReads),13,'a refresh reuses the item@modified cache');
    assert.equal((await page.content()).includes('Open source record for title'),false,'no placeholder title');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no horizontal scroll at phone width');
    await page.goto(origin+'/today/demo-held/?cap=8');
    await page.waitForFunction(()=>window.demoHeldRendered);
    await page.locator('#held-work details.held-owners > summary').click();await settled();
    shown=await titles();
    assert.equal(await page.evaluate(()=>window.demoTitleReads),8,'the per-page cap bounds title reads');
    assert.equal(shown.filter(t=>t==='title not loaded (open to load)').length,5,'rows past the cap say the title is not loaded');
    assert.deepEqual(failures,[]);assert.deepEqual(live,[]);
    console.log('PASS demo held titles: collapsed group 0 reads; opened 13 reads, 12 real titles, 1 unavailable with its reason; refresh 0 new reads; cap 8 leaves 5 not loaded; no placeholder');
  }finally{await context.close();}
}
async function asksPerCardMetadata(){
  const context=await browser.newContext({viewport:{width:412,height:915}}),page=await context.newPage(),failures=[];
  page.on('pageerror',e=>failures.push(e.message));
  try{
    await page.goto(origin+'/today/');
    await page.waitForFunction(()=>document.querySelector('#connection')?.textContent.includes('Live updates are off on this site'));
    const shown=await page.evaluate(async()=>{
      const view=await import('./home-view.mjs');
      const base={priority:1,status:'open',created:'2026-11-01T00:00:00Z',options:'',rec:'',revision:1};
      const rows=[
        {...base,id:'aegis-valid',title:'Choose a color',kind:'ask',gates:['ask-type'],unblocks:'https://seeds.local/item/aegis-linked',default:'Keep it',expires:'2026-12-01T12:00:00Z'},
        {...base,id:'aegis-plain',title:'Renew the library card',gates:['ask-type'],owner:'https://seeds.local/principal/someone'},
        {...base,id:'aegis-broken',title:'Pick a date',gates:['ask-type'],askMetadata:'incomplete'},
      ];
      view.renderAsks({rows,incomplete:false},null,Date.now());
      const card=id=>document.querySelector(`.ask[data-item="${id}"]`);
      return {cards:document.querySelectorAll('#ask-top .ask, #asks .ask').length,
        unavailable:document.querySelectorAll('#ask-top > .unavailable, #asks > .unavailable').length,
        incomplete:[...document.querySelectorAll('.ask-metadata-incomplete')].map(n=>n.closest('.ask').dataset.item),
        plainMetadata:card('aegis-plain').querySelectorAll('.ask-metadata').length,
        plainTitle:card('aegis-plain').querySelector('.q').textContent,
        validMetadata:card('aegis-valid').querySelectorAll('.ask-metadata').length};
    });
    assert.equal(shown.cards,3,'every card renders');
    assert.equal(shown.unavailable,0,'the panel stays live');
    assert.deepEqual(shown.incomplete,['aegis-broken'],'only the malformed linked Ask reads metadata incomplete');
    assert.equal(shown.plainMetadata,0,'a kind-ask row without a linked resource gets no default/expiry treatment');
    assert.match(shown.plainTitle,/Renew the library card/);
    assert.equal(shown.validMetadata,1,'the valid overseer Ask keeps its metadata');
    assert.deepEqual(failures,[]);
    console.log('PASS asks per-card metadata: 3 cards, 0 Unavailable, 1 metadata incomplete, plain card has no overseer metadata');
  }finally{await context.close();}
}
async function explicitAskRecord(){
  const context=await browser.newContext({timezoneId:'America/New_York'}),page=await context.newPage(),remote=[];
  await page.clock.setFixedTime(new Date('2026-11-03T12:00:00Z'));
  await page.route('**/*',route=>{if(new URL(route.request().url()).origin!==origin){remote.push(route.request().url());return route.abort();}return route.continue();});
  try{
    await page.goto(origin+'/today/');
    await page.waitForFunction(()=>document.querySelector('#connection')?.textContent.includes('Live updates are off on this site'));
    await page.evaluate(async()=>{
      const view=await import('./home-view.mjs');
      const ask={id:'aegis-synthetic',title:'Choose a color',kind:'ask',priority:1,status:'open',created:'2026-11-01T00:00:00Z',gates:['ask-type'],options:'Blue | Green',rec:'Blue',unblocks:'https://seeds.local/item/aegis-linked',default:'Keep <script>current</script>',expires:'2026-12-01T12:00:00Z'};
      const {makeRecordReader}=await import('./record-reader.mjs');
      view.setRecordReader(makeRecordReader({query:async query=>{
        const rows=query.includes('?comment')?[{text:'Synthetic source evidence',author:'demo'}]:
          query.includes('<'+ask.unblocks+'>')?[
            {predicate:'rdfs:label',value:'Work awaiting the decision'},
            {predicate:'https://schema.org/description',value:'Prepare the palette.'},
            {predicate:'seeds:status',value:'waiting'}
          ]:[
            {predicate:'schema:name',value:'Color decision'},
            {predicate:'schema:description',value:'A readable synthetic record.'},
            {predicate:'schema:agent',value:'https://example.org/team/design',resource:true},
            {predicate:'schema:dateCreated',value:ask.created},
            {predicate:'schema:dateModified',value:'2026-11-02T12:00:00Z'},
            {predicate:'seeds:status',value:ask.status},
            {predicate:'seeds:issueType',value:ask.kind},
            {predicate:'seeds:askDefault',value:ask.default},
            {predicate:'seeds:expiresAt',value:ask.expires},
            {predicate:'seeds:unblocks',value:ask.unblocks,resource:'true',label:'Linked work'}
          ];
        return {rows,count:rows.length,truncated:false};
      }}));
      view.renderAsks({rows:[ask],incomplete:false},null,Date.now());
    });
    assert.equal(await page.locator('#ask-top .ask').count(),1,'explicit Ask is featured without a legacy title');
    assert.match(await page.locator('#ask-top .ask-metadata').textContent(),/Keep <script>current<\/script>/);
    assert.equal(await page.locator('#ask-top script').count(),0);
    assert.equal(await page.locator('#ask-top .ask-details .record-link').count(),0);
    await page.getByRole('button',{name:/^Linked work: aegis-linked$/}).press('Enter');
    await page.waitForFunction(()=>document.querySelector('#readable-record h2')?.textContent==='Work awaiting the decision');
    assert.equal(await page.locator('.record-description').textContent(),'Prepare the palette.');
    await page.evaluate(async()=>{(await import('./home-view.mjs')).show('today');});
    await page.getByRole('button',{name:'Open record: Choose a color',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('#readable-record h2')?.textContent==='Color decision');
    assert.match(await page.locator('.record-description').textContent(),/readable synthetic/);
    assert.deepEqual(await page.locator('.record-meta dd').allTextContents(),[
      'open','design','Oct 31, 20:00 EDT','Nov 2, 07:00 EST','Keep <script>current</script>','Dec 1, 07:00 EST'
    ]);
    assert.equal(await page.locator('#readable-record script').count(),0);
    assert.equal(await page.locator('#readable-record details').getAttribute('open'),null,'technical JSON is collapsed');
    await page.getByRole('button',{name:'Open Linked work',exact:true}).press('Enter');
    await page.waitForFunction(()=>document.querySelector('#readable-record h2')?.textContent==='Work awaiting the decision');
    assert.equal(await page.locator('.record-description').textContent(),'Prepare the palette.');
    assert.equal(await page.locator('.record-meta dd').first().textContent(),'waiting');
    assert.equal(await page.locator('#readable-record details').getAttribute('open'),null);
    assert.deepEqual(remote,[]);
  }finally{await context.close();}
}
async function demoHeldWork(){
  for(const viewport of [{width:1440,height:900},{width:412,height:915}]){
    const context=await browser.newContext({viewport}),page=await context.newPage(),failures=[],live=[];
    page.on('pageerror',e=>failures.push(e.message));
    await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==origin){live.push(u.href);return route.abort();}return route.continue();});
    try{
      await page.goto(origin+'/today/demo-held/');
      await page.waitForFunction(()=>window.demoHeldRendered);
      const held=await page.evaluate(()=>({cards:document.querySelectorAll('#held-work article').length,outside:document.querySelectorAll('#held-work > article').length,open:document.querySelector('#held-work details.held-owners')?.open,quiet:[...document.querySelectorAll('#held-work .held-quiet')].map(n=>n.textContent),empty:document.body.textContent.includes('No owned work within this bounded selection'),height:document.documentElement.scrollHeight}));
      assert.equal(held.cards,9,'only the nine owners holding work get a card');
      assert.equal(held.outside,0,'more than five holders render inside a collapsed group');
      assert.equal(held.open,false,'the holder group is collapsed by default');
      assert.deepEqual(held.quiet,['89 other owners show no owned work in the verified board read (86 ephemeral job identities).']);
      assert.equal(held.empty,false,'no per-owner empty cards');
      assert.ok(held.height<=viewport.height+200,`collapsed panel stays short (${held.height}px)`);
      await page.goto(origin+'/today/');
      await page.waitForFunction(()=>document.querySelector('#connection')?.textContent.includes('Live updates are off on this site'));
      const top=await page.evaluate(()=>document.getElementById('h-held').closest('section').getBoundingClientRect().top);
      assert.ok(top>viewport.height,`held work sits below the fold (${top}px)`);
      assert.deepEqual(failures,[]);assert.deepEqual(live,[]);
    }finally{await context.close();}
  }
}
async function batchedCards(){
  const context=await browser.newContext(),page=await context.newPage(),calls=[],blocked=[];
  const itemDef=JSON.parse(await readFile('web/today/asks/items.json','utf8'));
  const requestDef=JSON.parse(await readFile('web/today/asks/requests.json','utf8'));
  const fixture=itemDef.graph.replace('/project/','/item/')+'-fixture';
  const boundary={requestGraph:requestDef.graph,answerGraph:'https://example.test/answers',itemGraph:itemDef.graph,itemPrefix:itemDef.graph.replace('/project/','/item/').replace(/[^/]+$/,''),revisionPredicate:'urn:revision',statusPredicate:'urn:status',openStatus:'urn:open'};
  const {requestPublication,revisionIri}=await import('../web/deck/model.mjs');
  const rows=Array.from({length:63},(_,i)=>({item:fixture+i,id:fixture.split('/').at(-1)+i,revision:2,title:'Synthetic choice '+i,priority:1,status:'open',created:'2026-11-01T00:00:00Z',modified:'2026-11-01T00:00:00Z',gates:['ask-type'],unblocks:fixture+'linked',default:'Keep current',kind:i<20?'ask':undefined,expires:new Date(2000000000*1000).toISOString(),options:'',rec:''}));
  const requests=rows.slice(0,20).map((row,i)=>{
    const ask={id:'urn:aegis:deck:ask:'+row.id,revision:1,seed:row.item,itemRevision:2,title:row.title,options:['Yes','No'],actions:['choose'],expiresAt:2000000000};
    return {requestId:ask.id,revision:1,revisionIri:revisionIri(ask),manifest:requestPublication(ask,boundary).datums[1].o.value};
  });
  requests.push({requestId:'urn:aegis:deck:probe:synthetic',revision:1,revisionIri:'urn:aegis:deck:probe:synthetic#revision-1',manifest:'not JSON'});
  await page.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin){blocked.push(u.href);return route.abort();}
    if(u.pathname==='/ask'){
      const {name}=route.request().postDataJSON();calls.push(name);
      const def=name===itemDef.name?itemDef:requestDef;
      const values=name===itemDef.name?rows.map(r=>({...r,options:'Yes | No',rec:'Yes'})):requests;
      return route.fulfill({contentType:'application/json',body:JSON.stringify({query:def.name,sparql:def.template,rows:values,count:values.length,truncated:false})});
    }
    return route.continue();
  });
  try{
    await page.goto(origin+'/today/demo-asks/');
    await page.waitForFunction(()=>window.demoAsksRendered===true);
    await page.waitForTimeout(100);
    await page.evaluate(async({rows,itemDef,requestDef,boundary})=>{
      const {batchChoicesReader,batchRequestReader}=await import('/today/asks/model.mjs');
      const {setAskChoicesReader,setAskDecisionAdapter,renderAsks}=await import('/today/home-view.mjs');
      const {makeAskDecisionAdapter}=await import('/today/ask-decision-adapter.mjs');
      const request=async(url,options)=>{const response=await fetch(url,{method:'POST',body:JSON.stringify(options.body),signal:options.signal});return response.json();};
      const choices=batchChoicesReader({request,endpoint:location.origin,definition:itemDef});
      const requests=batchRequestReader({request,endpoint:location.origin,definition:requestDef});
      const adapter=makeAskDecisionAdapter({identity:{signer:'dGVzdA',audience:'synthetic-store',origin:'https://sign.example.test',rpId:'sign.example.test',actor:'fixture'},boundary,environment:{secure:true,origin:'https://today.example.test'},readRequest:async()=>{throw Error('legacy fan-out called');}});
      window.batchChoices=choices;setAskChoicesReader(choices);setAskDecisionAdapter(row=>adapter(row,{requests}));
      renderAsks({rows,incomplete:false},null,Date.now());
    },{rows,itemDef,requestDef,boundary});
    await page.locator('a').filter({hasText:'Sign on the Deck'}).nth(19).waitFor({state:'attached'});
    await page.waitForFunction(()=>[...document.querySelectorAll('.ask-decide:not([hidden])')].every(node=>!node.textContent.includes('Reading recorded options')));
    await page.waitForTimeout(12000);
    assert.equal(await page.locator('.ask-decide').count(),63);
    assert.deepEqual(calls.sort(),[itemDef.name,requestDef.name].sort());
    assert.deepEqual(blocked,[]);
    await page.evaluate(async row=>{
      const {setAskChoicesReader,setAskDecisionAdapter,renderAsks}=await import('/today/home-view.mjs');
      setAskChoicesReader(window.batchChoices);setAskDecisionAdapter(undefined);
      renderAsks({rows:[{...row,item:row.item+'missing',id:row.id+'missing',kind:undefined}],incomplete:false},null,Date.now());
    },rows[0]);
    await page.getByText(/Recorded options could not be read/).waitFor();
    assert.equal(await page.locator('.ask-decide').count(),1,'missing batch item keeps its card');
    assert.equal(calls.length,2,'missing card never starts a point read');
    console.log('PASS synthetic Today cards + 12 s: 63 choice reads and 20 handoffs use 2 batch POSTs; zero nonlocal requests');
  }finally{await context.close();}
}
try {
  browser=await chromium.launch({headless:process.env.RIKUY_BROWSER_HEADED!=='1',...(process.env.RIKUY_BROWSER_EXECUTABLE?{executablePath:process.env.RIKUY_BROWSER_EXECUTABLE}:{})});
  const race=process.argv.includes('--board-race');
  if(race||process.argv.includes('--board-load')){
    const times=[];
    for(let i=0;i<10;i++){
      const run=await concurrentStartup({feed:true,load:true,changeAt:race?3+i%3:0});
      console.log('PASS phone open',i+1,run);
      times.push(run.last);
    }
    times.sort((a,b)=>a-b);
    const median=(times[4]+times[5])/2;
    console.log('Last read median (ms)',median);
    assert.ok(median<5100);
  }else if(process.argv.includes('--handoff')){
    await signingHandoff();
    await signedAnswerCards();
  }else if(process.argv.includes('--watches')){
    await checkWatches(browser,origin);
  }else if(process.argv.includes('--evidence')){
    await checkEvidence(browser,origin);
    await checkRecords(browser,origin);
  }else{
    await checkEvidence(browser,origin);
    await checkRecords(browser,origin);
    await checkWatches(browser,origin);
    await slowDeploys(false);
    await slowDeploys(true);
    await concurrentStartup({feed:false,recovery:true});
    const quiet=await concurrentStartup({feed:false}),live=await concurrentStartup({feed:true});
    assert.equal(live.reads,quiet.reads,'a live feed going up during startup adds no reads in the first 12 s');
    console.log(`PASS concurrent startup at 390x844: ${quiet.reads} startup POSTs, 1 feed watermark GET, ${live.reads-quiet.reads} refresh POSTs in 12 s, ${live.coalesced} coalesced, peak ${Math.max(quiet.peak,live.peak)} in flight, 0 aborts`);
    await loadToday();
    await batchedCards();
    await signingHandoff();
    await signedAnswerCards();
    await explicitAskRecord();
  await asksPerCardMetadata();
    await demoDecisionCards();
    await demoHeldWork();
    console.log('PASS synthetic held work: only holders render, collapsed past five, below the fold at 1440 and 412');
    await demoHeldTitles();
    console.log('PASS explicit Ask metadata, readable record and keyboard graph navigation; zero nonlocal requests');
    console.log('PASS built Today module graph, disabled-reader startup and tab transition');
    await assert.rejects(loadToday({breakDependency:true}),/Timeout|built module imports/);
    console.log('PASS missing model dependency is detected despite fallback HTML');
  }
} finally {
  if(browser)await browser.close();
  await new Promise(r=>server.close(r));
}
