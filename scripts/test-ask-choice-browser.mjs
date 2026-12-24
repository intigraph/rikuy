import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {chromium,devices} from 'playwright';
import {askExcerpts,headingAsk,headingLabels} from '../tests/ask-excerpts.mjs';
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
const context=await browser.newContext({...devices['Pixel 7'],viewport:{width:390,height:844},locale:'en-US',timezoneId:'UTC'}),page=await context.newPage(),remote=[],errors=[];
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
// The open sheet names the card, the option and the result, sits at the bottom
// within thumb reach, and starts on its one main button.
const confirmLook=async()=>{
  await page.waitForFunction(()=>document.getAnimations().every(a=>a.playState==='finished'));
  const look=await page.evaluate(()=>{
    const sheet=document.querySelector('dialog'),box=n=>n.getBoundingClientRect(),css=n=>getComputedStyle(n);
    const [main,cancel]=sheet.querySelectorAll('button'),probe=document.createElement('i');
    probe.style.color='var(--c-ask)';document.body.append(probe);
    const ask=css(probe).color;probe.remove();
    return {name:document.getElementById(sheet.getAttribute('aria-labelledby')).textContent,
      about:sheet.getAttribute('aria-describedby').split(' ').map(id=>document.getElementById(id).textContent),
      bottom:Math.round(box(sheet).bottom)===innerHeight,width:box(sheet).width===innerWidth,fits:sheet.scrollWidth<=sheet.clientWidth,
      mainOnly:css(main).backgroundColor===ask&&css(cancel).backgroundColor!==ask,focus:document.activeElement===main,
      heights:[main,cancel,...document.querySelectorAll('.decision-choice')].map(n=>Math.round(box(n).height)),
      font:css(main).fontFamily===css(document.querySelector('.decision-choice')).fontFamily};
  });
  const {heights,...rest}=look;
  assert.deepEqual(rest,{name:'Confirm your choice',about:['Choose the next step (Verify / Wait / Stop)','Verify','Next: your answer is saved and this card locks.'],
    bottom:true,width:true,fits:true,mainOnly:true,focus:true,font:true});
  assert.ok(heights.every(h=>h>=48),'48 px targets: '+heights);
};
try{
  await open();
  const definition=JSON.parse(await readFile('web/today/asks/items.json','utf8'));
  const renderOptions=async(options,rec='')=>{
    await open();
    await page.evaluate(async({definition,options,rec})=>{
      const view=await import('/today/home-view.mjs');
      const {batchChoicesReader}=await import('/today/asks/model.mjs');
      const item=definition.graph.replace('/project/','/item/')+'-fixture';
      const row={id:item.split('/').at(-1),item,revision:3,title:'Approve?',status:'open',priority:1,gates:['ask-type']};
      const request=async(_, {body})=>({query:body.name,sparql:definition.template,count:1,truncated:false,rows:[{...row,options,rec}]});
      view.setAskChoicesReader(batchChoicesReader({request,definition,endpoint:location.origin}));
      view.renderAsks({rows:[row],incomplete:false},null,Date.now());
    },{definition,options,rec});
  };
  const labels=['Yes','No','Request changes','Later'];
  for(const [index,text] of labels.entries()){
    await renderOptions(' Yes/No/Request changes\nREC: No');
    const enabled=card().locator('.decision-choice:enabled');
    await enabled.first().waitFor();
    assert.deepEqual(await enabled.allTextContents(),labels);
    assert.deepEqual(await enabled.evaluateAll(nodes=>nodes.map(n=>n.dataset.choice)),['choose-1-yes','choose-2-no','choose-3-request-changes','later']);
    await enabled.nth(index).tap();
    assert.equal(await page.locator('dialog .choice-option').textContent(),text);
    const sent=page.waitForRequest(origin+'/demo-choice');
    await page.getByRole('button',{name:'Record this choice',exact:true}).tap();
    assert.deepEqual((await sent).postDataJSON().option,{index,text});
    await page.getByText('Recorded: '+text,{exact:false}).waitFor();
  }
  // From stored text through the shipped query, reader and card to the payload.
  const renderText=desc=>{const {options,rec}=askExcerpts(definition.template,{desc});return renderOptions(options,rec);};
  for(const [index,text] of [...headingLabels,'Later'].entries()){
    await renderText(headingAsk);
    const enabled=card().locator('.decision-choice:enabled');
    await enabled.first().waitFor();
    assert.deepEqual(await enabled.evaluateAll(nodes=>nodes.map(n=>n.dataset.choice)),['choose-1-merge-the-sample-change-after-it','choose-2-don-t-merge-the-sample-tests-the','choose-3-ask-for-changes','later']);
    for(const [i,label] of [...headingLabels,'Later'].entries())assert.ok((await enabled.nth(i).textContent()).includes(label));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'full labels fit the phone');
    await enabled.nth(index).tap();
    const sent=page.waitForRequest(origin+'/demo-choice');
    await page.getByRole('button',{name:'Record this choice',exact:true}).tap();
    assert.deepEqual((await sent).postDataJSON().option,{index,text});
    await page.getByText('Recorded: '+text,{exact:false}).waitFor();
  }
  if(process.env.RIKUY_CHOICE_SCREENSHOTS){
    await mkdir(process.env.RIKUY_CHOICE_SCREENSHOTS,{recursive:true});await renderText(headingAsk);
    await card().locator('.decision-choice:enabled').first().waitFor();
    await page.screenshot({path:process.env.RIKUY_CHOICE_SCREENSHOTS+'/heading-phone.png',fullPage:true});
  }
  await renderText('Approve the sample?');
  await card().locator('.decision-choice:enabled').first().waitFor();
  assert.deepEqual(await card().locator('.decision-choice:enabled').allTextContents(),['Yes','No','Later']);
  await renderText('Options (pick one)\nA. x\nB. y');
  await card().getByText(/options could not be read in full/).waitFor();
  assert.equal(await card().locator('.decision-choice:enabled').count(),0);
  assert.equal(await card().getByRole('button',{name:'Refresh'}).count(),1);
  const dashed='OPTIONS: A — Ship B — Hold C — Decline\nREC: A for one-click play if public access is acceptable. No publication before approval.';
  await renderText(dashed);
  await card().locator('.decision-choice:enabled').first().waitFor();
  assert.deepEqual(await card().locator('.decision-choice:enabled').allTextContents(),['Ship · Recommended','Hold','Decline','Later']);
  for(const text of [dashed.slice(dashed.indexOf('REC:')),dashed.replace('Hold','Hold '+'x'.repeat(280))]){
    await renderText(text);
    await card().getByText(/options could not be read in full/).waitFor();
    assert.equal(await card().locator('.decision-choice').count(),0);
    assert.equal(await card().locator('.rec-badge').count(),0);
  }
  await renderOptions('Yes | No');
  await card().locator('.decision-choice:enabled').first().waitFor();
  assert.deepEqual(await card().locator('.decision-choice:enabled').allTextContents(),['Yes','No','Later']);
  await renderOptions('Yes | | No');
  await card().getByText(/options could not be read in full/).waitFor();
  assert.equal(await card().locator('.decision-choice:enabled').count(),0);
  assert.equal(await card().getByRole('button',{name:'Refresh'}).count(),1);
  assert.equal(posts,8);
  posts=0;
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
  assert.equal(posts,0,'tap alone never posts');await confirmLook();
  if(shots)await page.screenshot({path:shots+'/confirm-phone.png',fullPage:true});
  await page.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(posts,0);
  await page.getByRole('button',{name:'Later',exact:true}).click();
  assert.match(await page.locator('dialog .choice-next').textContent(),/The question stays open/);
  await page.keyboard.press('Escape');assert.equal(posts,0);
  assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Later','focus returns to the option');
  await page.getByRole('button',{name:'Verify',exact:true}).click();
  await page.mouse.click(195,20);assert.equal(await page.locator('dialog').count(),0,'a tap outside closes the sheet');assert.equal(posts,0);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.getByRole('button',{name:'Verify',exact:true}).click();
  assert.equal(await page.evaluate(()=>document.getAnimations().length),0,'reduced motion: the sheet and its backdrop do not move');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.emulateMedia({reducedMotion:null});
  await page.getByRole('button',{name:'Verify',exact:true}).click();mode='delay';
  await page.getByRole('button',{name:'Record this choice',exact:true}).evaluate(button=>{button.click();button.click();});
  await page.waitForFunction(()=>document.querySelector('.decision-status').textContent==='Recording: Verify Saving your choice…');
  await page.evaluate(async()=>{
    const {renderAsks}=await import('/today/home-view.mjs');
    renderAsks({rows:[{id:'sample-choice',item:'https://example.test/item/sample-choice',revision:3,title:'Choose the next step (Verify / Wait / Stop)',status:'open',priority:1,created:'2026-12-01T00:00:00Z',gates:['ask-type'],options:'',rec:''}],incomplete:false},null,Date.now());
  });
  await page.getByText('Recording: Verify',{exact:true}).waitFor();
  assert.equal(posts,1);assert.equal(await page.getByRole('button',{name:'Wait',exact:true}).isDisabled(),true);
  release();await page.getByText('Recorded: Verify',{exact:true}).waitFor();
  assert.match(await card().locator('.choice-detail').textContent(),/^Dec 10, 2026, 8:00\sPM\. Nothing more to do here\.$/);
  assert.equal(await card().locator('[data-chosen=true]').textContent(),'Verify');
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
  await locked('Recorded: Verify');
  if(shots)await page.screenshot({path:shots+'/recorded-phone.png',fullPage:true});
  await open();
  await refresh(4);
  await locked('Decided: Verify');
  await refresh(5);
  await locked('Decided · details unavailable');
  for(const refusal of ['closed','unavailable','stale']){
    mode=refusal;await open();await page.getByRole('button',{name:'Verify',exact:true}).click();await page.getByRole('button',{name:'Record this choice',exact:true}).click();
    await page.getByText('Source says <b>'+refusal+'</b> — try again.',{exact:true}).waitFor();
    assert.equal(await card().locator('b').count(),0,'refusal rendered as text');
    assert.equal(await card().getAttribute('data-choice-state'),refusal==='stale'?'changed':'refused');
    assert.equal(await card().locator('.choice-headline').textContent(),refusal==='stale'?'This card changed':'Not recorded');
    await page.getByRole('button',{name:refusal==='stale'?'Reload':'Retry',exact:true}).waitFor();
    if(refusal!=='stale'){
      mode='recorded';await page.getByRole('button',{name:'Retry',exact:true}).click();await page.getByRole('button',{name:'Record this choice',exact:true}).click();await page.getByText(/Recorded: Verify/).waitFor();
    }else assert.equal(await page.getByRole('button',{name:'Verify',exact:true}).isDisabled(),true,'stale revision cannot resubmit');
  }
  await page.setViewportSize({width:390,height:844});
  const beforeLoss=posts;
  mode='timeout';await open();await page.getByRole('button',{name:'Verify',exact:true}).click();
  await page.getByRole('button',{name:'Record this choice',exact:true}).evaluate(button=>{button.click();button.click();});
  await page.getByText(/No answer came back in time\. Choosing is locked/).waitFor({timeout:12000});
  await page.getByRole('button',{name:'Check again'}).click();
  assert.equal(await card().locator('.decision-choice:enabled').count(),0);
  assert.equal(await page.locator('dialog').count(),0);
  await page.evaluate(async()=>{
    const view=await import('/today/home-view.mjs');
    view.renderAsks({rows:[{id:'sample-choice',item:'https://example.test/item/sample-choice',revision:4,title:'Choose',status:'open',priority:1,gates:['ask-type'],options:'Verify | Wait'}],incomplete:false},null,Date.now());
  });
  assert.equal(await card().locator('.decision-choice:enabled').count(),0);
  assert.equal(await card().locator('.retry-choice:enabled').count(),1);
  await refresh(5);
  await page.getByText('Decided · details unavailable',{exact:true}).waitFor();
  await refresh(6);
  await page.getByText('Decided: Verify',{exact:true}).waitFor();
  assert.equal(await card().locator('.decision-choice:enabled').count(),0);
  assert.equal(posts,beforeLoss+1);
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
    if(askMetadata==='incomplete'){
      assert.match(await card().locator('.ask-metadata-incomplete').innerText(),/Open record.*Refresh after correction/);
      assert.equal(await card().getByRole('button',{name:/^Open record/}).isEnabled(),true);
    }
    assert.equal(await card().locator('.decision-choice:enabled').count(),expected==='Choose an option to record'?3:0);
  }
  await open();
  await page.clock.install({time:new Date('2026-01-01T00:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
  await page.setViewportSize({width:390,height:844});
  const beforeChecks=posts;
  const checkFailureFits=async()=>{
    const status=card().locator('.decision-status');
    assert.equal(await status.isVisible(),true);
    assert.equal(await status.evaluate(n=>n.scrollWidth<=n.clientWidth+1&&n.scrollHeight<=n.clientHeight+1),true,'show the full failure on phone without expanding the card');
  };
  for(const stall of [true,false]){
    await page.evaluate(async stall=>{
      const view=await import('/today/home-view.mjs');
      const id=stall?'slow-options':'refused-options';
      window.optionsCalls={reads:0,coverage:0,refresh:0};
      const read=async()=>{
        if(++window.optionsCalls.reads===1){
          if(stall)return new Promise(resolve=>window.oldOptions=()=>resolve({options:'Old | Stale'}));
          throw Error('Synthetic refusal');
        }
        return {options:'Verify | Wait'};
      };
      read.refresh=()=>window.optionsCalls.refresh++;
      view.setAskChoicesReader(read);
      const {makeAskChoiceAdapter}=await import('/today/ask-choice-adapter.mjs');
      view.setAskChoiceAdapter(makeAskChoiceAdapter({endpoint:location.origin+'/demo-choice'},{readerOrigin:location.origin}),
        async()=>{window.optionsCalls.coverage++;return false;});
      view.renderAsks({rows:[{id,item:'https://example.test/item/'+id,revision:3,title:'Choose',status:'open',priority:1,gates:['ask-type']}],incomplete:false},null,Date.now());
    },stall);
    const retry=card().getByRole('button',{name:'Check again',exact:true});
    if(stall){
      await page.clock.runFor(5999);
      assert.equal(await retry.count(),0);
      await page.clock.runFor(1);
    }
    assert.equal(await card().locator('.decision-choice:enabled').count(),0);
    assert.match(await card().locator('.decision-status').innerText(),stall?/already decided\. The read took too long/:/already decided\. The read failed/);
    await checkFailureFits();
    assert.equal(await retry.isEnabled({timeout:1000}),true);
    await retry.evaluate(button=>{button.click();button.click();});
    if(stall)await page.evaluate(()=>window.oldOptions());
    assert.deepEqual(await page.evaluate(()=>window.optionsCalls),{reads:2,coverage:2,refresh:1});
    assert.equal(await card().getByRole('button',{name:'Verify',exact:true}).isEnabled({timeout:1000}),true);
    assert.equal(posts,beforeChecks);
  }
  for(const signed of [true,false]){
    await page.evaluate(async signed=>{
      const view=await import('/today/home-view.mjs');
      const {makeAskChoiceAdapter}=await import('/today/ask-choice-adapter.mjs');
      const id=signed?'signed-retry':'inline-retry';
      const row={id,item:'https://example.test/item/'+id,revision:3,title:'Choose',kind:'ask',unblocks:'https://example.test/item/work',expires:'2099-01-01T00:00:00Z',default:'Wait',gates:['ask-type'],priority:1,status:'open',options:'Verify | Wait'};
      window.checks=0;
      view.setAskChoicesReader(async()=>signed?{options:row.options}:{decision:'Decided: Wait'});
      view.setAskChoiceAdapter(makeAskChoiceAdapter({endpoint:location.origin+'/demo-choice'},{readerOrigin:location.origin}),
        async()=>++window.checks===1?undefined:signed);
      view.setAskDecisionAdapter(async()=>({handoff:{url:'https://sign.example.test/deck/?'+new URLSearchParams({
        request:'https://example.test/request/1',revision:'1',seed:row.item,itemRevision:'3',expiresAt:'2000000000'
      })}}));
      view.renderAsks({rows:[row],incomplete:false},null,Date.now());
    },signed);
    await card().locator('.retry-admission').evaluate(button=>{button.click();button.click();});
    assert.equal(await page.evaluate(()=>window.checks),2);
    if(signed)assert.equal(await card().getByRole('link',{name:'Sign on the Deck'}).isVisible(),true);
    else assert.equal(await card().locator('.decision-status').innerText(),'Decided: Wait');
    assert.equal(await card().locator('.decision-choice:enabled').count(),0);
    assert.equal(posts,beforeChecks);
  }
  for(const failure of ['check-hang','check-reject','unknown','combined','mount-hang','mount-reject']){
    await page.evaluate(async failure=>{
      const view=await import('/today/home-view.mjs');
      const {makeAskChoiceAdapter,hasCuratedRequest}=await import('/today/ask-choice-adapter.mjs');
      const {batchRequestReader}=await import('/today/asks/model.mjs');
      const definition=await (await fetch('/today/asks/requests.json')).json();
      const row={id:'sample',item:'https://example.test/item/sample',revision:3,title:'Choose (Verify / Wait)',kind:'ask',unblocks:'https://example.test/item/work',expires:'2099-01-01T00:00:00Z',default:'Wait',gates:['ask-type'],priority:1,status:'open',options:'Verify | Wait'};
      window.calls={reads:0,mounts:0};
      window.releaseAdmission=undefined;
      const requests=batchRequestReader({endpoint:location.origin,definition,request:async()=>{
        const first=++window.calls.reads===1;
        if(first&&failure==='check-reject')throw Error('Synthetic refusal');
        if(first&&failure==='check-hang')await new Promise(resolve=>window.releaseAdmission=resolve);
        if(first&&failure==='combined')await new Promise(resolve=>setTimeout(resolve,4000));
        const rows=first?[{requestId:'urn:aegis:deck:ask:sample',manifest:JSON.stringify({seed:row.item})}]:[];
        return {query:definition.name,sparql:definition.template,rows,count:rows.length,truncated:false};
      }});
      view.setAskChoicesReader(undefined,requests);
      view.setAskChoiceAdapter(makeAskChoiceAdapter({endpoint:location.origin+'/demo-choice'},{readerOrigin:location.origin}),async card=>{
        const batch=await requests();
        if(failure==='unknown'&&window.calls.reads===1)return undefined;
        return hasCuratedRequest(batch,card);
      });
      view.setAskDecisionAdapter(async()=>{
        window.calls.mounts++;
        await requests();
        if(failure==='mount-reject')throw Error('Synthetic refusal');
        if(failure==='combined')await new Promise(resolve=>setTimeout(resolve,3000));
        else await new Promise(resolve=>window.releaseAdmission=resolve);
        return {enabled:false,reason:'Late signing result'};
      });
      view.renderAsks({rows:[row],incomplete:false},null,Date.now());
    },failure);
    const retry=card().getByRole('button',{name:'Check again',exact:true});
    if(failure.endsWith('hang')||failure==='combined'){
      await page.clock.runFor(5999);
      assert.equal(await retry.count(),0);
      await page.clock.runFor(1);
    }
    const mounts=failure.startsWith('check')||failure==='unknown'?0:1;
    assert.deepEqual(await page.evaluate(()=>window.calls),{reads:1,mounts});
    await checkFailureFits();
    assert.equal(await card().locator('.decision-choice:enabled').count(),0);
    assert.equal(await retry.isEnabled({timeout:1000}),true);
    await retry.evaluate(button=>{button.click();button.click();});
    await page.evaluate(()=>window.releaseAdmission?.());
    await page.clock.runFor(1100);
    assert.deepEqual(await page.evaluate(()=>window.calls),{reads:2,mounts});
    assert.equal(await card().locator('.ask-signing').count(),0);
    assert.equal(await card().locator('.decision-choice:enabled').count(),3);
    assert.equal(posts,beforeChecks);
    console.log('PASS admission '+failure+' with one fresh read and no writes');
  }
  await page.evaluate(async()=>{
    const view=await import('/today/home-view.mjs');
    const {makeAskChoiceAdapter}=await import('/today/ask-choice-adapter.mjs');
    const row={id:'sample-revision',item:'https://example.test/item/sample-revision',revision:3,title:'Choose (Verify / Wait)',status:'open',priority:1,gates:['ask-type'],options:'Verify | Wait'};
    view.setAskChoiceAdapter(makeAskChoiceAdapter({endpoint:location.origin+'/demo-choice'},{readerOrigin:location.origin}),
      card=>card.revision===3?new Promise(resolve=>window.finishOld=resolve):undefined);
    for(const revision of [3,4]){
      view.renderAsks({rows:[{...row,revision}],incomplete:false},null,Date.now());
      await Promise.resolve();
    }
    window.finishOld(false);
  });
  await page.clock.runFor(6000);
  assert.equal(await card().locator('.decision-choice:enabled').count(),0);
  assert.equal(await card().locator('.retry-admission:enabled').count(),1);
  assert.equal(posts,beforeChecks);
  await page.clock.resume();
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
