import test from 'node:test';
import assert from 'node:assert/strict';
import {makeControlledAsks,heldReason,groupAsks,handoffOnly,linkExpiry,refusalText,PRIVATE_LABEL} from './controlled-asks.mjs';
import {decisionView} from './home-model.mjs';

const SECRET='Synthetic secret merger (Approve / Reject)';
const item=name=>'https://example.test/item/'+name;
const now=Date.parse('2026-01-01T00:00:00Z');
const row=(name='one',extra={})=>({item:item(name),id:name,revision:3,title:SECRET,kind:'ask',status:'open',priority:1,
  unblocks:item('work'),expires:'2026-02-01T00:00:00Z',default:SECRET,options:SECRET,rec:SECRET,answerChecked:true,gates:['ask-type'],...extra});
const make=(extra={})=>makeControlledAsks([{item:item('one'),revision:3,label:'Private approval',...extra}]);

test('no designation leaves every value and reader identical',()=>{
  const read=async()=>{},view={rows:[row()],incomplete:false};
  for(const controlled of [makeControlledAsks(undefined),makeControlledAsks([])]){
    assert.equal(controlled.view(view),view);
    assert.equal(controlled.view(null),null);
    assert.equal(controlled.reader(read),read);
  }
});

test('projection keeps identity and coverage, drops private and unknown fields',()=>{
  const other=row('other'),list=Object.assign([row('one',{reason:SECRET,futureColumn:SECRET,decision:SECRET,writerChoice:{choice:SECRET}}),other],{moreThan20:true});
  const controlled=make(),result=controlled.view(list),[first]=result;
  assert.equal(result.moreThan20,true);
  assert.equal(result[1],other,'unrelated rows are the same object');
  assert.equal(list[0].title,SECRET,'the input is not changed');
  assert.deepEqual([first.item,first.id,first.revision,first.title,first.decision],[item('one'),'one',3,'Private approval','Decision recorded']);
  assert.ok(!JSON.stringify(first).includes('Synthetic secret'));
  const view=controlled.view({rows:[row(),other],incomplete:true});
  assert.equal(view.incomplete,true);
  assert.equal(view.rows.length,2);
});

test('a decided private row is redacted before any panel holds it',()=>{
  const view=make().view({rows:[],decided:[row('one',{decision:SECRET,writerChoice:{choice:SECRET}}),row('other')],incomplete:false});
  assert.deepEqual([view.decided[0].title,view.decided[0].decision],['Private approval','Decision recorded']);
  assert.ok(!JSON.stringify(view.decided[0]).includes('Synthetic secret'));
  assert.equal(view.decided[1].title,SECRET);
});

test('an unidentifiable source refuses the configuration without echoing it',()=>{
  for(const config of [{},null,'x',[null],[{revision:3}],[{item:'one',revision:3}],[{item:item('one')+'?x',revision:3}]])
    assert.throws(()=>makeControlledAsks(config),{message:'Controlled Ask configuration is invalid'});
});

test('a bad or duplicate designation stays private and held',()=>{
  const entry={item:item('one'),revision:3};
  for(const config of [[{...entry,revision:'3'}],[{item:entry.item}],[{...entry,held:'no'}],[{...entry,hold:true}],[{...entry,label:''}],[entry,entry]]){
    const result=makeControlledAsks(config).view([row()])[0];
    assert.equal(result.title,PRIVATE_LABEL);
    assert.match(heldReason(result,false,now),/^Held/);
  }
});

test('only the exact fresh open revision may be offered',()=>{
  const reason=(extra,stale=false,rule)=>heldReason(make(rule).view([row('one',extra)])[0],stale,now);
  assert.equal(reason({}),null);
  assert.match(reason({},true),/STALE/);
  assert.match(reason({},false,{held:true}),/not open for signing/);
  for(const revision of [2,4])assert.match(reason({revision}),/changed/);
  for(const extra of [{kind:undefined},{askMetadata:'incomplete'}])assert.match(reason(extra),/metadata/);
  assert.equal(reason({unblocks:undefined}),null,'linked work is optional');
  for(const status of ['blocked','deferred','hooked','closed',undefined])assert.match(reason({status}),/not open for a decision/);
  for(const expires of [undefined,'later'])assert.match(reason({expires}),/UNKNOWN/);
  assert.match(reason({expires:'2026-01-01T00:00:00Z'}),/^Expired/);
  for(const answerChecked of [false,undefined])assert.match(reason({answerChecked}),/could not be ruled out/);
  assert.match(reason({decision:SECRET}),/^Decision recorded/);
  assert.match(reason({decided:1}),/^Decision recorded/);
});

test('groups gather related cards, keep each source and do not reorder others',()=>{
  const controlled=makeControlledAsks([
    {item:item('a'),revision:3,group:'release',groupLabel:'Release approvals'},
    {item:item('c'),revision:3,group:'release'}]);
  const rows=controlled.view([row('a'),row('b'),row('c')]),groups=groupAsks(rows);
  assert.deepEqual(groups.map(g=>g.rows.map(r=>r.id)),[['a','c'],['b']]);
  assert.equal(groups[0].label,'Release approvals');
  assert.equal(groupAsks([row('x'),row('y')]).length,2);
});

test('redaction does not change which cards are featured',()=>{
  const rows=[row('a',{kind:undefined,title:'ASK Stiwi: '+SECRET}),row('b',{kind:undefined}),row('c')];
  const controlled=makeControlledAsks(['a','b'].map(name=>({item:item(name),revision:3})));
  const ids=view=>decisionView(view).featured.map(r=>r.id);
  assert.deepEqual(ids(controlled.view({rows})),ids({rows}));
});

test('designated records are withheld and renamed wherever another record links to them',async()=>{
  const link={iri:item('one'),label:SECRET,subject:item('work'),object:item('one'),relation:'r'};
  const plain={iri:item('two'),label:'Public',subject:item('work'),object:item('two'),relation:'r'};
  const read=make().reader(async iri=>({iri,title:'Work',links:[link,plain],
    raw:{facts:[{value:item('one'),label:SECRET},{value:'x'}],rows:[{subject:item('one'),object:item('work'),label:SECRET}]}}));
  await assert.rejects(read(item('one')),/private/);
  assert.equal(read.withheld(item('one')),true);
  assert.equal(read.withheld(item('work')),false);
  const record=await read(item('work'));
  assert.ok(!JSON.stringify(record).includes('Synthetic secret'));
  assert.deepEqual(record.links.map(l=>l.label),['Private approval','Public']);
});

test('only a Deck handoff is accepted, and refusals never quote the request',async()=>{
  for(const deps of [undefined,{enabled:false,reason:SECRET},{enabled:true,read(){},nativeSettlement:{}}])
    await assert.rejects(handoffOnly(async()=>deps)(row()),error=>refusalText(error)==='Held · signing is off on this site');
  const handoff={url:'https://sign.example.test/deck/'};
  assert.deepEqual(await handoffOnly(async()=>({enabled:true,handoff}))(row()),{handoff});
  for(const error of [Error(SECRET),{code:'changed',reason:SECRET},{code:'expired',reason:SECRET},undefined])
    assert.ok(!refusalText(error).includes('Synthetic secret'));
});

test('a request may not outlive its Ask',()=>{
  const url=at=>'https://sign.example.test/deck/?'+new URLSearchParams({request:'https://example.test/r',revision:1,seed:item('one'),itemRevision:3,expiresAt:at});
  const end=Date.parse(row().expires)/1000;
  assert.equal(linkExpiry(url(end),row()),end*1000);
  assert.equal(linkExpiry(url(end+1),row()),null);
});

test('cross-references with raw comments and unattributed quotations stay private across revisions',async()=>{
  const source=item('demo-1'),quote=item('demo-quote');
  const guard=makeControlledAsks([{item:source,revision:3}],[quote]);
  const other=row('public',{title:'Public'});
  for(const revision of [2,3,4]){
    const rows=guard.view([row('demo-1',{revision}),row('demo-quote'),row('ref',{reason:'See demo-1'}),other]);
    assert.deepEqual(rows.map(r=>r.title),[PRIVATE_LABEL,'Public']);
    assert.equal(rows[1],other);
    const read=guard.reader(async iri=>({iri,revision,title:SECRET,description:SECRET,default:SECRET,
      comments:[{text:SECRET}],raw:{facts:[{value:source}],comments:[{text:SECRET}]}}));
    await assert.rejects(read(quote),/private/);
    const result=await read(item('ref'));
    assert.match(result.coverage,/UNKNOWN/);
    assert.ok(!JSON.stringify(result).includes(SECRET));
  }
});
