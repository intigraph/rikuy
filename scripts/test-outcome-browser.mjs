import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {ask,boundary,who,evidence,make} from '../tests/deck-fixture.mjs';

const browser=await chromium.launch({headless:process.env.RIKUY_HEADED!=='1',executablePath:process.env.RIKUY_BROWSER_EXECUTABLE||undefined});
try{
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  const origin='http://127.0.0.1',unexpected=[],errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url()),path=url.pathname;
    if(url.origin!==origin||route.request().method()!=='GET'||!['/theme/theme.css','/theme/tokens.css'].includes(path)&&!/^\/(today|deck|legacy)\/[\w/-]+\.(css|mjs|html)$/.test(path)){
      console.error(path);unexpected.push(path);
      return route.abort();
    }
    if(path==='/today/index.html'){
      const html=await readFile('dist'+path,'utf8');
      return route.fulfill({contentType:'text/html',body:html.replace(/<script[^>]*><\/script>/g,'')});
    }
    return route.fulfill({path:'dist'+path,contentType:path.endsWith('.css')?'text/css':'text/javascript'});
  });
  const actor=JSON.parse(await readFile('web/today/asks/titles.json','utf8')).template.match(/ASK (\w+)/)[1];
  const setup=()=>page.evaluate(async({actor,ask,boundary})=>{
    const {mountOutcome}=await import('/today/outcome/view.mjs');
    const {choiceEvidence}=await import('/today/asks/model.mjs');
    const {RECORD_GRAPH,makeRecordReader}=await import('/today/record-reader.mjs');
    const {setOutcome,renderAsks}=await import('/today/home-view.mjs');
    const now=1900000100000;
    const row={item:ask.seed,id:'sample',revision:ask.itemRevision,kind:'ask',linkedResource:true,title:ask.title,gates:['ask-type'],
      priority:1,status:'open',unblocks:new URL('/item/work',RECORD_GRAPH).href,expires:'2099-01-01T00:00:00Z',default:'Wait'};
    const at='2026-12-10T20:00:00Z',owner=new URL('/item/owner',RECORD_GRAPH).href;
    const proof=choiceEvidence({...row,decided:1,decision:`DECISION (${actor}, via example.test Today, ${at}): option 1: Blue`});
    window.reads=[];
    const read=makeRecordReader({now:()=>now,query:async query=>{
      if(query.startsWith('SELECT ?comment'))return {rows:[],count:0};
      const work=query.includes('<'+row.unblocks+'>');
      reads.push(work?'work':'owner');
      const rows=[{predicate:'schema:name',value:work?'Restart service':'Sample owner'},{predicate:'seeds:status',value:'closed'}];
      if(work)rows.push({predicate:'schema:agent',resource:true,value:owner});
      return {rows,count:rows.length};
    }});
    window.panel=mountOutcome(document.querySelector('#last-decision'),{read,now:()=>now,lookup:()=>window.fact});
    window.row=row;
    setOutcome(panel);
    window.refresh=stale=>renderAsks({rows:[{...row,...proof}],incomplete:!!stale},null,now,stale);
    row.item=ask.seed;
    refresh(false);
  },{actor,ask,boundary});
  await page.goto(origin+'/today/index.html');
  await setup();
  const root=page.locator('#last-decision'),summary=root.locator('summary');
  await summary.tap();
  assert.match(await root.innerText(),/Plain recorded · writer comment · Blue/);
  await root.getByRole('button',{name:/Open resulting work/}).tap();
  assert.match(await root.innerText(),/Restart service/);
  assert.match(await summary.innerText(),/Execution UNKNOWN/);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  assert.match(await root.innerText(),/Sample owner/);
  await page.keyboard.press('Enter');
  assert.ok(await root.getByRole('button',{name:/Open resulting work/}).evaluate(el=>el===document.activeElement));
  assert.deepEqual(await page.evaluate(()=>reads),['work','owner']);
  await summary.tap();
  await page.reload();
  await setup();
  await summary.focus();
  await page.keyboard.press('Enter');
  assert.match(await root.innerText(),/Plain recorded · writer comment · Blue/);
  await page.evaluate(()=>refresh(true));
  assert.match(await root.innerText(),/STALE/);
  assert.equal(await root.getByRole('button').count(),0);
  const target=await page.evaluate(()=>row.unblocks);
  const bound={...ask,settlement:{target,targetRevision:4}};
  const scope={...boundary,itemPrefix:new URL('.',target).href};
  const request={...bound,seed:scope.itemPrefix+'sample'};
  const proposal=make({ask:request,boundary:scope,freshItem:{graph:scope.itemGraph,seed:request.seed,revision:request.itemRevision,status:scope.openStatus},
    freshTarget:{graph:scope.itemGraph,seed:target,revision:4}});
  await page.evaluate(async({ask,who,boundary,proof})=>{
    row.item=ask.seed;
    refresh(false);
    const {readAnswer}=await import('/deck/evidence.mjs');
    const answer=await readAnswer(proof.row,proof.response,ask,boundary,who);
    panel.signed(row,[answer],ask,boundary);
    window.fact={item:ask.seed,itemRevision:ask.itemRevision,receipt:answer.receiptIri,target:row.unblocks,revision:5,
      complete:true,stale:false,source:'Test writer',at:new Date(1900000099000).toISOString(),validUntil:new Date(1900000200000).toISOString()};
  },{ask:request,who,boundary:scope,proof:await evidence(proposal)});
  assert.match(await root.innerText(),/Verified signed · Deck · Yes/);
  assert.match(await root.innerText(),/Execution · UNKNOWN/);
  for(const state of ['pending','succeeded','failed']){
    await page.evaluate(state=>{fact.state=state;refresh(false);},state);
    assert.ok((await root.innerText()).includes('Execution · '+state));
  }
  await page.evaluate(()=>{fact.complete=false;refresh(false);});
  assert.match(await root.innerText(),/Execution · UNKNOWN/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>390),false);
  assert.deepEqual(await page.evaluate(()=>reads),[]);
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS Today receipt 390x844, touch, keyboard, work, owner, back, reload, stale and signed, no overflow or unexpected requests');
}finally{await browser.close();}
