import {ChoiceStore} from '../web/today/ask-choice-store.mjs';
// Just enough IndexedDB for the phone's choice storage: one object store and
// one transaction at a time that applies whole or not at all. Pages that share
// `records` see what a reload sees. The browser test covers the real one.
export function choiceDatabase(records=new Map()){
  const copy=value=>structuredClone(value);
  const later=(request,result)=>{queueMicrotask(()=>{request.result=result;request.onsuccess?.({target:request});});return request;};
  let last=Promise.resolve();
  function transaction(){
    let open=0,ended=false,release,draft;const tx={error:null};
    const start=last.then(()=>{draft=new Map(records);});last=new Promise(done=>{release=done;});
    const end=aborted=>{
      if(ended)return;ended=true;
      if(!aborted){records.clear();for(const entry of draft)records.set(...entry);}
      release();
      setImmediate(()=>aborted?tx.onabort?.():tx.oncomplete?.());
    };
    const run=work=>{
      open++;const request={};
      start.then(()=>{
        if(ended)return;
        request.result=work();request.onsuccess?.({target:request});
        if(!--open)end(false);
      });
      return request;
    };
    tx.abort=()=>end(true);
    tx.objectStore=()=>({
      getAll:()=>run(()=>copy([...draft.values()])),get:id=>run(()=>copy(draft.get(id))),
      add:value=>run(()=>{draft.set(value.id,copy(value));}),put:value=>run(()=>{draft.set(value.id,copy(value));}),delete:id=>run(()=>{draft.delete(id);})
    });
    return tx;
  }
  return {open:()=>later({},{transaction})};
}
export async function choiceStore(records=new Map()){
  return Object.assign(await ChoiceStore.open(choiceDatabase(records)),{records});
}
