// Watches on a phone when its speed check failed, was never proven, or its read broke.
// Every receipt and answer is synthetic; the packets measure nothing.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildPacket} from './admission/reader-packet.mjs';
import {readCostPacket} from '../tests/read-cost-fixture.mjs';
import {answer} from '../tests/today-startup-fixture.mjs';
import {REGISTRATION_SHA} from '../web/today/watches/model.mjs';

const QUERY='daily_brief_watch_semweb_v2',KEY='brief-watch-seen-v1:semweb',STORED=Date.parse('2026-02-03T04:05:00Z');
const NONE='No earlier successful check on this device.',RETRY='Check Semweb again';
const SLOW=/switched off for now because it was too slow, and it is being made faster\./;
const UNPROVEN=/off because its speed has not been proven\./;
const edited=change=>{const packet=readCostPacket(QUERY);change(packet,packet.readers[0]);return packet;};
// What the packet script prints for invented timings, all far below the limit until changed.
const measured=change=>{
  const input={...JSON.parse(readFileSync(new URL('../tests/fixtures/reader-samples-synthetic.json',import.meta.url),'utf8')),kind:'measured'};
  change(input.readers.find(row=>row.name===QUERY));
  return buildPacket(input);
};
const failed=measured(entry=>{entry.samples[0].seconds=1.6;});
const RAW='raw reason text';
const off={
  'a slow measurement':[failed,SLOW],
  'an HTTP error with fast timings':[measured(entry=>{entry.samples[0].status=500;}),/switched off for now because its last test did not get a proper answer\./],
  'a failure with no known reason':[edited((packet,row)=>{Object.assign(row,{state:'FAIL',reasons:[RAW]});packet.state='FAIL';}),/switched off for now because its last check failed\./]
};
const unproven={
  'no packet':null,'a text':'FAIL','a malformed packet':{...failed,schema:'other/v1'},'a synthetic packet':{...failed,kind:'synthetic'},
  'no row':edited(packet=>{packet.readers=[];}),'two rows':{...failed,readers:[failed.readers[0],failed.readers[0]]}
};

async function open(browser,origin,{receipt,stored,status=()=>200},use){
  const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),errors=[],remote=[];
  let sent=0;
  page.on('pageerror',error=>errors.push(error.message));
  try{
    await page.clock.install({time:Date.now()});
    await page.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==origin){remote.push(url.href);return route.abort();}
      if(url.pathname==='/today/reader-config.mjs')return route.fulfill({contentType:'text/javascript',body:'export const enabled=true,readerOrigin=location.origin;'});
      if(url.pathname==='/today/watches/admission.json')return route.fulfill({json:{enabled:true,scope:'default ROOT',windowDays:30,capBytes:262144,deadlineMs:6000,registrationSHA:REGISTRATION_SHA,readCostReceipt:receipt}});
      if(request.method()!=='POST')return route.continue();
      const body=request.postDataJSON();
      if(body.name!==QUERY)return route.fulfill({status:503});
      const code=status(++sent);
      return code===200?route.fulfill({json:answer(body)}):route.fulfill({status:code});
    });
    if(stored)await page.addInitScript(([key,at])=>localStorage.setItem(key,at),[KEY,String(stored)]);
    await page.goto(origin+'/today/');
    const status$=page.locator('#watches-status'),panel=page.locator('#watches section section').first();
    const at=time=>page.evaluate(async time=>(await import('/today/local-time.mjs')).localTime(time),time);
    const settled=text=>page.waitForFunction(text=>document.querySelector('#watches-status').innerText.includes(text),text,{timeout:10000});
    await use({page,status:status$,panel,at,settled,sent:()=>sent,seen:()=>page.evaluate(key=>localStorage.getItem(key),KEY),retry:page.getByRole('button',{name:RETRY})});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'no horizontal overflow at 390x844');
    assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
  }finally{await context.close();}
}

export async function checkWatches(browser,origin){
  const cases={...off,...Object.fromEntries(Object.entries(unproven).map(([what,receipt])=>[what,[receipt,UNPROVEN]]))};
  for(const [what,[receipt,words]] of Object.entries(cases))for(const stored of [STORED,0]){
    await open(browser,origin,{receipt,stored},async view=>{
      await view.settled(stored?'Last right on this device':NONE);
      const right=stored?'Last right on this device: '+await view.at(stored):NONE;
      for(const place of [view.status,view.panel]){
        const text=await place.innerText();
        assert.match(text,words,what);
        assert.ok(text.endsWith(right),`${what}: ${text}`);
        if(receipt!==failed)assert.doesNotMatch(text,/faster|slow/i,what);
        assert.doesNotMatch(text,/HTTP|sample|raw reason/,what+' shows no raw reason');
      }
      assert.equal(await view.retry.count(),0,what+' offers no useless retry');
      assert.equal(view.sent(),0,what+' sends nothing');
      assert.equal(await view.seen(),stored?String(stored):null,what+' leaves the stored time alone');
      if(process.env.RIKUY_WATCHES_SHOTS&&off[what]){
        await view.status.scrollIntoViewIfNeeded();
        await view.page.screenshot({path:`${process.env.RIKUY_WATCHES_SHOTS}/${what.replaceAll(' ','-')}-${stored?'stored':'none'}.png`});
      }
    });
  }
  // A broken read keeps its own reason and its retry.
  for(const stored of [STORED,0])await open(browser,origin,{receipt:readCostPacket(QUERY),stored,status:()=>400},async view=>{
    await view.settled('HTTP 400');
    const right=stored?'Last right on this device: '+await view.at(stored):NONE;
    assert.ok((await view.panel.innerText()).endsWith('Reader returned HTTP 400. '+right));
    assert.ok((await view.status.innerText()).includes('Reader returned HTTP 400. '+right));
    assert.equal(await view.retry.count(),1);
    assert.equal(await view.seen(),stored?String(stored):null);
  });
  // A good answer looks as before. When the next check breaks, it stays, with its own time.
  await open(browser,origin,{receipt:readCostPacket(QUERY),stored:STORED,status:n=>n===1?200:400},async view=>{
    await view.settled('Last successful semweb check');
    const seen=await view.seen();
    assert.ok(Number(seen)>STORED);
    assert.equal(await view.status.innerText(),'Last successful semweb check '+await view.at(Number(seen)));
    assert.doesNotMatch(await view.panel.innerText(),/Last right/);
    await view.page.clock.runFor(61000);
    await view.settled('HTTP 400');
    assert.ok((await view.status.innerText()).includes('Last right on this device: '+await view.at(Number(seen))));
    assert.match(await view.panel.innerText(),/Run \d{4}-/);
    assert.equal(await view.seen(),seen,'a failed check never overwrites the stored time');
  });
  console.log('PASS Watches at 390x844: slow, failed, unproven and broken checks say why and when last right; 0 requests while switched off');
}
