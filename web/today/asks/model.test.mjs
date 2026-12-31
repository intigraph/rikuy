import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {asks,later,sourceControl,asksReader,titleItems,askChoices,askChoicesReader} from './model.mjs';
import {feedRelevant} from '../feed-relevance.mjs';
const load=name=>JSON.parse(fs.readFileSync(new URL(name,import.meta.url)));
const definitions={asks:load('./query.json'),titles:load('./titles.json'),item:load('./item.json'),items:load('./items.json')},control=load('./control.json');
const laterDef=JSON.parse(fs.readFileSync(new URL('../later/query.json',import.meta.url)));
const now=Date.parse('2026-10-22T17:00:00Z');
const IRI=id=>'https://seeds.local/item/'+id;
const row=(id='aegis-one',extra={})=>({item:IRI(id),id,title:'Choose <script>literal</script>',priority:1,rank:'2',status:'open',revision:1,modified:'2026-10-21T01:00:00Z',created:'2026-10-20T01:00:00Z',gate:'desk',options:'',rec:'',...extra});
const body=(def,rows,sparql=def.template)=>({query:def.name,sparql,rows,count:rows.length,truncated:false});
const itemBody=(seed,rows)=>body(definitions.item,rows,definitions.item.template.replaceAll('{seed}',seed));
const composite=(rows,titled=[],items=[])=>({asks:body(definitions.asks,rows),unlabelled:titled,items});
const positive={query:control.name,sparql:control.template,rows:[{item:IRI('aegis-blh.1'),revision:1}],count:1,truncated:false};

test('every labelled seed is a card: no page cut, gates folded, OPTIONS and REC kept',()=>{
  const rows=Array.from({length:49},(_,i)=>row('aegis-'+String(i).padStart(2,'0'),{rank:String(i)}));
  rows.push(row('aegis-00',{gate:'decision-needed',options:'A | B',rec:'A'}));
  const view=asks(composite(rows),definitions,now);
  assert.equal(view.rows.length,49);assert.equal(view.incomplete,false);
  const first=view.rows.find(r=>r.id==='aegis-00');assert.deepEqual(first.gates,['desk','decision-needed']);assert.equal(first.options,'A | B');assert.equal(first.rec,'A');
});

test('a titled ASK with no gate label is read by point and shown',()=>{
  const seed=IRI('aegis-hwd'),one=row('aegis-hwd',{gate:undefined,title:'ASK Stiwi: brief stays HTTP-only'});delete one.gate;
  const view=asks(composite([row()],[seed],[{seed,body:itemBody(seed,[one])}]),definitions,now);
  assert.deepEqual(view.rows.map(r=>r.id).sort(),['aegis-hwd','aegis-one']);
  assert.deepEqual(view.rows.find(r=>r.id==='aegis-hwd').gates,['ask-title']);
});

test('a titled ASK the reads did not cover is UNKNOWN, never silently absent',()=>{
  assert.throws(()=>asks(composite([row()],[IRI('aegis-missing')],[]),definitions,now),/Titled ask missing/);
});

test('changed queries, partial input and foreign gates refuse',()=>{
  for(const input of [{...composite([row()]),asks:{...body(definitions.asks,[row()]),query:'daily_brief_asks_v3'}},
    {...composite([row()]),asks:{...body(definitions.asks,[row()]),truncated:true}},
    composite([row('aegis-one',{gate:'guessed-approval'})]),composite([row(),row()])])assert.throws(()=>asks(input,definitions,now));
});

test('titles arm accepts only ASK Stiwi titles on aegis items',()=>{
  const t=rows=>body(definitions.titles,rows);
  assert.deepEqual(titleItems(t([{item:IRI('aegis-hwd'),title:'ASK Stiwi: x',status:'open'}]),definitions.titles),[IRI('aegis-hwd')]);
  for(const bad of [[{item:IRI('aegis-hwd'),title:'Not an ask',status:'open'}],[{item:'https://evil.example/x',title:'ASK Stiwi',status:'open'}]])assert.throws(()=>titleItems(t(bad),definitions.titles));
});

test('reader: control first, then list, titles and one batch for all titled asks',async()=>{
  const calls=[],seed=IRI('aegis-hwd');
  const read=asksReader({endpoint:'https://reader.example',control,definitions,request:async(url,options)=>{
    const name=options.body.name;calls.push(name);
    if(name===control.name)return positive;
    if(name===definitions.asks.name)return body(definitions.asks,[row()]);
    if(name===definitions.titles.name)return body(definitions.titles,[{item:IRI('aegis-one'),title:'ASK Stiwi: labelled too',status:'open'},{item:seed,title:'ASK Stiwi: unlabelled',status:'open'}]);
    return body(definitions.items,[row(seed.split('/').at(-1),{title:'ASK Stiwi: unlabelled'})]);
  }});
  const result=await read({name:definitions.asks.name,params:{}},new AbortController().signal);
  assert.deepEqual(calls,[control.name,definitions.asks.name,definitions.titles.name,definitions.items.name]);
  assert.deepEqual(result.unlabelled,[seed]);assert.equal(result.batchBody.rows.length,1);
});

test('missing population control prevents every asks read',async()=>{
  let calls=0;const read=asksReader({endpoint:'https://reader.example',control,definitions,request:async()=>{calls++;return {...positive,rows:[],count:0};}});
  await assert.rejects(()=>read({name:definitions.asks.name,params:{}},new AbortController().signal));assert.equal(calls,1);
  sourceControl(positive,control);
});

test('later lists stiwi-later seeds and refuses an invalid priority',()=>{
  const l=rows=>body(laterDef,rows);
  assert.equal(later(l([row('aegis-two',{priority:2})]),laterDef,now)[0].priority,2);
  assert.throws(()=>later(l([row('aegis-two',{priority:9})]),laterDef,now));
});


test('explicit overseer Asks need no legacy title or human-gate label',()=>{
  const one=row('aegis-new',{gate:'ask-type',kind:'ask',title:'Choose a color',unblocks:IRI('aegis-work'),linkedResource:true,default:'Keep the current color',expires:'2026-12-01T12:00:00Z'});
  const result=asks(composite([one]),definitions,now);
  assert.equal(result.rows.length,1);
  assert.equal(result.rows[0].unblocks,IRI('aegis-work'));
  assert.equal(result.rows[0].default,'Keep the current color');
  // A row that claims a linked resource but carries bad metadata marks only its own card.
  for(const change of [{kind:'task'},{unblocks:undefined},{unblocks:one.item},{unblocks:'https://other.test/item/1'},{default:''},{expires:'yesterday'}]){
    const view=asks(composite([{...one,...change}]),definitions,now);
    assert.equal(view.rows.length,1);assert.equal(view.rows[0].askMetadata,'incomplete',JSON.stringify(change));
    assert.equal(view.rows[0].kind,undefined);assert.equal(view.rows[0].default,undefined);assert.equal(view.rows[0].expires,undefined);
  }
});

test('an Ask without linked work is still an Ask; the panel stays live',()=>{
  const plain={...row(),gate:'ask-type',kind:'ask',default:'Keep it',expires:'2026-12-01T12:00:00Z'};
  for(const [changes,expected] of [[{},undefined],[{default:undefined,expires:undefined},undefined],[{default:' '},'incomplete'],[{expires:'yesterday'},'incomplete']]){
    const next=JSON.parse(JSON.stringify({...plain,...changes})),[card]=asks(composite([next]),definitions,now).rows;
    assert.deepEqual([card.kind,card.askMetadata,card.unblocks],[expected?undefined:'ask',expected,undefined]);
    if(!expected)assert.deepEqual([card.default,card.expires],[next.default,next.expires]);
  }
});

test('a link that is not a resource leaves an ordinary Needs-you card and the panel stays live',()=>{
  for(const linkedResource of [false,'false']){
    const plain=row('aegis-plain',{gate:'ask-type',kind:'ask',title:'Renew the library card',owner:'https://seeds.local/principal/someone',due:'2026-11-30'});
    Object.assign(plain,{linkedResource,unblocks:'some text'});
    const view=asks(composite([row(),plain]),definitions,now);
    assert.deepEqual(view.rows.map(r=>r.id).sort(),['aegis-one','aegis-plain']);
    const card=view.rows.find(r=>r.id==='aegis-plain');
    assert.equal(card.title,'Renew the library card');assert.equal(card.due,'2026-11-30');assert.equal(card.owner,'https://seeds.local/principal/someone');
    // No overseer default/expiry treatment and no typed Ask, so no decision control.
    for(const key of ['kind','unblocks','default','expires','askMetadata'])assert.equal(card[key],undefined,key);
  }
  // Stray default/expiry on such a row is not given overseer treatment either.
  const stray=row('aegis-plain',{kind:'ask',gate:'desk',default:'Do nothing',expires:'2026-12-01T12:00:00Z'});
  Object.assign(stray,{linkedResource:false,unblocks:'some text'});
  const card=asks(composite([stray]),definitions,now).rows[0];
  assert.equal(card.kind,undefined);assert.equal(card.default,undefined);assert.equal(card.expires,undefined);
});

test('one malformed linked Ask marks only its own card; the valid Ask beside it keeps its decision',()=>{
  const good=row('aegis-good',{gate:'ask-type',kind:'ask',title:'Choose a color',unblocks:IRI('aegis-work'),linkedResource:true,default:'Keep it',expires:'2026-12-01T12:00:00Z'});
  const bad={...good,id:'aegis-bad',item:IRI('aegis-bad'),unblocks:'not-an-item'};
  const view=asks(composite([good,bad,row()]),definitions,now);
  assert.equal(view.rows.length,3);
  const byId=Object.fromEntries(view.rows.map(r=>[r.id,r]));
  assert.equal(byId['aegis-bad'].askMetadata,'incomplete');assert.equal(byId['aegis-bad'].kind,undefined);
  assert.equal(byId['aegis-good'].kind,'ask');assert.equal(byId['aegis-good'].askMetadata,undefined);assert.equal(byId['aegis-good'].unblocks,IRI('aegis-work'));
  assert.equal(byId['aegis-one'].askMetadata,undefined);
});

test('read-integrity refusals still make the asks panel Unavailable',()=>{
  const good=row('aegis-good',{gate:'ask-type',kind:'ask',unblocks:IRI('aegis-work'),linkedResource:true,default:'Keep it',expires:'2026-12-01T12:00:00Z'});
  const plain=row('aegis-plain',{gate:'ask-type',kind:'ask'});
  const cases={
    count:{...composite([good,plain]),asks:{...body(definitions.asks,[good,plain]),count:3}},
    truncation:{...composite([good,plain]),asks:{...body(definitions.asks,[good,plain]),truncated:true}},
    duplicate:composite([good,good]),
    revisions:composite([plain,{...plain,gate:'desk',revision:2}]),
    foreignGate:composite([plain,row('aegis-other',{gate:'guessed-approval'})]),
  };
  for(const [name,input] of Object.entries(cases))assert.throws(()=>asks(input,definitions,now),Error,name);
});

test('conflicting metadata across gates refuses rather than choosing one',()=>{
  const one=row('aegis-new',{gate:'ask-type',kind:'ask',unblocks:IRI('aegis-work'),linkedResource:true,default:'Wait',expires:'2026-12-01T12:00:00Z'});
  assert.throws(()=>asks(composite([one,{...one,gate:'desk',default:'Proceed'}]),definitions,now),/Conflicting Ask metadata/);
});

test('the v6 list query no longer extracts OPTIONS/REC; status is joined before priority',()=>{
  const t=definitions.asks.template;
  assert.equal(definitions.asks.name,'daily_brief_asks_v6');
  for(const gone of ['?options','?rec','schema:description','seeds:notes','STRBEFORE'])assert.ok(!t.includes(gone),gone);
  assert.ok(t.indexOf('seeds:status ?status')<t.indexOf('seeds:priority ?priority'));
  assert.equal(definitions.titles.name,'daily_brief_ask_titles_v2');
  assert.ok(definitions.titles.template.includes('VALUES ?status { "open" "in_progress" "blocked" "deferred" }'));
});

test('OPTIONS/REC are read per Ask by point read, cached by revision, and retried after a failure',async()=>{
  const seed=IRI('aegis-one'),calls=[];let fail=true;
  const read=askChoicesReader({endpoint:'https://reader.example',definition:definitions.item,request:async(url,options)=>{
    calls.push([url,options.body]);
    if(fail){fail=false;throw new Error('HTTP 408');}
    return itemBody(seed,[row('aegis-one',{options:' A | B ',rec:'A'})]);
  }});
  await assert.rejects(read(seed,1));
  assert.deepEqual(await read(seed,1),{options:'A | B',rec:'A'});
  await read(seed,1);
  assert.equal(calls.length,2);
  assert.deepEqual(calls[1],['https://reader.example/ask',{name:'daily_brief_ask_item_v5',params:{seed}}]);
  await read(seed,2);assert.equal(calls.length,3);
  assert.throws(()=>askChoices(itemBody(seed,[row('aegis-two')]),definitions.item,seed),/changed/);
});

// A constant-subject `?item seeds:priority ?priority ; seeds:status ?status`
// chain took 4-10 s per seed and timed the panel out; item_v2 reads status as
// OPTIONAL and keeps v1's required-status semantics with FILTER(BOUND(?status)).
test('item_v2 template reads status as OPTIONAL with a BOUND filter',()=>{
  const {name,template,params,rowCap}=definitions.item;
  assert.equal(name,'daily_brief_ask_item_v5');
  assert.doesNotMatch(template,/seeds:priority\s+\?priority\s*;\s*seeds:status/);
  assert.match(template,/\?item seeds:priority \?priority \. OPTIONAL \{ \?item seeds:status \?status \}/);
  assert.match(template,/FILTER\(BOUND\(\?status\)\) \} \} LIMIT 2$/);
  assert.deepEqual(params,[{name:'seed',type:'iri',required:true}]);
  assert.equal(rowCap,3);
});

test('a missing batch keeps labelled cards and never falls back to point reads',async()=>{
  const calls=[];
  const read=asksReader({endpoint:'https://reader.example',control,definitions,request:async(_,options)=>{
    const name=options.body.name;calls.push(name);
    if(name===control.name)return positive;
    if(name===definitions.asks.name)return body(definitions.asks,[row()]);
    if(name===definitions.titles.name)return body(definitions.titles,[]);
    throw Error('unregistered batch');
  }});
  const result=await read({},new AbortController().signal);
  assert.equal(asks(result,definitions,now).rows.length,1);
  assert.deepEqual(calls,[control.name,definitions.asks.name,definitions.titles.name,definitions.items.name]);
});

test('point and batch cards require the decision label and fail closed on unreadable details',()=>{
  const at='2026-12-10T20:00:00Z';
  const actor=definitions.titles.template.match(/ASK (\w+)/)[1];
  const decision=`DECISION (${actor}, via example.test Today, ${at}): option 1: Blue: <b>sky</b>`;
  const one={...row(),options:'Blue | Green',decision};
  const read=r=>askChoices(itemBody(r.item,[r]),definitions.item,r.item);
  assert.deepEqual(read(one),{options:one.options,rec:''});
  const expected=`Decided: Blue: <b>sky</b> · ${at}`;
  assert.equal(read({...one,decided:1}).decision,expected);
  for(const bad of [undefined,42,'DECISION broken',decision.replace('12-10','02-31'),decision.replace('option 1','option x'),decision+'x'.repeat(512)]){
    assert.equal(read({...one,decided:1,decision:bad}).decision,'Decided · details unavailable');
  }
  const batchBody=body(definitions.items,[{...one,decided:2}]);
  const view=asks({...composite([row()]),batchBody},definitions,now);
  // This choice is not an offered option, so the card stays pending with its record.
  assert.equal(view.rows[0].decision,expected);
  assert.equal(view.rows[0].options,one.options);
});

const sample=definitions.asks.graph.split('/').at(-1)+'-sample';
const actor=definitions.titles.template.match(/ASK (\w+)/)[1];
const recorded=(choice,at='2026-10-22T16:00:00Z')=>({decided:1,decision:`DECISION (${actor}, via example.test Today, ${at}): option 0: ${choice}`});
// One Ask as the list and the batch return it after the writer's commit.
const split=(detail={},listed={})=>{
  const base={options:'Blue | Green',rec:'Blue',revision:4,...listed};
  return asks({...composite([row(sample,{...listed,revision:4})]),batchBody:body(definitions.items,[{...row(sample),...base,...detail}])},definitions,now);
};
const where=view=>[view.rows.length,view.decided.length];

test('a confirmed decision leaves pending on every read while its item stays open',()=>{
  for(const status of ['open','in_progress','blocked']){
    const view=split(recorded('Green'),{status});
    assert.deepEqual(where(view),[0,1],status);
    const [kept]=view.decided;
    assert.equal(kept.status,status);
    assert.equal(kept.writerChoice.choice,'Green');
    assert.match(kept.decision,/^Decided: Green · /);
    assert.equal(view.incomplete,false);
  }
  // The offered options can also come from the title, or be the plain Yes / No.
  assert.deepEqual(where(split({...recorded('later this week'),options:'',rec:'',title:'Sample (now / later this week)'},{title:'Sample (now / later this week)'})),[0,1]);
  assert.deepEqual(where(split({...recorded('Yes'),options:'',rec:''})),[0,1]);
  // Reply-by dates do not undo an answer.
  assert.deepEqual(where(split(recorded('Green'),{gate:'ask-type',kind:'ask',expires:'2026-10-01T00:00:00Z'})),[0,1]);
});

test('an Ask without an exact confirmed decision stays pending',()=>{
  const cases={
    'no decision':{},
    'a comment without the label':{...recorded('Green'),decided:undefined},
    'an unreadable decision':{decided:1,decision:'DECISION broken'},
    'a label without a comment':{decided:1},
    'Later keeps the question open':recorded('Later'),
    'an answer the question no longer offers':recorded('Red'),
    'options that cannot be read in full':{...recorded('Green'),options:'Blue | Green'.padEnd(280,'x')},
    'another revision':{...recorded('Green'),revision:3}
  };
  for(const [name,detail] of Object.entries(cases))assert.deepEqual(where(split(detail)),[1,0],name);
  // Expired and unanswered is still a question.
  assert.deepEqual(where(split({},{gate:'ask-type',kind:'ask',expires:'2026-10-01T00:00:00Z'})),[1,0]);
  // A failed batch proves nothing.
  assert.deepEqual(where(asks(composite([row(sample)]),definitions,now)),[1,0]);
});

test('one decision never hides another Ask, and a title-only Ask follows the same rule',()=>{
  const other=sample+'2',titled=sample+'3',seed=IRI(titled),title='ASK '+actor+': sample?';
  const items=[{...row(sample),...recorded('Yes')},row(other),{...row(titled,{title}),...recorded('No')}];
  const view=asks({...composite([row(sample),row(other)],[seed]),batchBody:body(definitions.items,items)},definitions,now);
  assert.deepEqual(view.rows.map(r=>r.id),[other]);
  assert.deepEqual(view.decided.map(r=>r.id).sort(),[sample,titled]);
});

test('an edit to a decided Ask is still read again',()=>{
  const view=split(recorded('Green')),entity=IRI(sample);
  const page={capture:'old_and_new_values',records:[
    {op:'retract',entity,attribute:'https://schema.org/version',old_value:4},{op:'assert',entity,attribute:'https://schema.org/version',value:5}]};
  assert.equal(feedRelevant(definitions.asks.name,view,page),true);
});

test('108 gate facts with two signed ranks retain all 44 questions',()=>{
  const gates=['desk','needs-stiwi','decision-needed','blocked:human'];
  const facts=Array.from({length:44},(_,i)=>{
    const rank=i===0?'-2':i===1?'-10':String(i);
    return gates.slice(0,i<12?1:i<22?2:i<34?3:4).map(gate=>row('aegis-q'+i,{gate,rank}));
  }).flat();
  const view=asks(composite(facts),definitions,now);
  assert.equal(view.facts,108);
  assert.equal(view.rows.length,44);
  assert.equal(view.rows.reduce((n,r)=>n+r.gates.length,0),108);
  assert.deepEqual(view.rows.slice(0,2).map(r=>r.rankLabel),['Rank -10','Rank -2']);
  assert.deepEqual(asks(composite(facts.reverse()),definitions,now).rows.map(r=>r.id),view.rows.map(r=>r.id));
});

test('exact decimal rank ties, missing values and malformed ranks stay deterministic',()=>{
  const ranks=['9000000000000000000','8999999999999999999.999999999','-0.000000001',null,
    '9e3','9000000000000000000.000000001','1.0000000001',false,{},'',NaN,0];
  const view=asks(composite(ranks.map((rank,i)=>row('aegis-b'+i,{rank}))),definitions,now);
  assert.deepEqual(view.rows.slice(0,4).map(r=>r.id),['aegis-b2','aegis-b11','aegis-b1','aegis-b0']);
  assert.equal(view.rows.length,ranks.length);
  assert.equal(view.rows.filter(r=>r.rankLabel==='Rank unknown').length,7);
  assert.equal(view.rows.find(r=>r.id==='aegis-b3').rankLabel,undefined);
});

test('answer coverage requires a matching batch revision even when no decision is recorded',()=>{
  const checked=rows=>asks({...composite([row()]),batchBody:body(definitions.items,rows)},definitions,now).rows[0].answerChecked;
  assert.equal(checked([]),false);
  assert.equal(checked([{...row(),revision:2}]),false);
  assert.equal(checked([row()]),true);
});

test('list and title reads overlap only after population control', async()=>{
  const held=Promise.withResolvers(),calls=[];
  const read=asksReader({endpoint:'https://reader.example',control,definitions,request:async(_,options)=>{
    const {name}=options.body;calls.push(name);
    if(name===control.name)return positive;
    if(name===definitions.asks.name)return held.promise;
    return body(name===definitions.titles.name?definitions.titles:definitions.items,[]);
  }});
  const result=read({},new AbortController().signal);
  await new Promise(resolve=>setImmediate(resolve));
  held.resolve(body(definitions.asks,[]));
  assert.deepEqual(calls,[control.name,definitions.asks.name,definitions.titles.name]);
  await result;
});

test('40 is not a card cap; title-only and query boundaries mark partial coverage',()=>{
  const rows=Array.from({length:401},(_,i)=>row(definitions.asks.graph.split('/').at(-1)+'-'+i));
  for(const n of [39,40,41,399,400]){
    const view=asks(composite(rows.slice(0,n)),definitions,now);
    assert.equal(view.rows.length,n);
    assert.equal(view.incomplete,n===400);
  }
  assert.throws(()=>asks(composite(rows),definitions,now),/overflowing/);
  for(const n of [24,25,26]){
    const extra=rows.slice(0,n);
    const view=asks({...composite([],extra.map(r=>r.item)),batchBody:body(definitions.items,extra)},definitions,now);
    assert.equal(view.rows.length,Math.min(n,25));
    assert.equal(view.incomplete,n>25);
  }
  for(const titleCount of [299,300])
    assert.equal(asks({...composite(rows.slice(0,titleCount)),titleCount},definitions,now).incomplete,titleCount===300);
});
