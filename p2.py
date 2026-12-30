s=open('store.js').read()
s=s[:s.index('/* Adaptateur')]
s=s.replace("set:(k,v)=>run(","keys:()=>run(\"lib-files\",\"f\",\"readonly\",s=>s.getAllKeys()),set:(k,v)=>run(")
s=s.replace("const clean=s=>Object.assign({books:{},custom:[],log:[],reviews:{}},s||{});","const clean=s=>Object.assign({books:{},custom:[],log:[],reviews:{},files:{},removed:{}},s||{});")
a='m.notes=x==y?x:'
assert a in s
s=s.replace(a,'''// position de lecture : celle du dernier appareil qui a réellement lu
    const last=(a.posT||0)>=(b.posT||0)?a:b;for(const k of["pos","pct","posT","dev"])if(last[k]!==undefined)m[k]=last[k];
    m.opened=Math.max(a.opened||0,b.opened||0);
    '''+a)
a='out.custom=union(L.custom,R.custom);'
assert a in s
s=s.replace(a,'''out.removed={...R.removed,...L.removed};out.custom=union(L.custom,R.custom,out.removed);
  for(const id of new Set([...Object.keys(L.files),...Object.keys(R.files)])){const x=L.files[id],y=R.files[id];out.files[id]=!x||(y&&y.t>x.t)?y:x}
  for(const id in out.removed)delete out.books[id];''')
s+=r'''/* Synchronisation par un dépôt GitHub PRIVÉ. Tout est chiffré (AES-GCM, même clé que les pages) avant l'envoi.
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
const config=async()=>{const c=await KV.get("gh");if(!c?.repo)return null;try{return{...c,token:td.decode(await unseal(hooks.key(),c.token))}}catch(e){return null}};
const Sync={
  accepted:false,status:"Not set up",config,
  init(h){hooks=h},
  async setup(repo,token,device){const api=github(repo,token),info=await api.info();
    if(!info.private)throw new Error("This repository is public. Use a private one.");
    await KV.set("gh",{repo,device,token:await seal(hooks.key(),te.encode(token))});await KV.del("sha");await KV.del("base");Sync.accepted=true},
  async off(){await KV.del("gh");Sync.accepted=false;Sync.status="Not set up"},
  async queue(){version++;await KV.set("pending",true);if(!Sync.accepted)return;clearTimeout(timer);timer=setTimeout(()=>Sync.now(),8000)},
  // Faut-il proposer « Update ? » : changements locaux en attente ou état distant différent.
  async check(){const c=await config();if(!c||!navigator.onLine)return false;
    try{const sha=(await github(c.repo,c.token).list("")).find(f=>f.name=="state.enc")?.sha||null;return !!(await KV.get("pending"))||sha!==((await KV.get("sha"))??null)}catch(e){Sync.status="Cannot reach GitHub: "+e.message;return false}},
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
        const sha=!remote||JSON.stringify(clean(remote))!==text?await api.write("state.enc",await seal(key,te.encode(text)),st?.sha):st.sha;
        await KV.set("sha",sha);await KV.set("base",JSON.parse(text));
        hooks.set(v==version?merged:merge(hooks.get(),merged,await KV.get("base")));
        if(v==version)await KV.set("pending",false);else Sync.queue();break}
      catch(e){if(!e.conflict||attempt>2)throw e} // un autre appareil a écrit entre-temps : on refusionne
      Sync.status="Up to date · "+new Date().toLocaleTimeString()+(skipped.length?` · too large to sync: ${skipped.join(", ")}`:"")}
    catch(e){Sync.status="Update failed: "+e.message}
    finally{busy=false;report("")}
    return Sync.status}
};
window.Store={KV,Files,merge,clean,Sync};
})();
'''
open('store.js','w').write(s)

a=open('app.js').read()
def rep(x,y,n=1):
    global a; assert x in a,x; a=a.replace(x,y,n)
rep('["decrypt"]); // non extractible','["encrypt","decrypt"]); // non extractible')
a1=a.index('  Sync.init({get:()=>S,set:v=>{');a2=a.index('  route()}\n$("#login").onsubmit')
a=a[:a1]+'''  try{await crypto.subtle.encrypt({name:"AES-GCM",iv:new Uint8Array(12)},K,new Uint8Array(1))}catch(e){await KV.del("key");return location.reload()} // ancienne clé « lecture seule »
  Sync.init({key:()=>K,get:()=>S,set:v=>{const same=JSON.stringify(v)==JSON.stringify(S);
    for(const[id,b]of Object.entries(v.books))S.books[id]=Object.assign(S.books[id]||{},b);
    for(const id in v.removed)delete S.books[id];
    Object.assign(S,{custom:v.custom,log:v.log,reviews:v.reviews,files:v.files,removed:v.removed});KV.set("state",S);
    if(!same&&$("#view").hidden&&!document.activeElement?.matches("input,textarea"))route()}});
  if(prefs.eink===undefined)prefs.eink=matchMedia("(update: slow)").matches;document.body.classList.toggle("eink",prefs.eink);
  setTimeout(askUpdate,600);
'''+a[a2:]
rep('/* ---------- état ---------- */','''/* ---------- mise à jour entre appareils ---------- */
function toast(html){let t=$("#sync-toast");if(!html)return t?.remove();if(!t){t=document.createElement("div");t.id="sync-toast";t.className="toast";document.body.append(t)}t.innerHTML=html;return t}
let lastAsk=0;
async function runSync(){Sync.accepted=true;const status=await Sync.now(m=>toast(esc(m)));const t=toast(esc(status));setTimeout(()=>t.remove(),3500)}
async function askUpdate(){if(!LIB||$("#sync-toast")||!navigator.onLine)return;lastAsk=Date.now();
  if(!(await Sync.check()))return;const t=toast('Update? <button class="pri" data-y>Yes</button><button data-n>Not now</button>');
  t.querySelector("[data-y]").onclick=runSync;t.querySelector("[data-n]").onclick=()=>toast()}
addEventListener("online",askUpdate);addEventListener("visibilitychange",()=>{if(!document.hidden&&Date.now()-lastAsk>3e5)askUpdate()});

/* ---------- état ---------- */''')
rep('const nParts=b=>b.parts.length-(b.gen>=0?1:0)','const nParts=b=>b.parts.length-(b.gen>=0?1:0)')
rep('const pct=b=>st(b.id).status=="read"?100:nParts(b)?Math.round(100*done(b)/nParts(b)):st(b.id).pct||0;',
    'const pct=b=>st(b.id).status=="read"?100:Math.max(nParts(b)?Math.round(100*done(b)/nParts(b)):0,st(b.id).pct||0);')
# accueil
rep('function library(){$("main").innerHTML=hero()+`<input','''const current=()=>books().filter(TABS.reading[1]).sort((a,b)=>(st(b.id).posT||st(b.id).opened)-(st(a.id).posT||st(a.id).opened))[0];
async function home(){const b=current(),f=b&&await Files.get(b.id),s=b&&st(b.id);
  $("main").innerHTML=`<div class="home">${b?`<a class="tile big" href="#${f?"ebook":"book"}/${esc(b.id)}"><small>Continue reading</small><span>${esc(b.title)}</span><small>${esc(b.author)} · ${pct(b)}%${s.dev?" · last on "+esc(s.dev):""}</small><span class="pg"><i style="width:${pct(b)}%"></i></span></a>`:`<a class="tile big" href="#library"><small>Continue reading</small><span>Nothing yet</span><small>Pick a book in the library</small></a>`}
  <a class="tile" href="#library"><span>Library</span><small>${books().length} books</small></a><a class="tile" href="#notes"><span>Notes &amp; summaries</span><small>${books().filter(x=>hasNotes(st(x.id))).length} books with notes</small></a></div>
  <p class="row"><button id="sy">Update now</button> <small>${esc(Sync.status)}</small></p>`;
  $("#sy").onclick=async()=>{if(!(await Sync.config()))return location.hash="settings";await runSync();home()}}
function library(){$("main").innerHTML=`<h1>Library</h1><input''')
rep('<div class="row"><button id="tg">${prefs.tiles?"List view":"Grid view"}</button><label class="btn">Import EPUB / PDF<input type="file" id="imp" accept=".epub,.pdf" hidden></label></div>',
    '<div class="row"><label class="btn pri">+ Add books (EPUB / PDF)<input type="file" id="imp" accept=".epub,.pdf" multiple hidden></label><button id="tg">${prefs.tiles?"List view":"Grid view"}</button></div>')
i=a.index('  $("#imp").onchange=async e=>{');j=a.index('async function book(id){')
a=a[:i]+'''  $("#imp").onchange=e=>addBooks([...e.target.files])}
async function addBooks(files){const found=[];
  for(const f of files){$("main").innerHTML=`<p>Reading ${esc(f.name)}…</p>`;try{found.push({f,m:await BookMeta(f)})}catch(e){console.error(e);alert(f.name+" could not be read.")}}
  if(!found.length)return library();
  $("main").innerHTML=`<h1>Check the details</h1><form id="nb">${found.map(({f,m},i)=>`<fieldset class="panel"><legend>${esc(f.name)}</legend>${m.cover?`<img class="cv" src="${esc(m.cover)}" alt="">`:""}<label>Title<input name="t${i}" value="${esc(m.title)}" required></label><label>Author<input name="a${i}" value="${esc(m.author)}"></label><label>Theme / Subtheme<input name="h${i}" value="Imported/My books" required></label><details><summary>${m.parts.length} chapters found</summary><textarea name="p${i}">${esc(m.parts.join("\\n"))}</textarea></details></fieldset>`).join("")}<div class="row"><button class="pri">Add to library</button><a class="btn" href="#library" id="cancel">Cancel</a></div></form>`;
  $("#cancel").onclick=e=>{e.preventDefault();library()};
  $("#nb").onsubmit=async e=>{e.preventDefault();const d=new FormData(e.target);let id;
    for(const[i,{f,m}]of found.entries()){id="u"+Date.now().toString(36)+i;const t=Date.now();await Files.set(id,{name:f.name,blob:f,t});
      S.custom.push({id,title:d.get("t"+i),author:d.get("a"+i)||"Unknown author",theme:d.get("h"+i),color:"#8a7a62",parts:d.get("p"+i).split("\\n").map(x=>x.trim()).filter(Boolean),gen:-1,cards:[],cover:m.cover});st(id);save(id)}
    if(found.length==1)location.hash="book/"+id;else{location.hash="library";library()}}}

'''+a[j:]
rep('if(x){await Files.set(id,{name:x.name,blob:x});book(id)}','if(x){const t=Date.now();await Files.set(id,{name:x.name,blob:x,t});S.files[id]={t};save(id);book(id)}')
rep('$("#rm").onclick=async()=>{await Files.del(id);book(id)};','$("#rm").onclick=async()=>{if(!confirm("Remove this file from all your devices?"))return;await Files.del(id);S.files[id]={t:Date.now(),del:true};save(id);book(id)};\n  if($("#delb"))$("#delb").onclick=async()=>{if(!confirm("Delete this book, its notes and its file from all devices?"))return;await Files.del(id);S.removed[id]=Date.now();S.files[id]={t:Date.now(),del:true};S.custom=S.custom.filter(x=>x.id!==id);delete S.books[id];save();location.hash="library"};')
rep('${nParts(b)?`<details class="panel"><summary>','${!b.page&&f&&b.parts.length?`<div class="panel"><h2>Chapters</h2><nav class="toc">${b.parts.map((p,i)=>`<a href="#ebook/${esc(id)}/${encodeURIComponent(p)}">${esc(p)}</a>`).join("")}</nav></div>`:""}\n  ${nParts(b)?`<details class="panel"><summary>')
rep('<small id="msg" aria-live="polite"></small></div>','<small id="msg" aria-live="polite"></small>${S.custom.some(x=>x.id==id)?\'<button id="delb">Delete book</button>\':""}</div>')
rep('function notesTab(){const l=books().filter(b=>hasNotes(st(b.id)));\n  $("main").innerHTML=`<h1>Notes</h1>','function notesTab(){const l=books().filter(b=>hasNotes(st(b.id)));\n  $("main").innerHTML=`<h1>Notes &amp; summaries</h1><h2>Summaries</h2><nav class="toc">${books().filter(b=>b.page).map(b=>`<a href="#read/${esc(b.id)}">${esc(b.title)}<small>${esc(b.author)}</small></a>`).join("")}</nav><h2>My notes</h2>')
# liseuse : démarrage à un chapitre, position et appareil
rep('async function ebook(id){const f=','async function ebook(id,chapter){const f=')
i=a.index('  try{await Reader(v,f,st(id)');j=a.index('\n  catch(e){console.error(e);v.innerHTML',i)
a=a[:i]+'''  let start=null;const want=chapter&&decodeURIComponent(chapter);let seen=JSON.stringify(st(id).pos);
  try{if(want&&/\\.epub$/i.test(f.name))st(id).wanted=want;
    await Reader(v,f,st(id),b.title,()=>location.hash="book/"+id,()=>{const s=st(id),now=JSON.stringify(s.pos);if(now!==seen){seen=now;s.posT=Date.now();s.dev=deviceName}s.lastRead=day();save(id)},start)}'''+a[j:]
rep('if(v=="ebook")return ebook(id);','if(v=="ebook")return ebook(id,location.hash.split("/")[2]);')
rep('a.toggleAttribute("aria-current",a.hash=="#"+(v||"library"))','a.toggleAttribute("aria-current",a.hash=="#"+(v||"home"))')
rep('stats,settings}[v]||library)()}','stats,settings,library}[v]||home)()}')
# réglages
i=a.index('async function settings(){const c=(await KV.get("sync"))||{};')
a=a.replace('async function settings(){const c=(await KV.get("sync"))||{};','async function settings(){const c=(await Sync.config())||{};')
i=a.index('  <div class="panel"><h2>Sync (optional)</h2>');j=a.index('  <div class="panel"><h2>Obsidian folder</h2>')
a=a[:i]+'''  <div class="panel"><h2>Sync between devices</h2><form id="sf" class="row"><input id="sr" placeholder="user/library-data (private repository)" value="${esc(c.repo)}" required><input id="stk" type="password" placeholder="GitHub token" value="${esc(c.token)}" required autocomplete="off"><input id="sd" placeholder="Device name" value="${esc(deviceName)}" required><button class="pri">Save and update</button></form><div class="row">${c.repo?'<button id="soff">Disconnect this device</button>':""}</div><p><small id="ss" aria-live="polite">${esc(Sync.status)}</small></p></div>
  <div class="panel"><h2>Display</h2><label class="ck"><input type="checkbox" id="eink" ${prefs.eink?"checked":""}> E-ink mode (black on white, no animation)</label></div>
'''+a[j:]
i=a.index('  $("#sf").onsubmit=');j=a.index('  if($("#vc"))',i)
a=a[:i]+'''  $("#sf").onsubmit=async e=>{e.preventDefault();$("#ss").textContent="Checking…";prefs.device=$("#sd").value.trim();deviceName=prefs.device;KV.set("prefs",prefs);
    try{await Sync.setup($("#sr").value.trim().replace(/^https:\\/\\/github\\.com\\/|\\/$/g,""),$("#stk").value.trim(),deviceName);await runSync();settings()}catch(err){$("#ss").textContent=err.message}};
  if($("#soff"))$("#soff").onclick=async()=>{await Sync.off();settings()};
  $("#eink").onchange=e=>{prefs.eink=e.target.checked;KV.set("prefs",prefs);document.body.classList.toggle("eink",prefs.eink)};
'''+a[j:]
rep('window.Prefs={','let deviceName="";\nwindow.Prefs={')
rep('S=clean(saved||old); // migration depuis l’ancienne version','S=clean(saved||old); // migration depuis l’ancienne version\n  deviceName=prefs.device||(/Android|iPhone/.test(navigator.userAgent)&&innerWidth<700?"phone":innerWidth<1100?"tablet":"laptop");')
open('app.js','w').write(a)

r=open('reader.js').read()
x='  if(start!=null&&toc[start])await view(toc[start]);'; assert x in r
r=r.replace(x,'  if(s.wanted){const k=toc.find(t=>t.t.trim()===s.wanted);delete s.wanted;if(k)await view(k)}')
open('reader.js','w').write(r)

h=open('index.html').read()
x='<a href="#library">Library</a>'; assert x in h
h=h.replace(x,'<a href="#home">Home</a><a href="#library">Library</a>')
open('index.html','w').write(h)

import re
c=open('styles.css').read()
c=c.replace('#app .grid:has(.stat)','#app .grid.stats')
a=open('app.js').read().replace('<div class="grid">${[["Finished"','<div class="grid stats">${[["Finished"');open('app.js','w').write(a)
def ins(m):
    v=m.group(1).split()
    v=(v*4)[:4] if len(v)==1 else (v+v)[:4] if len(v)==2 else (v+[v[1]]) if len(v)==3 else v
    return f'top:{v[0]};right:{v[1]};bottom:{v[2]};left:{v[3]}'
c=re.sub(r'(?<![\w-])inset:((?:env\([^)]*\)|calc\((?:[^()]|\([^()]*\))*\)|[\w.%-]+)(?: (?:env\([^)]*\)|calc\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|[\w.%-]+))*)',lambda m: ins(m) if '(' not in m[1] else 'top:env(safe-area-inset-top,0px);right:0;left:0;bottom:calc(1.2rem + env(safe-area-inset-bottom,0px))',c)
c+='''
/* accueil */
.home{display:grid;grid-template-columns:1fr 1fr;gap:1rem;margin-top:1rem}.tile{display:flex;flex-direction:column;gap:.4rem;justify-content:flex-end;min-height:9rem;padding:1.2rem;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink);text-decoration:none}.tile span{font:1.35rem Georgia,serif}.tile small{color:var(--mut)}.tile.big{grid-column:1/-1;min-height:13rem;border-color:var(--a)}.tile.big>span:not(.pg){font-size:1.9rem}
.toc a{display:flex;justify-content:space-between;gap:1rem;padding:.8rem .2rem;border-bottom:1px solid var(--line);color:var(--ink);text-decoration:none;font-family:Georgia,serif}.toc a.l1{padding-left:1.4rem;font-size:.95rem}.toc a.l2{padding-left:2.6rem;font-size:.9rem;color:var(--mut)}.toc a.now{border-left:4px solid var(--a);padding-left:.7rem;font-weight:700}.toc small{color:var(--mut);white-space:nowrap}
.rd-sheet.full{top:0;right:0;bottom:0;left:0;max-height:none;border-radius:0;padding:0 1rem 2rem}.rd-sheet div.toc-head{position:sticky;top:0;background:var(--card);display:flex;justify-content:space-between;align-items:center;margin:0;padding:.4rem 0}
.rd-menu.up{top:3.6rem;bottom:auto}.rd-menu{max-height:45%;overflow:auto}
fieldset{border:0;border-top:1px solid var(--line)}fieldset label{display:block;margin:.5rem 0}fieldset input,fieldset textarea{display:block;width:100%}.cv{float:right;width:5rem;margin-left:1rem;border:1px solid var(--line)}
/* tablette (format carnet, type reMarkable) */
@media(min-width:700px){body{font-size:18px}#app header{position:fixed;top:0;bottom:0;left:0;width:11rem;flex-direction:column;flex-wrap:nowrap;align-items:stretch;gap:.3rem;border-bottom:0;border-right:1px solid var(--line);padding:1.5rem 1rem}
#app header b{margin:0 0 1.5rem}#app header a{padding:.8rem;border-radius:6px;font-size:1rem}#app header a[aria-current]{background:var(--line);color:var(--ink)}
#app main{margin-left:11rem;max-width:62rem;padding:2rem 2.5rem 4rem}#app button,#app .btn,#app input,#app select{min-height:3rem}#app input[type=checkbox],#app input[type=radio]{min-height:0;width:1.3rem;height:1.3rem}
#app .grid.tiles{grid-template-columns:repeat(auto-fill,minmax(11rem,1fr));gap:2rem 1.5rem}.rd-top button{font-size:1.3rem;padding:.7rem 1rem}.rd-sheet:not(.full){left:auto;width:28rem;top:0;max-height:none;border-radius:0}}
/* encre électronique */
body.eink{--bg:#fff;--card:#fff;--ink:#000;--mut:#333;--line:#999;--a:#000}body.eink *{transition:none!important;animation:none!important;box-shadow:none!important;backdrop-filter:none!important}body.eink .pri{color:#fff}body.eink .tile,body.eink button,body.eink .btn{border-color:#000}
'''
open('styles.css','w').write(c)
# couverture dans la grille
a=open('app.js').read()
x='<i class="dot"></i><span><span class="ti">'; assert x in a
a=a.replace(x,'<i class="dot"></i><span>${prefs.tiles&&/^data:image\\//.test(b.cover)?`<img class="thumb" src="${esc(b.cover)}" alt="">`:""}<span class="ti">')
open('app.js','w').write(a)
open('styles.css','a').write('.thumb{width:100%;flex:1;min-height:0;object-fit:cover;margin-bottom:.5rem}\n')
