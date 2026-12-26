// The metadata line of a Needs you card: no field is cut, priority and the
// reply-by time are in sight, and More shows everything else in place. The page
// is the shipped markup without its scripts, on phone and desktop sizes. Rows
// are synthetic; any other request is aborted and fails the test.
// RIKUY_ASK_METADATA_SCREENSHOTS names a folder for a picture of each state.
import test,{after,before,describe} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {access,constants,mkdir,readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';

const web=resolve(import.meta.dirname,'../web'),shots=process.env.RIKUY_ASK_METADATA_SCREENSHOTS;
const html=(await readFile(resolve(web,'today/home.html'),'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link rel="manifest"[^>]*>/,'');
const NOW=Date.parse('2026-12-10T20:00:00Z');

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

const LONG='Keep the current synthetic arrangement, tell every sample reader why nothing changed, and ask the same question again after the next complete rehearsal.';
const ask=(n,extra)=>({id:'sample-question-'+String(n).padStart(4,'0'),item:'https://example.test/item/sample-question-'+n,revision:3,priority:1,
  title:'ASK Stiwi: May synthetic change '+n+' go ahead?',status:'in_progress',created:'2026-11-01T00:00:00Z',owner:'https://example.test/agent/sample-owner-with-a-long-name',gates:['ask-type'],options:'Go ahead | Wait',rec:'Wait',...extra});
const linked=(n,extra)=>ask(n,{kind:'ask',unblocks:'https://example.test/item/sample-work-'+n,default:LONG,expires:'2026-12-31T12:00:00Z',...extra});
// 85 cards, as on a full board: 49 with long values and 36 with short ones.
// With the one-line meta row this set cut 196 fields at 390 px.
const board=Array.from({length:85},(_,i)=>i<49?(i%2?ask:linked)(i+1,i<2?{priority:0}:{}):
  ask(i+1,{id:'q-'+i,title:'Synthetic gate '+i,status:'open',owner:'https://example.test/agent/ada',created:'2026-12-01T00:00:00Z',gates:['human']}));

describe('Needs you card metadata',{skip},()=>{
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

  async function open([width,height],rows,{zoom=100,css=''}={}){
    const phone=width<600,context=await browser.newContext({viewport:{width,height},deviceScaleFactor:phone?2:1,isMobile:phone,hasTouch:phone,reducedMotion:'reduce',locale:'en-US',timezoneId:'UTC'});
    const page=await context.newPage(),failures=[];
    page.on('pageerror',error=>failures.push(error.message));
    await page.clock.setFixedTime(NOW);
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin===origin)return route.continue();
      failures.push('blocked '+url.href);return route.abort();
    });
    await page.goto(origin+'/today/');
    if(zoom!==100||css)await page.addStyleTag({content:`html{font-size:${zoom}%!important}${css}`});
    const draw=async rows=>{
      await page.evaluate(async rows=>{const view=await import('/today/home-view.mjs');view.renderAsks({rows,incomplete:false},null,Date.now());},rows);
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    };
    await draw(rows);
    return {page,draw,shot:name=>shots&&page.screenshot({path:resolve(shots,`${name}-${width}x${height}.png`)}),
      done:async()=>{await context.close();assert.deepEqual(failures,[]);}};
  }
  // Every metadata field with its visible text, and whether any of it is cut or
  // lies outside its card.
  const look=page=>page.evaluate(()=>({
    wide:document.documentElement.scrollWidth>innerWidth,
    cards:[...document.querySelectorAll('.ask')].map(card=>{
      const edge=card.getBoundingClientRect(),fields={},cut=[];
      for(const n of card.querySelectorAll('.ask-meta > *')){
        if(!n.checkVisibility())continue;
        const name=n.dataset.field??n.className,box=n.getBoundingClientRect();
        fields[name]=n.textContent;
        if(n.scrollWidth>n.clientWidth||box.left<edge.left-.5||box.right>edge.right+.5||box.right>innerWidth+.5)cut.push(name);
      }
      // The buttons borrow height from the text beside them, not from each other.
      const [a,b]=[...card.querySelectorAll('.ask-meta button')].filter(n=>n.checkVisibility()).map(n=>n.getBoundingClientRect());
      if(b&&a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom)cut.push('overlapping buttons');
      return {id:card.dataset.item,fields,cut};
    })
  }));
  const cutFields=seen=>seen.cards.flatMap(card=>card.cut.map(name=>card.id+' '+name));

  for(const size of [[320,568],[390,844],[1280,900]]){
    const at=size.join('x'),phone=size[0]<600;
    test('a full board cuts no field and shows each deadline at '+at,async()=>{
      const {page,shot,done}=await open(size,board);
      await shot('board');
      const first=page.locator('#ask-top .ask').first();
      const work=first.getByRole('button',{name:/^Linked work: sample-work-1$/});
      assert.equal(await work.isVisible(),true);
      assert.equal(await first.locator('.ask-details').getAttribute('open'),null);
      const box=await work.boundingBox(),summary=await first.locator('summary').boundingBox();
      assert.ok(box.height>=24&&box.y+box.height<=size[1]);
      assert.ok(box.x+box.width<=summary.x||box.y+box.height<=summary.y);
      assert.equal(await page.locator('.waiting-work').count(),board.filter(row=>row.kind==='ask').length);
      const seen=await look(page);
      assert.equal(seen.cards.length,85);
      assert.deepEqual(cutFields(seen),[]);
      assert.equal(seen.wide,false,'no horizontal scroll');
      for(const {id,fields} of seen.cards){
        const row=board.find(r=>r.id===id);
        assert.equal(fields.priority,'P'+row.priority);
        assert.equal(fields.expires,row.expires&&'Reply by Dec 31, 12:00 UTC','only a card with a reply-by time shows one');
        assert.equal(fields.owner,row.owner.split('/').at(-1));
        // On a phone More holds the rest, so it must be there.
        assert.equal(fields.id,phone?undefined:id);assert.equal(fields.status,phone?undefined:row.status);
        assert.equal('clamp-more' in fields,phone);
        assert.equal(fields['record-link'],'Open record');
      }
      await done();
    });
  }

  for(const size of [[320,568],[390,844]])test('More shows the outcome and every value in full, by keyboard, at '+size.join('x'),async()=>{
    const row=linked(1,{title:'ASK Stiwi: '+LONG.replace('.','?')+' '+LONG});
    const {page,draw,shot,done}=await open(size,[row]);
    const card=page.locator('.ask'),more=card.locator('.clamp-more');
    await shot('long-closed');
    await more.focus();
    assert.ok(await more.evaluate(n=>{const s=getComputedStyle(n);return s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>=2;}),'focus ring on More');
    await page.keyboard.press('Enter');
    await shot('long-open');
    assert.equal(await more.getAttribute('aria-expanded'),'true');
    const seen=await look(page);
    assert.deepEqual(cutFields(seen),[]);
    assert.equal(seen.cards[0].fields.status,row.status);assert.equal(seen.cards[0].fields.id,row.id);
    const text=await card.evaluate(n=>[...n.querySelectorAll('.q,.decision-why')].map(p=>({text:p.innerText,cut:p.scrollHeight>p.clientHeight+1})));
    assert.ok(text.every(p=>!p.cut));
    assert.ok(text[1].text.includes('If unanswered: '+LONG),'the outcome shows in full');
    // The same row read again keeps the card open.
    await draw([row]);
    assert.equal(await more.getAttribute('aria-expanded'),'true');
    await more.focus();
    await page.keyboard.press('Enter');
    assert.equal((await look(page)).cards[0].fields.id,undefined,'Less puts them away again');
    assert.equal(await more.innerText(),'More');
    await card.locator('.ask-details summary').click();
    assert.deepEqual(await card.locator('.ask-metadata dd').allTextContents(),[LONG,'Dec 31, 12:00 UTC']);
    assert.equal(await card.locator('.ask-metadata time').getAttribute('datetime'),row.expires,'the record keeps the exact deadline');
    await done();
  });

  test('the full consequence precedes choices without expanding the card',async()=>{
    const value=LONG+' '+LONG+' <strong>Last line</strong>';
    const {page,done}=await open([390,844],[linked(1,{default:value})]);
    const card=page.locator('#ask-top .ask');
    assert.equal(await card.locator('.clamp-more').getAttribute('aria-expanded'),'false');
    assert.equal(await card.locator('.reply-default').innerText(),'If unanswered: '+value);
    assert.equal(await card.locator('.reply-default strong').count(),0);
    assert.ok(await card.evaluate(n=>{
      const why=n.querySelector('.decision-why'),buttons=n.querySelector('.decision-actions');
      return why.scrollHeight<=why.clientHeight+1&&why.getBoundingClientRect().bottom<=buttons.getBoundingClientRect().top;
    }));
    await done();
  });

  test('larger text wraps and stays on the page',async()=>{
    // Long values without a break, and glyphs wider than the installed fonts.
    const solid=linked(3,{owner:'https://example.test/agent/'+'o'.repeat(80),id:'sample-'+'9'.repeat(60),title:'ASK Stiwi: '+'q'.repeat(90)});
    for(const [size,zoom] of [[[320,568],200],[[390,844],200],[[390,844],125],[[640,450],200]]){
      const {page,shot,done}=await open(size,[linked(1),solid],{zoom,css:'*{letter-spacing:.08em!important}'});
      await shot('text-'+zoom);
      for(const state of ['closed','open']){
        const seen=await look(page);
        assert.deepEqual(cutFields(seen),[],`${state} at ${size} and ${zoom}%`);
        assert.equal(seen.wide,false,`no horizontal scroll, ${state} at ${size} and ${zoom}%`);
        assert.ok(seen.cards.every(c=>c.fields.expires&&c.fields.priority));
        for(const more of await page.locator('.clamp-more:visible').all())await more.click();
      }
      await done();
    }
  });

  test('the words say when the reply-by time has passed, also on a kept card',async()=>{
    const row=linked(1,{expires:'2026-12-10T21:00:00Z'});
    const {page,draw,shot,done}=await open([390,844],[row,linked(2,{expires:'2026-12-09T12:00:00Z'}),linked(3,{expires:'2027-01-02T09:05:00Z'}),linked(4,{expires:'not a time'})]);
    await shot('passed');
    const times=()=>page.locator('[data-field=expires]').allTextContents();
    assert.deepEqual(await times(),['Reply by Dec 10, 21:00 UTC','Reply-by passed Dec 9, 12:00 UTC','Reply by Jan 2 2027, 09:05 UTC','Reply by UNKNOWN']);
    await page.evaluate(()=>{document.querySelector('.ask').dataset.kept='yes';});
    await page.clock.setFixedTime(NOW+3600000);
    await draw([row]);
    assert.equal(await page.locator('.ask').getAttribute('data-kept'),'yes');
    assert.deepEqual(await times(),['Reply-by passed Dec 10, 21:00 UTC']);
    await done();
  });
});
