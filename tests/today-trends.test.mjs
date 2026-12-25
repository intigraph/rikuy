// The compact change and risk panel under the urgent question: two dated trends
// and the risk owners, in every evidence state, on a phone and on a desktop.
// This uses the shipped page markup without its scripts. Rows are synthetic; any
// other request is aborted and fails the test.
// RIKUY_TRENDS_SCREENSHOTS names a folder for a picture of each state.
import test,{after,before,describe} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {access,constants,mkdir,readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {states,now} from './today-trends-fixture.mjs';

const PHONE=[390,844],SIZES=[[320,568],PHONE,[1280,900]],web=resolve(import.meta.dirname,'../web'),shots=process.env.RIKUY_TRENDS_SCREENSHOTS;
const html=(await readFile(resolve(web,'today/home.html'),'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link rel="manifest"[^>]*>/,'');

// Without a browser a clean checkout skips; CI, or a named browser, must not.
let chromium,skip=false;
const executablePath=process.env.RIKUY_BROWSER_EXECUTABLE||undefined;
try{
  ({chromium}=await import('playwright'));
  await access(executablePath??chromium.executablePath(),constants.X_OK);
}catch(error){
  if(process.env.CI||executablePath)throw error;
  skip='Browser unavailable: run npm ci and set RIKUY_BROWSER_EXECUTABLE';
}

describe('Change and risk below the urgent question',{skip},()=>{
  let server,origin,browser;
  before(async()=>{
    server=createServer(async(req,res)=>{
      try{
        const name=new URL(req.url,'http://localhost').pathname;
        const file=resolve(web,name==='/today/tokens.css'?'console/tokens.css':'.'+name);
        if(!file.startsWith(web+sep))throw Error('path');
        const body=name==='/today/'?html:await readFile(file);
        res.setHeader('Content-Type',/\.m?js$/.test(file)?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.json')?'application/json':'text/html');
        res.end(body);
      }catch{res.writeHead(404);res.end();}
    });
    await new Promise(done=>server.listen(0,'127.0.0.1',done));
    origin=`http://127.0.0.1:${server.address().port}`;
    browser=await chromium.launch({executablePath});
    if(shots)await mkdir(shots,{recursive:true});
  });
  after(async()=>{await browser?.close();server?.closeAllConnections();await new Promise(done=>server?server.close(done):done());});

  async function open([width,height]){
    const phone=width<600;
    const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:phone?2:1,isMobile:phone,hasTouch:phone,reducedMotion:'reduce',locale:'en-US',timezoneId:'UTC'});
    const page=await context.newPage(),failures=[];
    page.setDefaultTimeout(10000);
    page.on('pageerror',error=>failures.push(error.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin===origin)return route.continue();
      failures.push('blocked '+url.href);return route.abort();
    });
    await page.goto(origin+'/today/');
    const draw=(name,configure=true)=>page.evaluate(async({state,now,configure})=>{
      Date.now=()=>now;
      const view=await import('/today/home-view.mjs');
      if(configure)view.configureTrends({dailyTrends:state.series});
      view.renderAsks(state.rows&&{rows:state.rows,incomplete:!!state.incomplete,facts:state.rows.length},state.rows?null:'live read failed',now,state.stale);
    },{state:states[name],now,configure});
    return {page,draw,shot:name=>shots&&page.screenshot({path:resolve(shots,`${name}-${width}x${height}.png`)}),
      done:async()=>{await context.close();assert.deepEqual(failures,[]);}};
  }
  const look=page=>page.evaluate(()=>{
    const root=document.getElementById('trends'),box=n=>n.getBoundingClientRect();
    const charts=[...root.querySelectorAll('section')].map(section=>({
      head:section.querySelector('h4 button .trend-label').textContent,line:section.querySelector('h4 button .note').textContent,
      days:[...section.querySelectorAll('.trend-days button')].map(b=>b.dataset.state),
      text:[...section.querySelectorAll('.trend-days button')].map(b=>b.innerText.replace(/\s+/g,' ').trim()),
      marks:[...section.querySelectorAll('.trend-days button')].map(b=>{const m=b.querySelector('.trend-bar'),s=getComputedStyle(m);
        return [m.hidden?'none':parseFloat(m.style.height)<=1?'flat':s.backgroundImage!=='none'?'striped':parseFloat(s.borderTopWidth)?'outlined':'solid',getComputedStyle(b).backgroundImage!=='none'].join(' ');})
    }));
    const owners=root.querySelector('.trend-owners'),card=document.querySelector('#ask-top .ask:last-child');
    return {charts,owners:{state:owners.dataset.state,text:owners.innerText.replace(/\s+/g,' ').trim(),bottom:box(owners).bottom,button:!!owners.querySelector('button')},
      below:card?box(root).top-box(card).bottom:null,note:root.querySelector('h3+.note').textContent,
      wide:document.documentElement.scrollWidth>innerWidth,
      clipped:[...root.querySelectorAll('button,p,h3,h4,summary')].filter(n=>n.scrollWidth>n.clientWidth+1&&getComputedStyle(n).display!=='inline').map(n=>n.textContent),
      targets:[...root.querySelectorAll('button,summary')].map(n=>[box(n).width,box(n).height])};
  });

  // [age days, risk days, age headline, risk headline, risk line, owner state, owner text]
  const full='complete',C=n=>Array(n).fill(full),Z=n=>Array(n).fill('zero');
  const age=[...Z(2),...C(4)],risk=['zero',...C(3),'zero',full];
  const expected={
    complete:[[...age,full],[...risk,full],'108 h','3','Up 1 · last 24 hours · 7/7 complete',full,'Risk owners unassigned (1) · demo-owner (2) checked Jan 7, 12:00 UTC'],
    partial:[['zero','zero',full,'partial',full,full,'partial'],['zero',full,full,'partial','zero',full,'partial'],'108 h partial','2 partial','Change UNKNOWN · 2026-01-07 partial · 5/7 complete','partial','Risk owners demo-owner (2) partial · checked Jan 7, 12:00 UTC'],
    stale:[[...age,'stale'],[...risk,'stale'],'108 h stale','3 stale','Change UNKNOWN · 2026-01-07 stale · 6/7 complete','stale','Risk owners unassigned (1) · demo-owner (2) stale · checked Jan 7, 12:00 UTC'],
    zero:[[...age,'zero'],[...risk,'zero'],'0 h none waiting','0','Down 2 · last 24 hours · 7/7 complete','zero','Risk owners none, nothing at risk checked Jan 7, 12:00 UTC'],
    missing:[['zero','zero','missing',full,full,'missing','missing'],['zero',full,'missing',full,'zero','missing','missing'],'UNKNOWN no sample','UNKNOWN no sample','Change UNKNOWN · no sample 2026-01-06 · 4/7 complete','missing','Risk owners UNKNOWN · no verified read'],
    empty:[Array(7).fill('missing'),Array(7).fill('missing'),'UNKNOWN no sample','UNKNOWN no sample','Change UNKNOWN · no sample 2026-01-06 · 0/7 complete','missing','Risk owners UNKNOWN · no verified read']
  };
  const mark={complete:'solid false',zero:'flat false',partial:'outlined false',stale:'striped false',missing:'none true'};
  for(const size of SIZES)test('each state is distinct and fits at '+size.join('x'),async()=>{
    const {page,draw,shot,done}=await open(size);
    for(const [name,[ages,risks,ageHead,riskHead,line,ownerState,ownerText]] of Object.entries(expected)){
      await draw(name);await shot(name);
      const seen=await look(page),[a,r]=seen.charts;
      assert.deepEqual([a.days,r.days],[ages,risks],name);
      assert.equal(a.head,'Oldest unanswered decision '+ageHead);
      assert.equal(r.head,'At-risk work '+riskHead);
      assert.equal(r.line,line);
      assert.deepEqual([seen.owners.state,seen.owners.text,seen.owners.button],[ownerState,ownerText,ownerState!=='missing'],name);
      for(const chart of seen.charts){
        assert.deepEqual(chart.marks,chart.days.map(state=>mark[state]),name+' marks');
        chart.text.forEach((text,i)=>{
          assert.ok(text.endsWith('01-0'+(i+1)),'every day is dated: '+text);
          const state=chart.days[i];
          if(state==='missing')assert.match(text,/^\? /);
          else if(state==='zero')assert.match(text,/^0/);
          else assert.equal(/^(partial|stale) /.exec(text)?.[1]??'complete',state);
        });
      }
      assert.equal(seen.note,'2026-01-01 to 01-07'+(name==='empty'?' UTC · last check UNKNOWN':` UTC · last check ${name==='missing'?'Jan 5':'Jan 7'}, 12:00 UTC`));
      assert.equal(seen.wide,false,name+' has no horizontal scroll');
      assert.deepEqual(seen.clipped,[],name);
      if(seen.below!=null)assert.ok(seen.below>=0&&seen.below<=20,'directly below the question, gap '+seen.below);
      assert.ok(seen.targets.every(([w,h])=>w>=24&&h>=44),name+' touch targets '+JSON.stringify(seen.targets));
    }
    await done();
  });

  test('one question, both trends and the owners share the first phone screen',async()=>{
    const {page,draw,shot,done}=await open(PHONE);
    await draw('several');
    await shot('several');
    const layout=await page.locator('#ask-top .ask').evaluate(card=>{
      const comment=card.querySelector('[data-action=comment]'),note=card.querySelector('.decision-status');
      const a=comment.getBoundingClientRect(),b=note.getBoundingClientRect();
      return {button:[a.x,a.y,a.width,a.height],note:[b.x,b.y,b.width,b.height],bottom:card.getBoundingClientRect().bottom,
        beside:a.right<=b.left&&b.top<a.bottom&&a.top<b.bottom,full:note.scrollWidth<=note.clientWidth};
    });
    assert.ok(layout.beside&&layout.full,JSON.stringify(layout));
    assert.equal(await page.locator('#ask-top .ask').count(),1);
    assert.equal(await page.locator('#asks .ask').count(),5);
    assert.equal(await page.getByRole('link',{name:'5 more decisions'}).isVisible(),true);
    // The system font, then a wide one where installed: wrapped lines must not
    // push the owners off the screen on a machine with other fonts.
    for(const wide of [false,true]){
      if(wide)await page.addStyleTag({content:':root{--body:"DejaVu Sans",Verdana,sans-serif;--display:var(--body)}'});
      const {owners}=await look(page);
      assert.ok(owners.bottom<=PHONE[1],(wide?'wide font: ':'')+'owners end at '+owners.bottom);
    }
    await done();
  });

  test('long owner names, more owners and double-size text wrap without overflow',async()=>{
    for(const size of [SIZES[0],PHONE]){
      const {page,draw,shot,done}=await open(size);
      await draw('many');await shot('many');
      assert.match((await look(page)).owners.text,/^Risk owners unassigned \(1\) · first-synthetic-owner \(2\) · second-synthetic-owner \(1\) · 1 more owner /);
      await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
      for(const name of ['many','partial','stale','missing']){
        await draw(name);
        const seen=await look(page);
        const inside=await page.evaluate(()=>[...document.querySelectorAll('#trends *')].every(n=>n.getBoundingClientRect().right<=innerWidth+1));
        assert.ok(inside&&!seen.wide,`${name} at 200% text on ${size[0]} px`);
      }
      await done();
    }
  });

  test('the keyboard opens the owners, returns, and survives a refresh',async()=>{
    const {page,draw,done}=await open(PHONE);
    await draw('complete');
    const owners=page.locator('[data-inspect=risk-owners]'),proof=page.locator('dialog.evidence');
    await page.locator('[data-inspect="trend-risk-2026-01-07"]').focus();
    await page.keyboard.press('Tab');
    assert.ok(await owners.evaluate(n=>n===document.activeElement),'owners follow the last day');
    assert.ok(await owners.evaluate(n=>{const s=getComputedStyle(n);return s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>=2;}),'focus ring');
    assert.match(await owners.getAttribute('aria-label'),/risk owners · unassigned \(1\) · demo-owner \(2\) · checked Jan 7, 12:00 UTC/);
    await page.keyboard.press('Enter');
    const text=await proof.textContent();
    assert.match(text,/Risk owners · 3 items.*Current read.*checked Jan 7, 12:00 UTC/s);
    assert.match(text,/unassigned · in_progress · due 2026-01-07.*Owner demo-owner · blocked.*Owner demo-owner · blocked/s);
    await draw('complete',false);
    await page.keyboard.press('Escape');
    // The close event is its own task; it removes the dialog and returns focus.
    await proof.waitFor({state:'detached'});
    assert.ok(await owners.evaluate(n=>n===document.activeElement),'focus returns to the redrawn line');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    const evidence=page.locator('#trends details');
    assert.ok(await evidence.evaluate(n=>n.open));
    await draw('stale',false);
    assert.ok(await evidence.evaluate(n=>n.open&&n.contains(document.activeElement)),'an open disclosure stays open and focused');
    assert.match(await evidence.textContent(),/complete.*zero.*partial.*stale.*\? no sample.*Updated Jan 7, 12:00 UTC.*6\/7 complete · 1 stale/s);
    await owners.press('Enter');
    assert.match(await proof.textContent(),/STALE · last successful read/);
    await page.keyboard.press('Escape');
    await proof.waitFor({state:'detached'});
    await draw('partial',false);
    await owners.tap();
    assert.match(await proof.textContent(),/Incomplete coverage\. Additional items and owners UNKNOWN\./);
    await done();
  });

  test('forced colours keep the states apart in words',async()=>{
    const {page,draw,done}=await open(PHONE);
    await page.emulateMedia({forcedColors:'active'});
    await draw('partial');
    const {charts}=await look(page);
    assert.match(charts[1].text.join('|'),/\|partial 1 01-04\|0 01-05\|/);
    await draw('missing');
    assert.match((await look(page)).charts[1].text[2],/^\? 01-03$/);
    await done();
  });
});
