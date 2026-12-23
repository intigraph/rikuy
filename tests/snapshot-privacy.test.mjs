import test from 'node:test';
import assert from 'node:assert/strict';
import {demoRows} from '../scripts/demo-data.mjs';
import {BriefClient} from '../web/legacy/feed.mjs';
import {ROW_QUERY} from '../web/legacy/model.mjs';
import {config} from '../web/legacy/config.mjs';
import {snapshotPrivacy} from '../web/today/snapshot-privacy.mjs';

const item='https://example.test/item/demo-one';
const marker='Synthetic-Iris-827';
const rule={item,revision:3};

test('legacy snapshot excludes decoded sources and quotes before retention',async()=>{
  for(const revision of [1,3,4]){
    const body=demoRows();
    body.sparql='fixture';
    const [source,keep,ref]=body.rows;
    source.revision=revision;
    source.payload=JSON.stringify({...JSON.parse(source.payload),title:marker});
    ref.payload=JSON.stringify({...JSON.parse(ref.payload),ask:marker,where:item+'/comment/5'});
    const client=new BriefClient({config,definitions:{[ROW_QUERY]:{template:body.sparql}},
      request:async()=>body,privacy:snapshotPrivacy([rule])});
    const view=await client.snapshot();
    assert.deepEqual(view.rows.map(row=>row.iri),[keep.row]);
    assert.ok(!JSON.stringify(view).includes(marker));
  }
});

test('opaque snapshots refuse on any designation, including stale or malformed approval',()=>{
  const rows=[{item}];
  assert.equal(snapshotPrivacy().publicRows(rows),rows);
  snapshotPrivacy().requireUnrestricted();
  for(const privacy of [snapshotPrivacy([rule]),snapshotPrivacy([{item}]),snapshotPrivacy([],[item])])
    assert.throws(()=>privacy.requireUnrestricted(),/UNKNOWN/);
  assert.throws(()=>snapshotPrivacy([],[marker]),/^Error: Controlled Ask configuration is invalid$/);
});

test('exclude nested references and known unattributed quotes without matching public siblings',()=>{
  const privacy=snapshotPrivacy([{item:item+'.2',revision:9}],[item+'-quote']);
  const keep={id:'demo-one.21',title:'Public'};
  assert.deepEqual(privacy.publicRows([
    {id:'demo-one-quote',text:marker},{details:[{source:item+'.2',label:marker}]},
    {title:'See demo-one.2. '+marker},keep
  ]),[keep]);
});
