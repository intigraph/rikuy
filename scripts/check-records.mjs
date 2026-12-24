import assert from 'node:assert/strict';

export async function checkRecords(browser,origin){
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block',timezoneId:'America/New_York'});
  const page=await context.newPage(),errors=[];
  page.setDefaultTimeout(5000);
  page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',route=>{
    const request=route.request();
    if(new URL(request.url()).origin!==origin||request.method()!=='GET'){
      errors.push('Unexpected network request');
      return route.abort();
    }
    return route.continue();
  });
  try{
    await page.clock.install();
    await page.goto(origin+'/today/');
    await page.evaluate(async()=>{
      const {makeRelationshipReader}=await import('./record-reader.mjs');
      const {mountRecord}=await import('./record-view.mjs');
      const root=document.createElement('section');
      root.className='card';
      // Today's startup deadlines write to its own nodes. End that page the way
      // leaving it does before those nodes go, so no deadline outlives them.
      window.dispatchEvent(new Event('pagehide'));
      document.body.replaceChildren(root);
      const ids={Item:'https://seeds.local/item/demo'};
      for(const kind of ['Decision','Service','Host','Crew','Owner'])ids[kind]='urn:record:'+kind.toLowerCase()+':demo';
      const at='2026-01-02T00:00:00Z';
      const facts=[['Decision','unblocks','Item'],['Item','uses','Service'],['Item','needs','Service'],
        ['Service','runsOn','Host'],['Host','managedBy','Crew'],['Item','assignedTo','Owner']];
      for(let i=0;i<10;i++)facts.push(['Item','extra'+i,'Owner']);
      const read=makeRelationshipReader({read:async({entity,limit})=>{
        if(window.refused)throw Error('Refused');
        const title=Object.keys(ids).find(key=>ids[key]===entity);
        const rows=facts.filter(([s,,o])=>s===title||o===title).slice(0,limit)
          .map(([s,predicate,o])=>({subject:ids[s],predicate,object:ids[o],label:s===title?o:s,source:'Synthetic catalog',at}));
        return {entity,title,rows,count:rows.length,at,stale:title==='Crew',truncated:title==='Owner'};
      }});
      const panel=mountRecord(root,{read});
      window.startAt=kind=>panel.open(ids[kind]);
      await window.startAt('Decision');
    });
    // Pass every startup deadline on each run, not only on a slow host. One that is
    // still armed throws here.
    await page.clock.fastForward(60000);
    const graph=page.locator('.record-graph');
    const fits=async()=>assert.ok(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open]')].every(n=>n.scrollWidth<=n.clientWidth)));
    for(const mode of ['Graph','List']){
      await graph.getByRole('button',{name:mode,exact:true}).tap();
      const follow=async(name,key)=>{
        const target=graph.getByRole('button',{name:'Open '+name,exact:true}).first();
        if(key)await target.press(key);
        else await target.tap();
        await page.locator('section.card > h2').getByText(name,{exact:true}).waitFor();
        assert.equal(await graph.getAttribute('data-mode'),mode);
        await fits();
      };
      await follow('Item','Enter');
      assert.equal(await graph.locator('li').count(),14);
      assert.match(await graph.textContent(),/Incoming · unblocks.*Outgoing · uses.*Outgoing · needs/s);
      const evidence=graph.getByRole('button',{name:'Evidence for unblocks · Decision'});
      await evidence.tap();
      const dialog=page.locator('dialog[open]');
      assert.match(await dialog.textContent(),/urn:record:decision:demo unblocks .*item\/demo.*Synthetic catalog.*Jan 1(?: 2026)?, 19:00 EST/s);
      await fits();
      await dialog.getByText('Back to record',{exact:false}).press('Enter');
      await page.waitForFunction(()=>document.activeElement?.dataset.inspect==='edge-0');
      await follow('Service');
      await follow('Host','Space');
      await follow('Crew');
      assert.match(await page.locator('.record-source').textContent(),/STALE/);
      await follow('Host');
      await follow('Service','Enter');
      await follow('Item');
      await follow('Owner','Space');
      assert.match(await graph.textContent(),/truncated/);
      await follow('Item');
      await graph.getByRole('button',{name:'Evidence for unblocks · Decision'}).tap();
      await dialog.getByText('Open supporting record').tap();
      await page.locator('section.card > h2').getByText('Decision',{exact:true}).waitFor();
    }
    await page.evaluate(()=>{window.refused=true;return window.startAt('Decision');});
    assert.match(await page.locator('.record-source').textContent(),/STALE/);
    await page.evaluate(()=>window.startAt('Host'));
    assert.match(await page.locator('.record-source').textContent(),/UNKNOWN/);
    assert.equal(await graph.locator('li').count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS 390x844 record graph and list, both directions, touch, keyboard, evidence, no overflow or unexpected requests');
  }finally{await context.close();}
}
