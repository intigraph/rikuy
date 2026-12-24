// Browser baseline for the offline page. Build first, then run it on its own:
//   npm run build && node scripts/test-offline-browser.mjs
// It loads the built page at three sizes in three states: the public default,
// enabled with no adapter, and a synthetic in-page session. It checks layout,
// controls, keyboard focus, stylesheets and what the page says is unavailable.
// Known failures are listed one by one in KNOWN; anything else fails the run,
// and so does a listed failure that no longer happens.
// Nothing is signed, enrolled or installed, and only the local server is reached.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {chromium} from 'playwright';
const repo=resolve(import.meta.dirname,'..'),root=resolve(repo,'dist');
const shots=process.env.RIKUY_OFFLINE_SCREENSHOTS&&resolve(process.env.RIKUY_OFFLINE_SCREENSHOTS);
if(shots&&(shots+sep).startsWith(repo+sep))throw Error('RIKUY_OFFLINE_SCREENSHOTS must be outside the repository');
if(shots)await mkdir(shots,{recursive:true});
const mime={'.html':'text/html','.css':'text/css','.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
  try{let name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(name==='/favicon.ico'){res.writeHead(204);return res.end();}
    if(name.endsWith('/'))name+='index.html';
    const file=resolve(root,'.'+name);if(!file.startsWith(root+sep))throw Error('outside');
    const body=await readFile(file);res.setHeader('content-type',mime[extname(file)]||'application/octet-stream');res.end(body);}
  catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`;

// 112.5% is the larger phone font the Today checks use. 200% is the text
// resize that WCAG 1.4.4 asks a page to survive.
const SIZES=[
  {name:'390x844',width:390,height:844,font:'100%',phone:true},
  {name:'320x568 at 112.5% text',width:320,height:568,font:'112.5%',phone:true},
  {name:'320x568 at 200% text',width:320,height:568,font:'200%',phone:true},
  {name:'1280x850',width:1280,height:850,font:'100%',phone:false}
];
const TAP=44,RING_CONTRAST=3;
// Faults the page already has, before any restyling. At 200% text a long word
// in a heading does not wrap, so the page scrolls sideways. Buttons are 38 to
// 40px high on a phone, under the 44px tap size the Today checks use. Which
// headings spill depends on the installed system font; this is from Linux Chrome.
// Button and code text has a fixed size, so it ignores a larger text setting.
const SIDEWAYS=['clipping: the page scrolls sideways','clipping: h1 "Decide, even disconnected" is wider than its space'];
const BUTTONS=['Refresh asks','Merge pending decisions','Use the first sample colour','Use the second sample colour','Open retained graph snapshot'];
const INSTALL='Prepare this app for offline use',QUERY='Query cached graph';
const SMALL=BUTTONS.map(name=>`tap size: button "${name}" is under ${TAP}px high`);
const fixed=label=>`text size: ${label} does not grow with the page text`;
const FIXED=[fixed(`button#install-cache "${INSTALL}"`)];
const FIXED_SESSION=[...FIXED,...[...BUTTONS,QUERY].map(name=>fixed(`button "${name}"`)),fixed('pre')];
const KNOWN={
  'default, 320x568 at 112.5% text':FIXED,
  'default, 320x568 at 200% text':[...FIXED,...SIDEWAYS],
  'no adapter, 320x568 at 112.5% text':FIXED,
  'no adapter, 320x568 at 200% text':[...FIXED,...SIDEWAYS],
  'synthetic session, 390x844':SMALL,
  'synthetic session, 320x568 at 112.5% text':[...SMALL,...FIXED_SESSION],
  'synthetic session, 320x568 at 200% text':[...FIXED_SESSION,...SIDEWAYS,
    'clipping: h3 "Synthetic question: which of two sample colours should the example page use?" is wider than its space',
    'clipping: h3 "CONFLICT · Use the first sample colour" is wider than its space']
};

const enabledConfig='export const config=Object.freeze({enabled:true,installCache:false,sourceVersion:null});';
// Stands in for the undelivered adapter. Every call that would sign or send throws.
const syntheticAdapter=`
  const never=()=>{window.__forbidden.push('decision or transport call');throw Error('synthetic session never signs or sends');};
  const ask={id:'synthetic-ask-1',summary:'Synthetic question: which of two sample colours should the example page use?',revision:3,expiresAt:'2099-01-01T00:00:00Z',choices:['Use the first sample colour','Use the second sample colour']};
  const record=(sequence,state,extra)=>({sequence,state,cachedAsk:ask,envelope:{choice:ask.choices[0],askRevision:3,snapshotTx:7,deviceTime:'2026-01-01T00:00:00Z'},...extra});
  export const connect=async()=>({
    identity:{deviceId:'synthetic-device'},
    store:{getSnapshot:async()=>({tx:7,asks:[ask]}),list:async()=>[record(1,'PENDING'),
      record(2,'CONFLICT',{reason:'Synthetic revision changed',current:{...ask,revision:4}}),
      record(3,'MERGED',{receipt:{transactionTx:8,mergedAt:'2026-01-01T00:01:00Z',validTime:'2026-01-01T00:00:00Z'}})]},
    outbox:{transport:{protocol:'quipu-brief-offline-v1',snapshot:never,submit:never,receipt:never},refresh:async()=>{window.__refreshed=(window.__refreshed||0)+1;},flush:async()=>{},decide:never}
  });`;
const NO_ADAPTER='Unavailable · Quipu offline snapshot/enrollment/settlement adapter is not delivered. No online-challenge or unsigned graph-write fallback is permitted.';
const PREVIEW='Offline decision submission is disabled in this source preview.';
const STATES={
  default:{routes:{},status:'Source preview · offline decision admission is not enabled',content:PREVIEW,enabled:[],disabled:[INSTALL]},
  'no adapter':{routes:{'/offline/config.mjs':enabledConfig},status:NO_ADAPTER,content:PREVIEW,enabled:[],disabled:[INSTALL]},
  'synthetic session':{routes:{'/offline/config.mjs':enabledConfig,'/offline/adapters.mjs':syntheticAdapter},
    status:'Ready · enrolled identity and admitted source adapter supplied',content:'Connected · enrolled device synthetic-device · source snapshot 7',
    enabled:BUTTONS,disabled:[INSTALL,QUERY]}
};

const browser=await chromium.launch({executablePath:process.env.RIKUY_BROWSER_EXECUTABLE||undefined});
async function open(size,state,change={}){
  const context=await browser.newContext({viewport:{width:size.width,height:size.height},isMobile:size.phone,hasTouch:size.phone,serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await context.newPage(),failures=[];page.setDefaultTimeout(8000);
  page.on('pageerror',e=>failures.push('script: '+e.message));
  page.on('console',m=>{if(m.type()==='error'&&!/^Failed to load resource/.test(m.text()))failures.push('script: '+m.text());});
  page.on('response',r=>{if(r.status()>=400)failures.push(`network: HTTP ${r.status()} ${new URL(r.url()).pathname}`);});
  await context.addInitScript(()=>{
    window.__forbidden=[];
    const refuse=(target,name)=>{if(target)Object.defineProperty(target,name,{value:async()=>{window.__forbidden.push(name);throw Error('refused by the browser check');}});};
    refuse(window.CredentialsContainer?.prototype,'create');refuse(window.CredentialsContainer?.prototype,'get');
    refuse(window.ServiceWorkerContainer?.prototype,'register');
  });
  const routes={...state.routes,...change.routes};
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==origin||request.method()!=='GET'){failures.push(`network: blocked ${request.method()} ${url.origin===origin?url.pathname:'nonlocal request'}`);return route.abort();}
    const body=routes[url.pathname];
    if(body===404)return route.fulfill({status:404,body:''});
    if(body!==undefined)return route.fulfill({contentType:mime[extname(url.pathname)]||'text/html',body});
    return route.continue();
  });
  await page.goto(origin+'/offline/');
  await page.waitForFunction(()=>!document.querySelector('#offline-status').textContent.startsWith('Checking'));
  await page.evaluate(font=>{document.documentElement.style.fontSize=font;return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));},size.font);
  return {context,page,failures};
}

// Returns every problem as 'kind: detail'. It decides nothing about known ones.
async function inspect(page,size,state,failures){
  // Walk the page with Tab. Each enabled control takes focus once, in order,
  // with a ring that shows; a disabled control never takes it. This comes first
  // because scrolling to a control also moves where Tab starts.
  const found=[];
  const expected=await page.evaluate(()=>{const all=[...document.querySelectorAll('a[href],button:enabled,textarea:enabled')];all.forEach((n,i)=>n.dataset.checkFocus=i);document.activeElement?.blur();return all.length;});
  for(let i=0;i<expected;i++){
    await page.keyboard.press('Tab');
    const stop=await page.evaluate(()=>{
      const n=document.activeElement,css=getComputedStyle(n),r=n.getBoundingClientRect();
      // Paint each colour to read it back, so any CSS colour syntax works.
      const context=Object.assign(document.createElement('canvas'),{width:1,height:1}).getContext('2d',{willReadFrequently:true});
      const layers=[];for(let p=n.parentElement;p;p=p.parentElement)layers.unshift(getComputedStyle(p).backgroundColor);
      const paint=colours=>{context.fillStyle='#fff';context.fillRect(0,0,1,1);for(const c of colours){context.fillStyle=c;context.fillRect(0,0,1,1);}
        const [red,green,blue]=[...context.getImageData(0,0,1,1).data].map(v=>{v/=255;return v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4;});return 0.2126*red+0.7152*green+0.0722*blue;};
      const back=paint(layers),ring=paint([...layers,css.outlineColor]);
      return {index:n.dataset.checkFocus,name:n.localName+(n.matches('a,button')?` "${n.textContent.trim()}"`:''),style:css.outlineStyle,width:parseFloat(css.outlineWidth),
        contrast:(Math.max(back,ring)+0.05)/(Math.min(back,ring)+0.05),onScreen:r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth};
    });
    if(stop.index!==String(i)){found.push(`focus: Tab stop ${i+1} went to ${stop.name}, not the next enabled control`);break;}
    // The browser draws an 'auto' ring in its own two colours.
    if(stop.style==='none'||!stop.width||(stop.style!=='auto'&&stop.contrast<RING_CONTRAST))found.push(`focus: ${stop.name} has no visible ring`);
    if(!stop.onScreen)found.push(`focus: ${stop.name} is off screen when focused`);
  }

  found.push(...await page.evaluate(async({TAP,phone,font})=>{
    const out=[],width=document.documentElement.clientWidth;
    const label=n=>`${n.localName}${n.id?'#'+n.id:''}${n.matches('a,button,h1,h2,h3,h4')?` "${n.textContent.trim()}"`:''}`;
    const sheets=(sheet,name)=>{let rules;try{rules=sheet?.cssRules;}catch{}
      if(!rules?.length)return out.push(`stylesheet: ${name} did not load`);
      for(const rule of rules)if(rule instanceof CSSImportRule)sheets(rule.styleSheet,rule.href);};
    const links=[...document.querySelectorAll('link[rel~=stylesheet]')];
    if(!links.length)out.push('stylesheet: none linked');
    for(const link of links)sheets(link.sheet,link.getAttribute('href'));
    if(document.documentElement.scrollWidth>width)out.push('clipping: the page scrolls sideways');
    // Innermost first, so a parent is not blamed for the child that spills out of it.
    const wide=[];
    for(const n of [...document.querySelectorAll('body *:not(script)')].reverse()){
      const r=n.getBoundingClientRect(),css=getComputedStyle(n);if(!r.width||!r.height||wide.some(child=>n.contains(child)))continue;
      if(r.left<-0.5||r.right>width+0.5||(css.display!=='inline'&&n.scrollWidth>n.clientWidth+1)){wide.push(n);out.push(`clipping: ${label(n)} is wider than its space`);}
    }
    for(const n of document.querySelectorAll('a[href],button:enabled,textarea:enabled')){
      n.scrollIntoView({block:'center',behavior:'instant'});
      const r=n.getClientRects()[0];
      if(!r||!r.width||!r.height){out.push(`control: ${label(n)} is not visible`);continue;}
      const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
      if(hit!==n&&!n.contains(hit))out.push(`control: ${label(n)} cannot be reached by a pointer`);
      // Links inside a sentence are exempt from the tap size, as in WCAG 2.5.8.
      if(phone&&!n.matches('a')&&r.height<TAP)out.push(`tap size: ${label(n)} is under ${TAP}px high`);
    }
    const look=n=>{const c=getComputedStyle(n);return [c.opacity,c.color,c.backgroundColor,c.borderColor].join();};
    const on=document.querySelector('button:enabled');
    if(on)for(const off of document.querySelectorAll('button:disabled'))if(look(on)===look(off))out.push(`state: ${label(off)} is disabled but looks enabled`);
    if(font!=='100%'){
      const text=[...document.querySelectorAll('h1,h2,h3,h4,p,a,label,button,textarea,pre')],px=()=>text.map(n=>parseFloat(getComputedStyle(n).fontSize));
      const large=px();document.documentElement.style.fontSize='100%';const normal=px();document.documentElement.style.fontSize=font;
      text.forEach((n,i)=>{if(large[i]<=normal[i])out.push(`text size: ${label(n)} does not grow with the page text`);});
    }
    scrollTo(0,0);
    return [...new Set(out)];
  },{TAP,phone:size.phone,font:size.font}));

  const said=await page.evaluate(()=>({status:document.querySelector('#offline-status').textContent,content:document.querySelector('#offline-content').textContent,
    enabled:[...document.querySelectorAll('button:enabled')].map(n=>n.textContent),disabled:[...document.querySelectorAll('button:disabled')].map(n=>n.textContent),forbidden:window.__forbidden}));
  if(said.status!==state.status)found.push('state: status reads '+said.status);
  if(!said.content.includes(state.content))found.push('state: the page does not say: '+state.content);
  if(said.enabled.join('|')!==state.enabled.join('|'))found.push('state: enabled buttons are '+JSON.stringify(said.enabled));
  if(said.disabled.join('|')!==state.disabled.join('|'))found.push('state: disabled buttons are '+JSON.stringify(said.disabled));
  for(const call of said.forbidden)found.push('forbidden: '+call);
  return [...found,...failures];
}

try{
  let known=0;
  const wrong=[];
  for(const [name,state] of Object.entries(STATES))for(const size of SIZES){
    const key=`${name}, ${size.name}`,{context,page,failures}=await open(size,state);
    const found=await inspect(page,size,state,failures),listed=KNOWN[key]||[];
    if(shots){await page.evaluate(()=>{document.activeElement?.blur();scrollTo(0,0);});await page.screenshot({path:resolve(shots,key.replace(/[^a-z0-9.]+/gi,'-')+'.png'),fullPage:true});}
    for(const item of found)if(listed.includes(item)){known++;console.log(`KNOWN FAILURE ${key}: ${item}`);}else wrong.push(`new failure, ${key}: ${item}`);
    for(const item of listed)if(!found.includes(item))wrong.push(`fixed, remove it from KNOWN, ${key}: ${item}`);
    await context.close();
  }
  assert.deepEqual(wrong,[]);

  // The controls answer: refresh runs once, going offline turns off what needs a
  // connection, and a missing graph snapshot is reported, not shown as loaded.
  {
    const {context,page,failures}=await open(SIZES[0],STATES['synthetic session']);
    const button=name=>page.getByRole('button',{name,exact:true}),status=page.locator('#offline-status');
    await button('Refresh asks').tap();
    await status.filter({hasText:'Admitted ask snapshot refreshed'}).waitFor();
    assert.equal(await page.evaluate(()=>window.__refreshed),1);
    await button('Open retained graph snapshot').tap();
    await page.locator('#cached-graph p').filter({hasText:'Offline transport response unavailable'}).waitFor();
    assert.equal(await button('Query cached graph').isDisabled(),true,'no query without a snapshot');
    assert.equal(await button('Open retained graph snapshot').isEnabled(),true,'opening can be tried again');
    // The snapshot belongs to the deployment and is never in the build.
    assert.deepEqual(failures.splice(0),['network: HTTP 404 /pendant.json']);
    await context.setOffline(true);
    await status.filter({hasText:'Offline · cached asks and pending decisions remain available'}).waitFor();
    await page.locator('#offline-content').filter({hasText:'Offline · enrolled device synthetic-device'}).waitFor();
    for(const name of ['Refresh asks','Merge pending decisions'])assert.equal(await button(name).isDisabled(),true,name+' needs a connection');
    assert.deepEqual([failures,await page.evaluate(()=>window.__forbidden)],[[],[]]);
    await context.close();
  }

  // Negative controls: break the page one way at a time, and the check must say
  // so. The unbroken page at this size and state has no findings at all.
  const html=await readFile(resolve(root,'offline/index.html'),'utf8'),css=await readFile(resolve(root,'offline/style.css'),'utf8');
  const edit=(from,to)=>{assert.ok(html.includes(from),'negative control no longer matches the page: '+from);return {'/offline/index.html':html.replace(from,to),'/offline/':html.replace(from,to)};};
  const style=rule=>({'/offline/style.css':css+rule});
  const broken=[
    ['missing stylesheet',{'/offline/style.css':404},/^stylesheet: .* did not load$/],
    ['heading too wide',style('h1{white-space:nowrap;font-size:4rem}'),/^clipping: h1 /],
    ['focus ring removed',style('a:focus-visible{outline:none}'),/^focus: a .* has no visible ring$/],
    ['focus ring too faint',style('a:focus-visible{outline-color:#e4eaec}'),/^focus: a .* has no visible ring$/],
    ['links covered',style('main::after{content:"";position:fixed;inset:0}'),/^control: a .* cannot be reached/],
    ['install button enabled',edit('<button id="install-cache" disabled>','<button id="install-cache">'),/^state: enabled buttons are \["Prepare/],
    ['status claims ready',{'/offline/app.mjs':"document.getElementById('offline-status').textContent='Ready';"},/^state: status reads Ready$/],
    ['nonlocal image',edit('</main>','<img alt="" src="https://example.invalid/x.png"></main>'),/^network: blocked GET nonlocal request$/]
  ];
  assert.equal(KNOWN[`default, ${SIZES[0].name}`],undefined,'negative controls need a clean starting page');
  for(const [name,routes,expected] of broken){
    const {context,page,failures}=await open(SIZES[0],STATES.default,{routes}),found=await inspect(page,SIZES[0],STATES.default,failures);
    assert.ok(found.some(item=>expected.test(item)),`negative control "${name}" was not caught: ${JSON.stringify(found)}`);
    console.log(`PASS negative control caught: ${name}`);
    await context.close();
  }
  console.log(`Offline browser: ${Object.keys(STATES).length} states at ${SIZES.length} sizes, ${known} known failures listed above, no new ones; ${broken.length} negative controls caught; zero nonlocal requests.`);
}finally{await browser.close();await new Promise(r=>server.close(r));}
