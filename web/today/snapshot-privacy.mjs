// Snapshot exclusion is by source, never by the currently signable revision.
// quoteSources are other records identified by the producer as containing
// unattributed quotations. No private text belongs in client configuration.
export const itemIri=value=>typeof value==='string'&&/^https:\/\/[^\s/?#]+\/item\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value);

export function snapshotPrivacy(controlledAsks=[],quoteSources=[]){
  if(!Array.isArray(controlledAsks)||controlledAsks.some(entry=>!itemIri(entry?.item))||
     !Array.isArray(quoteSources)||quoteSources.some(item=>!itemIri(item)))
    throw Error('Controlled Ask configuration is invalid');
  const sources=new Set([...controlledAsks.map(entry=>entry.item),...quoteSources]);
  const ids=new Set([...sources].map(item=>item.split('/').at(-1)));
  // Match complete board IDs, including dotted child IDs, in prose, IRIs,
  // comment paths and nested evidence. Do not match a prefix of a public ID.
  function references(value){
    if(!ids.size)return false;
    if(typeof value==='string'){
      if(sources.has(value)||ids.has(value))return true;
      for(const [id] of value.matchAll(/[A-Za-z0-9][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)*/g))
        if(ids.has(id))return true;
      return false;
    }
    return !!value&&typeof value==='object'&&Object.values(value).some(references);
  }
  return Object.freeze({
    references,
    publicRows:rows=>ids.size?rows.filter(row=>!references(row)):rows,
    // Arbitrary graph queries and prior offline caches cannot be projected
    // safely. Stop before fetching, importing or opening storage.
    requireUnrestricted(){
      if(ids.size)throw Error('Snapshot coverage UNKNOWN · private sources configured');
    }
  });
}
