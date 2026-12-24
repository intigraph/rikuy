import {localTime} from './local-time.mjs';
// Presentation over the same reader/projection used by the panels. This owns
// no store, HTTP endpoint, synchronization, persistence or transaction applier.
import {recordId} from './record-reader.mjs';
import {detailsDialog} from './evidence.mjs';
const age=(at,now)=>{
  const elapsed=Math.max(0,now-Date.parse(at));
  if(!Number.isFinite(elapsed))return 'age unknown';
  const minutes=Math.floor(elapsed/60000);return minutes<1?'less than a minute ago':minutes<60?minutes+' min ago':Math.floor(minutes/60)+' h ago';
};
export function mountRecord(root,{read,now=()=>Date.now()}={}){
  if(typeof read!=='function')throw new Error('A record reader is required');
  const doc=root.ownerDocument,node=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
  const heading=node('h2','Record'),status=node('p','Select an item to read its record.','record-source'),body=node('div'),graph=node('section');
  status.setAttribute('role','status');graph.className='record-graph';body.className='record-body';root.replaceChildren(heading,status,body,graph);
  heading.tabIndex=-1;
  let generation=0,selected=null,mode='Graph';
  const button=(text,activate)=>{
    const control=node('button',text);
    control.type='button';
    control.addEventListener('click',activate);
    return control;
  };
  const open=async(entity,fallback='Record')=>{
    if(!recordId(entity))throw new Error('Invalid record identifier');
    const sequence=++generation,same=selected===entity;selected=entity;if(!same)heading.textContent=fallback;
    if(!same){body.replaceChildren();graph.replaceChildren();}
    status.textContent='Reading this record…';
    try{
      const record=await read(entity);
      if(sequence!==generation)return;
      if(!record||record.iri!==entity||typeof record.title!=='string'||!record.title.trim()||!Array.isArray(record.comments)||!Array.isArray(record.links)||record.comments.length>50||record.links.length>100)throw new Error('The record is incomplete or invalid.');
      heading.textContent=record.title;
      const at=record.asOf?.at,source=at?'Last updated '+age(at,now()):'Update time unknown';
      status.textContent=(record.asOf?.stale?'STALE · ':'')+source+(record.asOf?.tx!=null?' · transaction '+record.asOf.tx:'')+(record.asOf?.reason?' · '+record.asOf.reason:'');
      status.dataset.stale=String(record.asOf?.stale===true);
      status.dataset.updated=at||'';
      const metadata=node('dl',undefined,'record-meta');
      const fields=[['Status',record.status],['Owner',record.owner],['Created',record.created&&localTime(record.created)],['Updated',record.modified&&localTime(record.modified)]];
      if(record.kind==='ask')fields.push(['If unanswered',record.default],['Reply by',record.expires&&localTime(record.expires)]);
      for(const [label,value]of fields)metadata.append(node('dt',label),node('dd',value||'Not recorded'));
      const description=node('p',record.description||'No description has been recorded.','record-description');
      const comments=node('section');comments.append(node('h3','Recent comments'));
      if(!record.comments.length)comments.append(node('p','No comments in this record.'));
      for(const comment of record.comments){const entry=node('article');entry.append(node('p',comment.text),node('small',[comment.author||'Author not recorded',comment.created&&localTime(comment.created)].filter(Boolean).join(' · ')));comments.append(entry);}
      if(record.commentsMore)comments.append(node('p','Showing the latest '+record.comments.length+' comments.'));
      const details=node('details'),summary=node('summary','Technical details');details.append(summary,node('pre',JSON.stringify(record.raw??record,null,2)));
      if(record.relationshipsOnly)body.replaceChildren(node('p',entity),details);
      else body.replaceChildren(metadata,description,comments,details);
      renderGraph(record);
    }catch(error){
      if(sequence!==generation)return;
      status.dataset.stale=String(same&&body.childNodes.length>0);
      status.textContent=same&&body.childNodes.length?'STALE · last updated '+age(status.dataset.updated,now())+' · live record read failed.':'Record unavailable · relationships UNKNOWN.';
    }
  };
  const renderGraph=record=>{
    const coverage=node('p',record.coverage||'Relationship coverage UNKNOWN.');
    const entries=node('ul'),controls=node('div',undefined,'decision-actions');
    const selectMode=value=>{
      mode=value;
      graph.dataset.mode=value;
      for(const control of controls.children)control.setAttribute('aria-pressed',String(control.textContent===value));
    };
    for(const value of ['Graph','List'])controls.append(button(value,()=>selectMode(value)));
    selectMode(mode);
    const navigate=async(iri,name)=>{
      await open(iri,name);
      if(selected===iri)heading.focus();
    };
    graph.replaceChildren(node('h3','Connected records'),coverage,controls,
      node('strong',record.title,'record-center'),entries);
    for(const [index,link] of record.links.entries()){
      if(!recordId(link.iri))continue;
      const entry=node('li'),incoming=link.direction==='Incoming';
      const relation=node('span',(incoming?'← ':'→ ')+(link.direction||'UNKNOWN')+' · '+(link.relation||'UNKNOWN'));
      const target=button('Open '+link.label,()=>navigate(link.iri,link.label));
      target.className='record-node';
      target.setAttribute('aria-description',relation.textContent);
      const evidence=button('Evidence',()=>{
        const dialog=detailsDialog(evidence,'Relationship evidence','Back to record');
        dialog.append(node('p',link.subject+' '+link.relation+' '+link.object),
          node('p','Source · '+(link.source||'UNKNOWN')),
          node('p','Observed · '+localTime(link.at)));
        if(status.dataset.stale==='true')dialog.append(node('p','STALE'));
        if(recordId(link.subject))dialog.append(button('Open supporting record',()=>{
          dialog.close();
          navigate(link.subject,incoming?link.label:record.title);
        }));
      });
      evidence.setAttribute('aria-haspopup','dialog');
      evidence.dataset.inspect='edge-'+index;
      evidence.setAttribute('aria-label','Evidence for '+link.relation+' · '+link.label);
      entry.append(relation,target,evidence);
      entries.append(entry);
    }
    if(!entries.children.length)graph.append(node('p','No relationships returned. Dependencies UNKNOWN.'));
  };
  return {open};
}
