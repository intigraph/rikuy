// Plain choice cards on two phone sizes: the question leads, a recommendation
// is said once and never looks like an answer, and Later and Comment sit
// together below the options. The page, rows and receipts are synthetic; any
// other request is aborted and fails the test.
// RIKUY_PLAIN_CARD_SCREENSHOTS names a folder for a picture of each state.
import test,{after,before,describe} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {access,constants,mkdir,readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {askExcerpts,headingAsk,headingLabels} from './ask-excerpts.mjs';

const SIZES=[[320,568],[390,844]],web=resolve(import.meta.dirname,'../web'),shots=process.env.RIKUY_PLAIN_CARD_SCREENSHOTS;
const {template}=JSON.parse(await readFile(resolve(web,'today/asks/items.json'),'utf8'));
const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Synthetic Asks</title>
<link rel="stylesheet" href="/console/tokens.css"><link rel="stylesheet" href="/today/home.css"><link rel="stylesheet" href="/today/look.css">
<body><main class="wrap"><section class="card needs-you"><h2 id="h-asks">Needs you</h2><b id="ask-count"></b><p id="asks-status" class="source-status"></p><div id="ask-top"></div>
<h3 id="h-remaining"></h3><p id="ask-rest-count"></p><div id="asks"></div></section></main></body></html>`;
const TITLE='May the sample tests run on every change before the parent lands?';
const heading={title:TITLE,...askExcerpts(template,{desc:headingAsk})};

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

describe('plain choice card on a phone',{skip},()=>{
  let server,origin,browser;
  before(async()=>{
    // Serve source directly: other tests rebuild dist while this one runs.
    server=createServer(async(req,res)=>{
      try{
        const name=new URL(req.url,'http://localhost').pathname,file=resolve(web,'.'+name);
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

  async function open([width,height],ask,{curated=false,reducedMotion='reduce'}={}){
    const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:2,isMobile:true,hasTouch:true,reducedMotion,locale:'en-US',timezoneId:'UTC'});
    const page=await context.newPage(),failures=[],posts=[];
    page.on('pageerror',error=>failures.push(error.message));
    await page.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==origin){failures.push('blocked '+url.href);return route.abort();}
      if(url.pathname!=='/choice')return route.continue();
      const packet=request.postDataJSON();posts.push(packet);
      return route.fulfill({contentType:'application/json',body:JSON.stringify({recorded:{...packet,at:'2026-12-10T20:00:00Z',by:'https://example.test/actor/demo',record:'sample-receipt'}})});
    });
    await page.goto(origin+'/today/');
    await page.evaluate(async({ask,curated})=>{
      const view=await import('/today/home-view.mjs'),{makeAskChoiceAdapter}=await import('/today/ask-choice-adapter.mjs');
      view.setAskChoiceAdapter(makeAskChoiceAdapter({endpoint:location.origin+'/choice'},{readerOrigin:location.origin}),async()=>curated);
      view.renderAsks({rows:[{id:'sample-card',item:'https://example.test/item/sample-card',revision:3,status:'open',priority:1,created:'2026-12-01T00:00:00Z',gates:['ask-type'],...ask}],incomplete:false},null,Date.now());
    },{ask,curated});
    if(!curated)await page.locator('.decision-choice:enabled').first().waitFor();
    return {page,posts,shot:name=>shots&&page.locator('.ask').screenshot({path:resolve(shots,`${name}-${width}x${height}.png`)}),
      done:async()=>{await context.close();assert.deepEqual(failures,[]);}};
  }
  // What a reader sees on the card, outside the closed record details.
  const look=page=>page.evaluate(()=>{
    const card=document.querySelector('.ask'),css=n=>getComputedStyle(n),box=n=>n.getBoundingClientRect();
    const q=card.querySelector('.q'),size=n=>parseFloat(css(n).fontSize);
    return {
      words:card.innerText.match(/recommended/gi)?.length??0,
      question:{size:size(q),top:box(q).top,cut:q.scrollHeight>q.clientHeight+1},
      buttons:[...card.querySelectorAll('.decision-choice')].map(n=>({text:n.textContent,action:n.dataset.action,recommended:n.classList.contains('recommended'),
        chosen:n.dataset.chosen==='true',disabled:n.disabled,fill:css(n).backgroundColor,ink:css(n).color,edge:css(n).borderLeftColor,rail:parseFloat(css(n).borderLeftWidth)>parseFloat(css(n).borderRightWidth),
        size:size(n),top:box(n).top,bottom:box(n).bottom,width:box(n).width,height:box(n).height,cut:n.scrollWidth>n.clientWidth+1})),
      statusRail:parseFloat(css(card.querySelector('.decision-status')).borderLeftWidth),
      wide:document.documentElement.scrollWidth>innerWidth
    };
  });

  for(const size of SIZES){
    const at=size.join('x');
    test('the question leads, one recommendation, secondary actions together at '+at,async()=>{
      const {page,posts,shot,done}=await open(size,heading);
      await shot('idle');
      const seen=await look(page),options=seen.buttons.filter(b=>b.action==='choose'),other=seen.buttons.filter(b=>b.action!=='choose');
      assert.deepEqual(options.map(b=>b.text),headingLabels,'every option in full, with nothing added');
      assert.equal(seen.words,1,'the card says recommended once');
      assert.deepEqual(options.map(b=>b.recommended),[true,false,false]);
      assert.equal(new Set(options.map(b=>b.fill+b.ink)).size,1,'before a tap no option looks selected');
      assert.notEqual(options[0].edge,options[1].edge,'the recommended option keeps a quiet mark');
      assert.deepEqual(seen.buttons.map(b=>b.rail),[true,false,false,false,false],'only that mark is a rail');
      assert.equal(seen.statusRail,0,'an idle status has no rail');
      assert.ok(seen.question.size>Math.max(...seen.buttons.map(b=>b.size)),'the question is the largest text');
      assert.equal(seen.question.cut,false,'the question shows in full');
      assert.ok(seen.question.top<options[0].top);
      assert.deepEqual(other.map(b=>[b.text,b.disabled]),[['Later',false],['Comment',true]]);
      assert.equal(other[0].top,other[1].top,'Later and Comment share a row');
      assert.ok(Math.abs(other[0].width-other[1].width)<1,'and a size');
      assert.ok(other[0].top>Math.max(...options.map(b=>b.bottom)),'below every answer');
      assert.ok(seen.buttons.every(b=>b.height>=48&&!b.cut),'48 px targets with whole labels');
      assert.equal(seen.wide,false,'no horizontal scroll');
      const why=await page.getByRole('button',{name:'Comment',exact:true}).evaluate(n=>n.getAttribute('aria-describedby').split(' ').map(id=>document.getElementById(id)).filter(n=>n.checkVisibility()).map(n=>n.textContent));
      assert.ok(why.some(text=>/^Comment is off/.test(text)),'the reason for the disabled Comment is in sight and read out');
      assert.equal(await page.getByRole('group',{name:'Other actions',exact:true}).getByRole('button').count(),2);
      assert.deepEqual(posts,[]);
      await done();
    });
    test('the selected option is the one that stands out at '+at,async()=>{
      const {page,posts,shot,done}=await open(size,heading);
      // The answer is not the recommended option, so the two marks cannot be confused.
      await page.locator('.decision-choice').nth(1).tap();
      assert.deepEqual(posts,[],'a tap alone sends nothing');
      await page.getByRole('button',{name:'Record this choice',exact:true}).tap();
      await page.locator('.ask[data-choice-state=recorded]').waitFor();
      await shot('recorded');
      const {buttons}=await look(page),chosen=buttons.filter(b=>b.chosen),rest=buttons.filter(b=>!b.chosen);
      assert.deepEqual(chosen.map(b=>b.text),[headingLabels[1]]);
      assert.ok(rest.every(b=>b.fill!==chosen[0].fill&&b.ink!==chosen[0].ink),'only the answer is filled');
      assert.deepEqual(posts.map(p=>p.option),[{index:1,text:headingLabels[1]}],'the full option text is sent');
      await done();
    });
  }

  test('a label that does not say it gets one badge, and a reason that only repeats it is left out',async()=>{
    for(const [options,rec,labels,why] of [
      ['Blue | Green','Blue',['Blue · Recommended','Green'],[]],
      ['Blue | Green','Green, because it is quiet',['Blue','Green · Recommended'],['Reason: Green, because it is quiet']],
      ['Use the recommended settings | Stop','Use the recommended settings',['Use the recommended settings · Recommended','Stop'],[]],
      ['Blue (not recommended) | Green','Blue (not recommended)',['Blue (not recommended) · Recommended','Green'],[]],
      ['Blue | Green','Ask the owner first',['Blue','Green'],['Recommendation: Ask the owner first']]
    ]){
      const {page,done}=await open(SIZES[0],{title:'Which colour?',options,rec});
      assert.deepEqual(await page.locator('[data-action=choose]').allTextContents(),labels);
      assert.deepEqual(await page.locator('.decision-context').allTextContents(),why);
      await done();
    }
  });

  test('keyboard focus is visible in reading order and reduced motion holds still',async()=>{
    const {page,done}=await open(SIZES[0],heading);
    await page.locator('.record-link').first().focus();
    const order=[];
    for(let i=0;i<4;i++){
      await page.keyboard.press('Tab');
      const now=await page.evaluate(()=>{const n=document.activeElement,s=getComputedStyle(n);return {text:n.textContent,ring:s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>=2};});
      order.push(now.text);assert.ok(now.ring,'focus ring on '+now.text);
    }
    assert.deepEqual(order,[...headingLabels,'Later']);
    assert.equal(await page.evaluate(()=>document.getAnimations().length),0);
    await done();
  });

  test('a card that needs a signature keeps its own layout and stays closed',async()=>{
    const {page,posts,done}=await open(SIZES[1],heading,{curated:true});
    await page.getByText(/^Signing not admitted/).first().waitFor();
    assert.equal(await page.locator('.ask').getAttribute('data-plain-choice'),'false');
    assert.equal(await page.locator('.decision-secondary').count(),0);
    assert.equal(await page.locator('.decision-choice:enabled').count(),0);
    assert.deepEqual(await page.locator('.decision-choice').allTextContents(),[headingLabels[0]+' · Recommended',...headingLabels.slice(1),'Later','Comment']);
    assert.deepEqual(posts,[]);
    await done();
  });
});
