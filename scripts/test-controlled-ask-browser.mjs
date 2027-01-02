// Controlled Asks through the real Today startup at phone size. Synthetic rows
// answer every read; nonlocal requests are aborted and fail the run.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {chromium} from 'playwright';
import {HELD_HOST,answer,projection} from '../tests/today-startup-fixture.mjs';
import {requestPublication,revisionIri} from '../web/deck/model.mjs';

const root=resolve('dist'),load=async path=>JSON.parse(await readFile('web/today/'+path+'.json','utf8'));
const requestsDef=await load('asks/requests'),graph=(await load('asks/query')).graph;
const prefix=new URL('/item/',graph).href,id=name=>graph.split('/').at(-1)+'-'+name;
const SECRET='Synthetic secret',SAFE='Private approval',END='2099-01-01T00:00:00Z';
const boundary={requestGraph:requestsDef.graph,answerGraph:'https://example.test/answers',itemGraph:graph,itemPrefix:prefix,
  revisionPredicate:'urn:revision',statusPredicate:'urn:status',openStatus:'urn:open'};
const identity={signer:'dGVzdA',audience:'synthetic-store',origin:'https://sign.example.test',rpId:'sign.example.test',actor:'fixture'};

const server=createServer(async(req,res)=>{
  try{
    let name=new URL(req.url,'http://localhost').pathname;
    if(name==='/favicon.ico'){res.writeHead(204);return res.end();}
    if(name.endsWith('/'))name+='index.html';
    const file=resolve(root,'.'+name);
    if(!file.startsWith(root+sep))throw Error('path');
    const body=await readFile(file);
    res.setHeader('Content-Type',/\.m?js$/.test(name)?'text/javascript':name.endsWith('.css')?'text/css':name.endsWith('.json')?'application/json':'text/html');
    res.end(body);
  }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({executablePath:process.env.RIKUY_BROWSER_EXECUTABLE||undefined});
const shots=process.env.RIKUY_CONTROLLED_SCREENSHOTS;if(shots)await mkdir(shots,{recursive:true});

const modified=new Date(Date.now()-60000).toISOString();
const row=(name,extra={})=>({item:prefix+id(name),id:id(name),title:`${SECRET} ${name} (Approve ${SECRET} / Reject)`,priority:1,status:'open',
  revision:3,modified,created:'2026-01-01T00:00:00Z',gate:'ask-type',kind:'ask',linkedResource:true,unblocks:prefix+id('work'),default:SECRET+' default',expires:END,...extra});
const publicRow=row('public',{title:'Choose a color (Blue / Green)',default:'Blue'});
const manifest=(name,extra={})=>{
  const ask={id:'urn:aegis:deck:ask:'+id(name),revision:1,seed:prefix+id(name),itemRevision:3,title:SECRET+' question',options:[SECRET+' yes','No'],
    actions:['choose'],expiresAt:Date.parse(END)/1000,settlement:{target:prefix+id('work'),targetRevision:4},...extra};
  return {requestId:ask.id,revision:ask.revision,revisionIri:revisionIri(ask),manifest:requestPublication(ask,boundary).datums[1].o.value};
};
const rule=(name,extra={})=>({item:prefix+id(name),revision:3,label:SAFE,...extra});

// Every query that can carry the designated title returns it.
function reply(body,{rows,requests,batch=true}){
  const base=answer(body);
  const detail=r=>({item:r.item,id:r.id,title:r.title,priority:r.priority,status:r.status,revision:r.revision,modified:r.modified,created:r.created,
    options:r===publicRow?'Blue | Green':SECRET+' yes | No',rec:r===publicRow?'Blue':SECRET+' yes'});
  const secret=rows.find(r=>r!==publicRow)??publicRow;
  const {gate,kind,linkedResource,unblocks,default:_,expires,...plain}=secret;
  const found={
    daily_brief_asks_v6:rows,
    daily_brief_ask_items_v4:batch?rows.map(detail):[],
    daily_brief_deck_requests_v1:requests,
    daily_brief_priorities_v4:[{...plain,kind:'item',priority:0}],
    daily_brief_later_v1:[plain],
    daily_brief_recently_deferred_v1:[{...plain,deferredAt:modified,deferredBy:'https://seeds.local/principal/example'}],
    daily_brief_held_titles_v1:base.rows.map(r=>({...r,title:'Synthetic held title'}))
  }[body.name];
  return found?{...base,rows:found,count:found.length}:base;
}

async function open(options){
  const {rules,adapter=true}=options;
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),page=await context.newPage();
  page.setDefaultTimeout(8000);
  const remote=[],errors=[],posts=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==origin){remote.push(url.href);return route.abort();}
    if(url.pathname==='/today/reader-config.mjs')return route.fulfill({contentType:'text/javascript',body:`
      import {makeAskDecisionAdapter} from './ask-decision-adapter.mjs';
      export const enabled=true,readerOrigin=location.origin,liveFeed=false,heldTitleBatch=true,heldHost='${HELD_HOST}',askDecisionsEnabled=${adapter};
      export const askChoice={endpoint:location.origin+'/choice'};
      export const askDecisionAdapter=makeAskDecisionAdapter({identity:${JSON.stringify(identity)},boundary:${JSON.stringify(boundary)},
        environment:{secure:true,origin:'https://today.example.test'},readRequest:async()=>{throw Error('batch only');}});
      export const controlledAsks=${JSON.stringify(rules)};`});
    if(url.pathname==='/today/recently-deferred/coverage.json')return route.fulfill({json:{contract:'seeds-deferral-coverage/v1',since:'2026-01-01T00:00:00Z',installationReceipt:'synthetic'}});
    if(url.pathname==='/offline/config.mjs')return route.fulfill({contentType:'text/javascript',body:'export const config={enabled:true,installCache:true};'});
    if(request.method()==='POST'){
      posts.push(url.pathname);
      if(url.pathname==='/ask')return route.fulfill({json:reply(request.postDataJSON(),options)});
      if(url.pathname==='/projections')return route.fulfill({json:projection(request.postDataJSON())});
      return route.fulfill({status:503});
    }
    return route.continue();
  });
  await page.goto(origin+'/today/');
  const card=name=>page.locator(`.ask[data-controlled][data-item="${id(name)}"]`);
  const finish=async()=>{
    assert.deepEqual([remote,errors],[[],[]]);
    assert.equal(posts.includes('/choice'),false,'no plain choice was sent');
    await context.close();
  };
  return {page,card,posts,finish};
}
// Markup covers visible text, accessible names, tooltips and closed details.
const assertPrivate=async page=>assert.equal((await page.content()).includes(SECRET),false,'no private text anywhere in the page');
const status=(card,pattern)=>card.locator('.controlled-status').filter({hasText:pattern}).waitFor();

try{
  // Two related decisions and one unrelated Ask.
  {
    const rows=[row('one'),row('two'),publicRow];
    const {page,card,finish}=await open({rows,requests:[manifest('one'),manifest('two')],
      rules:[rule('one',{group:'g',groupLabel:'Release approvals'}),rule('two',{group:'g'})]});
    await status(card('one'),/^Ready/);await status(card('two'),/^Ready/);
    assert.equal(await page.locator('.ask[data-controlled]').count(),2,'one card per source');
    assert.match(await page.locator('#ask-order').textContent(),/related private decisions stay together at the position of the first group member/);
    const group=page.getByRole('group',{name:'Release approvals'});
    assert.equal(await group.locator('.ask').count(),2);
    assert.equal(await page.locator('#ask-top .ask').count(),1);
    for(const part of await group.all())assert.match(await part.innerText(),/2 separate decisions/);
    const seeds=[];
    for(const name of ['one','two']){
      const link=card(name).getByRole('link',{name:`Sign on the Deck: ${SAFE} ${id(name)}`}),box=await link.boundingBox();
      assert.ok(box.height>=44&&box.x>=0&&box.x+box.width<=390,'phone tap target');
      seeds.push(new URL(await link.getAttribute('href')).searchParams.get('seed'));
      assert.equal(await card(name).locator('.decision-choice').count(),0,'no Yes / No or recorded options');
    }
    assert.deepEqual(seeds,[prefix+id('one'),prefix+id('two')],'each link signs its own source');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no sideways scroll');
    for(const selector of ['#prio','#later','#recently-deferred'])
      await page.waitForFunction(([s,label])=>document.querySelector(s).textContent.includes(label),[selector,SAFE]);
    await assertPrivate(page);
    if(shots)await page.screenshot({path:shots+'/grouped-phone.png',fullPage:true});
    // The count dialog lists the same rows and offers no private record.
    await page.locator('#asks-status [data-inspect=asks]').click();
    assert.match(await page.locator('dialog.evidence').innerText(),new RegExp(SAFE));
    assert.equal(await page.locator('dialog.evidence').getByRole('button',{name:/record for/}).count(),1);
    await assertPrivate(page);
    await page.locator('dialog.evidence').getByRole('button',{name:'← Back to brief'}).click();
    await page.evaluate(async([iri,name])=>{
      const view=await import('/today/home-view.mjs');
      await view.openRecord(name,'Record');
    },[prefix+id('one'),id('one')]);
    await page.getByText(/Record unavailable/).waitFor();
    await assertPrivate(page);
    // The unrelated Ask keeps its title, options and Open record.
    const other=page.locator(`.ask[data-item="${id('public')}"]`);
    assert.match(await other.locator('.q').textContent(),/Choose a color/);
    assert.deepEqual(await other.locator('[data-action=choose]').allTextContents(),['Blue · Recommended','Green']);
    assert.equal(await other.locator('.record-link').first().isEnabled(),true);
    await page.waitForFunction(selector=>document.querySelector(selector+' .decision-choice:enabled'),`.ask[data-item="${id('public')}"]`);
    await page.getByRole('tab',{name:/^Today/}).click();
    // Both arbitrary-query explorers refuse before constructing a worker.
    await page.evaluate(async()=>{
      for(const path of ['/today/explorer.js','/legacy/explorer.js']){
        const {attachExplorer}=await import(path);
        try{await attachExplorer(null);}catch(error){if(error.message.includes('coverage UNKNOWN'))continue;}
        throw Error('Expected private snapshot refusal');
      }
    });
    // A suspended page keeps its link past expiry. The tap checks again.
    await page.clock.setFixedTime(new Date('2099-01-01T00:00:01Z'));
    await card('one').getByRole('link').tap();
    await status(card('one'),/^Expired/);
    assert.equal(await card('one').getByRole('link').count(),0);
    assert.equal(page.url().startsWith(origin),true);
    await page.goto(origin+'/offline/');
    await page.locator('#offline-status').filter({hasText:'Snapshot coverage UNKNOWN'}).waitFor();
    assert.equal(await page.locator('#install-cache').isDisabled(),true);
    await finish();
  }
  // Each refusal keeps the card visible and private, with nothing to tap.
  const rules=[rule('one')],good=[manifest('one')];
  const cases=[
    ['missing grant',{rows:[row('one')],requests:[],rules},/^Being prepared · this version has no signing request yet/],
    ['expired grant',{rows:[row('one')],requests:[manifest('one',{expiresAt:1000000000})],rules},/^Being prepared · this version has no signing request yet/],
    ['grant outlives Ask',{rows:[row('one',{expires:'2098-01-01T00:00:00Z'})],requests:good,rules},/does not match/],
    ['duplicate grant',{rows:[row('one')],requests:[manifest('one'),manifest('one')],rules},/no verified signing request/],
    ['grant for old revision',{rows:[row('one')],requests:[manifest('one',{itemRevision:2})],rules},/^Being prepared · this version has no signing request yet/],
    ['source revision changed',{rows:[row('one',{revision:4})],requests:[manifest('one',{itemRevision:4})],rules},/source changed/],
    ['expired Ask',{rows:[row('one',{expires:'2020-01-01T00:00:00Z'})],requests:good,rules},/^Expired · the reply-by/],
    ['conditional source',{rows:[row('one',{status:'blocked'})],requests:good,rules},/not open for a decision/],
    ['held by deployment',{rows:[row('one')],requests:good,rules:[rule('one',{held:true})]},/not open for signing/],
    ['no signing admission',{rows:[row('one')],requests:good,rules,adapter:false},/signing is off on this site/],
    ['answer not checked',{rows:[row('one')],requests:good,rules,batch:false},/could not be ruled out/]
  ];
  for(const [name,options,expected] of cases){
    const {page,card,finish}=await open(options);
    await status(card('one'),expected);
    assert.equal(await card('one').isVisible(),true,name);
    assert.equal(await card('one').locator('a,.decision-choice').count(),0,name);
    await assertPrivate(page);
    if(shots&&name==='missing grant')await page.screenshot({path:shots+'/held-phone.png',fullPage:true});
    await finish();
    console.log('PASS controlled Ask stays private and closed: '+name);
  }
  // A source that cannot be identified cannot be redacted, so nothing is read.
  {
    const {page,posts,finish}=await open({rows:[row('one')],requests:good,rules:[{revision:3}]});
    await page.waitForFunction(()=>document.querySelector('#connection').textContent.includes('Controlled Ask configuration is invalid'));
    assert.equal(posts.filter(path=>path==='/ask').length,0);
    await assertPrivate(page);
    await finish();
  }
  // A failed refresh leaves the card, but withdraws its link.
  {
    const {page,card,finish}=await open({rows:[row('one')],requests:good,rules});
    await status(card('one'),/^Ready/);
    await page.evaluate(async()=>{
      const view=await import('/today/home-view.mjs');
      const {makeControlledAsks}=await import('/today/controlled-asks.mjs');
      const config=await import('/today/reader-config.mjs');
      const [rule]=config.controlledAsks;
      const rows=[{item:rule.item,id:rule.item.split('/').at(-1),revision:3,title:'x',kind:'ask',status:'open',priority:1,modified:'2026-01-01T00:00:00Z',
        unblocks:rule.item+'-work',expires:'2099-01-01T00:00:00Z',answerChecked:true}];
      view.renderAsks(makeControlledAsks(config.controlledAsks).view({rows,incomplete:false,facts:1}),'read failed',Date.now(),'read failed');
    });
    await status(card('one'),/STALE/);
    assert.equal(await card('one').locator('a').count(),0);
    await finish();
  }
  console.log('PASS controlled Asks at 390x844: grouped, private, one signed link each; unrelated Ask unchanged; zero nonlocal requests');
}finally{await browser.close();await new Promise(r=>server.close(r));}
