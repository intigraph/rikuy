import {PANELS} from '../web/today/layout/model.mjs';
export function layoutRows(screen,panels=[...PANELS[screen]].reverse()){
  return panels.map((panel,position)=>({layout:'urn:example:layout:'+screen,screen,version:'1',validFrom:'2000-01-01T00:00:00Z',validUntil:'2100-01-01T00:00:00Z',slot:'urn:example:slot:'+screen+':'+position,panel,position:String(position)}));
}
