"use strict";
/* IndexedDB (avec repli localStorage), fusion sans perte et synchronisation optionnelle. */
(()=>{
const open=(name,store)=>new Promise((ok,no)=>{const r=indexedDB.open(name,1);r.onupgradeneeded=()=>r.result.createObjectStore(store);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const dbs={};
async function run(name,store,mode,fn){const d=await(dbs[name]||=open(name,store));return new Promise((ok,no)=>{const t=d.transaction(store,mode),r=fn(t.objectStore(store));t.oncomplete=()=>ok(r.result);t.onerror=t.onabort=()=>no(t.error)})}
const KV={
  async get(k){try{return await run("lib","kv","readonly",s=>s.get(k))}catch(e){try{return JSON.parse(localStorage.getItem("lib-kv-"+k))??undefined}catch(x){}}},
  async set(k,v){try{await run("lib","kv","readwrite",s=>s.put(v,k))}catch(e){localStorage.setItem("lib-kv-"+k,JSON.stringify(v))}},
  async del(k){try{await run("lib","kv","readwrite",s=>s.delete(k))}catch(e){}localStorage.removeItem("lib-kv-"+k)}
};
// Même base que la version précédente : les livres déjà ajoutés sont conservés.
const Files={get:k=>run("lib-files","f","readonly",s=>s.get(k)),set:(k,v)=>run("lib-files","f","readwrite",s=>s.put(v,k)),del:k=>run("lib-files","f","readwrite",s=>s.delete(k))};

const clean=s=>Object.assign({books:{},custom:[],log:[],reviews:{}},s||{});
const union=(a=[],b=[],del={})=>{const m=new Map();for(const x of [...b,...a])m.set(x.id||JSON.stringify(x),x);return[...m.values()].filter(x=>!del[x.id])};
/* Fusion : le plus récent gagne pour les champs simples ; notes, surlignages et signets s'additionnent.
   `base` est le dernier état synchronisé, pour ne pas dupliquer un texte simplement modifié. */
function merge(local,remote,base){
  const L=clean(local),R=clean(remote),B=clean(base),out=clean();
  for(const id of new Set([...Object.keys(L.books),...Object.keys(R.books)])){
    const a=L.books[id],b=R.books[id];if(!a||!b){out.books[id]=a||b;continue}
    const[nw,old]=(a.mod||0)>=(b.mod||0)?[a,b]:[b,a],del={...old.del,...nw.del},m={...old,...nw,del};
    for(const k of["hl","quick","marks"])m[k]=union(nw[k],old[k],del);
    const was=B.books[id]?.notes,x=a.notes||"",y=b.notes||"";
    m.notes=x==y?x:x===was?y:y===was?x:!x?y:!y?x:x.includes(y)?x:y.includes(x)?y:`${nw.notes}\n\n---\nFrom another device:\n${old.notes}`;
    out.books[id]=m}
  out.custom=union(L.custom,R.custom);
  out.log=[...new Map([...R.log,...L.log].map(x=>[x.b+":"+x.p,x])).values()];
  for(const k of new Set([...Object.keys(L.reviews),...Object.keys(R.reviews)]))out.reviews[k]=Math.max(L.reviews[k]||0,R.reviews[k]||0);
  return out;
}

/* Adaptateur : deux fonctions suffisent. Celui-ci parle à un point REST/JSON (GET et PUT du même URL).
   Pour Supabase ou autre, remplacer pull() et push(). */
const restAdapter=cfg=>{const headers={"Content-Type":"application/json",...(cfg.token?{Authorization:"Bearer "+cfg.token}:{})};return{
  async pull(){const r=await fetch(cfg.url,{headers,cache:"no-store"});if(r.status==404)return null;if(!r.ok)throw new Error("Server answered "+r.status);return r.json()},
  async push(doc){const r=await fetch(cfg.url,{method:"PUT",headers,body:JSON.stringify(doc)});if(!r.ok)throw new Error("Server answered "+r.status)}}};

let busy=false,timer,hooks,version=0;
const Sync={
  adapter:restAdapter,status:"Off",
  init(h){hooks=h;addEventListener("online",()=>Sync.now());Sync.now()},
  // La « file d'attente » : un drapeau persistant, l'état complet étant envoyé après fusion.
  async queue(){version++;await KV.set("pending",true);clearTimeout(timer);timer=setTimeout(()=>Sync.now(),4000)},
  async now(){
    const cfg=await KV.get("sync");if(!cfg?.url)return Sync.status="Off";
    if(!navigator.onLine)return Sync.status="Offline: changes are queued";
    if(busy)return Sync.status;busy=true;
    try{const api=Sync.adapter(cfg),remote=await api.pull(),base=await KV.get("base"),v=version;
      const merged=merge(hooks.get(),remote,base);await api.push(merged);await KV.set("base",merged);
      // Ce qui a changé pendant l'envoi est refusionné avant d'être appliqué.
      hooks.set(v==version?merged:merge(hooks.get(),merged,base));
      if(v==version)await KV.set("pending",false);else Sync.queue();
      Sync.status="Synced "+new Date().toLocaleTimeString()}
    catch(e){Sync.status="Sync failed, will retry: "+e.message}
    finally{busy=false}
    return Sync.status}
};
window.Store={KV,Files,merge,clean,Sync};
})();
