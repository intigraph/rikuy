export const HELD_HOST='writer.example';
export function heldFixture(headDef,now){
  const entry=(agent='worker',revision=1,state='stopped')=>({agent,revision,state,contract:'shantytown-owned-work/v1',generation:'generation-1',observed_at:now/1000-60,fact:headDef.onto+'owned-work-'+revision.toString(16).padStart(64,'0')});
  const head=(agents=[entry()],revision=1)=>({contract:'shantytown-owned-work-head/v1',source:headDef.producer,host:HELD_HOST,revision,state_revision:Math.max(...agents.map(x=>x.revision)),complete:true,source_agents:agents.length,agents});
  return {entry,head};
}
