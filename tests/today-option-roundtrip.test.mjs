// Offline trace of an Ask from the stored query text to the submitted choice:
// excerpt -> batch -> card row -> choices -> choice request. All data is synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {asks,batchChoicesReader} from '../web/today/asks/model.mjs';
import {askChoices} from '../web/today/ask-choices.mjs';
import {makeAskChoiceAdapter} from '../web/today/ask-choice-adapter.mjs';
import {choiceStore} from './choice-store-fixture.mjs';
import {askExcerpts} from './ask-excerpts.mjs';

const load=name=>JSON.parse(readFileSync(new URL('../web/today/asks/'+name,import.meta.url)));
const definitions={asks:load('query.json'),items:load('items.json')};
const now=Date.parse('2026-10-22T17:00:00Z'),origin='https://reader.example';
const prefix=definitions.items.graph.replace('/project/','/item/')+'-';
const body=(def,rows)=>({query:def.name,sparql:def.template,rows,count:rows.length,truncated:false});

const LONG='Request changes: keep the current sample shelf, relabel every blue box, and bring the plan back after the next review';
// Neither the item names nor the labels are in alphabetical order.
const three=['Yes','No',LONG],reordered=[LONG,'Yes','No'];
const stored=labels=>'Sample question.\n\nOPTIONS\n'+labels.map((label,i)=>`${'ABC'[i]}. ${label}`).join('\n')+'\n\nREC: '+'ABC'[labels.indexOf('No')]+'\n';
const sources=[
  {name:'zebra',labels:three,desc:stored(three)},
  {name:'mango',labels:reordered,desc:stored(reordered)},
  {name:'apple',labels:['Yes','No'],desc:'Sample yes or no question.'}
];
const slugs=new Map([['Yes','yes'],['No','no'],[LONG,'request-changes-keep-the-current']]);
const ids=labels=>labels.map((label,i)=>`choose-${i+1}-${slugs.get(label)}`);

// `order` is the order in which the reader returns rows, for both queries.
async function cards(list,order=list.map((_,i)=>i)){
  const facts=list.map(({name,desc},i)=>({item:prefix+name,id:(prefix+name).split('/').at(-1),title:'Approve the sample?',priority:1,rank:String(i+1),status:'open',revision:i+2,modified:'2026-10-21T01:00:00Z',...askExcerpts(definitions.items.template,{desc})}));
  const rows=order.map(i=>facts[i]),batchBody=body(definitions.items,rows);
  // The list query carries no option text; only the batch does.
  const labelled=rows.map(({options,rec,...row})=>({...row,gate:'ask-type'}));
  const view=asks({asks:body(definitions.asks,labelled),unlabelled:[],items:[],batchBody},definitions,now);
  const read=batchChoicesReader({endpoint:origin,definition:definitions.items,request:async()=>batchBody});
  return Promise.all(view.rows.map(async row=>{
    assert.equal(row.answerChecked,true);
    const {options,rec}=await read(row.item,row.revision);
    return {row,name:row.item.slice(prefix.length),parsed:askChoices({title:row.title,options,rec})};
  }));
}
// The card submits the position and label of the button that carries this ID.
async function submit({row,parsed},id){
  let sent;
  const adapter=makeAskChoiceAdapter({endpoint:origin+'/choice'},{readerOrigin:origin,openStore:choiceStore,now:()=>'2026-10-22T17:00:00Z',fetcher:async(_,init)=>{
    sent=JSON.parse(init.body);
    return Response.json({recorded:{item:sent.item,itemRevision:sent.itemRevision,option:sent.option,at:sent.clientTime,by:'https://example.test/actor/demo',record:'sample'}});
  }});
  const index=parsed.choices.findIndex(choice=>choice.id===id);
  await adapter.record(row,{index,text:parsed.choices[index].label});
  assert.equal(adapter.state(row).phase,'recorded');
  return sent;
}

test('three options keep their IDs, labels and submissions in every batch order',async()=>{
  assert.ok(LONG.length>100&&LONG.length<=120);
  for(const order of [[0,1,2],[2,1,0],[1,2,0]]){
    const view=await cards(sources,order);
    assert.deepEqual(view.map(card=>card.name),sources.map(source=>source.name));
    for(const [at,card] of view.entries()){
      const {labels}=sources[at],{choices}=card.parsed;
      assert.deepEqual(choices.map(choice=>choice.id),[...ids(labels),'later','comment']);
      assert.equal(new Set(choices.map(choice=>choice.id)).size,choices.length);
      // Tap in reverse so that a submission cannot pass by following tap order.
      for(const [index,label] of [...labels,'Later'].entries().toArray().reverse()){
        const id=[...ids(labels),'later'][index];
        const {clientTime,choiceId,...sent}=await submit(card,id);
        assert.deepEqual(sent,{item:prefix+sources[at].name,itemRevision:at+2,option:{index,text:label}},id);
      }
    }
  }
});

test('reordered options move the ID position, never the label or recommendation it names',async()=>{
  const [before,after]=await cards(sources);
  for(const card of [before,after]){
    assert.equal(card.parsed.source,'options');
    for(const choice of card.parsed.choices.filter(choice=>choice.action==='choose'))assert.ok(choice.id.endsWith('-'+slugs.get(choice.label)),choice.id);
    assert.deepEqual(card.parsed.choices.filter(choice=>choice.recommended).map(choice=>choice.label),['No']);
  }
  assert.equal(before.parsed.recommended,'choose-2-no');assert.equal(after.parsed.recommended,'choose-3-no');
});

test('Later is its own action after the three options',async()=>{
  const [card]=await cards(sources);
  assert.deepEqual(card.parsed.choices.map(choice=>choice.action),['choose','choose','choose','later','comment']);
  assert.deepEqual(card.parsed.choices.filter(choice=>choice.label==='Later').map(choice=>choice.id),['later']);
});

test('only a genuine binary question gets the Yes / No control',async()=>{
  const unreadable=[
    {name:'yak',desc:stored(['Yes','No',LONG+' '+LONG])},
    {name:'fig',desc:'Sample question.\n\nOPTIONS\nA. Yes\nB. No\nD. '+LONG+'\n\nREC: B\n'}
  ];
  const [lost,skipped,binary]=await cards([...unreadable,sources[2]]);
  assert.equal(binary.parsed.source,'fallback');
  assert.deepEqual(binary.parsed.choices.map(choice=>choice.id),['choose-1-yes','choose-2-no','later','comment']);
  // A third option that cannot be read in full offers nothing, not a binary vote.
  for(const card of [lost,skipped]){
    assert.equal(card.parsed.source,'unknown',card.name);
    assert.deepEqual(card.parsed.choices,[]);
  }
});
