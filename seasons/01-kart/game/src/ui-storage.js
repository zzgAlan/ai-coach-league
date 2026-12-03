let db;
const requestValue=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
async function open() {
  if(db)return db;
  const req=indexedDB.open('ai-coach-league-public-kart-v67-heats',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('heats',{keyPath:'id'});
  db=await requestValue(req);return db;
}
export async function listHeats() {
  const conn=await open(), all=await requestValue(conn.transaction('heats').objectStore('heats').getAll());
  return all.sort((a,b)=>b.saved-a.saved);
}
async function modify(fn) {
  const conn=await open();
  await new Promise((resolve,reject)=>{
    const tx=conn.transaction('heats','readwrite');tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);
    fn(tx.objectStore('heats'));
  });
}
export async function saveHeat(heat) {
  let old=(await listHeats()).filter(r=>r.id!==heat.heatId),purged=false;
  const row={id:heat.heatId,saved:Date.now(),heat};
  while(true) {
    try{await modify(store=>{for(const r of old.slice(9))store.delete(r.id);store.put(row);});return purged;}
    catch(error){
      if(error.name!=='QuotaExceededError'||!old.length)throw error;
      const last=old.pop();await modify(store=>store.delete(last.id));purged=true;
    }
  }
}
