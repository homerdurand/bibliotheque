"use strict";
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const b64=b=>{let s="";new Uint8Array(b).forEach(x=>s+=String.fromCharCode(x));return btoa(s)},un=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const day=(t=Date.now())=>new Date(t-new Date(t).getTimezoneOffset()*6e4).toISOString().slice(0,10);
const{KV,Files,merge,clean,Sync}=Store;
let K,LIB,S,prefs={},ui={q:"",tab:"all"};window.PAGES={};
let deviceName="";
window.Prefs={get:()=>({...prefs.reader}),set:v=>{prefs.reader=v;KV.set("prefs",prefs)}};
const script=src=>new Promise((ok,no)=>{const x=document.createElement("script");x.src=src;x.onload=ok;x.onerror=no;document.head.append(x)});

/* ---------- verrou ---------- */
async function derive(u,p,salt){const m=await crypto.subtle.importKey("raw",new TextEncoder().encode(u.trim().toLowerCase()+"\n"+p),"PBKDF2",false,["deriveKey"]);return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:600000,hash:"SHA-256"},m,{name:"AES-GCM",length:256},false,["encrypt","decrypt"])}
const unwrap=async(u,p)=>{const k=window.KEY;return new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:un(k.iv)},await derive(u,p,un(k.salt)),un(k.wrap)))};
const contentKey=raw=>crypto.subtle.importKey("raw",raw,"AES-GCM",false,["encrypt","decrypt"]); // non extractible
const dec=async o=>new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:un(o.iv)},K,un(o.ct)));
async function start(key){
  K=key;LIB=JSON.parse(await dec(window.DATA));
  let saved=await KV.get("state"),old;
  try{old=JSON.parse(localStorage.getItem("lib-state"));prefs=(await KV.get("prefs"))||{reader:JSON.parse(localStorage.getItem("lib-reader")||"{}")}}catch(e){prefs=(await KV.get("prefs"))||{reader:{}}}
  S=clean(saved||old); // migration depuis l’ancienne version
  deviceName=prefs.device||(Math.min(innerWidth,innerHeight)<700&&navigator.maxTouchPoints?"phone":navigator.maxTouchPoints?"tablet":"laptop");
  await KV.set("state",S);
  $("#login").hidden=true;$("#app").hidden=false;navigator.storage?.persist?.();
  try{await crypto.subtle.encrypt({name:"AES-GCM",iv:new Uint8Array(12)},K,new Uint8Array(1))}catch(e){await KV.del("key");return location.reload()} // ancienne clé « lecture seule »
  Sync.init({key:()=>K,get:()=>S,set:v=>{const same=JSON.stringify(v)==JSON.stringify(S);
    for(const[id,b]of Object.entries(v.books))S.books[id]=Object.assign(S.books[id]||{},b);
    for(const id in v.removed)delete S.books[id];
    Object.assign(S,{custom:v.custom,log:v.log,reviews:v.reviews,files:v.files,removed:v.removed,...(v.sport?{sport:v.sport}:{})});KV.set("state",S);
    if(!same&&!/^#(work|sport\/log)/.test(location.hash)&&$("#view").hidden&&!document.activeElement?.matches("input,textarea"))route()}});
  if(prefs.eink===undefined)prefs.eink=matchMedia("(update: slow)").matches;document.body.classList.toggle("eink",prefs.eink);
  setTimeout(askUpdate,600);Sport.init(sportApi);
  route()}
$("#login").onsubmit=async e=>{e.preventDefault();$("#err").textContent="Checking…";
  try{const raw=await unwrap($("#u").value,$("#p").value),key=await contentKey(raw);if($("#rem").checked)await KV.set("key",key);$("#p").value="";$("#err").textContent="";await start(key)}
  catch(x){console.error(x);$("#err").textContent=window.KEY?"Wrong username or password.":"key.js is missing."}};
async function lock(){await KV.del("key");try{localStorage.removeItem("lib-k");sessionStorage.removeItem("lib-k")}catch(e){}location.hash="";location.reload()}

const sportApi={S:()=>S,save:()=>save(),files:(id,meta)=>{S.files[id]=meta}};
/* ---------- mise à jour entre appareils ---------- */
function toast(html){let t=$("#sync-toast");if(!html)return t?.remove();if(!t){t=document.createElement("div");t.id="sync-toast";t.className="toast";document.body.append(t)}t.innerHTML=html;return t}
let lastAsk=0;
async function runSync(){Sync.accepted=true;const status=await Sync.now(m=>toast(esc(m)));const t=toast(esc(status));setTimeout(()=>t.remove(),3500)}
async function askUpdate(){if(!LIB||$("#sync-toast")||!navigator.onLine)return;lastAsk=Date.now();
  if(!(await Sync.check()))return;const t=toast('Update? <button class="pri" data-y>Yes</button><button data-n>Not now</button>');
  t.querySelector("[data-y]").onclick=runSync;t.querySelector("[data-n]").onclick=()=>toast()}
addEventListener("online",askUpdate);addEventListener("visibilitychange",()=>{if(!document.hidden&&Date.now()-lastAsk>3e5)askUpdate()});

/* ---------- état ---------- */
let pending;
const persist=()=>{clearTimeout(pending);pending=null;return KV.set("state",S)};
function save(id){if(id&&S.books[id])S.books[id].mod=Date.now();clearTimeout(pending);pending=setTimeout(persist,250);Sync.queue()}
addEventListener("pagehide",()=>{if(pending)persist()});addEventListener("visibilitychange",()=>{if(document.hidden&&pending)persist()});
const books=()=>[...LIB.books,...S.custom],B=id=>books().find(b=>b.id==id);
const st=id=>{const s=S.books[id]||={status:"unread",parts:{},at:"",notes:"",opened:0};s.quick||=[];s.hl||=[];s.marks||=[];s.del||={};return s};
const nParts=b=>b.parts.length-(b.gen>=0?1:0),done=b=>Object.keys(st(b.id).parts).length;
const pct=b=>st(b.id).status=="read"?100:Math.max(nParts(b)?Math.round(100*done(b)/nParts(b)):0,st(b.id).pct||0);
const hasNotes=s=>!!(s.notes?.trim()||s.quick.length||s.hl.length);
const noteText=b=>{const s=st(b.id);return[s.notes,...s.quick.map(q=>q.t),...s.hl.map(a=>a.q+" "+(a.note||""))].join(" ")};
const touch=id=>{const s=st(id);s.opened=Date.now();s.lastRead=day();save(id)};

/* ---------- Markdown / Obsidian ---------- */
function md(t){const inl=s=>esc(s).replace(/`([^`]+)`/g,"<code>$1</code>").replace(/\*\*([^*]+)\*\*/g,"<strong>$1</strong>").replace(/\*([^*]+)\*/g,"<em>$1</em>").replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g,'<a href="$2" target="_blank" rel="noopener">$1</a>');
  let out="",ul=0;for(const l of t.split("\n")){const li=l.match(/^\s*[-*] (.*)/);if(li){if(!ul){out+="<ul>";ul=1}out+="<li>"+inl(li[1])+"</li>";continue}if(ul){out+="</ul>";ul=0}const hd=l.match(/^(#{1,6}) (.*)/);if(hd)out+=`<h${hd[1].length}>${inl(hd[2])}</h${hd[1].length}>`;else if(l.startsWith(">"))out+="<blockquote>"+inl(l.slice(1))+"</blockquote>";else if(l.trim())out+="<p>"+inl(l)+"</p>"}return out+(ul?"</ul>":"")}
const fname=b=>(b.title.replace(/[\\/:*?"<>|#^[\]]/g,"").slice(0,80)||b.id)+".md";
function mdFile(b){const s=st(b.id);let t=`---\ntitle: ${JSON.stringify(b.title)}\nauthor: ${JSON.stringify(b.author)}\nstatus: ${s.status}\nlast_read: ${s.lastRead||""}\nprogress: ${pct(b)}\ntags: [book]\n---\n${s.notes||""}`;
  if(s.quick.length||s.hl.length){t+="\n\n<!-- generated -->";
    if(s.quick.length)t+="\n## Quick notes\n"+s.quick.map(q=>`- ${q.t.replace(/\n/g,"\n  ")} *(${q.loc}, ${q.d})*`).join("\n");
    if(s.hl.length)t+="\n## Highlights\n"+s.hl.map(a=>`> ${a.q}\n${a.note?"\n"+a.note+"\n":""}`).join("\n")}
  return t+"\n"}
const bodyOnly=t=>t.replace(/\r/g,"").replace(/^---\n[\s\S]*?\n---\n/,"").split(/\n*<!-- (?:generated|highlights) -->/)[0].trim();
function download(name,blob){const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
const exportOne=b=>download(fname(b),new Blob([mdFile(b)],{type:"text/markdown"}));
async function exportAll(){const z=new JSZip(),used=new Set();books().filter(b=>hasNotes(st(b.id))).forEach(b=>{let n=fname(b);if(used.has(n))n=b.id+"-"+n;used.add(n);z.file(n,mdFile(b))});if(!used.size)return alert("There are no notes yet.");download("library-notes.zip",await z.generateAsync({type:"blob"}))}
const vault=async()=>window.showDirectoryPicker?await Files.get("vault"):null;
async function toVault(b){const d=await vault();if(!d||await d.requestPermission({mode:"readwrite"})!="granted")return false;const w=await(await d.getFileHandle(fname(b),{create:true})).createWritable();await w.write(mdFile(b));await w.close();return true}

/* ---------- bibliothèque ---------- */
const TABS={all:["All",()=>true],reading:["Reading",b=>st(b.id).status=="reading"],read:["Finished",b=>st(b.id).status=="read"],unread:["To Read",b=>st(b.id).status=="unread"],notes:["With Notes",b=>hasNotes(st(b.id))]};
const item=b=>`<a class="book" href="#book/${esc(b.id)}" style="--c:${esc(b.color)}"><i class="dot"></i><span>${prefs.tiles&&/^data:image\//.test(b.cover)?`<img class="thumb" src="${esc(b.cover)}" alt="">`:""}<span class="ti">${esc(b.title)}</span><small>${esc(b.author)}</small><span class="pg" aria-label="${pct(b)}% read"><i style="width:${pct(b)}%"></i></span></span></a>`;
function hero(){const r=books().filter(TABS.reading[1]).sort((a,b)=>st(b.id).opened-st(a.id).opened),b=r[0];if(!b)return"";const next=b.parts.findIndex((p,i)=>i!=b.gen&&!st(b.id).parts[i]);
  return`<section class="hero" style="--c:${esc(b.color)}"><small>Continue reading</small><h2 class="ti">${esc(b.title)}</h2><p>${esc(b.author)}${st(b.id).at?` · ${esc(st(b.id).at)}`:next>=0?` · next: ${esc(b.parts[next])}`:""}</p><div class="pg"><i style="width:${pct(b)}%"></i></div><div class="row"><a class="btn pri" href="#book/${esc(b.id)}">Open</a>${r.slice(1,4).map(x=>`<a class="btn" href="#book/${esc(x.id)}">${esc(x.title.slice(0,28))}</a>`).join("")}</div></section>`}
function shelves(){const q=ui.q.toLowerCase(),list=books().filter(b=>TABS[ui.tab][1](b)&&(!q||(b.title+" "+b.author+" "+b.theme+" "+b.parts.join(" ")+" "+noteText(b)).toLowerCase().includes(q)));
  const g={};list.forEach(b=>{const[t,u="General"]=b.theme.split("/");((g[t]||={})[u]||=[]).push(b)});
  return Object.keys(g).sort().map(t=>`<h2>${esc(t)}</h2>`+Object.keys(g[t]).sort().map(u=>`<h3>${esc(u)}</h3><div class="grid ${prefs.tiles?"tiles":""}">${g[t][u].map(item).join("")}</div>`).join("")).join("")||"<p>No book matches.</p>"}
const current=()=>books().filter(TABS.reading[1]).sort((a,b)=>(st(b.id).posT||st(b.id).opened)-(st(a.id).posT||st(a.id).opened))[0];
async function home(){const b=current(),f=b&&await Files.get(b.id),s=b&&st(b.id);
  $("main").innerHTML=`<div class="home">${b?`<a class="tile big" href="#${f?"ebook":"book"}/${esc(b.id)}"><small>Continue reading</small><span>${esc(b.title)}</span><small>${esc(b.author)} · ${pct(b)}%${s.dev?" · last on "+esc(s.dev):""}</small><span class="pg"><i style="width:${pct(b)}%"></i></span></a>`:`<a class="tile big" href="#library"><small>Continue reading</small><span>Nothing yet</span><small>Pick a book in the library</small></a>`}
  <a class="tile" href="#work"><span>Work</span><small>Tasks, projects and notes</small></a><a class="tile" href="#sport"><span>Sport</span><small>Running and lifting</small></a><a class="tile" href="#library"><span>Library</span><small>${books().length} books</small></a><a class="tile" href="#study"><span>Study</span><small>Flashcards, notes and summaries</small></a></div>
  <p class="row"><button id="sy">Update now</button> <small>${esc(Sync.status)}</small></p>`;
  $("#sy").onclick=async()=>{if(!(await Sync.config()))return location.hash="settings";await runSync();home()}}
function library(){$("main").innerHTML=`<h1>Library</h1><input class="search" id="q" type="search" placeholder="Search title, author or your notes" value="${esc(ui.q)}" aria-label="Search">
  <nav class="tabs" aria-label="Filter">${Object.entries(TABS).map(([k,[t]])=>`<button data-t="${k}" class="${ui.tab==k?"on":""}">${t}</button>`).join("")}</nav>
  <div class="row"><label class="btn pri">+ Add books (EPUB / PDF)<input type="file" id="imp" accept=".epub,.pdf" multiple hidden></label><button id="tg">${prefs.tiles?"List view":"Grid view"}</button></div><div id="sh">${shelves()}</div>`;
  $("#q").oninput=e=>{ui.q=e.target.value;$("#sh").innerHTML=shelves()};
  $$("[data-t]").forEach(x=>x.onclick=()=>{ui.tab=x.dataset.t;library()});
  $("#tg").onclick=()=>{prefs.tiles=!prefs.tiles;KV.set("prefs",prefs);library()};
  $("#imp").onchange=e=>addBooks([...e.target.files])}
async function addBooks(files){const found=[];
  for(const f of files){$("main").innerHTML=`<p>Reading ${esc(f.name)}…</p>`;try{found.push({f,m:await BookMeta(f)})}catch(e){console.error(e);alert(f.name+" could not be read.")}}
  if(!found.length)return library();
  $("main").innerHTML=`<h1>Check the details</h1><form id="nb">${found.map(({f,m},i)=>`<fieldset class="panel"><legend>${esc(f.name)}</legend>${m.cover?`<img class="cv" src="${esc(m.cover)}" alt="">`:""}<label>Title<input name="t${i}" value="${esc(m.title)}" required></label><label>Author<input name="a${i}" value="${esc(m.author)}"></label><label>Theme / Subtheme<input name="h${i}" value="Imported/My books" required></label><details><summary>${m.parts.length} chapters found</summary><textarea name="p${i}">${esc(m.parts.join("\n"))}</textarea></details></fieldset>`).join("")}<div class="row"><button class="pri">Add to library</button><a class="btn" href="#library" id="cancel">Cancel</a></div></form>`;
  $("#cancel").onclick=e=>{e.preventDefault();library()};
  $("#nb").onsubmit=async e=>{e.preventDefault();const d=new FormData(e.target);let id;
    for(const[i,{f,m}]of found.entries()){id="u"+Date.now().toString(36)+i;const t=Date.now();await Files.set(id,{name:f.name,blob:f,t});
      S.custom.push({id,title:d.get("t"+i),author:d.get("a"+i)||"Unknown author",theme:d.get("h"+i),color:"#8a7a62",parts:d.get("p"+i).split("\n").map(x=>x.trim()).filter(Boolean),gen:-1,cards:[],cover:m.cover});st(id);save(id)}
    if(found.length==1)location.hash="book/"+id;else{location.hash="library";library()}}}

async function book(id){const b=B(id);if(!b)return library();const s=st(id);s.opened=Date.now();save();const f=await Files.get(id);
  $("main").innerHTML=`<p><a href="#library">← Library</a></p><section class="hero" style="--c:${esc(b.color)}"><h1 class="ti">${esc(b.title)}</h1><p>${esc(b.author)} · ${esc(b.theme)}</p><div class="pg"><i style="width:${pct(b)}%"></i></div>
  <div class="row"><select id="status" aria-label="Status">${[["unread","To read"],["reading","Reading"],["read","Finished"]].map(([v,t])=>`<option value="${v}" ${s.status==v?"selected":""}>${t}</option>`).join("")}</select><input id="at" placeholder="I’m at…" value="${esc(s.at)}"></div>
  <div class="row">${b.page?`<a class="btn pri" href="#read/${esc(id)}">Summary and study notes</a>`:""}${b.cards.length?'<button id="bc">Flashcards</button>':""}</div></section>
  <div class="panel"><h2>Book file</h2>${f?`<p>${esc(f.name)}</p><div class="row"><a class="btn pri" href="#ebook/${esc(id)}">Read</a><button id="dl">Download</button><button id="rm">Remove</button></div>`:'<p>Add your EPUB or PDF. It stays on this device.</p><input type="file" id="file" accept=".epub,.pdf">'}</div>
  ${!b.page&&f&&b.parts.length?`<div class="panel"><h2>Chapters</h2><nav class="toc">${b.parts.map((p,i)=>`<a href="#ebook/${esc(id)}/${encodeURIComponent(p)}">${esc(p)}</a>`).join("")}</nav></div>`:""}
  ${nParts(b)?`<details class="panel"><summary>Chapters: ${done(b)} of ${nParts(b)}</summary>${b.parts.map((p,i)=>i==b.gen?"":`<label class="ck"><input type="checkbox" data-p="${i}" ${s.parts[i]?"checked":""}> ${esc(p)}</label>`).join("")}</details>`:""}
  <div class="panel"><h2>My notes</h2><textarea id="notes" placeholder="Markdown">${esc(s.notes)}</textarea><div class="row"><button id="pv">Preview</button><button id="ex">Export .md</button><label class="btn">Import .md<input type="file" id="im" accept=".md,.txt" hidden></label><button id="ov" hidden>Save to Obsidian folder</button><small id="msg" aria-live="polite"></small>${S.custom.some(x=>x.id==id)?'<button id="delb">Delete book</button>':""}</div><div id="prev"></div>${noteList(b)}</div>`;
  $("#status").onchange=e=>{s.status=e.target.value;if(s.status=="read")b.parts.forEach((p,i)=>{if(i!=b.gen&&!s.parts[i]){s.parts[i]=day();S.log.push({d:day(),b:id,p:i})}});save(id);book(id)};
  $("#at").onchange=e=>{s.at=e.target.value;if(s.at&&s.status=="unread")s.status="reading";save(id)};
  $$("[data-p]").forEach(c=>c.onchange=()=>{const i=+c.dataset.p;if(c.checked){s.parts[i]=day();S.log.push({d:day(),b:id,p:i});s.status=done(b)==nParts(b)?"read":"reading";s.lastRead=day()}else{delete s.parts[i];S.log=S.log.filter(x=>!(x.b==id&&x.p==i));s.status="reading"}save(id);const y=scrollY;book(id).then(()=>{$("details.panel").open=true;scrollTo(0,y)})});
  if($("#bc"))$("#bc").onclick=()=>session(b.cards.map(c=>[...c,b]));
  if($("#file"))$("#file").onchange=async e=>{const x=e.target.files[0];if(x){const t=Date.now();await Files.set(id,{name:x.name,blob:x,t});S.files[id]={t};save(id);book(id)}};
  if($("#dl"))$("#dl").onclick=()=>download(f.name,f.blob);if($("#rm"))$("#rm").onclick=async()=>{if(!confirm("Remove this file from all your devices?"))return;await Files.del(id);S.files[id]={t:Date.now(),del:true};save(id);book(id)};
  if($("#delb"))$("#delb").onclick=async()=>{if(!confirm("Delete this book, its notes and its file from all devices?"))return;await Files.del(id);S.removed[id]=Date.now();S.files[id]={t:Date.now(),del:true};S.custom=S.custom.filter(x=>x.id!==id);delete S.books[id];save();location.hash="library"};
  const area=$("#notes");area.oninput=()=>{s.notes=area.value;save(id)};$("#pv").onclick=()=>$("#prev").innerHTML=md(area.value);$("#ex").onclick=()=>exportOne(b);
  $("#im").onchange=async e=>{const t=bodyOnly(await e.target.files[0].text());if(t&&!s.notes.includes(t))s.notes=s.notes?s.notes+"\n\n"+t:t;save(id);book(id)};
  if(await vault()){$("#ov").hidden=false;$("#ov").onclick=async()=>$("#msg").textContent=await toVault(b)?"Written.":"Permission refused."}}
const noteList=b=>{const s=st(b.id);return s.quick.map(q=>`<div class="note">${esc(q.t)}<small>${esc(q.loc)} · ${esc(q.d)}</small></div>`).join("")+s.hl.map(a=>`<div class="note"><em>“${esc(a.q)}”</em>${a.note?"<br>"+esc(a.note):""}<small>Highlight</small></div>`).join("")};
function notesTab(){const l=books().filter(b=>hasNotes(st(b.id)));
  $("main").innerHTML=`<h1>Notes &amp; summaries</h1><h2>Summaries</h2><nav class="toc">${books().filter(b=>b.page).map(b=>`<a href="#read/${esc(b.id)}">${esc(b.title)}<small>${esc(b.author)}</small></a>`).join("")}</nav><h2>My notes</h2><div class="row"><button id="all">Export all (.zip of .md)</button></div><input class="search" id="nq" type="search" placeholder="Search notes" aria-label="Search notes">${l.map(b=>`<section class="panel nb"><h2><a href="#book/${esc(b.id)}">${esc(b.title)}</a></h2>${st(b.id).notes?md(st(b.id).notes):""}${noteList(b)}<div class="row"><button data-x="${esc(b.id)}">Export .md</button></div></section>`).join("")||"<p>No notes yet. Highlight text or use ＋ while reading.</p>"}`;
  $("#all").onclick=exportAll;$$("[data-x]").forEach(x=>x.onclick=()=>exportOne(B(x.dataset.x)));$("#nq").oninput=e=>$$(".nb").forEach(n=>n.hidden=!n.textContent.toLowerCase().includes(e.target.value.toLowerCase()))}

/* ---------- pages d’étude et liseuse ---------- */
let url;
function close_(){const v=$("#view");v.hidden=true;v.innerHTML="";if(url)URL.revokeObjectURL(url);url=null}
async function read(id,hash){const b=B(id);if(!b?.page)return library();touch(id);
  if(!window.PAGES[id])await script("pages/"+id+".js");
  close_();url=URL.createObjectURL(new Blob([await dec(window.PAGES[id])],{type:"text/html;charset=utf-8"}));const v=$("#view");v.hidden=false;
  v.innerHTML=`<div class="row"><a class="btn" href="#book/${esc(id)}">← ${esc(b.title)}</a></div><iframe title="Study notes"></iframe>`;v.querySelector("iframe").src=url+(hash||"")}
addEventListener("message",e=>{const f=$("#view iframe");if(!f||e.source!==f.contentWindow||!e.data?.go)return;const{go,hash}=e.data;if(go=="home")location.hash="library";else if(B(go)){history.replaceState(null,"","#read/"+go);read(go,/^#[\w-]*$/.test(hash)?hash:"")}});
async function ebook(id,chapter){const f=await Files.get(id),b=B(id);if(!f||!b)return location.hash="book/"+id;close_();touch(id);const v=$("#view");v.hidden=false;
  let start=null;const want=chapter&&decodeURIComponent(chapter);let seen=JSON.stringify(st(id).pos);
  try{if(want&&/\.epub$/i.test(f.name))st(id).wanted=want;
    await Reader(v,f,st(id),b.title,()=>location.hash="book/"+id,()=>{const s=st(id),now=JSON.stringify(s.pos);if(now!==seen){seen=now;s.posT=Date.now();s.dev=deviceName}s.lastRead=day();save(id)},start)}
  catch(e){console.error(e);v.innerHTML=`<div class="row"><a class="btn" href="#book/${esc(id)}">← Back</a></div><p style="padding:1rem">This file could not be opened (${esc(e.message||e)}).</p>`}}

/* ---------- flashcards ---------- */
function study(){const l=books().filter(b=>b.cards.length).sort((a,b)=>a.theme.localeCompare(b.theme));
  $("main").innerHTML=`<h1>Flashcards</h1><div class="panel">${[["all","All books"],["read","Only what I’ve read"],["pick","Choose books and chapters"]].map(([v,t],i)=>`<label class="ck"><input type="radio" name="sc" value="${v}" ${i?"":"checked"}> ${t}</label>`).join("")}</div>
  <div id="tree" hidden>${l.map(b=>`<details class="panel"><summary><input type="checkbox" data-b="${b.id}" aria-label="All of ${esc(b.title)}"> ${esc(b.title)}</summary>${b.parts.map((p,i)=>{const n=b.cards.filter(c=>c[2]==i).length;return n?`<label class="ck"><input type="checkbox" data-c="${b.id}:${i}"> ${esc(i==b.gen?"General cards":p)} <small>(${n})</small></label>`:""}).join("")}</details>`).join("")}</div>
  <div class="row"><select id="num" aria-label="How many"><option value="20">20 cards</option><option value="50">50 cards</option><option value="9999">All</option></select><button class="pri" id="go">Start</button><span id="cnt" aria-live="polite"></span></div>`;
  const pool=()=>{const m=$("[name=sc]:checked").value,sel=new Set($$("[data-c]:checked").map(x=>x.dataset.c));return l.flatMap(b=>b.cards.filter(c=>m=="all"||(m=="pick"?sel.has(b.id+":"+c[2]):st(b.id).status=="read"||st(b.id).parts[c[2]])).map(c=>[...c,b]))};
  const upd=()=>{$("#tree").hidden=$("[name=sc]:checked").value!="pick";const n=pool().length;$("#cnt").textContent=n+" cards";$("#go").disabled=!n};
  $$("[data-b]").forEach(x=>{x.onclick=e=>e.stopPropagation();x.onchange=()=>{$$(`[data-c^="${x.dataset.b}:"]`).forEach(c=>c.checked=x.checked);upd()}});$$("[name=sc],[data-c]").forEach(x=>x.onchange=upd);upd();
  $("#go").onclick=()=>{const p=pool();for(let i=p.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[p[i],p[j]]=[p[j],p[i]]}session(p.slice(0,+$("#num").value))}}
function session(q){q=q.slice();let back=false;const total=q.length;
  const show=()=>{if(!q.length){$("main").innerHTML=`<h1>Done</h1><p>${total} cards reviewed.</p><button id="ag">New session</button>`;$("#ag").onclick=study;return}const c=q[0],b=c[4];
    $("main").innerHTML=`<p><small>${esc(b.title)} · ${q.length} left</small></p><button id="card">${esc(back?c[1]:c[0])}</button>${back&&c[3]?`<details class="panel"><summary>More detail</summary><p style="white-space:pre-line">${esc(c[3])}</p></details>`:""}<div class="row"><button id="no">Again</button><button id="ok" class="pri">I know it</button><button id="stop">Stop</button></div>`;
    $("#card").onclick=()=>{back=!back;show()};$("#ok").onclick=()=>{q.shift();count()};$("#no").onclick=()=>{q.push(q.shift());count()};$("#stop").onclick=study};
  const count=()=>{S.reviews[day()]=(S.reviews[day()]||0)+1;save();back=false;show()};show()}

/* ---------- statistiques et réglages ---------- */
const bars=rows=>{const m=Math.max(1,...rows.map(r=>r[1]));return rows.map(r=>`<div class="bar"><span>${esc(r[0])}</span><span class="pg"><i style="width:${100*r[1]/(r[2]||m)}%"></i></span><span>${r[1]}${r[2]?"/"+r[2]:""}</span></div>`).join("")};
function stats(){const l=books(),n=v=>l.filter(b=>st(b.id).status==v).length;
  const months=[...Array(6)].map((_,i)=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-5+i);const k=day(d.getTime()).slice(0,7);return[k,S.log.filter(x=>x.d.startsWith(k)).length]});
  const days=[...Array(14)].map((_,i)=>{const k=day(Date.now()-(13-i)*864e5);return[k.slice(5),S.reviews[k]||0]});
  const act=new Set([...S.log.map(x=>x.d),...Object.keys(S.reviews)]);let streak=0;for(let t=Date.now();act.has(day(t))||(!streak&&act.has(day(t-864e5)));t-=864e5)if(act.has(day(t)))streak++;
  $("main").innerHTML=`<h1>Reading stats</h1><div class="grid stats">${[["Finished",n("read")],["Reading",n("reading")],["To read",n("unread")],["Day streak",streak]].map(([t,v])=>`<div class="panel"><span class="stat">${v}</span><br>${t}</div>`).join("")}</div>
  <h2>Chapters ticked per month</h2>${bars(months)}<h2>Cards reviewed, 14 days</h2>${bars(days)}<h2>Each book</h2>${bars(l.map(b=>[b.title.slice(0,22),pct(b),100]))}`}
let installEvent;addEventListener("beforeinstallprompt",e=>{e.preventDefault();installEvent=e});
async function settings(){const c=(await Sync.config())||{};
  $("main").innerHTML=`<h1>Settings</h1>
  <div class="panel"><h2>Backup</h2><div class="row"><button id="be">Export JSON</button><label class="btn">Import JSON<input type="file" id="bi" accept=".json" hidden></label><button id="mdz">Export all notes</button></div><p><small>Importing merges with what is already here. Book files are not included.</small></p></div>
  <div class="panel"><h2>Sync between devices</h2><form id="sf" class="row"><input id="sr" placeholder="user/library-data (private repository)" value="${esc(c.repo)}" required><input id="stk" type="password" placeholder="GitHub token" value="${esc(c.token)}" required autocomplete="off"><input id="sd" placeholder="Device name" value="${esc(deviceName)}" required><button class="pri">Save and update</button></form><div class="row">${c.repo?'<button id="soff">Disconnect this device</button>':""}</div><p><small id="ss" aria-live="polite">${esc(Sync.status)}</small></p></div>
  <div class="panel"><h2>Display</h2><label class="ck"><input type="checkbox" id="eink" ${prefs.eink?"checked":""}> E-ink mode (black on white, no animation)</label></div>
  <div class="panel"><h2>Obsidian folder</h2>${window.showDirectoryPicker?'<div class="row"><button id="vc">Choose folder</button><button id="va">Write all notes</button><span id="vm"></span></div>':"<p>This browser cannot write into folders. Export .md files instead.</p>"}</div>
  <div class="panel"><h2>Change password</h2><form id="cp" class="row"><input id="ou" placeholder="Current username" required><input id="op" type="password" placeholder="Current password" required><input id="nu" placeholder="New username" required><input id="np" type="password" placeholder="New password (12+)" minlength="12" required><button>Create key.js</button></form><p><small>Replace key.js in your repository with the download.</small></p></div>
  <div class="row"><button id="ins" ${installEvent?"":"hidden"}>Install app</button><button id="lk">Lock / Log out</button></div>`;
  $("#be").onclick=()=>download("library-backup-"+day()+".json",new Blob([JSON.stringify(S)],{type:"application/json"}));
  $("#bi").onchange=async e=>{try{const x=JSON.parse(await e.target.files[0].text());if(!x.books)throw 0;S=merge(S,x);await persist();save();alert("Backup merged.")}catch(err){alert("That file is not a library backup.")}};
  $("#mdz").onclick=exportAll;
  $("#sf").onsubmit=async e=>{e.preventDefault();$("#ss").textContent="Checking…";prefs.device=$("#sd").value.trim();deviceName=prefs.device;KV.set("prefs",prefs);
    try{await Sync.setup($("#sr").value.trim().replace(/^https:\/\/github\.com\/|\/$/g,""),$("#stk").value.trim(),deviceName);await runSync();settings()}catch(err){$("#ss").textContent=err.message}};
  if($("#soff"))$("#soff").onclick=async()=>{await Sync.off();settings()};
  $("#eink").onchange=e=>{prefs.eink=e.target.checked;KV.set("prefs",prefs);document.body.classList.toggle("eink",prefs.eink)};
  if($("#vc")){$("#vc").onclick=async()=>{try{await Files.set("vault",await showDirectoryPicker({mode:"readwrite"}));$("#vm").textContent="Connected."}catch(e){}};$("#va").onclick=async()=>{let n=0;for(const b of books())if(hasNotes(st(b.id))&&await toVault(b))n++;$("#vm").textContent=n+" files written."}}
  $("#cp").onsubmit=async e=>{e.preventDefault();let raw;try{raw=await unwrap($("#ou").value,$("#op").value)}catch(x){return alert("Current username or password is wrong.")}
    const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),wrap=await crypto.subtle.encrypt({name:"AES-GCM",iv},await derive($("#nu").value,$("#np").value,salt),raw);
    download("key.js",new Blob([`window.KEY=${JSON.stringify({salt:b64(salt),iv:b64(iv),wrap:b64(wrap)})};\n`],{type:"text/javascript"}))};
  if($("#ins"))$("#ins").onclick=()=>installEvent.prompt();$("#lk").onclick=lock}

function hub(){$("main").innerHTML=`<h1>Study</h1><div class="home"><a class="tile" href="#cards"><span>Flashcards</span><small>All books, what you have read, or chosen chapters</small></a><a class="tile" href="#notes"><span>Notes &amp; summaries</span><small>${books().filter(x=>hasNotes(st(x.id))).length} books with notes</small></a><a class="tile" href="#stats"><span>Reading stats</span></a></div>`}
function route(){if(!LIB)return;const[v,id]=location.hash.slice(1).split("/");const m=$("main");m.classList.toggle("work",v=="work");if(v=="sport"){close_();$$("header a").forEach(a=>a.toggleAttribute("aria-current",a.hash=="#sport"));Work.leave();return Sport.show(m,location.hash.slice(1).split("/").slice(1),sportApi)}
  if(v=="work"){close_();$$("header a").forEach(a=>a.toggleAttribute("aria-current",a.hash=="#work"));return Work.show(m,location.hash.slice(1).split("/").slice(1))}Work.leave();
  if(v=="read")return read(id);if(v=="ebook")return ebook(id,location.hash.split("/")[2]);close_();scrollTo(0,0);
  $$("header a").forEach(a=>a.toggleAttribute("aria-current",a.hash=="#"+(v||"home")));({book:()=>book(id),notes:notesTab,study,stats,settings,library,cards:study,study:hub}[v]||home)()}
addEventListener("hashchange",route);

/* ---------- hors ligne ---------- */
if("serviceWorker"in navigator&&location.protocol.startsWith("http")){
  const had=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("sw.js").then(reg=>{
    const offer=w=>{if(!navigator.serviceWorker.controller||$(".toast"))return;const t=document.createElement("div");t.className="toast";t.innerHTML="A new version is ready. <button>Reload</button>";t.querySelector("button").onclick=()=>w.postMessage("update");document.body.append(t)};
    if(reg.waiting)offer(reg.waiting);reg.onupdatefound=()=>{const w=reg.installing;w.onstatechange=()=>{if(w.state=="installed")offer(w)}}}).catch(console.error);
  let once=false;navigator.serviceWorker.oncontrollerchange=()=>{if(had&&!once){once=true;location.reload()}};
}
(async()=>{let key=await KV.get("key");
  if(!key)try{const k=localStorage.getItem("lib-k");if(k){key=await contentKey(un(k));await KV.set("key",key);localStorage.removeItem("lib-k")}}catch(e){}
  if(key)try{await start(key)}catch(e){console.error(e);await KV.del("key")}})();
