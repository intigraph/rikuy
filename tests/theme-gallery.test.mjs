import test from 'node:test';
import {buildRelease,createStarter} from '../scripts/package-theme.mjs';
import assert from 'node:assert/strict';
import {accessSync,constants,existsSync} from 'node:fs';
import {cp,mkdtemp,readFile,rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {extname,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

// The starter lives beside the theme folder, as a copy of it does.
const web=resolve(import.meta.dirname,'../web'),theme=resolve(web,'theme');
const read=name=>readFile(resolve(theme,name),'utf8');
const PARTS=['rk-frame','rk-cord','rk-elbow','rk-rail','rk-panel','rk-metric','rk-ask','rk-choice','rk-sheet','rk-tabs','rk-table','rk-chart','rk-status'];
const STATES=['ready','waiting','failed','stale','unknown'];
const PAGES=['gallery/index.html','../starter.html'];
const classes=html=>new Set([...html.matchAll(/\sclass="([^"]*)"/g)].flatMap(m=>m[1].split(/\s+/)));
const unescape=text=>text.replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');
const flat=text=>text.replace(/\s+/g,' ').replace(/> </g,'><').trim();
// Example pages and held sheets differ from what a reader copies only here.
const asCopied=text=>flat(text.replaceAll(' aria-level="3"','').replaceAll(' autofocus','').replaceAll('type="button" value=','value=').replaceAll('<dialog open class="rk-sheet gallery-held"','<dialog class="rk-sheet"'));

test('the shared package is present, so nothing below can pass without it',()=>{
 for(const name of ['theme.css','tokens.css','tokens-alt.css'])assert.ok(existsSync(resolve(theme,name)),`web/theme/${name} is missing`);
});

test('every part is shown in all five states with guidance and HTML to copy',async()=>{
 const html=await read('gallery/index.html');
 const sections=[...html.matchAll(/<section class="rk-panel" id="[\w-]+" data-part="([^"]+)"[\s\S]*?(?=<section class="rk-panel" id="[\w-]+" (?:data-part|aria-labelledby)=)/g)];
 assert.deepEqual(sections.flatMap(m=>m[1].split(' ')).sort(),[...PARTS].sort());
 for(const [section,part] of sections){
  const live=section.split('<details>')[0];
  for(const state of STATES)assert.match(live,new RegExp(`data-state="${state}"`),`${part} has no ${state} example`);
  assert.match(section,/<dt>Use it<\/dt><dd>[^<]/,`${part} has no usage`);
  assert.match(section,/<dt>Common mistakes<\/dt><dd>[^<]/,`${part} has no misuse`);
  const code=unescape(section.match(/<pre class="gallery-code"[^>]*><code>([\s\S]*?)<\/code>/)[1]);
  const shown=asCopied(live);
  for(const piece of part==='rk-choice'?code.split('\n'):[code])assert.ok(shown.includes(asCopied(piece)),`${part} HTML differs from its example`);
 }
});

test('the pages use only classes that the theme defines',async()=>{
 const css=await read('theme.css'),own=await read('gallery/gallery.css');
 for(const page of PAGES)for(const name of classes(await read(page))){
  if(name.startsWith('gallery-'))assert.equal(page,'gallery/index.html',`${name} belongs to the gallery only`);
  else{assert.match(name,/^rk-/);assert.match(css,new RegExp(`\\.${name}(?![\\w-])`),`${name} is not in theme.css`);}
 }
 // The gallery sheet places things. It never restyles a part.
 assert.doesNotMatch(own,/\.rk-|#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(|color\s*:|background|font-family|url\(|@import/i);
});

test('no page has its own styles, a remote address or a missing file',async()=>{
 for(const page of PAGES){
  const html=await read(page);
  assert.doesNotMatch(html,/<style|\sstyle="|https?:|(?:src|href)="\/\//,page);
  for(const [,target] of html.matchAll(/<(?:link|script|a|img)\b[^>]*?(?:href|src)="([^"]+)"/g)){
   if(target.startsWith('data:'))continue;
   if(target.startsWith('#'))assert.ok(html.includes(`id="${target.slice(1)}"`),`${page} has no ${target}`);
   else assert.ok(existsSync(resolve(theme,page,'..',target)),`${page} links missing ${target}`);
  }
  const ids=[...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length,`${page} repeats an id`);
 }
 assert.doesNotMatch(await read('../starter.html'),/<script|gallery-/);
});

test('the second palette is token values only and is the last stylesheet',async()=>{
 const css=(await read('tokens-alt.css')).replace(/\/\*[\s\S]*?\*\//g,'').trim();
 assert.match(css,/^:root\s*\{[^{}]*\}$/);
 for(const line of css.slice(css.indexOf('{')+1,-1).split(';').map(l=>l.trim()).filter(Boolean))assert.match(line,/^(?:--[\w-]+|color-scheme)\s*:/);
 const links=[...(await read('gallery/index.html')).matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(links,['../theme.css','gallery.css','../tokens-alt.css']);
});

test('every sheet offers Go back first, with the first focus',async()=>{
 const html=await read('gallery/index.html');
 const sheets=[...html.split('id="parts"')[0].matchAll(/<dialog [\s\S]*?<\/dialog>/g)].map(m=>m[0]);
 sheets.push(unescape(html.match(/aria-label="HTML for confirm sheet"><code>([\s\S]*?)<\/code>/)[1]));
 assert.equal(sheets.length,4);
 for(const sheet of sheets){
  const buttons=[...sheet.matchAll(/<button [^>]*>/g)].map(m=>m[0]);
  assert.match(buttons[0],/value="cancel" autofocus>/);
  assert.match(buttons[1],/value="confirm" data-confirm="true">/);
 }
});

test('state charts give every value, and the words fit both palettes',async()=>{
 const html=await read('gallery/index.html'),charts=[...unescape(html).matchAll(/<svg viewBox="0 0 252 118"[^>]*aria-label="Files saved[^"]*"[\s\S]*?<\/svg>/g)].map(m=>m[0]);
 assert.equal(charts.length,6,'five states and the HTML to copy');
 for(const chart of charts){
  const bars=[...chart.matchAll(/<rect data-state="(\w+)"[^>]* x="(\d+)" y="\d+" width="22" height="(\d+)"/g)];
  assert.equal(bars.length,7);
  for(const [,state,x,height] of bars)assert.match(chart,state==='unknown'?/<text [^>]*>Unknown<\/text>/:new RegExp(`<text x="${+x+11}" y="\\d\\d?" text-anchor="middle">${height/10}</text>`));
 }
 // A colour name is true in one palette only. The two palette buttons may use theirs.
 for(const page of PAGES)assert.doesNotMatch((await read(page)).replace(/<button [^>]*data-palette[^\n]*/g,''),/\b(?:cream|navy|amber|teal|coral)\b/i,page);
});

// Layout needs a browser. CI must have one; elsewhere a missing one is a named skip.
async function launch(){
 const {chromium}=await import('playwright');
 const executablePath=process.env.RIKUY_BROWSER_EXECUTABLE||chromium.executablePath();
 accessSync(executablePath,constants.X_OK);
 return chromium.launch({executablePath});
}

test('both palettes fit a phone and a desktop with the same layout',async t=>{
 let browser;
 try{browser=await launch();}
 catch(error){if(process.env.CI)throw error;return t.skip('layout not checked: no browser available');}
 const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
 const server=createServer(async(req,res)=>{try{const file=resolve(web,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(web+sep))throw Error('outside');const body=await readFile(file);res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(body);}catch{res.writeHead(404);res.end();}});
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 const origin=`http://127.0.0.1:${server.address().port}`;
 const measure=async(path,width,height)=>{
  const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce'}),page=await context.newPage(),problems=[];
  page.on('pageerror',e=>problems.push(e.message));
  page.on('response',r=>{if(r.status()>=400)problems.push(`${r.status()} ${r.url()}`);});
  await page.route('**/*',route=>{if(new URL(route.request().url()).origin===origin)return route.continue();problems.push('nonlocal '+route.request().url());return route.abort();});
  await page.goto(`${origin}/${path}`);
  const result=await page.evaluate(()=>{
   const root=document.documentElement,seen=e=>e.getClientRects().length>0,all=[...document.querySelectorAll('body *')].filter(seen);
   return {
    overflow:root.scrollWidth-root.clientWidth,
    short:all.filter(e=>e.matches('button,summary,.rk-choice,.rk-tabs>a')&&e.getBoundingClientRect().height<47.5).map(e=>e.textContent.trim()),
    tiny:all.filter(e=>[...e.childNodes].some(n=>n.nodeType===3&&n.data.trim())).filter(e=>parseFloat(getComputedStyle(e).fontSize)*(e.ownerSVGElement?e.getScreenCTM().a:1)<11.9).map(e=>e.textContent.trim()),
    moving:document.getAnimations().length,
    field:getComputedStyle(document.body).backgroundColor,
    // The tick moves between the two palette buttons, so only they may differ.
    boxes:all.filter(e=>!e.closest('[data-palette]')).map(e=>{const b=e.getBoundingClientRect();return [b.x,b.y,b.width,b.height].map(Math.round).join();}).join(' '),
   };
  });
  return {page,context,problems,...result};
 };
 try{
  await Promise.all([[320,700],[390,844],[1280,850]].map(async([width,height])=>{
   const [navy,daylight,starter]=await Promise.all(['theme/gallery/index.html','theme/gallery/index.html?palette=daylight','starter.html'].map(path=>measure(path,width,height)));
   for(const [name,view] of Object.entries({navy,daylight,starter})){
    const at=`${name} at ${width}`;
    assert.deepEqual(view.problems,[],at);
    assert.equal(view.overflow,0,`${at} scrolls sideways`);
    assert.deepEqual(view.short,[],`${at} has controls under 48px`);
    assert.deepEqual(view.tiny,[],`${at} has text under 12px`);
    assert.equal(view.moving,0,`${at} moves although less motion was asked for`);
   }
   assert.notEqual(navy.field,daylight.field);
   assert.ok(navy.boxes===daylight.boxes,`the palette moved something at ${width}`);
   // The keyboard can reach the question, and the outline is visible there.
   const choice=navy.page.locator('[commandfor="confirm-tonight"]');
   for(let i=0;i<8&&!await choice.evaluate(e=>e===document.activeElement);i++)await navy.page.keyboard.press('Tab');
   assert.notEqual(await choice.evaluate(e=>getComputedStyle(e).outlineStyle),'none');
   assert.equal(await choice.evaluate(e=>e===document.activeElement),true);
   await navy.page.keyboard.press('Enter');
   assert.equal(await navy.page.locator('#confirm-tonight').evaluate(e=>e.open),true,'the confirm sheet opens');
   const box=await navy.page.locator('#confirm-tonight').boundingBox();
   assert.ok(box.x>=0&&box.x+box.width<=width&&box.y+box.height<=height+1,`the sheet fits at ${width}`);
   // Enter twice goes back. It never confirms.
   for(const view of [navy,daylight]){
    const sheet=view.page.locator('#confirm-tonight');
    if(view===daylight){await view.page.locator('[commandfor="confirm-tonight"]').focus();await view.page.keyboard.press('Enter');}
    assert.equal(await view.page.evaluate(()=>document.activeElement.textContent),'Go back');
    await view.page.keyboard.press('Enter');
    assert.deepEqual(await sheet.evaluate(e=>[e.open,e.returnValue]),[false,'cancel']);
    // The held examples stay open, whatever is pressed in them.
    const held=view.page.locator('.gallery-held');
    for(const button of await held.locator('button').all()){await button.click();await button.press('Enter');}
    assert.equal(await held.evaluateAll(all=>all.filter(e=>e.open).length),5,`held sheets at ${width}`);
    // The marked tab follows the view, a part inside it, and the Back button.
    const current=()=>view.page.locator('nav[aria-label="Gallery"] [aria-current="page"]').allTextContents();
    const follows=async name=>{for(let i=0;i<40&&(await current()).join()!==name;i++)await view.page.waitForTimeout(25);assert.deepEqual(await current(),[name]);};
    await follows('Overview');
    await view.page.click('nav[aria-label="Gallery"] a[href="#starter"]');await follows('Starter');
    await view.page.click('nav[aria-label="Parts"] a[href="#part-chart"]');await follows('Parts');
    await view.page.goBack();await follows('Starter');
    const clash=await view.page.evaluate(()=>[...document.querySelectorAll('.rk-chart svg')].filter(svg=>{
     const boxes=[...svg.querySelectorAll('text')].map(e=>e.getBoundingClientRect()),edge=svg.getBoundingClientRect();
     return boxes.some((a,i)=>a.left<edge.left-1||a.right>edge.right+1||boxes.some((b,j)=>j>i&&a.left<b.right+4&&b.left<a.right+4&&a.top<b.bottom-1&&b.top<a.bottom-1));
    }).length);
    assert.equal(clash,0,`chart labels touch at ${width}`);
   }
   await Promise.all([navy,daylight,starter].map(view=>view.context.close()));
  }));
 }finally{await browser.close();server.close();}
});

test('a renamed copy of the starter beside a copied theme folder has its styles',async t=>{
 let browser;
 try{browser=await launch();}
 catch(error){if(process.env.CI)throw error;return t.skip('copy not checked: no browser available');}
 const site=await mkdtemp(resolve(tmpdir(),'theme-copy-'));
 try{
  await cp(theme,resolve(site,'theme'),{recursive:true});
  await cp(resolve(web,'starter.html'),resolve(site,'my-page.html'));
  const {archive,release}=buildRelease({source:theme,out:resolve(site,'packages'),version:'1.0.0'});
  const pinned=createStarter({release:archive,version:'1.0.0',bundle:release.manifest.bundle,
   tag:'rikuy-v1.0.0',commit:'a'.repeat(40),out:resolve(site,'another page')});
  const styled=async(page,at,count=1)=>{
   const seen=await page.evaluate(()=>({
    field:getComputedStyle(document.body).backgroundColor,sheets:document.styleSheets.length,
    fieldValue:getComputedStyle(document.documentElement).getPropertyValue('--c-field').trim(),
    heights:[...document.querySelectorAll('button,.rk-tabs>a')].map(e=>e.getBoundingClientRect().height)}));
   const [r,g,b]=seen.fieldValue.match(/[0-9a-f]{2}/gi).map(v=>parseInt(v,16));
   assert.equal(seen.field,`rgb(${r}, ${g}, ${b})`,`${at} has no theme colours`);
   assert.equal(seen.sheets,count);
   assert.equal(seen.heights.length,4);
   assert.ok(seen.heights.every(h=>h>=47.5),`${at} has controls of ${seen.heights} px`);
  };
  for(const viewport of [{width:390,height:844},{width:1280,height:850}]){
   const context=await browser.newContext({viewport,offline:true,reducedMotion:'reduce'}),page=await context.newPage(),failed=[];
   page.on('requestfailed',r=>failed.push(r.url()));
   // As files, with no server: the copy, then the link that the gallery gives.
   await page.goto(pathToFileURL(resolve(site,'my-page.html')).href);
   await styled(page,'the copy');
   await page.goto(pathToFileURL(pinned.page).href);
   await styled(page,'pinned starter',release.manifest.styles.length);
   assert.deepEqual(await page.locator('link[rel=stylesheet]').evaluateAll(links=>links.map(l=>l.getAttribute('href'))),
    release.manifest.styles.map(file=>'./theme/'+release.name+'/'+file));
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),viewport.width);
   await page.goto(pathToFileURL(resolve(theme,'gallery/index.html')).href);
   await page.click('#starter ol a');
   await page.waitForURL(/\/starter\.html$/);
   await styled(page,'the linked starter');
   assert.deepEqual(failed,[]);
   await context.close();
  }
 }finally{await browser.close();await rm(site,{recursive:true,force:true});}
});
