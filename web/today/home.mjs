import {split} from './split.mjs';
import {readBoard} from './split-board.mjs';
import {inspectButton,detailsDialog} from './evidence.mjs';
import {refreshNotice} from './counts.mjs';
import {notificationSettings} from './push.mjs';
// Read-only Today view. Independent bounded readers and admitted projection
// stats; no producer activation. Missing data never masquerades as empty.
import {validateEndpoint} from './feed.mjs';
import {pageReads} from './page-reads.mjs';
import {makeAskChoiceAdapter,hasCuratedRequest} from './ask-choice-adapter.mjs';
import * as readerConfig from './reader-config.mjs';
import {FeedSocket} from './feed-socket.mjs';
import {GRAPH} from './knowledge/model.mjs';
import {makeRecordReader} from './record-reader.mjs';
import {semwebReader,SPEED_OFF} from './watches/model.mjs';
import {WATCHES,watchDefinition,watchParams,validateWatch,renderWatches,watchSeen,rememberWatches} from './knowledge/watches.mjs';
import {PriorityClient} from './priorities/model.mjs';
import {asks as decodeAsks,asksReader,batchChoicesReader,batchRequestReader,later as decodeLater} from './asks/model.mjs';
import {deploys as decodeDeploys,paceParams} from './pace/model.mjs';
import {changes as decodeChanges,changesParams,changesReader} from './changes/model.mjs';
import {digest,logEntries,deployTotal,deployScope} from './home-model.mjs';
import {StatsClient,statsWindow} from './projection-metrics.mjs';
import {heldReader,heldTitleReader,heldTitleBatchReader} from './held/model.mjs';
import {coverageParams,recentlyDeferred,deferredReader} from './recently-deferred/model.mjs';
import {configureTrends,setOutcome,$,el,controls,renderChanges,stamp,mark,unavailable,renderAsks,renderLater,renderPriorities,deployRows,tabs,renderOverview,setRecordReader,recordButton,cite,setControlledAsks,setAskDecisionAdapter,setAskChoiceAdapter,setAskChoicesReader,renderHeldPanel,setHeldTitleReader} from './home-view.mjs';
import {mountOutcome} from './outcome/view.mjs';
import {makeControlledAsks} from './controlled-asks.mjs';
let todayRequests,outcome;
// Redact designated sources as rows arrive, before any panel can hold them.
let controlled,controlledError;
try{controlled=makeControlledAsks(readerConfig.controlledAsks,readerConfig.quoteSources);setControlledAsks(controlled);}catch(error){controlledError=error;}
if(readerConfig.askChoice){
  const choices=makeAskChoiceAdapter(readerConfig.askChoice,{
    readerOrigin:readerConfig.readerOrigin,
    onRecorded:(row,proof)=>outcome?.recorded(row,proof),
    reload:()=>{const client=clients.find(c=>c.definition?.name==='daily_brief_asks_v6');client?.kick('reload');}
  });
  setAskChoiceAdapter(choices,async row=>{if(!todayRequests)throw Error('Request batch unavailable');return hasCuratedRequest(await todayRequests(),row);});
  // Saved choices do not wait for the live readers.
  choices.start();
}
if(readerConfig.askDecisionsEnabled===true&&typeof readerConfig.askDecisionAdapter==='function')setAskDecisionAdapter(row=>readerConfig.askDecisionAdapter(row,{requests:()=>{if(!todayRequests)throw new Error('Request batch unavailable');return todayRequests();}}));
const state={asks:undefined,later:undefined,priorities:undefined,deploys:undefined,stats:undefined,held:undefined,deferred:undefined,watches:undefined,changes:undefined},checked={},reasons={};
const now=()=>Date.now();
// One admission queue per page, shared with metrics, layout and spend: Today
// never has more than four Quipu reads in flight. First-paint panels and opened
// records (priority 0) go before the rest.
const reads=pageReads();
const request=async(url,options={})=>{
  let status;
  try{return await reads.request(url,{priority:1,...options,fetcher:async(input,init)=>{
    const headers=new Headers(init.headers);headers.set('X-Quipu-Task',options.body?.name==='daily_brief_watch_semweb_v1'?'aegis-blh.4':'aegis-gah3');
    // The line above knows the first Watches query only.
    if(options.body?.name==='daily_brief_watch_semweb_v2')headers.set('X-Quipu-Task','today-watches');
    // The card names the status of the last answer. A shed read that was
    // retried and then timed out is an interruption, not a 429.
    status=undefined;
    const response=await fetch(input,{...init,headers});status=response.status;return response;
  }});}
  catch(error){
    if(error.abortCause==='deadline'&&options.body?.name==='daily_brief_watch_semweb_v2')
      throw new Error('Semweb read exceeded six seconds');
    throw new Error(status>=400?`Reader returned HTTP ${status}`:error.message);}
};
const reason=key=>reasons[key]||(state[key]===undefined?'still waiting for an update':'source read or validation failed');
let watchClient,clients=[],ended=false,feed=null,feedState='off';
let watchStorage;try{watchStorage=window.localStorage;}catch{/* browser-local state is optional */}
const previousWatchSeen=watchSeen(watchStorage,now());
function renderRows(){
  renderAsks(state.asks,reason('asks'),checked.asks||now(),reasons.asks);
  renderLater(state.later,reason('later'),checked.later||now(),reasons.later);
  renderPriorities(state.priorities,reason('priorities'),checked.priorities||now(),reasons.priorities);
}
function renderToday(){
  const d=digest(state,now()),box=$('today');mark(box).replaceChildren(el('p',d.headline,'head'));
  const ul=el('ul',undefined,'pts');for(const point of d.points.slice(0,3))ul.append(el('li',point));box.append(ul);
  box.append(el('time','Checked '+stamp(Math.max(...Object.values(checked),now())),'source-time'));
  const glance=$('glance');glance.replaceChildren();
  const tile=(value,label,key)=>{
    const card=state[key]?controls(key,state[key],checked[key],reasons[key])('glance-'+key,undefined,label):el('div',undefined,'unknown');
    card.classList.add('tile');
    card.append(el('span',value,'v'),el('span',label,'k'));glance.append(card);
  };
  tile(state.asks?String(state.asks.rows.length)+(state.asks.hasMore?'+':''):'—','Asks on the current page','asks');tile(state.priorities?String(state.priorities.length):'—','Active P0 work','priorities');tile(state.deploys?deployTotal(state.deploys):'—','Deploy events · last 24 hours','deploys');
}
function renderPace(){
  const d=state.deploys,root=$('today-pace'),detail=$('pace-detail');
  if(!d){unavailable(root,reason('deploys'),checked.deploys||now());unavailable(detail,reason('deploys'),checked.deploys||now());}
  else{
    mark(root).replaceChildren(el('p',`${deployTotal(d)} deploy events · ${d.partial?deployScope(d)+': ':''}${d.counts.succeeded} succeeded, ${d.counts.rolledback} rolled back, ${d.counts.failed} failed`,'deploy-summary'));
    const recent=el('div');deployRows(recent,d.rows.slice(0,3));root.append(recent,el('time','Checked '+stamp(checked.deploys),'source-time'));
    if(!d.rows.length)root.append(el('p','No governed deploys in this verified 24-hour window.','note'));
    deployRows(detail,d.rows);
  }
  const tiles=$('pace-tiles');tiles.replaceChildren();
  for(const [kind,label] of [['succeeded','Succeeded'],['rolledback','Rolled back'],['failed','Failed']]){
    const card=d?controls('deploys',d,checked.deploys,reasons.deploys)('pace-'+kind,undefined,label,d.rows.filter(r=>r.outcome===kind)):el('div',undefined,'unknown');
    card.classList.add('tile');
    if(kind==='failed'&&d?.counts.failed)card.classList.add('fail');
    card.append(el('span',d?String(d.counts[kind]):'—','v'),el('span',d?.partial?label+' · '+deployScope(d):label,'k'));
    tiles.append(card);
  }
  mark($('pace-src')).textContent=d?'Deployments · '+(d.partial?`partial: more than ${d.atLeast} deploy events in 24 h, showing the latest ${d.rows.length} · `:'')+'checked '+stamp(checked.deploys):'Unavailable: '+reason('deploys')+' · checked '+stamp(checked.deploys||now());
  if(d)cite($('pace-src'),'./pace/query.json');
}
function renderLog(){
  const box=$('log');mark(box).replaceChildren();
  if(!state.deploys){unavailable(box,reason('deploys'),checked.deploys||now());return;}
  const entries=logEntries(state.deploys);
  if(!entries.length)box.append(el('p','No governed deploys in the verified last 24 hours.','empty'));
  if(state.deploys.partial)box.append(el('p',`More than ${state.deploys.atLeast} governed deploy events in the last 24 hours; showing the latest ${entries.length}.`,'note deploy-partial'));
  for(const row of entries){const entry=el('article',undefined,'entry');entry.dataset.event=row.event;entry.append(el('time',stamp(row.at),'when'),el('div',row.headline,'h'));const ul=el('ul',undefined,'pts');for(const point of row.points)ul.append(el('li',point));entry.append(ul);box.append(entry);}
}
function connection(){
  const keys=['asks','priorities','deploys','stats'],known=keys.filter(key=>state[key]!=null&&!reasons[key]),down=keys.filter(key=>state[key]==null||reasons[key]);
  const sources=keys.map(key=>[key,known.includes(key)?'Available':state[key]?'STALE':'UNKNOWN',checked[key]]);
  const label=known.length+'/4 live sources available';
  const button=inspectButton('sources',label,label,trigger=>{
    const dialog=detailsDialog(trigger,label);
    for(const [key,status,at] of sources)dialog.append(el('p',key+' · '+status+' · checked '+(at?stamp(at):'UNKNOWN')));
  });
  mark($('connection')).replaceChildren(button,` · checked ${stamp(now())}`+(down.length?' · '+down.map(key=>key==='asks'&&state.asks===undefined?'asks loading':key+(state[key]!=null?': STALE · last successful read '+Math.max(0,Math.floor((now()-checked[key])/60000))+' min ago (':': unavailable (')+reason(key)+')').join(' · ')+(feed?' · '+feedText():'') :' · '+feedText()));
  $('connection').dataset.stale=String(down.length>0);$('asof').textContent='Checked '+stamp(now(),{clockOnly:true});
}
function renderStats(){
  const view=state.stats,summary=$('board-summary'),rows=$('board-daily'),source=$('board-src');rows.replaceChildren();
  if(!view){unavailable(summary,reason('stats'),checked.stats||now());mark(source).textContent='No board totals yet.';return;}
  const tiles=el('div',undefined,'board-tiles');
  for(const [label,value] of [['Active items',view.active_total],['Created · 31 days',view.created_total],['Closed · 31 days',view.closed_total]]){const card=el('div',undefined,value==null?'tile unknown':'tile');card.append(el('div',value==null?'—':String(value),'v'),el('div',label,'k'));tiles.append(card);}
  mark(summary).replaceChildren(tiles,el('p',`${view.active_total} active items · ${view.created_total} created · ${view.closed_total} closed in the last 31 UTC days`,'note'));
  summary.append(el('p','Active items by status (including inbox): '+Object.entries(view.active).map(([key,n])=>key.replaceAll('_',' ')+': '+n).join(' · '),'note'));
  for(const day of [...view.daily_work].reverse()){
    const row=el('tr');for(const value of [day.day,day.created,day.closed,day.closed_p0,day.closed_p1])row.append(el('td',String(value)));rows.append(row);
  }
  mark(source).textContent=`New and closed totals exclude inbox messages · ${view.validity_rows} items checked · version ${view.tx??'UNKNOWN'} · checked ${stamp(checked.stats)}`;
  cite(source,'./projection-metrics.mjs','Projection read definitions');
}
function renderHeld(){
  const view=state.held;
  if(!view){unavailable($('held-work'),reason('held'),checked.held||now());mark($('held-status')).textContent='We can’t tell which agents are still running.';return;}
  renderHeldPanel($('held-work'),$('held-status'),view,checked.held,now());
}
function renderDeferred(){
  const root=$('recently-deferred'),status=$('deferred-status'),view=state.deferred;
  if(!view){unavailable(root,reason('deferred'),checked.deferred||now());mark(status).textContent='We can’t tell which items were postponed.';return;}
  mark(root).replaceChildren();mark(status).textContent=`Since ${stamp(view.since)} · last postponement for each item · checked ${stamp(checked.deferred)}`;
  cite(status,'./recently-deferred/query.json');
  for(const row of view.rows){const card=el('article',undefined,'ask deferred-receipt');card.append(el('h3',row.title),el('p',`${row.id} · ${row.status} · deferred ${stamp(row.deferredAt)} by ${row.deferredBy.split('/').at(-1)}`,'meta'),recordButton(row.id,row.title));root.append(card);}
  if(!view.rows.length)root.append(el('p','No recorded deferrals since coverage began in this verified read.','note'));
  if(view.hasMore)root.append(el('p','Showing the latest 20; more recorded deferrals exist.','note'));
  root.append(el('p','Only the latest postponement for each item is shown. Older entries may be missing.','note'));
}
function watchReason(){
  if(!reasons.watches)return reason('watches');
  // checked.watches is also set by a first failed check, so it counts only beside an answer.
  const right=state.watches?checked.watches:watchSeen(watchStorage,now()).semweb;
  return reasons.watches+'. '+(right?'Last right on this device: '+stamp(right):'No earlier successful check on this device.');
}
function renderWatchPanel(){
  const view={watches:{semweb:state.watches?{state:'observed',rows:state.watches,query:'daily_brief_watch_semweb_v2'}:{state:'UNKNOWN',reason:watchReason()}} ,watchSeen:previousWatchSeen};
  mark($('watches')).replaceChildren(renderWatches(document,view));
  mark($('watches-status')).textContent=state.watches&&!reasons.watches?'Last successful semweb check '+stamp(checked.watches):'Semantic web · '+watchReason();
  if(watchClient&&reasons.watches&&!Object.values(SPEED_OFF).includes(reasons.watches)){
    const retry=el('button','Check Semweb again','record-link');
    retry.type='button';
    retry.onclick=()=>{
      if(!watchClient.active||watchClient.busy)return;
      retry.disabled=true;
      watchClient.kick('reload');
    };
    $('watches-status').append(' ',retry);
  }
}
function render(){
  refreshNotice(checked,reasons);
  renderRows();renderToday();renderPace();renderLog();renderStats();renderHeld();renderDeferred();renderWatchPanel();renderChanges(state.changes,reason('changes'),checked.changes||now(),reasons.changes);renderOverview(state,reasons,checked);connection();
  const targets={asks:['asks-status','ask-top','asks'],later:['later-status','later'],priorities:['priorities-status','prio'],deploys:['pace-src','today-pace','pace-detail','log'],stats:['board-summary','board-src'],held:['held-status','held-work'],deferred:['deferred-status','recently-deferred'],watches:['watches-status','watches'],changes:['changes-status','recent-closes']};
  for(const [key,ids] of Object.entries(targets)){
    const stale=state[key]!=null&&Boolean(reasons[key]);
    for(const id of ids){
      const node=$(id);node.dataset.stale=String(stale);
      if(stale&&node.tagName!=='TBODY'){const text='STALE · last successful read '+Math.max(0,Math.floor((now()-checked[key])/60000))+' min ago · live read failed';
        const label=el('span',text,'stale-badge');node.prepend(label);}
    }
  }
}
function feedText(){
  if(!feed)return 'auto-refresh while visible; board stats every minute';
  return {live:'live updates on',connecting:'connecting live updates',reconnecting:'live updates reconnecting; refreshing every 15 s',off:'live updates paused'}[feedState]+'; board stats every minute';
}
// The change watermark and log epoch, read without data: a cursor past the head returns no records.
async function watermark(endpoint,graph){
  const url=new URL(endpoint+'/changes');for(const [k,v] of Object.entries({graph,since:Number.MAX_SAFE_INTEGER,limit:1}))url.searchParams.set(k,String(v));
  const page=await request(url.href,{cap:16384});
  if(!Array.isArray(page?.records)||page.records.length||!Number.isSafeInteger(page.watermark_tx))throw new Error('Feed watermark UNKNOWN');
  return {tx:page.watermark_tx,epoch:page.source?.log_epoch};
}
function update(key){return (raw,{stale=false}={})=>{
  const value=controlled.view(raw);
  // Retain the already-rendered result, not a second cache or sync store.
  // Persisted reload recovery comes from the shared WASM replica.
  if(!stale&&(value!==null||state[key]==null)){state[key]=value;checked[key]=now();}
  if(key==='watches'&&value!==null)rememberWatches(watchStorage,{checkedAt:checked.watches,watches:{semweb:{state:'observed'}}});
  if(value!==null&&!stale)delete reasons[key];else reasons[key]||='source read or validation failed';
  render();
};}
function status(key){return text=>{if(/^(UNKNOWN|STALE) · /.test(text)){reasons[key]=text.replace(/^(UNKNOWN|STALE) · /,'').replace(/ · retrying$/,'');render();}};}
async function main(){
  render();
  const endpoint=validateEndpoint(readerConfig.readerOrigin,location.origin);
  const read=controlled.reader(makeRecordReader({query:query=>request(endpoint+'/query',{body:{query},cap:262144,priority:0})}));
  setRecordReader(read);
  if(endpoint===location.origin&&$('last-decision')){
    outcome=mountOutcome($('last-decision'),{read,lookup:readerConfig.outcomesEnabled===true?readerConfig.verifiedExecution:undefined});
    setOutcome(outcome);
  }
  reads.expectAsks();
  // Each panel boots on its own: one missing manifest never cancels its peers.
  const boot=async(key,paths,build)=>{
    const def=path=>request(new URL(path,import.meta.url),{cap:16384,priority:key==='asks'?0:1});
    try{const definitions=await Promise.all(paths.map(def));const client=await build(definitions,endpoint);if(ended)return;clients.push(client);await client.start();if(document.hidden)client.pause();}
    catch(error){reasons[key]=error.message;update(key)(null);}
  };
  // Give the two independent list reads the next available slots ahead
  // of additional board pages, without reserving slots or bypassing limits.
  const paint=(url,options={})=>request(url,{...options,priority:
    ['daily_brief_asks_v6','daily_brief_ask_titles_v2'].includes(options.body?.name)?-1:0});
  const plain=(body,signal,refresh)=>request(endpoint+'/ask',{body,signal,refresh,cap:262144});
  const plainPaint=(body,signal,refresh)=>paint(endpoint+'/ask',{body,signal,refresh,cap:262144});
  // A stager that writes only readerOrigin leaves the feed off.
  if(readerConfig.liveFeed===true&&!ended){feed=new FeedSocket({origin:endpoint,watermark:graph=>watermark(endpoint,graph),onState:state=>{feedState=state;render();}});if(!document.hidden)feed.start();}
  // Seeds-graph panels only. Deploys keep their timer: a month window graph does not
  // exist until its first deploy, and quipu refuses an unknown graph (HTTP 400).
  // Held reads its lifecycle head from the default graph, which this feed does not carry.
  const seeds={feed,graphs:()=>[GRAPH]};
  const expect=(definition,name)=>{if(definition.name!==name)throw new Error('Query manifest identity changed');return definition;};
  await Promise.all([
    boot('changes',['./changes/query.json','./changes/admission.json'],async([definition,admission])=>new PriorityClient({definition,decode:decodeChanges,getParams:()=>changesParams(now()),deadlineMs:6000,refreshMs:15000,status:status('changes'),render:update('changes'),read:await changesReader({request,endpoint,definition,admission})})),
    boot('watches',['./watches/admission.json'],([admission])=>{const definition=watchDefinition(WATCHES[0]);watchClient=new PriorityClient({definition,decode:(body,def,time,params)=>validateWatch(body,def,params,time),getParams:()=>watchParams(now()),deadlineMs:null,refreshMs:60000,status:status('watches'),render:update('watches'),read:semwebReader({request,endpoint,definition,admission})});return watchClient;}),
    boot('asks',['./asks/query.json','./asks/titles.json','./asks/item.json','./asks/control.json','./asks/items.json','./asks/requests.json'],([ask,titles,item,control,items,requests])=>{
      const definitions={asks:expect(ask,'daily_brief_asks_v6'),titles:expect(titles,'daily_brief_ask_titles_v2'),item:expect(item,'daily_brief_ask_item_v5'),items:expect(items,'daily_brief_ask_items_v4')};
      const batch=batchChoicesReader({request:paint,endpoint,definition:expect(items,'daily_brief_ask_items_v4')});
      todayRequests=batchRequestReader({request:paint,endpoint,definition:expect(requests,'daily_brief_deck_requests_v1')});
      const choices=async(item,revision)=>{
        const detail=await batch(item,revision);
        if(controlled.references(detail))throw Error('Private reference in choices');
        return detail;
      };
      choices.refresh=batch.refresh;
      setAskChoicesReader(choices,todayRequests);
      return new PriorityClient({definition:definitions.asks,decode:body=>decodeAsks(body,definitions,now()),deadlineMs:15000,status:status('asks'),render:update('asks'),read:asksReader({request:paint,endpoint,control:expect(control,'daily_brief_source_control_v3'),definitions,batch,onCycle:()=>todayRequests.refresh()}),...seeds});}),
    boot('later',['./later/query.json'],([definition])=>new PriorityClient({definition:expect(definition,'daily_brief_later_v1'),decode:decodeLater,status:status('later'),render:update('later'),read:plain,...seeds})),
    boot('priorities',['./priorities/query.json'],([definition])=>new PriorityClient({definition:expect(definition,'daily_brief_priorities_v4'),status:status('priorities'),render:update('priorities'),read:plainPaint,...seeds})),
    boot('deploys',['./pace/query.json'],([definition])=>new PriorityClient({definition:expect(definition,'daily_brief_deploys_v1'),decode:decodeDeploys,deadlineMs:null,getParams:()=>paceParams(now(),definition),status:status('deploys'),render:update('deploys'),read:plainPaint})),
    boot('stats',[],()=>new StatsClient({
      read:split?(send,{now,signal})=>readBoard(send,statsWindow(now),now,signal):undefined,
      request:(body,signal)=>paint(endpoint+(split?'/ask':'/projections'),{body,signal,cap:1048576}),status:status('stats'),render:update('stats')})),
    boot('deferred',['./recently-deferred/query.json','./recently-deferred/coverage.json','./asks/control.json'],([definition,coverage,control])=>new PriorityClient({definition:expect(definition,'daily_brief_recently_deferred_v1'),decode:recentlyDeferred,getParams:()=>coverageParams(coverage,now()),status:status('deferred'),render:update('deferred'),read:deferredReader({request,endpoint,definition,coverage,control:expect(control,'daily_brief_source_control_v3')}),...seeds})),
    boot('held',['./held/head.json','./held/work.json','./asks/control.json','./asks/item.json','./held/titles.json'],([head,work,control,item,titles])=>(setHeldTitleReader(readerConfig.heldTitleBatch===true?heldTitleBatchReader({request,endpoint,definition:expect(titles,'daily_brief_held_titles_v1')}):heldTitleReader({request,endpoint,definition:expect(item,'daily_brief_ask_item_v5')})),new PriorityClient({definition:expect(head,'daily_brief_held_head_v1'),decode:body=>body,deadlineMs:10000,status:status('held'),render:update('held'),read:heldReader({request,endpoint,head,work:expect(work,'daily_brief_held_work_v1'),control:expect(control,'daily_brief_source_control_v3')})}))),
  ]);
}
// Navigation is local and remains usable before live-reader admission.
tabs();
notificationSettings(document.getElementById('notification-settings'),readerConfig);
configureTrends(readerConfig);
// Asks settle on their own reader deadline, including source verification.
const deadline=setTimeout(()=>{for(const key of ['priorities','deploys','stats'])if(state[key]===undefined){reasons[key]='no verified response within 4 seconds; reader may still finish';state[key]=null;checked[key]=now();}render();},4000);
document.addEventListener('visibilitychange',()=>{if(feed)document.hidden?feed.stop():feed.start();for(const client of clients)document.hidden?client.pause():client.start();});
window.addEventListener('pagehide',()=>{ended=true;clearTimeout(deadline);feed?.stop();clients.forEach(client=>client.pause());reads.abortAll('navigation');},{once:true});
(controlledError?Promise.reject(controlledError):readerConfig.enabled===true?main():Promise.reject(new Error('Live updates are off on this site'))).catch(error=>{for(const key of ['asks','priorities','deploys','stats']){reasons[key]=error.message;state[key]=null;checked[key]=now();}render();});
// Cost-gated sections are explicit even if every live source fails.
for(const node of document.querySelectorAll('[data-cost-gate]')){node.append(el('time','Status checked '+stamp(now()),'source-time'));}
