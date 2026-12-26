import {readFile} from 'node:fs/promises';
import {captureDaily,dailySeries} from '../web/today/trends/model.mjs';
import {GRAPH} from '../web/today/knowledge/model.mjs';
import assert from 'node:assert/strict';

export async function checkEvidence(browser,origin){
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,timezoneId:"America/New_York"});
  const page=await context.newPage(),errors=[],requests=[];
  const config=await readFile('dist/today/reader-config.mjs','utf8');
  const now=Date.parse('2026-01-07T12:00:00Z'),day=86400000;
  const id=GRAPH.split('/').at(-1)+'-sample';
  const samples=Array.from({length:7},(_,i)=>{
    const at=now-(6-i)*day-(i===5?5:0);
    const rows=i===5?[]:[{id,item:new URL('/item/'+id,GRAPH).href,title:'Private title',
      revision:i+1,created:'2025-12-31T12:00:00Z',modified:new Date(at).toISOString(),
      status:'open',answerChecked:true,due:'2026-01-01'}];
    return captureDaily({rows,incomplete:false,facts:rows.length},at,now);
  });
  let deployment='';
  page.setDefaultTimeout(5000);
  page.on('pageerror',error=>errors.push(error.message));
  try{
    await page.route('**/*',route=>{
      const req=route.request();
      if(new URL(req.url()).origin!==origin||req.method()!=='GET'){
        errors.push('Unexpected network read');
        return route.abort();
      }
      requests.push(req.url());
      if(req.url()===origin+'/today/reader-config.mjs'){
        return route.fulfill({contentType:'text/javascript',body:config+deployment});
      }
      return route.continue();
    });
    const proof=page.locator('dialog[data-source]');
    const tap=key=>page.locator('[data-inspect="'+key+'"]').tap();
    const close=async()=>{
      await page.locator('dialog[open]').last().locator(':scope > button').tap();
      await page.waitForFunction(()=>!document.querySelector('dialog:not([open])'));
    };
    const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
      [...document.querySelectorAll('dialog')].every(d=>d.scrollWidth<=d.clientWidth)));
    await page.clock.setFixedTime(new Date(now+1000));
    await page.goto(origin+'/today/');
    const startup=requests.splice(0).sort();
    deployment='\nexport const dailyTrends='+JSON.stringify(dailySeries(samples,now))+';';
    const selected=page.locator('[data-inspect=trend-age-2026-01-03]');
    const dialog=page.locator('dialog[open]');
    for(let attempt=0;attempt<2;attempt++){
      if(attempt)await page.reload();
      else await page.goto(origin+'/today/');
      assert.deepEqual(requests.splice(0).sort(),startup);
      assert.equal(await page.locator('.trend-days button').count(),14);
      assert.match(await page.locator('#trends').textContent(),/7\/7 complete · Last visit UNKNOWN · Last 24 hours \+168 h/);
      assert.equal((await page.locator('#trends').textContent()).split('Checks Jan 6, 06:59 EST and Jan 7, 07:00 EST · 24 h 0 min apart').length,3);
      await fits();
      if(attempt)await selected.press('Enter');
      else await selected.tap();
      assert.match(await dialog.textContent(),/Daily snapshot.*72 h.*checked Jan 3, 07:00 EST.*sample · revision 3/s);
      assert.doesNotMatch(await dialog.textContent(),/Private title/);
      await fits();
      await close();
      assert.ok(await selected.evaluate(n=>n===document.activeElement));
      await tap('trend-risk-2026-01-06');
      assert.match(await dialog.textContent(),/No matching records/);
      await close();
    }
    deployment='\nexport const dailyTrends='+JSON.stringify(dailySeries(samples.slice(1),now))+';\nexport const previousVisitAt='+samples[2].at+';';
    await page.reload();
    assert.match(await page.locator('#trends').textContent(),/6\/7 complete · 1 no sample · Since last visit Jan 3, 07:00 EST \+96 h/);
    assert.equal(await page.locator('[data-inspect=trend-risk-2026-01-01]').getAttribute('data-state'),'missing');
    assert.equal(await page.locator('[data-inspect=trend-age-2026-01-06]').getAttribute('data-state'),'zero');
    await tap('trend-risk-2026-01-01');
    assert.match(await dialog.textContent(),/UNKNOWN · No verified sample/);
    await close();
    assert.deepEqual(requests.splice(0).sort(),startup);
    console.log('PASS 390x844 daily trends cold open and reload, same startup requests, touch and keyboard return');
    const early=captureDaily({rows:[],incomplete:false,facts:0},now-25*3600000-60000,now);
    deployment='\nexport const dailyTrends='+JSON.stringify(dailySeries([early,samples[6]],now))+';';
    await page.reload();
    const refused=await page.locator('#trends').textContent();
    assert.equal(refused.split('UNKNOWN (samples 25 h 1 min apart, over 25 h)').length,3);
    assert.equal(refused.split('Checks Jan 6, 05:59 EST and Jan 7, 07:00 EST · 25 h 1 min apart').length,3);
    await fits();
    deployment='';
    await page.reload();
    await page.evaluate(async()=>{
      const view=await import('/today/home-view.mjs');
      const {GRAPH}=await import('/today/knowledge/model.mjs');
      const {refreshNotice}=await import('/today/counts.mjs');
      const at=Date.parse('2026-01-02T00:00:00Z'),modified=new Date(at).toISOString();
      const rows=Array.from({length:20},(_,i)=>({
        id:GRAPH.split('/').at(-1)+'-example'+i,title:'Synthetic question '+i,priority:0,
        revision:i+1,modified,status:'open',created:modified,
        ...(i<3?{kind:'ask',unblocks:'example',default:'Wait',expires:modified}:{})
      }));
      view.setRecordReader(async iri=>({iri,title:'Current record',links:[],comments:[]}));
      view.renderAsks({rows:rows.slice(0,5),incomplete:true},null,at);
      const priorities=Object.assign(rows,{moreThan20:true});
      const events=['failed','succeeded','rolledback','succeeded','succeeded'].map((outcome,i)=>({
        outcome,event:'event-'+i,service:'service-'+i,occurredAt:modified
      }));
      view.renderPriorities(priorities,null,at);
      view.renderOverview({priorities,deploys:{rows:events,counts:{failed:1,succeeded:3,rolledback:1}}},
        {deploys:'live read failed'},{priorities:at,deploys:at});
      view.renderChanges({rows:rows.map(row=>({...row,closed:modified})),atLimit:true,
        since:'2026-01-01T01:00:00Z',until:'2026-01-02T01:00:00Z'},null,at);
      window.refreshRows=()=>{
        view.renderAsks({rows:rows.slice(0,4),incomplete:false},null,at+1);
        refreshNotice({asks:at+1},{});
      };
    });
    await page.evaluate(async()=>{
      const {trendPanel}=await import('/today/trends/view.mjs');
      const {GRAPH}=await import('/today/knowledge/model.mjs');
      const render=trendPanel(),root=document.getElementById('trends');
      const read=async iri=>({iri,title:'Trend record',links:[],comments:[]});
      const now=Date.parse('2026-01-02T12:00:00Z'),id=GRAPH.split('/').at(-1)+'-sample';
      const row={id,item:new URL('/item/'+id,GRAPH).href,revision:7,created:'2026-01-01T12:00:00Z',
        modified:'2026-01-01T12:00:00Z',title:'Verify example',status:'open',answerChecked:true,due:'2026-01-02'};
      render(root,{rows:[],incomplete:true},now-172800000,true,read,now-172800000);
      render(root,{rows:[],incomplete:false},now-86400000,false,read,now-86400000);
      render(root,{rows:[row],incomplete:false},now,false,read,now);
    });
    const headline=page.locator('[data-inspect=trend-current-age]');
    assert.equal(await headline.count(),1,'the headline itself opens its evidence');
    assert.ok((await headline.boundingBox()).height>=44);
    await headline.evaluate(n=>n.scrollIntoView({block:'center'}));
    const trendTop=await page.evaluate(()=>scrollY);
    await headline.locator('.trend-value').tap();
    assert.match(await proof.textContent(),/2026-01-02 UTC.*2\/7 complete.*24 h.*sample · revision 7/s);
    await fits();
    await proof.locator('article button').tap();
    await page.getByText('Trend record',{exact:true}).first().waitFor();
    await close();
    await close();
    assert.ok(await headline.evaluate(n=>n===document.activeElement));
    assert.equal(await page.evaluate(()=>scrollY),trendTop);
    await page.locator('[data-inspect=trend-current-risk]').press('Enter');
    assert.match(await proof.textContent(),/At-risk work.*2\/7 complete.*sample · revision 7.*due 2026-01-02/s);
    await close();
    const age=page.locator('[data-inspect=trend-age-2026-01-02]');
    assert.equal(await page.locator('.trend-days button').count(),14);
    const states=await page.locator('#trends section').first().locator('.trend-days [data-state]').evaluateAll(ns=>ns.map(n=>n.dataset.state));
    assert.deepEqual(states.slice(-4),['missing','stale','zero','complete']);
    assert.match(await page.locator('#trends').textContent(),/2\/7 complete · 1 stale · 4 no sample · Last visit UNKNOWN · Last 24 hours \+24 h/);
    assert.match(await page.locator('#trends .trend-key').textContent(),/complete.*zero.*partial.*stale.*\? no sample/);
    const bars=await page.evaluate(()=>['stale','zero','complete'].map(s=>{
      const bar=document.querySelector('#trends [data-state='+s+'] .trend-bar'),style=getComputedStyle(bar);
      return [style.backgroundImage!=='none',bar.getBoundingClientRect().height];
    }));
    assert.deepEqual(bars.map(b=>b[0]),[true,false,false]);
    assert.ok(bars[1][1]<=1&&bars[2][1]>=2);
    assert.equal(await page.locator('#trends [data-state=missing] .trend-bar').first().evaluate(n=>n.getBoundingClientRect().height),0);
    assert.match(await page.locator('[data-inspect=trend-age-2025-12-30]').getAttribute('aria-label'),/No sample · UNKNOWN/);
    await age.tap();
    assert.match(await proof.textContent(),/24 h.*sample · revision 7/s);
    await proof.locator('article button').tap();
    await page.getByText('Trend record',{exact:true}).first().waitFor();
    await fits();
    await close();
    await close();
    assert.ok(await age.evaluate(n=>n===document.activeElement));
    await page.locator('[data-inspect=trend-risk-2026-01-02]').press('Enter');
    assert.match(await proof.textContent(),/sample · revision 7.*due 2026-01-02/s);
    await fits();
    await close();
    await tap('trend-risk-2026-01-01');
    assert.match(await page.locator('dialog').textContent(),/No matching records/);
    await close();
    await tap('trend-age-2025-12-31');
    assert.match(await page.locator('dialog').textContent(),/STALE.*Partial · UNKNOWN/s);
    await fits();
    await close();
    await tap('trend-age-2025-12-30');
    assert.match(await page.locator('dialog').textContent(),/UNKNOWN · No verified sample/);
    await close();
    await page.locator('#ask-count').tap();
    assert.equal(await proof.locator('article').count(),5);
    assert.match(await proof.textContent(),/coverage incomplete/);
    await close();
    const more=page.locator('[data-inspect=remaining]');
    await more.evaluate(n=>n.scrollIntoView({block:'center'}));
    const top=await page.evaluate(()=>scrollY);
    await more.tap();
    assert.deepEqual(await proof.locator('article h3').allTextContents(),['Synthetic question 1','Synthetic question 2','Synthetic question 3','Synthetic question 4']);
    assert.match(await proof.textContent(),/revision 5/);
    const open=proof.locator('article button').last();
    await open.tap();
    await page.getByText('Current record',{exact:true}).first().waitFor();
    await fits();
    await page.evaluate(()=>window.refreshRows());
    await close();
    assert.ok(await open.evaluate(n=>n===document.activeElement));
    assert.match(await proof.textContent(),/STALE.*Synthetic question 4/s);
    await close();
    assert.ok(await more.evaluate(n=>n===document.activeElement));
    assert.equal(await page.evaluate(()=>scrollY),top);
    await page.locator('#p0-count').tap();
    assert.match(await proof.textContent(),/Partial · 20\+/);
    assert.equal(await proof.locator('article').count(),20);
    await close();
    await page.locator('#tab-next').press('Enter');
    assert.ok(await page.locator('#v-next').isVisible());
    await page.locator('#tab-next').press('ArrowLeft');
    await page.locator('[data-inspect=shown]').press('Space');
    assert.equal(await proof.locator('article').count(),3);
    await close();
    await tap('failed');
    assert.equal(await proof.locator('article').count(),1);
    assert.match(await proof.textContent(),/STALE.*event-0/s);
    assert.doesNotMatch(await proof.textContent(),/event-1/);
    await fits();
    await close();
    await page.getByRole('button',{name:/2 other services · applied/}).tap();
    assert.equal(await proof.locator('article').count(),2);
    assert.match(await proof.textContent(),/event-3.*event-4/s);
    await close();
    await tap('changes');
    assert.equal(await proof.locator('article').count(),20);
    assert.match(await proof.textContent(),/More may exist/);
    await close();
    await tap('more-changes');
    assert.equal(await proof.locator('article').count(),17);
    assert.equal(await proof.locator('article h3').first().textContent(),'Synthetic question 3');
    await fits();
    assert.deepEqual(errors,[]);
    console.log('PASS 390x844 snapshot, refresh, record return, exact subsets and keyboard');
  }finally{await context.close();}
}
