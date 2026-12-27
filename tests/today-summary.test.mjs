// The text around the Needs you cards, on two phone sizes: singular and plural
// counts, one remaining count, one link to the remaining section, and honest
// partial and stale wording. This uses the shipped page markup without its
// scripts. Rows are synthetic; any other request is aborted and fails the test.
// RIKUY_SUMMARY_SCREENSHOTS names a folder for a picture of each state.
import test,{after,before,describe} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {access,constants,mkdir,readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';

const SIZES=[[320,568],[390,844]],web=resolve(import.meta.dirname,'../web'),shots=process.env.RIKUY_SUMMARY_SCREENSHOTS;
const html=(await readFile(resolve(web,'today/home.html'),'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link rel="manifest"[^>]*>/,'');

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

const row=(id,extra)=>({id,item:'https://example.test/item/'+id,revision:3,title:'Synthetic gate '+id,status:'open',priority:1,created:'2026-12-01T00:00:00Z',gates:['human'],...extra});
const gates=n=>Array.from({length:n},(_,i)=>row('gate-'+(i+1),{created:`2026-12-0${i+1}T00:00:00Z`}));
const asks=n=>Array.from({length:n},(_,i)=>row('ask-'+(i+1),{title:'ASK Stiwi: Synthetic question '+(i+1)+'?',created:`2026-11-0${i+1}T00:00:00Z`}));

describe('Needs you summary on a phone',{skip},()=>{
  let server,origin,browser;
  before(async()=>{
    // Serve source directly: other tests rebuild dist while this one runs.
    server=createServer(async(req,res)=>{
      try{
        const name=new URL(req.url,'http://localhost').pathname;
        // The build copies the shared tokens beside the page.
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

  async function open([width,height],rows,{incomplete=false,stale}={}){
    const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:2,isMobile:true,hasTouch:true,reducedMotion:'reduce',locale:'en-US',timezoneId:'UTC'});
    const page=await context.newPage(),failures=[];
    page.on('pageerror',error=>failures.push(error.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin===origin)return route.continue();
      failures.push('blocked '+url.href);return route.abort();
    });
    await page.goto(origin+'/today/');
    const draw=(rows,options={})=>page.evaluate(async({rows,incomplete,stale})=>{
      const view=await import('/today/home-view.mjs');
      view.renderAsks(rows&&{rows,incomplete},rows?null:'offline',Date.parse('2026-12-10T20:00:00Z'),stale);
    },{rows,incomplete:false,...options});
    await draw(rows,{incomplete,stale});
    return {page,draw,shot:name=>shots&&page.screenshot({path:resolve(shots,`${name}-${width}x${height}.png`),fullPage:true}),
      done:async()=>{await context.close();assert.deepEqual(failures,[]);}};
  }
  const look=page=>page.evaluate(()=>{
    const text=selector=>[...document.querySelectorAll(selector)].map(n=>n.textContent);
    const panel=document.querySelector('[data-layout-panel=needs-you]'),rest=document.getElementById('remaining-decisions');
    return {
      status:document.getElementById('asks-status').textContent,
      heading:document.getElementById('h-remaining').textContent,
      notes:text('#ask-top > p'),
      links:text('a[href="#remaining-decisions"]'),
      inspect:[...panel.querySelectorAll('[data-inspect]:not(#trends *)'),...rest.querySelectorAll('[data-inspect]')].map(n=>n.dataset.inspect),
      counts:(panel.textContent+rest.textContent).match(/\d+ (?:more|other) decisions?/g)??[],
      featured:[...document.querySelectorAll('#ask-top .ask')].map(n=>n.dataset.item),
      remaining:[...document.querySelectorAll('#asks .ask')].map(n=>n.dataset.item),
      wide:document.documentElement.scrollWidth>innerWidth
    };
  });

  const NONE='No featured questions. ',EMPTY='Nothing is waiting on you in the verified board.';
  const cases=[
    {name:'nothing',rows:[],status:'0 asks · questions and work waiting for you',heading:'No other decisions',notes:[EMPTY],links:[]},
    {name:'one gate',rows:gates(1),status:'1 ask · questions and work waiting for you',heading:'1 other decision',notes:[NONE+'Go to the decision ↓'],links:['Go to the decision ↓']},
    {name:'many gates',rows:gates(8),status:'8 asks · questions and work waiting for you',heading:'8 other decisions',notes:[NONE+'Go to the decisions ↓'],links:['Go to the decisions ↓']},
    {name:'one question',rows:asks(1),status:'1 ask · 1 featured · questions and work waiting for you',heading:'No other decisions',notes:[],links:[]},
    {name:'questions and one gate',rows:[...gates(1),...asks(2)],status:'3 asks · 1 featured · 2 more ↓ · questions and work waiting for you',heading:'2 other decisions',notes:[],links:['2 more ↓']},
    {name:'questions and many more',rows:[...gates(6),...asks(5)],status:'11 asks · 1 featured · 10 more ↓ · questions and work waiting for you',heading:'10 other decisions',notes:[],links:['10 more ↓']}
  ];
  for(const size of SIZES){
    const at=size.join('x');
    for(const {name,rows,status,heading,notes,links} of cases)test(`${name} at ${at}`,async()=>{
      const {page,shot,done}=await open(size,rows);
      await shot(name.replaceAll(' ','-'));
      const seen=await look(page),featured=rows.filter(r=>r.title.startsWith('ASK')).map(r=>r.id),gated=rows.filter(r=>!r.title.startsWith('ASK')).map(r=>r.id);
      assert.ok(seen.status.startsWith(status),seen.status);
      assert.equal(seen.heading,heading);
      assert.deepEqual(seen.notes,notes);
      assert.deepEqual(seen.links,links,'at most one link to the remaining section');
      assert.equal(seen.counts.length,/^\d/.test(heading)?1:0,'the remaining count is shown once');
      assert.deepEqual(seen.inspect,['asks',...(featured.length?['featured']:[]),'remaining']);
      assert.deepEqual(seen.featured,featured.slice(0,1));
      assert.deepEqual(seen.remaining,[...featured.slice(1),...gated],'every other row stays listed, in order');
      assert.equal(seen.wide,false,'no horizontal scroll');
      await done();
    });

    test('the keyboard reaches the section, its evidence and back at '+at,async()=>{
      const {page,done}=await open(size,[...gates(6),...asks(3)]);
      const link=page.getByRole('link',{name:'8 more decisions'});
      assert.match(await page.locator('#ask-order').innerText(),/We feature the highest-ranked direct question first\. All other questions and work follow in priority order\./);
      if(size[0]<600)assert.ok((await link.boundingBox()).height>=24);
      await link.focus();
      assert.ok(await link.evaluate(n=>{const s=getComputedStyle(n);return s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>=2;}),'focus ring on the link');
      await page.keyboard.press('Enter');
      const top=await page.locator('#remaining-decisions').evaluate(n=>n.getBoundingClientRect().top);
      assert.ok(top>=-1&&top<size[1]/2,'the section is in view, top '+top);
      await page.keyboard.press('Tab');
      const count=page.getByRole('button',{name:'8 other decisions · Inspect Other decisions'});
      assert.ok(await count.evaluate(n=>n===document.activeElement),'the next stop is the section count');
      await page.keyboard.press('Enter');
      const proof=page.locator('dialog.evidence');
      assert.deepEqual(await proof.locator('article h3').allTextContents(),[...asks(3).slice(1),...gates(6)].map(r=>r.title));
      await page.keyboard.press('Escape');
      assert.ok(await count.evaluate(n=>n===document.activeElement),'focus returns to the count');
      await done();
    });
  }

  test('a partial or stale read never claims that nothing is waiting',async()=>{
    const {page,draw,done}=await open(SIZES[0],[],{incomplete:true});
    let seen=await look(page);
    assert.match(seen.status,/^0 asks · .* · coverage incomplete · checked Dec 10(?: 2026)?, 20:00 UTC/);
    assert.match(seen.status,/Counts cover shown asks only.*400 gate facts, 300 title matches and 25 title-only asks.*Additional asks UNKNOWN/);
    assert.deepEqual(seen.notes,['No asks in this partial read. More may be waiting on you.']);
    assert.equal(seen.heading,'No other decisions in this partial read');
    await page.locator('[data-inspect=remaining]').tap();
    assert.match(await page.locator('dialog.evidence').textContent(),/Partial · coverage incomplete\. Additional items UNKNOWN\./);
    await page.keyboard.press('Escape');

    await draw([],{stale:'live read failed'});
    seen=await look(page);
    assert.deepEqual(seen.notes,['Nothing was waiting on you at the last successful read.']);

    await draw(gates(1),{incomplete:true,stale:'live read failed'});
    seen=await look(page);
    assert.match(seen.status,/^1 ask · .* · coverage incomplete · /);
    assert.equal(seen.heading,'1 other decision');
    await page.locator('[data-inspect=remaining]').tap();
    assert.match(await page.locator('dialog.evidence').textContent(),/STALE · last successful read.*Partial · coverage incomplete/s);
    await page.keyboard.press('Escape');

    // A failed first read leaves no count and no link from the read before it.
    await draw(null);
    seen=await look(page);
    assert.equal(seen.status,'Live asks · count unavailable');
    assert.equal(seen.heading,'Other decisions');
    assert.deepEqual([seen.links,seen.counts,seen.inspect],[[],[],[]]);
    await done();
  });
});
