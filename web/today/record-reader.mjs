// RDF-to-view projection only. query is a read seam: current remote point reads,
// then the shared in-page Quipu. No replication or transaction application.
const S='https://schema.org/',SEEDS='https://seeds.local/ontology/',RDFS='http://www.w3.org/2000/01/rdf-schema#';
export {SEEDS};
const namespaces={schema:S,seeds:SEEDS,rdfs:RDFS};
export const RECORD_GRAPH='https://seeds.local/project/aegis';
const scalar=v=>v&&typeof v==='object'&&'value'in v?v.value:v;
const item=value=>typeof value==='string'&&/^https:\/\/seeds\.local\/item\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value);
export const recordId=value=>item(value)||(typeof value==='string'&&/^urn:record:(decision|service|host|crew|owner):[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value));
function iri(value){
  if(typeof value!=='string'||! /^(https?:\/\/|urn:)/.test(value)||/[\x00-\x20<>"{}|^`\\]/.test(value))throw Error('Invalid record identifier');
  return '<'+value+'>';
}
function rows(body,cap){
  if(!Array.isArray(body?.rows)||body.count!==body.rows.length||body.truncated===true||body.rows.length>=cap)throw Error('Record read is incomplete or exceeds its limit');
  return body.rows.map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,scalar(value)])));
}
const label=value=>{try{return decodeURIComponent(String(value).split('/').at(-1))||'Linked record';}catch{return 'Linked record';}};
export function recordQueries(entity){
    if(!item(entity))throw Error('Invalid record identifier');
    const selected=iri(entity),graph=iri(RECORD_GRAPH);
    const factsQuery=`SELECT ?predicate ?value (isIRI(?value) AS ?resource) ?label WHERE { GRAPH ${graph} { ${selected} ?predicate ?value . OPTIONAL { ?value <${S}name> ?label } } } LIMIT 101`;
    const commentsQuery=`SELECT ?comment ?text ?author ?created WHERE { GRAPH ${graph} { ?comment <${S}parentItem> ${selected} ; <${S}text> ?text . OPTIONAL { ?comment <${S}author> ?author } OPTIONAL { ?comment <${S}dateCreated> ?created } } } ORDER BY DESC(?created) LIMIT 26`;
    return [factsQuery,commentsQuery];
}
export function makeRecordReader({query,now=()=>Date.now()}={}){
  if(typeof query!=='function')throw Error('A Quipu query reader is required');
  return async entity=>{
    const [factsQuery,commentsQuery]=recordQueries(entity);
    const [factsBody,commentsBody]=await Promise.all([query(factsQuery),query(commentsQuery)]);
    const facts=rows(factsBody,101),comments=rows(commentsBody,27);
    if(!facts.length)throw Error('This record has no facts in the selected board');
    const one=(prefix,field)=>{
      const full=namespaces[prefix]+field,compact=prefix+':'+field;
      const values=[...new Set(facts.filter(row=>row.predicate===full||row.predicate===compact).map(row=>row.value))];
      if(values.length>1)throw Error('Conflicting record field');
      return values[0];
    };
    const title=one('schema','name')||one('rdfs','label')||'Untitled record';
    if(typeof title!=='string')throw Error('Invalid record title');
    const agent=one('schema','agent'),links=new Map(),at=new Date(now()).toISOString();
    for(const row of facts){
      if(!['true',true].includes(row.resource)||!item(row.value)||row.value===entity||!field(row.predicate))continue;
      const edge={subject:entity,predicate:row.predicate,object:row.value,source:RECORD_GRAPH,at};
      addEdge(links,entity,edge,row.label);
    }
    return {iri:entity,title,status:one('seeds','status'),owner:agent?label(agent):null,
      kind:one('seeds','issueType'),default:one('seeds','askDefault'),expires:one('seeds','expiresAt'),
      created:one('schema','dateCreated'),modified:one('schema','dateModified'),description:one('schema','description'),
      comments:comments.slice(0,25).map(row=>({id:row.comment,text:row.text,author:row.author?label(row.author):null,created:row.created})),commentsMore:comments.length>25,
      links:[...links.values()],asOf:{at,stale:false},
      coverage:'Partial · outgoing board items only. Incoming and cross-graph links UNKNOWN.',
      raw:{facts,comments,scope:RECORD_GRAPH,readKind:'independent point reads; no atomic watermark claim'}};
  };
}

const field=value=>typeof value==='string'&&value.length<=512&&!!value.trim();
function addEdge(links,entity,edge,name){
  const {subject,predicate,object,source,at}=edge;
  const incoming=object===entity,target=incoming?subject:object;
  const [prefix,local]=predicate.split(':');
  const canonical=Object.hasOwn(namespaces,prefix)&&predicate===prefix+':'+local?namespaces[prefix]+local:predicate;
  const key=JSON.stringify([subject,canonical,object,source,at]);
  if(!links.has(key))links.set(key,{iri:target,label:field(name)?name:label(target),
    direction:incoming?'Incoming':'Outgoing',relation:predicate,subject,object,source,at});
}

// Optional single-hop projection. The adapter resolves typed keys in its admitted
// dataset. Neither a key nor a source string is a network destination.
export function makeRelationshipReader({read}){
  if(typeof read!=='function')throw Error('A relationship reader is required');
  return async entity=>{
    if(!recordId(entity))throw Error('Invalid record identifier');
    const result=await read({entity,limit:101});
    if(result?.entity!==entity||!field(result.title)||!Array.isArray(result.rows)||
      result.rows.length>101||result.count!==result.rows.length||
      typeof result.truncated!=='boolean'||typeof result.stale!=='boolean'||!timestamp(result.at))
      throw Error('Relationship coverage UNKNOWN');
    const links=new Map();
    for(const edge of result.rows){
      if(!recordId(edge?.subject)||!recordId(edge.object)||edge.subject===edge.object||
        (edge.subject!==entity&&edge.object!==entity)||!field(edge.predicate)||!field(edge.source)||
        !timestamp(edge.at))throw Error('Invalid relationship evidence');
      if(links.size<100)addEdge(links,entity,edge,edge.label);
    }
    const partial=result.truncated||result.count>100;
    return {iri:entity,title:result.title,comments:[],relationshipsOnly:true,links:[...links.values()],
      asOf:{at:result.at,stale:result.stale},
      coverage:partial?'Partial · truncated. Further relationships UNKNOWN.':'Selected sources only · other relationships UNKNOWN.',
      raw:result};
  };
}
function timestamp(value){
  return field(value)&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value)&&Number.isFinite(Date.parse(value));
}
