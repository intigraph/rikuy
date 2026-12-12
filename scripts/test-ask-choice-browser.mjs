import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {chromium,devices} from 'playwright';
const root=resolve('dist'),baseline=await readFile('tests/fixtures/today-asks-off.html','utf8');
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');let path=url.pathname;
    if(path==='/today/demo-choice/'){res.setHeader('Content-Type','text/html');return res.end((await readFile('scripts/demo-today-asks.html','utf8')).replace('/demo-today-asks.mjs','/demo-today-choice.mjs'));}
    if(path==='/demo-today-choice.mjs'){res.setHeader('Content-Type','text/javascript');return res.end(await readFile('scripts/demo-today-choice.mjs'));}
    if(path.endsWith('/'))path+='index.html';
    const file=resolve(root,'.'+path);if(!file.startsWith(root+sep))throw Error('path');
    res.setHeader('Content-Type',/\.m?js$/.test(path)?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.json')?'application/json':'text/html');res.end(await readFile(file));
  }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({headless:process.env.RIKUY_HEADED!=='1',executablePath:process.env.RIKUY_BROWSER_EXECUTABLE||undefined});
const context=await browser.newContext({...devices['Pixel 7']}),page=await context.newPage(),remote=[],errors=[];
let mode='recorded',posts=0,release;
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==origin){remote.push(url.href);return route.abort();}
  if(url.pathname==='/demo-choice'){
    posts++;const packet=route.request().postDataJSON();
    assert.equal(route.request().method(),'POST');assert.equal(packet.itemRevision,3);assert.ok(Number.isFinite(Date.parse(packet.clientTime)));
    if(mode==='timeout')return;
    if(mode==='delay')await new Promise(r=>release=r);
    const response=mode==='recorded'||mode==='delay'?{recorded:{...packet,at:'2026-12-10T20:00:00Z',by:'https://example.test/actor/demo',record:'sample-receipt'}}:{refused:mode,reason:'Source says <b>'+mode+'</b> — try again.'};
    return route.fulfill({status:response.recorded?200:409,contentType:'application/json',body:JSON.stringify(response)});
  }
  return route.continue();
});
const card=()=>page.locator('#ask-top .ask, #asks .ask');
const open=async()=>{await page.goto(origin+'/today/demo-choice/');await page.getByRole('button',{name:'Verify',exact:true}).waitFor();await page.waitForFunction(()=>!document.querySelector('.decision-choice').disabled);};
try{
  await open();
  const off=await page.evaluate(async()=>{
    const current=await import('/today/home-view.mjs');
    const row={id:'sample-off',item:'https://example.test/item/sample-off',revision:3,title:'Choose (Blue / Green)',gates:['ask-type'],priority:1,status:'open',created:'2026-12-01T00:00:00Z',options:'Blue | Green',rec:'Blue'};
    current.setAskChoiceAdapter(undefined);current.setAskChoicesReader(undefined);
    const capture=view=>{view.renderAsks({rows:[row],incomplete:false},null,1000);return ['ask-top','asks'].map(id=>document.getElementById(id).outerHTML).join('');};
    const originalNow=Date.now;Date.now=()=>Date.parse('2026-12-10T20:00:00Z');
    try{return capture(current);}finally{Date.now=originalNow;}
  });
  assert.equal(off,baseline,'OFF card HTML bytes unchanged');
  await open();
  const shots=process.env.RIKUY_CHOICE_SCREENSHOTS;if(shots)await mkdir(shots,{recursive:true});
  if(shots)await page.screenshot({path:shots+'/tap-phone.png',fullPage:true});
  await page.getByRole('button',{name:'Verify',exact:true}).click();
  assert.equal(posts,0,'tap alone never posts');assert.equal(await page.locator('dialog').textContent(),'VerifyRecord this choiceCancel');
  if(shots)await page.screenshot({path:shots+'/confirm-phone.png',fullPage:true});
  await page.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(posts,0);
  await page.getByRole('button',{name:'Later',exact:true}).click();await page.keyboard.press('Escape');assert.equal(posts,0);
  await page.getByRole('button',{name:'Verify',exact:true}).click();mode='delay';
  await page.getByRole('button',{name:'Record this choice',exact:true}).evaluate(button=>{button.click();button.click();});
  await page.waitForFunction(()=>document.querySelector('.decision-status').textContent==='recording...');
  await page.evaluate(async()=>{
    const {renderAsks}=await import('/today/home-view.mjs');
    renderAsks({rows:[{id:'sample-choice',item:'https://example.test/item/sample-choice',revision:3,title:'Choose the next step (Verify / Wait / Stop)',status:'open',priority:1,created:'2026-12-01T00:00:00Z',gates:['ask-type'],options:'',rec:''}],incomplete:false},null,Date.now());
  });
  await page.getByText('recording...',{exact:true}).waitFor();
  assert.equal(posts,1);assert.equal(await page.getByRole('button',{name:'Wait',exact:true}).isDisabled(),true);
  release();await page.getByText('Recorded: Verify · 2026-12-10T20:00:00Z',{exact:true}).waitFor();
  assert.equal(await card().getAttribute('data-decided'),'true');
  const refresh=(revision,inline=false)=>page.evaluate(async ({revision,inline})=>{
    const view=await import('/today/home-view.mjs');
    const {choiceEvidence}=await import('/today/asks/model.mjs');
    const titles=await (await fetch('/today/asks/titles.json')).json();
    const actor=titles.template.match(/ASK (\w+)/)[1];
    const decision=revision===5?'DECISION malformed':`DECISION (${actor}, via example.test Today, 2026-12-10T20:00:00Z): option 0: Verify`;
    const evidence=choiceEvidence({decided:1,decision,options:'Verify | Wait'});
    view.setAskChoicesReader(async()=>evidence);
    view.renderAsks({rows:[{id:'sample-choice',item:'https://example.test/item/sample-choice',revision,...(inline?evidence:{}),title:'Choose the next step',status:'open',priority:1,gates:['ask-type']}],incomplete:false},null,Date.now());
  },{revision,inline});
  const locked=async status=>{
    await page.getByText(status,{exact:true}).waitFor();
    assert.equal(await card().locator('.decision-choice:enabled').count(),0);
    assert.equal(await page.getByRole('button',{name:'Comment',exact:true}).isDisabled(),true);
    assert.equal(posts,1);
  };
  await refresh(4,true);
  await locked('Recorded: Verify · 2026-12-10T20:00:00Z');
  if(shots)await page.screenshot({path:shots+'/recorded-phone.png',fullPage:true});
  await open();
  await refresh(4);
  await locked('Decided: Verify · 2026-12-10T20:00:00Z');
  await refresh(5);
  await locked('Decided · details unavailable');
  for(const refusal of ['closed','unavailable','stale']){
    mode=refusal;await open();await page.getByRole('button',{name:'Verify',exact:true}).click();await page.getByRole('button',{name:'Record this choice',exact:true}).click();
    await page.getByText('Source says <b>'+refusal+'</b> — try again.',{exact:true}).waitFor();
    assert.equal(await card().locator('b').count(),0,'refusal rendered as text');await page.getByRole('button',{name:'Retry',exact:true}).waitFor();
    if(refusal!=='stale'){
      mode='recorded';await page.getByRole('button',{name:'Retry',exact:true}).click();await page.getByRole('button',{name:'Record this choice',exact:true}).click();await page.getByText(/Recorded: Verify/).waitFor();
    }else assert.equal(await page.getByRole('button',{name:'Verify',exact:true}).isDisabled(),true,'stale revision cannot resubmit');
  }
  mode='timeout';await open();await page.getByRole('button',{name:'Verify',exact:true}).click();await page.getByRole('button',{name:'Record this choice',exact:true}).click();
  await page.getByText('Choice recording timed out',{exact:true}).waitFor({timeout:12000});await page.getByRole('button',{name:'Retry',exact:true}).waitFor();
  // With a curated request present, the plain adapter must never be invoked.
  for(const [status,askMetadata,expected] of [
    ['blocked',undefined,'Choose an option to record'],
    ['deferred',undefined,'Choose an option to record'],
    ['closed',undefined,'Decision unavailable · item is not open for choices'],
    ['open','incomplete','Decision unavailable · Ask metadata incomplete'],
  ]){
    await open();
    await page.evaluate(async({status,askMetadata})=>{
      const view=await import('/today/home-view.mjs');
      view.setAskChoicesReader(undefined);
      view.renderAsks({rows:[{id:'sample-status',item:'https://example.test/item/sample-status',revision:3,title:'Choose (Verify / Wait)',status,askMetadata,priority:1,gates:['ask-type'],options:'Verify | Wait'}],incomplete:false},null,Date.now());
    },{status,askMetadata});
    await page.getByText(expected,{exact:true}).waitFor();
    assert.equal(await card().locator('.decision-choice:enabled').count(),expected==='Choose an option to record'?3:0);
  }
  for(const failure of ['check-hang','mount-hang','mount-reject']){
    await open();
    await page.evaluate(async failure=>{
      const view=await import('/today/home-view.mjs');
      const {makeAskChoiceAdapter}=await import('/today/ask-choice-adapter.mjs');
      window.admissionCalls={check:0,mount:0};
      window.releaseAdmission=undefined;
      view.setAskChoicesReader(undefined);
      view.setAskChoiceAdapter(makeAskChoiceAdapter({endpoint:location.origin+'/demo-choice'},{readerOrigin:location.origin}),()=>{
        window.admissionCalls.check++;
        return failure==='check-hang'?new Promise(resolve=>{window.releaseAdmission=()=>resolve(false);}):Promise.resolve(true);
      });
      view.setAskDecisionAdapter(()=>{
        window.admissionCalls.mount++;
        if(failure==='mount-reject')return Promise.reject(Error('Synthetic request read failure'));
        return new Promise(resolve=>{window.releaseAdmission=()=>resolve({enabled:false,reason:'Late signing result'});});
      });
      view.renderAsks({rows:[{id:'sample-admission',item:'https://example.test/item/sample-admission',revision:3,title:'Choose (Verify / Wait)',kind:'ask',gates:['ask-type'],priority:1,status:'open',options:'Verify | Wait',unblocks:'https://example.test/item/work',default:'Wait',expires:'2099-01-01T00:00:00Z'}],incomplete:false},null,Date.now());
    },failure);
    await page.getByText('Decision unavailable · signing admission could not be verified. Retry. (Error)',{exact:true}).waitFor({timeout:12000});
    assert.equal(await card().locator('.decision-choice:enabled').count(),0,failure+' fails closed');
    assert.equal(await card().locator('.retry-admission:enabled').count(),1,failure+' permits retry');
    assert.deepEqual(await page.evaluate(()=>window.admissionCalls),{check:1,mount:failure==='check-hang'?0:1});
    await page.evaluate(()=>window.releaseAdmission?.());
    await page.waitForTimeout(50);
    assert.equal(await card().locator('.ask-signing').count(),0,'late signing result stays detached');
    assert.equal(await card().locator('.retry-admission:enabled').count(),1,'late result cannot replace failure');
    await page.evaluate(async()=>{
      const view=await import('/today/home-view.mjs');
      view.setAskChoiceAdapter((await import('/today/ask-choice-adapter.mjs')).makeAskChoiceAdapter({endpoint:location.origin+'/demo-choice'},{readerOrigin:location.origin}),async()=>false);
    });
    await card().locator('.retry-admission').click();
    await page.getByText('Choose an option to record',{exact:true}).waitFor();
    assert.equal(await card().locator('.decision-choice:enabled').count(),3,'retry rechecks admission');
    console.log('PASS admission '+failure+': bounded failure, explicit Retry, late result ignored, retry enables admitted plain choices');
  }
  const curated=await page.evaluate(async()=>{
    const view=await import('/today/home-view.mjs');let signed=0;
    view.setAskChoiceAdapter({subscribe(){throw Error('plain path used');}},async()=>true);
    view.setAskDecisionAdapter(async()=>{signed++;return {enabled:false,reason:'Synthetic signing handoff unchanged'};});
    view.renderAsks({rows:[{id:'sample-curated',item:'https://example.test/item/sample-curated',revision:3,title:'Curated choice',kind:'ask',gates:['ask-type'],priority:1,status:'open',created:'2026-12-01T00:00:00Z',unblocks:'https://example.test/item/work',default:'Wait',expires:'2099-01-01T00:00:00Z'}],incomplete:false},null,Date.now());
    await new Promise(r=>setTimeout(r,0));return {signed,text:document.querySelector('.decision-status').textContent};
  });
  assert.deepEqual(curated,{signed:1,text:'Synthetic signing handoff unchanged'});
  assert.deepEqual(remote,[]);assert.deepEqual(errors,[]);
  console.log('PASS plain choice phone flow: OFF bytes, confirm/cancel, receipt, refusals/retry, stale, 10 s timeout, one POST on double tap, curated signing preserved; zero nonlocal requests');
}finally{await context.close();await browser.close();await new Promise(r=>server.close(r));}
