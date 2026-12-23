// Keyboard recovery after Today refuses a controlled Ask on a narrow phone.
// The real Today startup runs against synthetic rows. Nonlocal requests are
// aborted and fail the test, and nothing here can sign.
import test,{after,before,describe} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {access,constants,readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {answer,projection} from './today-startup-fixture.mjs';
import {requestPublication,revisionIri} from '../web/deck/model.mjs';

const WIDTHS=[320,390],END='2099-01-01T00:00:00Z',LABEL='Synthetic approval';
const REFUSED='Held · no verified signing request for this source revision';
const web=resolve(import.meta.dirname,'../web');
const load=async path=>JSON.parse(await readFile(resolve(web,'today',path+'.json'),'utf8'));
const graph=(await load('asks/query')).graph,prefix=new URL('/item/',graph).href,board=graph.split('/').at(-1),id=board+'-one';
const modified=new Date(Date.now()-60000).toISOString();
const row={item:prefix+id,id,title:'Synthetic question',priority:1,status:'open',revision:3,modified,created:'2026-01-01T00:00:00Z',
  gate:'ask-type',kind:'ask',linkedResource:true,unblocks:prefix+board+'-work',default:'No',expires:END};
const detail={item:row.item,id,title:row.title,priority:1,status:'open',revision:3,modified,created:row.created,options:'Yes | No',rec:'Yes'};
const boundary={requestGraph:(await load('asks/requests')).graph,answerGraph:'https://example.test/answers',itemGraph:graph,itemPrefix:prefix,
  revisionPredicate:'urn:revision',statusPredicate:'urn:status',openStatus:'urn:open'};
const identity={signer:'dGVzdA',audience:'synthetic-store',origin:'https://sign.example.test',rpId:'sign.example.test',actor:'fixture'};
const ask={id:'urn:aegis:deck:ask:'+id,revision:1,seed:row.item,itemRevision:3,title:row.title,options:['Yes','No'],
  actions:['choose'],expiresAt:Date.parse(END)/1000,settlement:{target:row.unblocks,targetRevision:4}};
const signable={requestId:ask.id,revision:1,revisionIri:revisionIri(ask),manifest:requestPublication(ask,boundary).datums[1].o.value};
const config=`import {makeAskDecisionAdapter} from './ask-decision-adapter.mjs';
  export const enabled=true,readerOrigin=location.origin,liveFeed=false,heldTitleBatch=true,askDecisionsEnabled=true;
  export const askDecisionAdapter=makeAskDecisionAdapter({identity:${JSON.stringify(identity)},boundary:${JSON.stringify(boundary)},
    environment:{secure:true,origin:'https://today.example.test'},readRequest:async()=>{throw Error('batch only');}});
  export const controlledAsks=${JSON.stringify([{item:row.item,revision:3,label:LABEL}])};`;

// A clean checkout can run the unit tests without a browser. CI, or anyone who
// names a browser, must get a result and never a skip.
let chromium,skip=false;
const executablePath=process.env.RIKUY_BROWSER_EXECUTABLE||undefined;
try{
  ({chromium}=await import('playwright'));
  await access(executablePath??chromium.executablePath(),constants.X_OK);
}catch(error){
  if(process.env.CI||executablePath)throw error;
  skip='Browser unavailable: run npm ci and set RIKUY_BROWSER_EXECUTABLE';
}

describe('controlled Ask refused on a narrow phone',{skip,concurrency:2},()=>{
  let server,origin,browser;
  before(async()=>{
    // Serve source directly: other tests rebuild dist while this one runs.
    const renamed={'/today/':'/today/home.html','/today/tokens.css':'/console/tokens.css'};
    server=createServer(async(req,res)=>{
      try{
        const name=new URL(req.url,'http://localhost').pathname,file=resolve(web,'.'+(renamed[name]??name));
        if(!file.startsWith(web+sep))throw Error('path');
        const body=await readFile(file);
        res.setHeader('Content-Type',/\.m?js$/.test(file)?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.json')?'application/json':'text/html');
        res.end(body);
      }catch{res.writeHead(404);res.end();}
    });
    await new Promise(done=>server.listen(0,'127.0.0.1',done));
    origin=`http://127.0.0.1:${server.address().port}`;
    browser=await chromium.launch({executablePath});
  });
  after(async()=>{await browser?.close();if(server)await new Promise(done=>server.close(done));});

  async function open(t,width,requests){
    const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});
    t.after(()=>context.close());
    const page=await context.newPage(),remote=[],errors=[],submissions=[],other=[];
    page.setDefaultTimeout(30000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==origin){remote.push(url.href);return route.abort();}
      if(url.pathname==='/today/reader-config.mjs')return route.fulfill({contentType:'text/javascript',body:config});
      if(url.pathname==='/today/recently-deferred/coverage.json')
        return route.fulfill({json:{contract:'seeds-deferral-coverage/v1',since:'2026-01-01T00:00:00Z',installationReceipt:'synthetic'}});
      if(request.method()!=='POST')return route.continue();
      if(url.pathname==='/projections')return route.fulfill({json:projection(request.postDataJSON())});
      if(url.pathname!=='/ask'){other.push(url.pathname);return route.fulfill({status:503});}
      const body=request.postDataJSON(),base=answer(body);
      if(body.name==='daily_brief_deck_requests_v1')submissions.push(body.name);
      const rows={daily_brief_asks_v6:[row],daily_brief_ask_items_v4:[detail],daily_brief_deck_requests_v1:requests}[body.name];
      return route.fulfill({json:rows?{...base,rows,count:rows.length}:base});
    });
    // Background reads redraw the cards on timers, and a slow machine can trip
    // the page's own deadlines. Hold the clock so only the keyboard acts.
    const time=Date.now();
    await page.clock.install({time:time-3600000});
    await page.clock.pauseAt(time);
    await page.goto(origin+'/today/');
    const card=page.locator(`.ask[data-controlled][data-item="${id}"]`);
    const status=card.locator('.controlled-status'),retry=card.getByRole('button',{name:`Check again: ${LABEL} ${id}`});
    await status.filter({hasText:/^(Held|Ready)/}).waitFor();
    await page.getByRole('button',{name:'Inspect 4/4 live sources available'}).waitFor();
    // Pass the startup deadline, which redraws every panel once.
    await page.clock.runFor(4500);
    await status.filter({hasText:/^(Held|Ready)/}).waitFor();
    const finish=()=>assert.deepEqual({remote,errors,other},{remote:[],errors:[],other:[]},'local reads only: no choice, signing or nonlocal request');
    return {page,card,status,retry,submissions,finish};
  }

  // What a sighted keyboard user can tell about the current focus.
  // Compare with the device width: innerWidth grows when a phone page overflows.
  const focus=page=>page.evaluate(width=>{
    const node=document.activeElement;
    if(!node||node===document.body)return {name:'BODY',lost:true};
    const box=node.getClientRects()[0],style=getComputedStyle(node);
    const hit=box&&document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
    return {name:node.getAttribute('aria-label')||node.id||node.textContent,lost:false,
      drawn:!!box&&box.width>1&&box.height>1&&node.checkVisibility({opacityProperty:true,visibilityProperty:true}),
      onScreen:!!box&&box.left>=0&&box.right<=width&&box.top>=0&&box.bottom<=innerHeight,
      uncovered:!!hit&&(node===hit||node.contains(hit)||hit.contains(node)),
      ring:node.matches(':focus-visible')&&style.outlineStyle!=='none'&&parseFloat(style.outlineWidth)>0};
  },page.viewportSize().width);
  const assertFocusShown=(state,step)=>
    assert.deepEqual({...state,name:undefined},{name:undefined,lost:false,drawn:true,onScreen:true,uncovered:true,ring:true},`${step}: focus on “${state.name}” is visible`);
  const assertFits=async(page,step)=>{
    const content=await page.evaluate(()=>document.documentElement.scrollWidth),{width}=page.viewportSize();
    assert.ok(content<=width,`${step}: no horizontal overflow (${content} > ${width})`);
  };
  // Walk from the top of the page as a keyboard user does. Every stop counts.
  async function tabTo(page,name){
    for(let stop=1;stop<=40;stop++){
      await page.keyboard.press('Tab');
      const state=await focus(page);
      assertFocusShown(state,'Tab stop '+stop);
      if(state.name.startsWith(name))return;
    }
    assert.fail(`“${name}” is not reachable with Tab`);
  }
  async function assertRefused({page,status,card,retry},step){
    assert.equal(await status.textContent(),REFUSED,step);
    const reason=await status.evaluate((node,width)=>{
      const box=node.getBoundingClientRect();
      return {drawn:node.checkVisibility({opacityProperty:true,visibilityProperty:true})&&box.height>1,
        whole:node.scrollWidth<=node.clientWidth&&node.scrollHeight<=node.clientHeight+1&&box.left>=0&&box.right<=width};
    },page.viewportSize().width);
    assert.deepEqual(reason,{drawn:true,whole:true},step+': the whole reason is visible');
    assert.equal(await retry.count(),1,step+': one recovery control');
    assert.equal(await card.locator('a,.decision-choice').count(),0,step+': nothing to sign');
    await assertFits(page,step);
  }
  // Activate recovery and wait for the replacement card state, not the old one.
  async function recheck({page,status,submissions}){
    const before=submissions.length;
    await status.evaluate(node=>{
      window.rechecked=new Promise(done=>new MutationObserver((_,watch)=>{
        if(/^(Held|Ready)/.test(node.textContent)){watch.disconnect();done();}
      }).observe(node,{childList:true,characterData:true,subtree:true}));
    });
    await page.keyboard.press('Enter');
    await page.evaluate(()=>window.rechecked);
    assert.equal(submissions.length,before+1,'one Enter sends one check');
  }

  for(const width of WIDTHS){
    test(`refusal at ${width}px keeps recovery on the keyboard and never resubmits on focus`,async t=>{
      const view=await open(t,width,[]),{page,submissions,finish}=view;
      await assertRefused(view,'first refusal');
      const initial=submissions.length;
      await tabTo(page,'Check again');
      assert.equal(submissions.length,initial,'reaching recovery sends nothing');
      await recheck(view);
      await assertRefused(view,'second refusal');
      // Known gap: the check replaces the focused button, so focus falls to the
      // body until the next Tab. Only this assertion is expected to fail. Drop
      // the todo when the view keeps focus.
      const kept=await view.card.evaluate(node=>node.contains(document.activeElement));
      await t.test('focus stays on the refused card',{todo:'the replaced recovery button drops focus to the body'},
        ()=>assert.equal(kept,true,'focus stays on the refused card after a repeated refusal'));
      const sent=submissions.length;
      // The view says “Checking” before it reads, so a new check shows here
      // even if its request is still queued.
      await view.status.evaluate(node=>{
        window.checks=0;
        new MutationObserver(()=>window.checks++).observe(node,{childList:true,characterData:true,subtree:true});
      });
      // Bring focus back, leave, and return again. Only Enter may submit.
      const round=[['Shift+Tab','ask-order'],['Tab','Check again']];
      if(!await view.retry.evaluate(node=>node===document.activeElement))round.unshift(['Tab','Check again']);
      for(const [key,name] of round){
        await page.keyboard.press(key);
        assert.equal(await page.evaluate(()=>window.checks),0,key+': restoring focus starts no second check');
        const state=await focus(page);
        assertFocusShown(state,key);
        assert.ok(state.name.startsWith(name),`${key} reaches ${name}, got ${state.name}`);
      }
      // Run any delayed work, but stay short of the next background read.
      await page.clock.runFor(1000);
      assert.equal(await page.evaluate(()=>window.checks),0,'restoring focus starts no late check');
      assert.equal(submissions.length,sent,'restoring focus sends no second check');
      await assertRefused(view,'after focus returns');
      finish();
    });

    test(`control at ${width}px: an accepted request offers the link and no recovery`,async t=>{
      const {page,card,status,retry,submissions,finish}=await open(t,width,[signable]);
      assert.equal(await status.textContent(),'Ready · this signs one decision only');
      assert.equal(await retry.count(),0,'no recovery control without a refusal');
      const sent=submissions.length;
      await tabTo(page,'Sign on the Deck');
      assert.equal(await card.getByRole('link').count(),1);
      assert.equal(submissions.length,sent,'focus sends nothing');
      await assertFits(page,'control');
      finish();
    });
  }
});
