// Synthetic Needs you rows and seven daily checks for the compact trends.
// Names are invented; nothing here is a retained observation.
import {GRAPH} from '../web/today/knowledge/model.mjs';
import {captureDaily,dailySeries} from '../web/today/trends/model.mjs';

export const now=Date.parse('2026-01-07T12:00:00Z'),day=86400000;
export function row(name,extra={}){
  const id=GRAPH.split('/').at(-1)+'-'+name;
  return {id,item:new URL('/item/'+id,GRAPH).href,revision:1,title:'Synthetic gate '+name,status:'open',priority:1,
    created:'2026-01-05T12:00:00Z',modified:'2026-01-06T00:00:00Z',gates:['desk'],answerChecked:true,...extra};
}
const owner=name=>'https://example.test/principal/'+name;
export const question=(n,extra)=>row('question'+n,{created:'2026-01-03T00:00:00Z',kind:'ask',unblocks:'https://example.test/item/linked',default:'Keep waiting',expires:'2026-01-09T12:00:00Z',title:`Synthetic question ${n}, keep the nightly export running?`,options:'Keep it | Stop it',rec:'Keep it',...extra});
export const blocked=(name,who,extra)=>row(name,{status:'blocked',...(who?{owner:owner(who)}:{}),...extra});
export const overdue=(name,who)=>row(name,{status:'in_progress',due:'2026-01-07',...(who?{owner:owner(who)}:{})});

// Six earlier checks: a question asked on 01-03 ages daily, and the at-risk
// count moves. 01-01 and 01-02 are verified zeros for age. The page read
// supplies today.
const week=[[0,0],[0,3],[1,3],[1,1],[1,0],[1,2]];
const history=(skip=[],partial=[])=>dailySeries(week.flatMap(([asked,risk],i)=>{
  const ago=6-i,at=now-ago*day,modified=new Date(at).toISOString();
  if(skip.includes(ago))return [];
  const rows=[...(asked?[question(1,{created:'2026-01-03T00:00:00Z',modified})]:[]),
    ...Array.from({length:risk},(_,n)=>blocked('gate'+(n+1),null,{created:'2026-01-01T00:00:00Z',modified}))];
  return [captureDaily({rows,incomplete:partial.includes(ago),facts:rows.length},at,now)];
}),now);

const mixed=[question(1),blocked('gate1','demo-owner'),blocked('gate2','demo-owner'),overdue('gate3')];
export const states={
  complete:{series:history(),rows:mixed},
  several:{series:history(),rows:[...mixed,question(2),question(3)]},
  partial:{series:history([],[3]),rows:mixed.slice(0,3),incomplete:true},
  stale:{series:history(),rows:mixed,stale:'live read failed'},
  zero:{series:history(),rows:[]},
  // A failed read with no cached rows, and two days nobody checked.
  missing:{series:history([1,4]),rows:null},
  // Nothing retained and nothing read, as in the public build.
  empty:{series:undefined,rows:null},
  many:{series:history(),rows:[question(1),question(2),question(3),blocked('gate1'),
    ...['first-synthetic-owner','second-synthetic-owner','third-synthetic-owner-with-a-very-long-unbroken-name'].map((who,i)=>blocked('gate'+(i+2),who)),blocked('gate5','first-synthetic-owner')]}
};
