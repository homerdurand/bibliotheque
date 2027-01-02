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
const Files={get:k=>run("lib-files","f","readonly",s=>s.get(k)),keys:()=>run("lib-files","f","readonly",s=>s.getAllKeys()),set:(k,v)=>run("lib-files","f","readwrite",s=>s.put(v,k)),del:k=>run("lib-files","f","readwrite",s=>s.delete(k))};

const clean=s=>Object.assign({books:{},custom:[],log:[],reviews:{},files:{},removed:{}},s||{});
const union=(a=[],b=[],del={})=>{const m=new Map();for(const x of [...b,...a])m.set(x.id||JSON.stringify(x),x);return[...m.values()].filter(x=>!del[x.id])};
/* Sport : entrées fusionnées par identifiant (la modification la plus récente gagne), suppressions conservées. */
function mergeSport(a,b){const removed={...b.removed,...a.removed},list=k=>{const m=new Map();for(const x of[...(b[k]||[]),...(a[k]||[])]){const o=m.get(x.id);if(!o||(x.mod||0)>=(o.mod||0))m.set(x.id,x)}return[...m.values()].filter(x=>!removed[x.id])};
  const pain={...b.pain};for(const[d,v]of Object.entries(a.pain||{}))if(!pain[d]||v.mod>=pain[d].mod)pain[d]=v;
  const set=(a.setMod||0)>=(b.setMod||0)?a:b,prog=(a.program?.imported||0)>=(b.program?.imported||0)?a.program:b.program;
  const mine={...b.mine};for(const[k,v]of Object.entries(a.mine||{}))if(!mine[k]||v.mod>=mine[k].mod)mine[k]=v;for(const k in removed)delete mine[k];
  return{removed,mine,runs:list("runs"),lifts:list("lifts"),pain,units:set.units,setup:set.setup,setMod:set.setMod||0,...(prog?{program:prog}:{})}}
/* Fusion : le plus récent gagne pour les champs simples ; notes, surlignages et signets s'additionnent.
   `base` est le dernier état synchronisé, pour ne pas dupliquer un texte simplement modifié. */
function merge(local,remote,base){
  const L=clean(local),R=clean(remote),B=clean(base),out=clean();
  for(const id of new Set([...Object.keys(L.books),...Object.keys(R.books)])){
    const a=L.books[id],b=R.books[id];if(!a||!b){out.books[id]=a||b;continue}
    const[nw,old]=(a.mod||0)>=(b.mod||0)?[a,b]:[b,a],del={...old.del,...nw.del},m={...old,...nw,del};
    for(const k of["hl","quick","marks"])m[k]=union(nw[k],old[k],del);
    const was=B.books[id]?.notes,x=a.notes||"",y=b.notes||"";
    // position de lecture : celle du dernier appareil qui a réellement lu
    const last=(a.posT||0)>=(b.posT||0)?a:b;for(const k of["pos","pct","posT","dev"])if(last[k]!==undefined)m[k]=last[k];
    m.opened=Math.max(a.opened||0,b.opened||0);
    m.notes=x==y?x:x===was?y:y===was?x:!x?y:!y?x:x.includes(y)?x:y.includes(x)?y:`${nw.notes}\n\n---\nFrom another device:\n${old.notes}`;
    out.books[id]=m}
  out.removed={...R.removed,...L.removed};out.custom=union(L.custom,R.custom,out.removed);
  for(const id of new Set([...Object.keys(L.files),...Object.keys(R.files)])){const x=L.files[id],y=R.files[id];out.files[id]=!x||(y&&y.t>x.t)?y:x}
  for(const id in out.removed)delete out.books[id];
  if(L.sport||R.sport)out.sport=mergeSport(L.sport||{},R.sport||{});
  out.log=[...new Map([...R.log,...L.log].map(x=>[x.b+":"+x.p,x])).values()];
  for(const k of new Set([...Object.keys(L.reviews),...Object.keys(R.reviews)]))out.reviews[k]=Math.max(L.reviews[k]||0,R.reviews[k]||0);
  return out;
}

/* Synchronisation par un dépôt GitHub PRIVÉ. Tout est chiffré (AES-GCM, même clé que les pages) avant l'envoi.
   state.enc : progression, notes, catalogue · books/<id> : un fichier EPUB/PDF. */
const LIMIT=50*1024*1024,te=new TextEncoder(),td=new TextDecoder();
const b64=u=>{let s="";for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode.apply(null,u.subarray(i,i+32768));return btoa(s)};
async function seal(key,bytes){const iv=crypto.getRandomValues(new Uint8Array(12)),ct=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv},key,bytes)),o=new Uint8Array(12+ct.length);o.set(iv);o.set(ct,12);return o}
const unseal=async(key,buf)=>new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:buf.slice(0,12)},key,buf.slice(12)));
async function pack(key,rec){const head=te.encode(JSON.stringify({name:rec.name,t:rec.t||1,type:rec.blob.type})),body=new Uint8Array(await rec.blob.arrayBuffer()),o=new Uint8Array(4+head.length+body.length);new DataView(o.buffer).setUint32(0,head.length);o.set(head,4);o.set(body,4+head.length);return seal(key,o)}
async function unpack(key,buf){const p=await unseal(key,new Uint8Array(buf)),n=new DataView(p.buffer).getUint32(0),h=JSON.parse(td.decode(p.slice(4,4+n)));return{name:h.name,t:h.t,blob:new Blob([p.slice(4+n)],{type:h.type})}}
function github(repo,token){const root="https://api.github.com/repos/"+repo;
  const req=async(path,opt={},accept="application/vnd.github+json")=>{const r=await fetch(root+path,{...opt,cache:"no-store",headers:{Accept:accept,Authorization:"Bearer "+token,"X-GitHub-Api-Version":"2022-11-28"}});
    if(r.status==404)return null;if(r.status==409||r.status==422)throw Object.assign(new Error("conflict"),{conflict:true});
    if(!r.ok)throw new Error(r.status==401?"The token was refused.":r.status==403?"GitHub refused access (permissions or rate limit).":"GitHub answered "+r.status);return r};
  return{
    async info(){const r=await req("");if(!r)throw new Error("Repository not found, or the token cannot see it.");return r.json()},
    async list(dir){const r=await req("/contents/"+dir);return r?r.json():[]},
    async read(p){return(await req("/contents/"+p,{},"application/vnd.github.raw+json")).arrayBuffer()},
    async write(p,bytes,sha){const r=await req("/contents/"+p,{method:"PUT",body:JSON.stringify({message:"library sync",content:b64(bytes),...(sha?{sha}:{})})});if(!r)throw new Error("The token cannot write to this repository.");return(await r.json()).content.sha},
    async remove(p,sha){await req("/contents/"+p,{method:"DELETE",body:JSON.stringify({message:"library sync",sha})})}}}

let busy=false,timer,hooks,version=0;
const signature=top=>top.filter(f=>/\.enc$/.test(f.name)).map(f=>f.name+f.sha).sort().join();
const config=async()=>{const c=await KV.get("gh");if(!c?.repo)return null;try{return{...c,token:td.decode(await unseal(hooks.key(),c.token))}}catch(e){return null}};
const Sync={
  accepted:false,status:"Not set up",config,
  init(h){hooks=h;Sync.tools={seal,unseal,github,key:h.key}},
  extras:[],
  async setup(repo,token,device){const api=github(repo,token),info=await api.info();
    if(!info.private)throw new Error("This repository is public. Use a private one.");
    await KV.set("gh",{repo,device,token:await seal(hooks.key(),te.encode(token))});await KV.del("sha");await KV.del("base");Sync.accepted=true},
  async off(){await KV.del("gh");Sync.accepted=false;Sync.status="Not set up"},
  async queue(){version++;await KV.set("pending",true);if(!Sync.accepted)return;clearTimeout(timer);timer=setTimeout(()=>Sync.now(),8000)},
  // Faut-il proposer « Update ? » : changements locaux en attente ou état distant différent.
  async check(){const c=await config();if(!c||!navigator.onLine)return false;
    try{const sig=signature(await github(c.repo,c.token).list(""));return !!(await KV.get("pending"))||sig!==((await KV.get("sha"))??"")}catch(e){Sync.status="Cannot reach GitHub: "+e.message;return false}},
  async now(report=()=>{}){
    const c=await config();if(!c)return Sync.status;if(!navigator.onLine)return Sync.status="Offline: changes are queued";
    if(busy)return Sync.status;busy=true;const skipped=[];
    try{const api=github(c.repo,c.token),key=hooks.key();
      if(!(await api.info()).private)throw new Error("The repository became public. Nothing was sent.");
      for(let attempt=0;;attempt++)try{
        report("Updating…");const v=version,top=await api.list(""),st=top.find(f=>f.name=="state.enc");
        const remote=st?JSON.parse(td.decode(await unseal(key,new Uint8Array(await api.read("state.enc"))))):null;
        const merged=merge(hooks.get(),remote,await KV.get("base"));
        const there=new Map((top.some(f=>f.name=="books")?await api.list("books"):[]).map(f=>[f.name,f.sha]));
        const here=(await Files.keys()).filter(k=>k!="vault");
        for(const id of new Set([...here,...there.keys()])){
          if(!/^[\w-]+$/.test(id))continue;const meta=merged.files[id],rec=here.includes(id)?await Files.get(id):null,t=rec?rec.t||1:0;
          if(meta?.del&&meta.t>=t){if(rec)await Files.del(id);if(there.has(id))await api.remove("books/"+id,there.get(id));continue}
          if(rec&&(!there.has(id)||t>(meta?.t||0))){
            if(rec.blob.size>LIMIT){skipped.push(rec.name);continue}
            report("Uploading "+rec.name+"…");await api.write("books/"+id,await pack(key,rec),there.get(id));merged.files[id]={t}}
          else if(there.has(id)&&(!rec||(meta?.t||0)>t)){report("Downloading a book…");await Files.set(id,await unpack(key,await api.read("books/"+id)))}
        }
        const text=JSON.stringify(merged);
        if(!remote||JSON.stringify(clean(remote))!==text)await api.write("state.enc",await seal(key,te.encode(text)),st?.sha);
        for(const extra of Sync.extras)await extra(api,key,report,Sync.tools,top);
        await KV.set("sha",signature(await api.list("")));await KV.set("base",JSON.parse(text));
        hooks.set(v==version?merged:merge(hooks.get(),merged,await KV.get("base")));
        if(v==version)await KV.set("pending",false);else Sync.queue();break}
      catch(e){if(!e.conflict||attempt>2)throw e} // un autre appareil a écrit entre-temps : on refusionne
      Sync.status="Up to date · "+new Date().toLocaleTimeString()+(window.Work?.pending?` · ${Work.pending} attachments left: press Update again in a while`:"")+(skipped.length?` · too large to sync: ${skipped.join(", ")}`:"")}
    catch(e){Sync.status="Update failed: "+e.message}
    finally{busy=false;report("")}
    return Sync.status}
};
window.Store={KV,Files,merge,clean,Sync};
})();
