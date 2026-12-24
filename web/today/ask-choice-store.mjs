// Plain choices kept on this phone until the service proves that it recorded
// them. Same pattern as the offline outbox: the bytes to send are written once,
// before the first send, and never change. Today keeps its own copy because a
// deployment can publish Today without the offline preview.
const LIMIT=200;
export class ChoiceStore{
  constructor(db){this.db=db;}
  static async open(indexedDB=globalThis.indexedDB){
    if(!indexedDB)throw Error('This browser has no lasting storage.');
    const db=await new Promise((resolve,reject)=>{
      const request=indexedDB.open('rikuy-plain-choices-v1',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('choices',{keyPath:'id'});
      request.onerror=()=>reject(request.error);
      request.onblocked=()=>reject(Error('Another tab blocks the storage.'));
      request.onsuccess=()=>resolve(request.result);
    });
    db.onversionchange=()=>db.close();
    return new ChoiceStore(db);
  }
  // Resolves only after the transaction has committed.
  operation(mode,work){
    return new Promise((resolve,reject)=>{
      const tx=this.db.transaction('choices',mode),choices=tx.objectStore('choices');let result;
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(tx.error||Error('The storage refused the change.'));
      tx.onerror=()=>{};
      work(choices,value=>{result=value;},tx);
    });
  }
  list(){return this.operation('readonly',(choices,done)=>{choices.getAll(undefined,LIMIT).onsuccess=event=>done(event.target.result);});}
  // One choice per card can wait. If another tab saved one first, that one is
  // returned and this one is not stored. A settled one is replaced.
  insert(record){
    return this.operation('readwrite',(choices,done,tx)=>{
      choices.getAll(undefined,LIMIT).onsuccess=event=>{
        const all=event.target.result,same=all.filter(old=>old.item===record.item),first=same.find(old=>old.state==='waiting');
        if(first)return done(first);
        if(all.length-same.length>=LIMIT)return tx.abort();
        for(const old of same)choices.delete(old.id);
        choices.add(record);done(record);
      };
    });
  }
  // Only a waiting choice changes. Resolves to what is stored, or null.
  change(id,{state,reason,attempts}){
    return this.operation('readwrite',(choices,done)=>{
      choices.get(id).onsuccess=event=>{
        const old=event.target.result;
        if(old?.state!=='waiting')return done(old??null);
        const value={...old,...(state&&{state}),...(reason!==undefined&&{reason}),...(attempts&&{attempts})};
        choices.put(value);done(value);
      };
    });
  }
  remove(id){return this.operation('readwrite',choices=>{choices.delete(id);});}
}
