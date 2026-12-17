import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {ask,boundary,who,evidence} from '../tests/deck-fixture.mjs';

const browser=await chromium.launch({headless:process.env.RIKUY_HEADED!=='1',executablePath:process.env.RIKUY_BROWSER_EXECUTABLE||undefined});
try{
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  const origin='http://127.0.0.1',unexpected=[],errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url()),path=url.pathname;
    if(url.origin!==origin||route.request().method()!=='GET'||!/^\/(today|deck|legacy)\/[\w/-]+\.(css|mjs|html)$/.test(path)){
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
    const {RECORD_GRAPH}=await import('/today/record-reader.mjs');
    const {setOutcome,renderAsks}=await import('/today/home-view.mjs');
    const now=1900000100000;
    const row={item:ask.seed,id:'sample',revision:ask.itemRevision,kind:'ask',title:ask.title,gates:['ask-type'],
      priority:1,status:'open',unblocks:boundary.itemPrefix+'work',expires:'2099-01-01T00:00:00Z',default:'Wait'};
    const at='2026-12-10T20:00:00Z',owner='https://example.test/owner';
    const proof=choiceEvidence({...row,decided:1,decision:`DECISION (${actor}, via example.test Today, ${at}): option 1: Blue`});
    window.reads=[];
    const read=async iri=>{
      reads.push(iri);
      return {iri,title:iri===owner?'Sample owner':'Restart service',owner:'Sample owner',status:'closed',asOf:{at,stale:false},
        raw:{scope:RECORD_GRAPH,facts:[{predicate:'schema:agent',resource:true,value:owner}]}};
    };
    window.panel=mountOutcome(document.querySelector('#last-decision'),{read,now:()=>now});
    window.row=row;
    setOutcome(panel);
    window.refresh=stale=>renderAsks({rows:[{...row,...proof}],incomplete:!!stale},null,now,stale);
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
  assert.deepEqual(await page.evaluate(()=>reads),[boundary.itemPrefix+'work','https://example.test/owner']);
  await summary.tap();
  await page.reload();
  await setup();
  await summary.focus();
  await page.keyboard.press('Enter');
  assert.match(await root.innerText(),/Plain recorded · writer comment · Blue/);
  await page.evaluate(()=>refresh(true));
  assert.match(await root.innerText(),/STALE/);
  assert.equal(await root.getByRole('button').count(),0);
  await page.evaluate(async({ask,who,boundary,proof})=>{
    refresh(false);
    const {readAnswer}=await import('/deck/evidence.mjs');
    const answer=await readAnswer(proof.row,proof.response,ask,boundary,who);
    panel.signed(row,[answer],ask,boundary);
  },{ask,who,boundary,proof:await evidence()});
  assert.match(await root.innerText(),/Verified signed · Deck · Yes/);
  assert.match(await root.innerText(),/Execution · UNKNOWN/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>390),false);
  assert.deepEqual(await page.evaluate(()=>reads),[]);
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS Today receipt 390x844, touch, keyboard, work, owner, back, reload, stale and signed, no overflow or unexpected requests');
}finally{await browser.close();}
