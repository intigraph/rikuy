// Deployment selects the matching server reader and static build together.
export const split=false;

export function explicitDataset(def,params){
  const graphs=def.graphPrefix?[params.monthNow,params.monthPrev]:def.graphs;
  if(!graphs&&!def.headIRI)return def;
  const dataset=def.headIRI?'FROM <urn:quipu:graph:root>':graphs.map(g=>'FROM NAMED <'+g+'>').join(' ');
  return {...def,template:def.template.replace(' WHERE {',' '+dataset+' WHERE {')};
}
