import test from 'node:test';
import assert from 'node:assert/strict';
import {accessSync,constants,existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {extname,resolve,sep} from 'node:path';

const theme=resolve(import.meta.dirname,'../web/theme');
const read=name=>readFile(resolve(theme,name),'utf8');
const PARTS=['rk-frame','rk-cord','rk-elbow','rk-rail','rk-panel','rk-metric','rk-ask','rk-choice','rk-sheet','rk-tabs','rk-table','rk-chart','rk-status'];
const STATES=['ready','waiting','failed','stale','unknown'];
const PAGES=['gallery/index.html','starter.html'];
const classes=html=>new Set([...html.matchAll(/\sclass="([^"]*)"/g)].flatMap(m=>m[1].split(/\s+/)));
const unescape=text=>text.replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');
const flat=text=>text.replace(/\s+/g,' ').replace(/> </g,'><').trim();
// Example pages and held sheets differ from what a reader copies only here.
const asCopied=text=>flat(text.replaceAll(' aria-level="3"','').replaceAll('<dialog open class="rk-sheet gallery-held"','<dialog class="rk-sheet"'));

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
 assert.doesNotMatch(await read('starter.html'),/<script|gallery-/);
});

test('the second palette is token values only and is the last stylesheet',async()=>{
 const css=(await read('tokens-alt.css')).replace(/\/\*[\s\S]*?\*\//g,'').trim();
 assert.match(css,/^:root\s*\{[^{}]*\}$/);
 for(const line of css.slice(css.indexOf('{')+1,-1).split(';').map(l=>l.trim()).filter(Boolean))assert.match(line,/^(?:--[\w-]+|color-scheme)\s*:/);
 const links=[...(await read('gallery/index.html')).matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(links,['../theme.css','gallery.css','../tokens-alt.css']);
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
 const server=createServer(async(req,res)=>{try{const file=resolve(theme,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(theme+sep))throw Error('outside');const body=await readFile(file);res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(body);}catch{res.writeHead(404);res.end();}});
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
   const [navy,daylight,starter]=await Promise.all(['gallery/index.html','gallery/index.html?palette=daylight','starter.html'].map(path=>measure(path,width,height)));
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
   await Promise.all([navy,daylight,starter].map(view=>view.context.close()));
  }));
 }finally{await browser.close();server.close();}
});
