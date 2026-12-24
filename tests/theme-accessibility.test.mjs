// The shared sheet and tabs in a real browser, using the markup README.md
// gives to pages: the answer stays readable on a short screen with large text,
// Enter never confirms by accident, and the current tab is marked without
// relying on colour. The page is synthetic; any other request is aborted.
// RIKUY_THEME_SCREENSHOTS names a folder for a picture of each state.
import test,{after,before,describe} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {access,constants,mkdir,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const folder=resolve(import.meta.dirname,'../web/theme'),shots=process.env.RIKUY_THEME_SCREENSHOTS;
const readme=await readFile(resolve(folder,'README.md'),'utf8');
const example=pattern=>{const found=pattern.exec(readme);assert.ok(found,`README example ${pattern}`);return found[0];};
const dialog=example(/<dialog class="rk-sheet"[\s\S]*?<\/dialog>/),links=example(/<nav class="rk-rail rk-tabs"[\s\S]*?<\/nav>/);
const ANSWER='Run the example export on Thursday at 22:00',LONG='Move the example export to Thursday evening. '.repeat(20)+'Start it at 22:00';
const buttons=`<div class="rk-tabs" role="tablist" aria-label="Panels"><button role="tab" aria-selected="false">One</button><button role="tab" aria-selected="true">Two</button></div>`;
const html=({alt,text,body})=>`<!doctype html><html lang="en" style="${text}"><meta charset="utf-8"><title>Synthetic theme page</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/theme.css">
${alt?'<link rel="stylesheet" href="/tokens-alt.css">':''}<body class="rk-frame"><main>${body}</main></body></html>`;
const sheet=(sheet=dialog,answer=ANSWER)=>`<button class="rk-choice" id="open" type="button" onclick="document.querySelector('dialog').showModal()">Open</button>
${sheet.replace(/<blockquote>[^<]*/,`<blockquote>${answer}`)}`;
const PALETTES=[['console',false],['daylight',true]];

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

describe('shared sheet and tabs',{skip},()=>{
  let server,origin,browser;
  const pages=new Map();
  before(async()=>{
    server=createServer(async(req,res)=>{
      const name=new URL(req.url,'http://localhost').pathname.slice(1);
      if(pages.has(name)){res.setHeader('Content-Type','text/html');return res.end(pages.get(name));}
      if(!['theme.css','tokens.css','tokens-alt.css'].includes(name)){res.writeHead(404);return res.end();}
      res.setHeader('Content-Type','text/css');res.end(await readFile(resolve(folder,name)));
    });
    await new Promise(done=>server.listen(0,'127.0.0.1',done));
    origin=`http://127.0.0.1:${server.address().port}`;
    browser=await chromium.launch({executablePath});
    if(shots)await mkdir(shots,{recursive:true});
  });
  after(async()=>{await browser?.close();server?.closeAllConnections();await new Promise(done=>server?server.close(done):done());});

  async function open(t,{width=390,height=844,alt=false,text='',body,forcedColors='none',isMobile=false}){
    const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce',forcedColors,isMobile});
    t.after(()=>context.close());
    const page=await context.newPage(),failures=[];
    page.on('pageerror',error=>failures.push(error.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin){failures.push('blocked '+url.href);return route.abort();}
      return route.continue();
    });
    const name=`page-${pages.size}`;pages.set(name,html({alt,text,body}));
    await page.goto(`${origin}/${name}`);
    t.after(()=>assert.deepEqual(failures,[]));
    return page;
  }
  const shot=async(page,name)=>{if(shots)await page.screenshot({path:resolve(shots,name+'.png')});};
  // Lines of an element that are off the screen, clipped or under something else.
  const hiddenLines=(page,selector)=>page.locator(selector).evaluate(node=>{
    const range=document.createRange();range.selectNodeContents(node);
    return [...range.getClientRects()].filter(r=>r.width&&r.height).filter(r=>[r.top+2,r.bottom-2].some(y=>{
      const hit=document.elementFromPoint(r.left+r.width/2,y);return !hit||!node.contains(hit);
    })).map(r=>`${Math.round(r.top)}-${Math.round(r.bottom)}`);
  });
  const focused=page=>page.evaluate(()=>document.activeElement.textContent.trim());

  // Large text by three routes: a larger root size, page zoom (which halves the
  // viewport) and a phone's own text scaling, which leaves rem unchanged.
  const VIEWS=[
    ['phone',{width:390,height:844}],
    ['short phone',{width:320,height:568}],
    ['short phone, 200% root text',{width:320,height:568,text:'font-size:200%'}],
    ['short phone, 200% text scaling',{width:320,height:568,text:'-webkit-text-size-adjust:200%;text-size-adjust:200%',isMobile:true}],
    ['phone, 200% root text',{width:390,height:844,text:'font-size:200%'}],
    ['landscape phone',{width:568,height:320}],
    ['desktop at 200% zoom',{width:640,height:400}],
    ['desktop',{width:1280,height:800}],
  ];
  for(const [palette,alt] of PALETTES)for(const [name,view] of VIEWS)test(`the answer is readable when the sheet opens: ${palette}, ${name}`,async t=>{
    const page=await open(t,{...view,alt,body:sheet()});
    await page.focus('#open');await page.keyboard.press('Enter');
    await shot(page,`sheet-${palette}-${name.replace(/\W+/g,'-')}`);
    assert.equal(await focused(page),'Go back');
    assert.deepEqual(await hiddenLines(page,'dialog blockquote'),[],'answer lines hidden on opening');
    // Everything else can be scrolled to, and nothing covers it there.
    for(const part of ['h2','p','blockquote','[value="cancel"]','[value="confirm"]']){
      await page.locator(`dialog ${part}`).evaluate(node=>node.scrollIntoView({block:'nearest'}));
      assert.deepEqual(await hiddenLines(page,`dialog ${part}`),[],`${part} stays hidden`);
    }
    assert.equal(await page.evaluate(()=>{const d=document.querySelector('dialog');return d.scrollWidth-d.clientWidth;}),0,'no sideways scroll');
  });

  for(const [name,view] of VIEWS)test(`an answer longer than the sheet can be read to its end: ${name}`,async t=>{
    const page=await open(t,{...view,body:sheet(dialog,LONG)});
    await page.focus('#open');await page.keyboard.press('Enter');
    await shot(page,`sheet-long-${name.replace(/\W+/g,'-')}`);
    assert.equal(await focused(page),'Go back');
    assert.deepEqual(await hiddenLines(page,'dialog [value="cancel"]'),[],'the focused button shows');
    // Scroll by hand from the top: every line is clear of the actions somewhere.
    const {unseen,ends,scrolls}=await page.locator('dialog').evaluate(async node=>{
      const quote=node.querySelector('blockquote'),range=document.createRange();range.selectNodeContents(quote);
      const seen=new Set();let total=0;
      for(let top=0;top<=node.scrollHeight;top+=40){
        node.scrollTop=top;const lines=[...range.getClientRects()];total=lines.length;
        lines.forEach((r,i)=>{if([r.top+2,r.bottom-2].every(y=>quote.contains(document.elementFromPoint(r.left+r.width/2,y))))seen.add(i);});
      }
      return {scrolls:node.scrollHeight>node.clientHeight,unseen:total-seen.size,ends:Math.ceil(node.scrollTop+node.clientHeight)>=node.scrollHeight};
    });
    assert.ok(scrolls,'the example is long enough');assert.equal(unseen,0,'answer lines never shown');assert.ok(ends,'the sheet scrolls to its end');
  });

  test('Enter, Enter goes back; confirming takes a deliberate move',async t=>{
    const page=await open(t,{body:sheet()});
    const state=()=>page.evaluate(()=>{const d=document.querySelector('dialog');return [d.open,d.returnValue];});
    await page.focus('#open');await page.keyboard.press('Enter');
    assert.deepEqual(await state(),[true,'']);
    await page.keyboard.press('Enter');
    assert.deepEqual(await state(),[false,'cancel']);
    assert.equal(await focused(page),'Open','focus returns');
    await page.keyboard.press('Enter');await page.keyboard.press('Escape');
    assert.equal((await state())[0],false);assert.notEqual((await state())[1],'confirm');
    assert.equal(await focused(page),'Open','focus returns after Escape');
    await page.keyboard.press('Enter');await page.keyboard.press('Tab');
    assert.equal(await focused(page),'Confirm');
    await page.keyboard.press('Enter');
    assert.deepEqual(await state(),[false,'confirm']);
    // Opened again as README.md says, Escape leaves no earlier answer behind.
    await page.evaluate(()=>{document.querySelector('dialog').returnValue='';});
    await page.keyboard.press('Enter');await page.keyboard.press('Escape');
    assert.deepEqual(await state(),[false,'']);
  });

  test('Enter in a field inside the sheet does not confirm',async t=>{
    const page=await open(t,{body:sheet(dialog.replace(/(<form[^>]*>)/,'$1<input aria-label="Note">'))});
    await page.click('#open');await page.focus('dialog input');await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>document.querySelector('dialog').returnValue),'cancel');
  });

  const bars=page=>page.locator('.rk-tabs>*').evaluateAll(nodes=>nodes.map(node=>{
    const style=getComputedStyle(node),probe=document.createElement('i');
    const colour=value=>{probe.style.cssText=`forced-color-adjust:none;color:${value}`;document.body.append(probe);const c=getComputedStyle(probe).color;probe.remove();return c;};
    return {current:node.matches('[aria-current="page"],[aria-selected="true"]'),ink:style.color,bar:style.borderBottomColor,width:parseFloat(style.borderBottomWidth),
      cord:colour('var(--c-cord)'),live:colour('var(--c-live)'),canvas:colour('Canvas'),clear:'rgba(0, 0, 0, 0)'};
  }));
  for(const [palette,alt] of PALETTES)test(`the current tab is cord, not the verified colour: ${palette}`,async t=>{
    const page=await open(t,{alt,body:links+buttons}),tabs=await bars(page);
    await shot(page,`tabs-${palette}`);
    assert.equal(tabs.filter(tab=>tab.current).length,2);
    for(const tab of tabs){
      assert.notEqual(tab.ink,tab.live);
      if(tab.current)assert.deepEqual([tab.ink,tab.bar],[tab.cord,tab.cord]);
      else{assert.equal(tab.bar,tab.clear);assert.notEqual(tab.ink,tab.cord);}
    }
  });

  for(const colorScheme of ['light','dark'])for(const [palette,alt] of PALETTES)test(`forced ${colorScheme} colours leave a bar under the current tab only: ${palette}`,async t=>{
    const page=await open(t,{alt,body:links+buttons,forcedColors:'active'});
    await page.emulateMedia({colorScheme});
    assert.ok(await page.evaluate(()=>matchMedia('(forced-colors:active)').matches));
    await shot(page,`tabs-forced-${colorScheme}-${palette}`);
    for(const tab of await bars(page)){
      if(tab.current){assert.notEqual(tab.bar,tab.canvas);assert.ok(tab.width>3,'the bar shows below a focus ring');}
      else assert.equal(tab.bar,tab.canvas);
    }
    await page.locator('.rk-tabs [aria-current="page"]').focus();await shot(page,`tabs-forced-${colorScheme}-${palette}-focus`);
  });
});
