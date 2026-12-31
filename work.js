"use strict";
/* Espace de travail : un « vault » de fichiers Markdown, stocké sur l'appareil et synchronisé chiffré. */
(()=>{
const{inline,toggleTask,today}=MDEditor,{KV,Sync}=Store;
const h=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const q=s=>document.querySelector(s),qq=s=>[...document.querySelectorAll(s)];
const F=new Map();let db,loaded,ed,cur=null,timer,version=0,openDirs=new Set(),root;
const isMd=p=>/\.md$/i.test(p),base=p=>p.split("/").pop().replace(/\.md$/i,""),dirOf=p=>p.split("/").slice(0,-1).join("/");
const live=()=>[...F.entries()].filter(([,v])=>!v.del),notes=()=>live().filter(([p])=>isMd(p));
/* ---------- stockage ---------- */
function open(){return loaded||=new Promise((ok,no)=>{const r=indexedDB.open("lib-vault",1);r.onupgradeneeded=()=>r.result.createObjectStore("f");r.onerror=()=>no(r.error);r.onsuccess=()=>{db=r.result;const c=db.transaction("f").objectStore("f").openCursor();c.onsuccess=()=>{const x=c.result;if(x){F.set(x.key,x.value);x.continue()}else ok()}}})}
const put=(p,v)=>{F.set(p,v);return new Promise((ok,no)=>{const t=db.transaction("f","readwrite");t.objectStore("f").put(v,p);t.oncomplete=ok;t.onerror=t.onabort=()=>no(t.error)})};
const changed=()=>{version++;Sync.queue()};
async function write(p,text){await put(p,{c:text,t:Date.now()});changed()}
async function remove(p){await put(p,{del:true,t:Date.now()});changed()}
const read=p=>F.get(p)?.c??"";
function free(p){if(!F.has(p)||F.get(p).del)return p;const m=p.match(/^(.*?)(\.\w+)?$/);let i=2;while(F.has(`${m[1]} ${i}${m[2]||""}`))i++;return`${m[1]} ${i}${m[2]||""}`}
const clean=s=>s.replace(/[\\/:*?"<>|#^[\]]/g,"-").trim();
/* racine du vault : « Work/ » si tout le contenu s'y trouve */
const prefix=()=>{const a=live();return a.some(([p])=>p.startsWith("Work/"))?"Work/":""};
function resolve(t,from){t=t.split("#")[0].trim();if(!t)return from;const l=t.toLowerCase(),all=live().map(([p])=>p);
  const match=p=>{const x=p.toLowerCase();return x==l||x==l+".md"||x.endsWith("/"+l)||x.endsWith("/"+l+".md")};
  const found=all.filter(match);return found.find(p=>dirOf(p)==dirOf(from||""))||found.sort((a,b)=>a.length-b.length)[0]||null}

/* ---------- front matter et tâches ---------- */
const front=text=>{const m=text.match(/^---\n([\s\S]*?)\n---/),o={};if(m)for(const l of m[1].split("\n")){const x=l.match(/^([\w-]+):\s*(.*)$/);if(x)o[x[1]]=x[2].replace(/^["']|["']$/g,"")}return o};
const setFront=(text,k,v)=>{const m=text.match(/^---\n([\s\S]*?)\n---/);if(!m)return`---\n${k}: ${v}\n---\n${text}`;const re=new RegExp(`^${k}:.*$`,"m"),body=re.test(m[1])?m[1].replace(re,()=>`${k}: ${v}`):m[1]+`\n${k}: ${v}`;return`---\n${body}\n---`+text.slice(m[0].length)};
const PRI={"🔺":0,"⏫":1,"🔼":2,"🔽":4,"⏬":5};
function tasksIn(path,text){const out=[];let fence=false;text.split("\n").forEach((l,i)=>{if(/^\s*(```|~~~)/.test(l))fence=!fence;const m=!fence&&l.match(/^\s*[-*+] \[([ xX\/])\] (.*)$/);if(!m)return;const s=m[2],d=e=>s.match(new RegExp(e+"\\s*(\\d{4}-\\d{2}-\\d{2})","u"))?.[1];
  const project=path.match(/Projects\/([^/]+)\//)?.[1]||s.match(/#project\/([\w-]+)/i)?.[1]||"";
  const title=s.replace(/[📅⏳🛫✅➕]\s*\d{4}-\d{2}-\d{2}/gu,"").replace(/[🔺⏫🔼🔽⏬]/gu,"").replace(/#project\/[\w-]+/gi,"").trim();
  if(title)out.push({path,line:i,raw:l,title,done:m[1].toLowerCase()=="x",due:d("📅"),sched:d("⏳"),pri:PRI[[...s].find(c=>c in PRI)]??3,project,meeting:/^\d{1,2}:\d{2}/.test(s)})});return out}
const allTasks=()=>notes().filter(([p])=>!/(^|\/)Templates\//.test(p)).flatMap(([p,v])=>tasksIn(p,v.c));
async function toggle(t){const lines=read(t.path).split("\n");let i=lines[t.line]===t.raw?t.line:lines.indexOf(t.raw);if(i<0)return;lines[i]=toggleTask(lines[i]);await write(t.path,lines.join("\n"));if(cur==t.path&&ed)ed.set(lines.join("\n"))}
const addDays=(s,n)=>{const d=new Date(s+"T12:00");d.setDate(d.getDate()+n);return today(d)};
const monday=()=>{const d=new Date();d.setDate(d.getDate()-(d.getDay()+6)%7);return today(d)};
const order=(a,b)=>a.pri-b.pri||(a.due||"9").localeCompare(b.due||"9");

/* requêtes du greffon « Tasks » (sous-ensemble) */
function atom(x){const now=today(),mon=monday(),sun=addDays(mon,6);x=x.trim().toLowerCase();let m;
  const T={"not done":t=>!t.done,done:t=>t.done,"due today":t=>t.due==now,"due tomorrow":t=>t.due==addDays(now,1),"due before today":t=>t.due&&t.due<now,"due after today":t=>t.due>now,"due this week":t=>t.due>=mon&&t.due<=sun,"scheduled today":t=>t.sched==now,"has due date":t=>!!t.due,"no due date":t=>!t.due};
  if(T[x])return T[x];
  if(m=x.match(/^path (includes|does not include) (.+)$/))return t=>t.path.toLowerCase().includes(m[2].replace(/^\//,""))==(m[1]=="includes");
  if(m=x.match(/^(?:tags?|description) includes? (.+)$/))return t=>t.raw.toLowerCase().includes(m[1]);
  if(m=x.match(/^priority is (highest|high|medium|none|low|lowest)$/))return t=>t.pri=={highest:0,high:1,medium:2,none:3,low:4,lowest:5}[m[1]];
  return null}
function query(src){let list=allTasks(),limit=200,sorts=[];const unknown=[];
  for(const l of src.split("\n").map(x=>x.trim()).filter(x=>x&&!x.startsWith("#"))){let m;
    if(m=l.match(/^sort by (\w+)/i))sorts.push(m[1]);else if(m=l.match(/^limit (\d+)/i))limit=+m[1];else if(/^(group by|short|hide|show)/i.test(l))continue;
    else{const inner=l.replace(/^\(([\s\S]*)\)$/,"$1"),or=inner.split(/\)?\s+OR\s+\(?/),fs=or.map(o=>o.split(/\)?\s+AND\s+\(?/).map(a=>atom(a.replace(/[()]/g,""))));
      if(fs.flat().some(f=>!f))unknown.push(l);else list=list.filter(t=>fs.some(g=>g.every(f=>f(t))))}}
  list.sort((a,b)=>{for(const s of sorts){const d=s=="priority"?a.pri-b.pri:s=="due"?(a.due||"9").localeCompare(b.due||"9"):0;if(d)return d}return 0});
  return{list:list.slice(0,limit),unknown}}
function taskList(el,list,after){el.innerHTML=list.length?list.map((t,i)=>`<div class="wt"><input type="checkbox" data-i="${i}" ${t.done?"checked":""} aria-label="Done"><a data-open="${i}">${inline(t.title)}</a><small>${t.pri<3?'<b class="p">●</b> ':""}${t.due?`<span class="${!t.done&&t.due<today()?"late":""}">${h(t.due)}</span> · `:""}${h(t.project||base(t.path))}</small></div>`).join(""):'<p class="none">Nothing here.</p>';
  el.querySelectorAll("[data-i]").forEach(c=>c.onchange=async()=>{await toggle(list[c.dataset.i]);after()});
  el.querySelectorAll("[data-open]").forEach(a=>a.onclick=()=>go(list[a.dataset.open].path))}

/* ---------- jalons ---------- */
function milestones(el,folder){const l=notes().filter(([p,v])=>p.startsWith(folder+"/")&&front(v.c).type=="milestone").map(([p,v])=>({p,...front(v.c)})).sort((a,b)=>(a.from||"9").localeCompare(b.from||"9"));
  const dated=l.filter(x=>Date.parse(x.from));const min=Math.min(...dated.map(x=>Date.parse(x.from))),max=Math.max(...dated.map(x=>Date.parse(x.to||x.from)+864e5));
  el.innerHTML=l.length?"<table><tr><th>Milestone</th><th>Status</th><th>From</th><th>To</th></tr>"+l.map(x=>`<tr><td><a data-wl="${h(x.p)}">${h(base(x.p))}</a></td><td>${h(x.status)}</td><td>${h(x.from)}</td><td>${h(x.to)}</td></tr>`).join("")+"</table>"+(dated.length?'<div class="gantt">'+dated.map(x=>{const a=Date.parse(x.from),b=Date.parse(x.to||x.from)+864e5,done=/done|completed/i.test(x.status);return`<div><span>${h(base(x.p))}</span><i><b class="${done?"done":""}" style="margin-left:${100*(a-min)/(max-min)}%;width:${Math.max(1,100*(b-a)/(max-min))}%"></b></i></div>`}).join("")+"</div>":""):'<p class="none">No milestones yet.</p>';
  el.querySelectorAll("[data-wl]").forEach(a=>a.onclick=()=>go(a.dataset.wl))}

/* ---------- fichiers joints ---------- */
const urls=new Map();
async function blobOf(p){const v=F.get(p);if(v?.b)return v.b;if(v?.remote){const b=await fetchRemote(v.remote);if(b){await put(p,{...v,b});return b}}return null}
const mime=p=>({pdf:"application/pdf",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",gif:"image/gif",webp:"image/webp"}[p.split(".").pop().toLowerCase()]||"application/octet-stream");
async function openFile(p){const w=/\.(pdf|png|jpe?g|gif|webp)$/i.test(p)?window.open("","_blank"):null,b=await blobOf(p);if(!b){w?.close();return alert("This file is not on this device yet. Connect to the internet and try again.")}
  const u=URL.createObjectURL(new Blob([b],{type:mime(p)}));if(w)w.location=u;else{const a=document.createElement("a");a.href=u;a.download=p.split("/").pop();a.click()}setTimeout(()=>URL.revokeObjectURL(u),6e4)}

/* ---------- crochets de l'éditeur ---------- */
const hooks={
  version:()=>version,
  exists:t=>!!resolve(t,cur),
  names:()=>notes().map(([p])=>[base(p),dirOf(p)]),
  change:text=>{const p=cur;clearTimeout(timer);const save=()=>{timer=null;pendingSave=null;write(p,text)};pendingSave=save;timer=setTimeout(save,400)},
  open:t=>openLink(t,cur),
  tag:t=>{location.hash="work/search/"+encodeURIComponent(t)},
  embed(el,p){const f=resolve(decodeURIComponent(p),cur);el.className="cm-block";if(/^https?:/.test(p)){el.innerHTML=`<a href="${h(p)}" target="_blank" rel="noopener">${h(p)}</a>`;return}
    if(!f){el.textContent="Missing file: "+p;return}
    if(/\.(png|jpe?g|gif|webp)$/i.test(f))blobOf(f).then(b=>{if(!b){el.textContent="Image not downloaded yet: "+p;return}const i=new Image();let u=urls.get(f);if(!u)urls.set(f,u=URL.createObjectURL(new Blob([b],{type:mime(f)})));i.src=u;i.alt=p;el.append(i)});
    else{el.innerHTML=`<button>📎 ${h(p)}</button>`;el.querySelector("button").onclick=()=>isMd(f)?go(f):openFile(f)}},
  code(el,lang,src){
    if(lang=="tasks"){const draw=()=>{const r=query(src);el.innerHTML="";const d=document.createElement("div");el.append(d);taskList(d,r.list,draw);if(r.unknown.length)el.insertAdjacentHTML("beforeend",`<small>Not supported: ${h(r.unknown.join("; "))}</small>`)};draw()}
    else if(lang=="dataview"&&/milestone/i.test(src))milestones(el,src.match(/FROM\s+"([^"]+?)(\/Milestones)?"/i)?.[1]||dirOf(cur));
    else if(lang=="dataviewjs"&&/milestone/i.test(src))el.innerHTML="";
    else if(lang=="dataviewjs"||lang=="dataview"){el.innerHTML='<div class="row"><a class="btn" href="#work">Week view</a><a class="btn" href="#work/tasks">Tasks</a><a class="btn" href="#work/projects">Projects</a></div><small>Obsidian script: replaced by the built-in views.</small>'}
    else el.innerHTML=`<pre>${h(src)}</pre>`},
  properties(el,body){const o=front("---\n"+body+"---");const states={meeting:["planned","completed"],task:["open","done"],project:["active","paused","completed"],milestone:["planned","active","completed"]}[o.type];
    el.innerHTML=Object.entries(o).filter(([k,v])=>v&&!["status","source_path","source_line"].includes(k)).map(([k,v])=>`<span><small>${h(k)}</small> ${inline(v)}</span>`).join("")+(states?`<select aria-label="Status">${[...new Set([o.status||states[0],...states])].map(s=>`<option ${s==o.status?"selected":""}>${h(s)}</option>`).join("")}</select>`:o.status?`<span><small>status</small> ${h(o.status)}</span>`:"")+(o.source_path?'<button>Resolve in source note</button>':"");
    el.querySelectorAll("[data-wl]").forEach(a=>a.onclick=()=>openLink(a.dataset.wl,cur));
    const sel=el.querySelector("select");if(sel)sel.onchange=()=>ed.set(setFront(ed.text(),"status",sel.value));
    const b=el.querySelector("button");if(b)b.onclick=async()=>{const p=resolve(o.source_path,cur),t=p&&tasksIn(p,read(p)).find(t=>!t.done&&(t.line==+o.source_line));if(!t)return alert("The original task was not found.");await toggle(t);ed.set(setFront(ed.text(),"status","done"))}}
};
let pendingSave=null;const flush=()=>{if(timer){clearTimeout(timer);pendingSave?.()}};
addEventListener("pagehide",flush);addEventListener("visibilitychange",()=>{if(document.hidden)flush()});

/* ---------- modèles et création ---------- */
function fill(name,v){let t=read(prefix()+"Templates/"+name+".md");if(!t)return"";const d=new Date((v.date||today())+"T12:00");
  return t.replace(/<%[\s\S]*?%>/g,"").replace(/```dataviewjs[\s\S]*?```\n?/g,"").replace(/\{\{date:YYYY-MM-DD\}\}/g,v.date||today()).replace(/\{\{date:dddd, MMM D\}\}/g,d.toLocaleDateString("en-GB",{weekday:"long",month:"short",day:"numeric"})).replace(/\{\{time:HH:mm\}\}/g,v.time||"").replace(/\{\{title\}\}/g,v.title||"")}
const dailyPath=d=>prefix()+"Organisation/Daily/"+d+".md";
async function daily(d=today()){const p=dailyPath(d);if(!F.get(p)||F.get(p).del)await write(p,fill("Daily",{date:d})||`---\ndate: ${d}\n---\n\n# ${d}\n\n## 📌 Tasks\n\n- [ ] \n`);go(p)}
const projects=()=>{const m=new Map();for(const[p]of live()){const x=p.match(/^(.*Projects\/([^/]+))\//);if(x)m.set(x[2],x[1])}return[...m].sort()};
const mainNote=(name,dir)=>{const l=notes().filter(([p])=>dirOf(p)==dir);return(l.find(([,v])=>front(v.c).type=="project")||l.find(([p])=>base(p).toLowerCase()==name.toLowerCase())||l[0])?.[0]};
function addUnder(text,heading,line){const l=text.split("\n"),i=l.findIndex(x=>x.trim().toLowerCase().startsWith(heading.toLowerCase()));if(i<0)return text.replace(/\n*$/,"")+`\n\n${heading}\n\n${line}\n`;let j=i+1;while(j<l.length&&!l[j].trim())j++;l.splice(j,0,line);return l.join("\n")}
async function quickTask(text,project,pri,due){const dir=projects().find(x=>x[0]==project)?.[1],p=(dir&&mainNote(project,dir))||dailyPath(today());
  if(!F.get(p)||F.get(p).del)await write(p,fill("Daily",{})||`# ${today()}\n`);
  await write(p,addUnder(read(p),p.includes("/Daily/")?"## 📌 Tasks":"## Tasks",`- [ ] ${text}${project?" #project/"+project:""}${pri?" "+pri:""}${due?" 📅 "+due:""}`))}
function ask(title,fields){return new Promise(ok=>{const d=document.createElement("dialog");d.innerHTML=`<form method="dialog"><h3>${h(title)}</h3>${fields.map(([n,label,type,val])=>Array.isArray(type)?`<label>${h(label)}<select name="${n}">${type.map(o=>`<option ${o==val?"selected":""}>${h(o)}</option>`).join("")}</select></label>`:`<label>${h(label)}<input name="${n}" type="${type||"text"}" value="${h(val||"")}" ${n=="name"?"required":""}></label>`).join("")}<div class="row"><button class="pri" value="ok">OK</button><button value="no" formnovalidate>Cancel</button></div></form>`;
  document.body.append(d);d.onclose=()=>{const v=d.returnValue=="ok"?Object.fromEntries(new FormData(d.querySelector("form"))):null;d.remove();ok(v)};d.showModal();d.querySelector("input,select")?.focus()})}
async function newNote(dir){const v=await ask("New note",[["name","Name"],["dir","Folder","text",dir??prefix()+"Notes"]]);if(!v)return;const p=free((v.dir?v.dir.replace(/\/$/,"")+"/":"")+clean(v.name)+".md");await write(p,`# ${v.name}\n\n`);go(p)}
async function newMeeting(){const v=await ask("New meeting",[["name","Title"],["date","Date","date",today()],["time","Time","time"],["project","Project",["",...projects().map(x=>x[0])]]]);if(!v)return;
  const dir=projects().find(x=>x[0]==v.project)?.[1],p=free(`${dir?dir+"/Meetings":prefix()+"Organisation/Meetings"}/${v.date} — ${clean(v.name)}.md`);
  let t=fill("Meeting",{date:v.date,time:v.time})||`---\ntype: meeting\ndate: ${v.date}\nstatus: planned\n---\n\n# Meeting\n\n## Agenda\n\n## Discussion\n\n## Tasks\n\n- [ ] \n`;
  t=setFront(setFront(t,"time",v.time),"project",v.project?`"[[${v.project}]]"`:"").replace(/^# .*Meeting title.*$|^# Meeting$/m,()=>`# ${v.time?v.time+" — ":""}${v.name}`);await write(p,t);go(p)}
async function newProject(){const v=await ask("New project",[["name","Name"]]);if(!v)return;const n=clean(v.name),p=`${prefix()}Projects/${n}/${n}.md`;if(F.get(p)&&!F.get(p).del)return go(p);
  await write(p,(fill("project",{title:n})||`---\ntype: project\nstatus: active\n---\n\n## Tasks\n\n- [ ] \n`).replace(/```timeline-labeled[\s\S]*?```\n?/,""));go(p)}
async function openLink(t,from){let p=resolve(t,from);if(!p){p=free((dirOf(from||"")||prefix()+"Notes")+"/"+clean(t.split("/").pop())+".md");await write(p,"")}if(isMd(p))go(p);else openFile(p)}

/* ---------- vues ---------- */
const go=p=>{location.hash="work/note/"+encodeURIComponent(p)};
const main=()=>q("#wk-main");
function shell(){if(q("#wk"))return;root.innerHTML=`<div id="wk"><aside id="wk-side"><input id="wk-q" type="search" placeholder="Search notes" aria-label="Search notes">
  <nav><a href="#work">Week</a><a href="#work/tasks">Tasks</a><a href="#work/projects">Projects</a></nav><div class="row"><button id="wk-today">Today</button><button id="wk-new">+ Note</button><button id="wk-meet">+ Meeting</button></div>
  <div id="wk-tree"></div><details><summary>Vault</summary><label class="btn">Import .zip<input type="file" id="wk-zip" accept=".zip" hidden></label><label class="btn">Import folder<input type="file" id="wk-dir" webkitdirectory multiple hidden></label><button id="wk-exp">Export .zip</button></details></aside>
  <div id="wk-col"><button id="wk-burger">☰ Notes</button><div id="wk-main"></div></div></div>`;
  q("#wk-today").onclick=()=>daily();q("#wk-new").onclick=()=>newNote(cur?dirOf(cur):undefined);q("#wk-meet").onclick=newMeeting;
  q("#wk-burger").onclick=()=>q("#wk").classList.toggle("side");q("#wk-q").oninput=e=>{if(e.target.value)search(e.target.value);else show(location.hash.split("/").slice(1))};
  q("#wk-zip").onchange=e=>importZip(e.target.files[0]);q("#wk-dir").onchange=e=>importList([...e.target.files].map(f=>({path:f.webkitRelativePath,size:f.size,blob:async()=>f})));q("#wk-exp").onclick=exportZip}
function tree(){const t={d:{},f:[]};for(const[p]of live().sort((a,b)=>a[0].localeCompare(b[0]))){const s=p.split("/");let n=t;for(const x of s.slice(0,-1))n=n.d[x]||={d:{},f:[]};n.f.push(p)}
  const draw=(n,path)=>Object.keys(n.d).map(k=>{const p=path?path+"/"+k:k,o=openDirs.has(p)||cur?.startsWith(p+"/");return`<details data-dir="${h(p)}" ${o?"open":""}><summary>${h(k)}</summary>${o?draw(n.d[k],p):""}</details>`}).join("")+n.f.map(p=>`<a data-f="${h(p)}" class="${p==cur?"on":""}">${h(isMd(p)?base(p):p.split("/").pop())}</a>`).join("");
  const box=q("#wk-tree");if(!box)return;const start=t.d.Work&&Object.keys(t.d).length==1&&!t.f.length?[t.d.Work,"Work"]:[t,""];box.innerHTML=draw(...start)||'<p class="none">Empty vault. Import yours below.</p>';
  box.onclick=e=>{const a=e.target.closest("[data-f]");if(a){q("#wk").classList.remove("side");return isMd(a.dataset.f)?go(a.dataset.f):openFile(a.dataset.f)}const s=e.target.closest("summary");if(s){e.preventDefault();const p=s.parentElement.dataset.dir;if(s.parentElement.open){openDirs.delete(p);if(cur?.startsWith(p+"/"))cur=null}else openDirs.add(p);tree()}}}
function leaveNote(){flush();ed?.destroy();ed=null}
function week(){const m=main(),all=allTasks().filter(t=>!t.meeting),mon=monday(),now=today();
  const meets=notes().map(([p,v])=>({p,...front(v.c)})).filter(x=>x.type=="meeting");
  m.innerHTML=`<h1>Work</h1>${live().length?"":`<div class="panel"><p><b>Start by importing your vault:</b> Vault (in the side panel) &gt; Import .zip.</p></div>`}<form id="wk-add" class="row"><input name="t" placeholder="Add a task…" required><select name="p" aria-label="Project"><option value="">Today’s note</option>${projects().map(([n])=>`<option>${h(n)}</option>`).join("")}</select><select name="r" aria-label="Priority"><option value="">Priority</option><option value="⏫">High</option><option value="🔼">Medium</option><option value="🔽">Low</option></select><input type="date" name="d" aria-label="Due"><button class="pri">Add</button></form>
  <h2>Overdue</h2><div id="wk-late"></div><h2>This week</h2><div id="wk-week">${[...Array(7)].map((_,i)=>{const d=addDays(mon,i);return`<section class="day ${d==now?"now":""}"><h3><a data-day="${d}">${new Date(d+"T12:00").toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"short"})}</a></h3>${meets.filter(x=>x.date==d).sort((a,b)=>String(a.time).localeCompare(b.time)).map(x=>`<a class="meet" data-meet="${h(x.p)}">👥 ${h(x.time)} ${h(base(x.p).replace(/^[\d-]+ — /,""))}</a>`).join("")}<div data-d="${d}"></div></section>`}).join("")}</div>`;
  taskList(q("#wk-late"),all.filter(t=>!t.done&&t.due&&t.due<now).sort(order),week);
  qq("[data-d]").forEach(el=>{const d=el.dataset.d,l=all.filter(t=>!t.done&&(t.due==d||t.sched==d||t.path==dailyPath(d))).sort(order);if(l.length)taskList(el,l,week)});
  qq("[data-day]").forEach(a=>a.onclick=()=>daily(a.dataset.day));qq("[data-meet]").forEach(a=>a.onclick=()=>go(a.dataset.meet));
  q("#wk-add").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);await quickTask(f.get("t"),f.get("p"),f.get("r"),f.get("d"));week()}}
let tf={project:"",done:false};
function tasks(){const m=main(),now=today(),end=addDays(monday(),7),all=allTasks().filter(t=>!t.meeting&&t.done==tf.done&&(!tf.project||t.project==tf.project)).sort(order);
  const groups=tf.done?[["Done",all.slice(0,200)]]:[["Overdue",all.filter(t=>t.due&&t.due<now)],["Today",all.filter(t=>t.due==now||t.sched==now)],["Rest of the week",all.filter(t=>t.due>now&&t.due<=end)],["Later",all.filter(t=>t.due>end)],["No date",all.filter(t=>!t.due&&t.sched!=now)]];
  m.innerHTML=`<h1>Tasks</h1><div class="row"><select id="tp" aria-label="Project"><option value="">All projects</option>${projects().map(([n])=>`<option ${n==tf.project?"selected":""}>${h(n)}</option>`).join("")}</select><label><input type="checkbox" id="td" ${tf.done?"checked":""}> Show done</label></div>${groups.filter(g=>g[1].length).map(([n,l],i)=>`<details ${n=="No date"||n=="Later"?"":"open"}><summary>${n} (${l.length})</summary><div id="g${i}"></div></details>`).join("")||'<p class="none">No tasks.</p>'}`;
  groups.filter(g=>g[1].length).forEach(([,l],i)=>taskList(q("#g"+i),l,tasks));q("#tp").onchange=e=>{tf.project=e.target.value;tasks()};q("#td").onchange=e=>{tf.done=e.target.checked;tasks()}}
function projectView(){const all=allTasks();main().innerHTML=`<h1>Projects</h1><div class="row"><button id="np">+ Project</button></div><div class="cards">${projects().map(([n,dir])=>{const p=mainNote(n,dir),f=p?front(read(p)):{},t=all.filter(x=>x.project==n),done=t.filter(x=>x.done).length;return`<a class="tile" data-p="${h(p||"")}"><span>${h(n.replace(/_/g," "))}</span><small>${h(f.status||"")}${f.priority?" · "+h(f.priority):""}${f.deadline?" · due "+h(f.deadline):""}</small><small>${t.length-done} open tasks</small><span class="pg"><i style="width:${t.length?100*done/t.length:0}%"></i></span></a>`}).join("")}</div>`;
  qq("[data-p]").forEach(a=>a.onclick=()=>a.dataset.p&&go(a.dataset.p));q("#np").onclick=newProject}
function search(text){leaveNote();const l=text.toLowerCase(),hits=[];for(const[p,v]of live()){const name=p.toLowerCase().includes(l),i=isMd(p)?v.c.toLowerCase().indexOf(l):-1;if(name||i>=0)hits.push({p,s:i>=0?v.c.slice(Math.max(0,i-40),i+80):""});if(hits.length>=80)break}
  main().innerHTML=`<h1>Search</h1>${hits.map(x=>`<a class="hit" data-h="${h(x.p)}"><b>${h(base(x.p))}</b><small>${h(dirOf(x.p))}</small>${x.s?`<span>…${h(x.s)}…</span>`:""}</a>`).join("")||"<p>No result.</p>"}`;qq("[data-h]").forEach(a=>a.onclick=()=>isMd(a.dataset.h)?go(a.dataset.h):openFile(a.dataset.h))}
function note(p){const v=F.get(p);if(!v||v.del)return week();cur=p;const name=base(p);
  const back=notes().filter(([o,w])=>o!=p&&new RegExp(`\\[\\[([^\\]|]*/)?${name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}(\\.md)?([|#\\\\][^\\]]*)?\\]\\]`,"i").test(w.c)).map(([o])=>o);
  main().innerHTML=`<div class="wk-head"><small>${h(dirOf(p))}</small><span><button id="rn">Rename</button><button id="dl">Delete</button></span></div><h1 class="wk-title">${h(name)}</h1><div id="wk-ed"></div>
  <div id="wk-bar">${[["task","☐"],["h","H"],["b","<b>B</b>"],["i","<i>I</i>"],["wl","[[ ]]"],["due","📅"],["pri","⏫"]].map(([k,t])=>`<button data-k="${k}">${t}</button>`).join("")}</div>
  ${back.length?`<div class="back"><h3>Linked mentions</h3>${back.map(o=>`<a data-b="${h(o)}">${h(base(o))}</a>`).join("")}</div>`:""}`;
  ed=MDEditor.create(q("#wk-ed"),v.c,hooks);
  qq("[data-b]").forEach(a=>a.onclick=()=>go(a.dataset.b));
  qq("[data-k]").forEach(b=>{b.onpointerdown=e=>e.preventDefault();b.onclick=()=>({task:()=>ed.insert("- [ ] ","",true),h:()=>ed.insert("## ","",true),b:()=>ed.insert("**","**"),i:()=>ed.insert("*","*"),wl:()=>ed.insert("[[","]]"),due:()=>ed.insert(" 📅 "+today()),pri:()=>ed.insert(" ⏫")})[b.dataset.k]()});
  q("#rn").onclick=async()=>{const r=await ask("Rename or move",[["name","Name","text",name],["dir","Folder","text",dirOf(p)]]);if(!r)return;const np=(r.dir?r.dir.replace(/\/$/,"")+"/":"")+clean(r.name)+".md";if(np==p)return;if(F.get(np)&&!F.get(np).del)return alert("A note with that name already exists.");
    flush();await write(np,read(p));await remove(p);const esc=name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");if(clean(r.name)!=name)for(const o of back)await write(o,read(o).replace(new RegExp(`\\[\\[([^\\]|]*/)?${esc}(?=[\\]|#\\\\])`,"gi"),(m,d)=>"[["+(d?(r.dir+"/"):"")+clean(r.name)));go(np)};
  q("#dl").onclick=async()=>{if(!confirm(`Delete “${name}” on all your devices?`))return;clearTimeout(timer);timer=null;ed.destroy();ed=null;await remove(p);cur=null;location.hash="work"}}

/* ---------- import / export ---------- */
const SKIP=/(^|\/)(\.[^/]+|__MACOSX|node_modules)(\/|$)|\.(aux|bbl|blg|fls|fdb_latexmk|synctex\.gz|log|out|toc)$|~\$|#$/i;
async function importZip(file){if(!file)return;const z=await JSZip.loadAsync(file);await importList(Object.values(z.files).filter(f=>!f.dir).map(f=>({path:f.name,size:f._data?.uncompressedSize||0,blob:()=>f.async("blob")})))}
async function importList(list){let items=list.filter(x=>!SKIP.test(x.path));const top=new Set(items.map(x=>x.path.split("/")[0]));
  if(top.size==1&&items.every(x=>x.path.includes("/"))&&![...top][0].startsWith("Work")){const n=[...top][0].length+1;items=items.map(x=>({...x,path:x.path.slice(n)}))}
  const clash=items.filter(x=>F.get(x.path)&&!F.get(x.path).del).length,replace=clash?confirm(`${clash} files already exist. OK replaces them, Cancel keeps yours.`):true;let n=0;const secret=[];
  for(const x of items){const old=F.get(x.path);if(old&&!old.del&&!replace)continue;main().textContent=`Importing ${++n} of ${items.length}…`;const b=await x.blob();
    if(isMd(x.path)){const c=(await b.text()).replace(/\r/g,"");if(/ghp_\w{20,}|github_pat_\w{20,}|sk-[A-Za-z0-9_-]{30,}|AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY/.test(c))secret.push(x.path);await put(x.path,{c,t:Date.now()})}
    else await put(x.path,{b,size:b.size,t:Date.now()})}
  changed();navigator.storage?.persist?.();if(secret.length)alert("These notes seem to contain passwords or access tokens in plain text. Revoke them and keep them in a password manager:\n\n"+secret.join("\n"));
  location.hash="work";show([])}
async function exportZip(){flush();const z=new JSZip();let missing=0;for(const[p,v]of live()){if(isMd(p))z.file(p,v.c);else{const b=await blobOf(p);if(b)z.file(p,b);else missing++}}
  const a=document.createElement("a");a.href=URL.createObjectURL(await z.generateAsync({type:"blob"}));a.download="vault-"+today()+".zip";a.click();if(missing)alert(missing+" attachments are not on this device and were left out.")}

/* ---------- synchronisation ---------- */
let api,tools;
const BATCH=60,PAUSE=800;
async function fetchRemote(id){try{const c=await Sync.config();tools=Sync.tools;if(!c||!tools)return null;const a=api||tools.github(c.repo,c.token);return new Blob([await tools.unseal(tools.key(),new Uint8Array(await a.read("work-files/"+id)))])}catch(e){return null}}
const idOf=async p=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(p)))].slice(0,16).map(x=>x.toString(16).padStart(2,"0")).join("");
async function syncWork(a,key,report,T,top){api=a;tools=T;await open();flush();const te=new TextEncoder(),td=new TextDecoder();
  const st=top.find(f=>f.name=="work.enc"),R=st?JSON.parse(td.decode(await T.unseal(key,new Uint8Array(await a.read("work.enc"))))):{};const B=(await KV.get("wbase"))||{},dev=(await Sync.config()).device;let touched=false;
  const there=new Map((top.some(f=>f.name=="work-files")?await a.list("work-files"):[]).map(f=>[f.name,f.sha]));const out={},waiting=[];
  for(const p of new Set([...F.keys(),...Object.keys(R)])){const l=F.get(p),r=R[p];
    if(isMd(p)){let w;
      if(!r)w=l;else if(!l)w=r;else if(!!l.del==!!r.del&&l.c===r.c)w=l;
      else{const lc=l.del?null:l.c,rc=r.del?null:r.c,b=p in B?B[p]:undefined;
        if(b!==undefined&&lc===b)w=r;else if(b!==undefined&&rc===b)w=l;else{const[nw,old]=l.t>=r.t?[l,r]:[r,l];w=nw.del?old:nw;
          if(!nw.del&&!old.del){const cp=free(p.replace(/\.md$/i,` (conflict ${today()}).md`));await put(cp,{c:old.c,t:old.t});out[cp]={c:old.c,t:old.t}}}}
      out[p]=w.del?{del:true,t:w.t}:{c:w.c,t:w.t};if(!l||l.c!==w.c||!!l.del!=!!w.del){await put(p,out[p]);touched=true}}
    else{const w=!r?l:!l||r.t>l.t?r:l,id=w.remote||r?.remote||await idOf(p);
      if(w.del){out[p]={del:true,t:w.t};if(there.has(id)){await a.remove("work-files/"+id,there.get(id));there.delete(id)}if(l&&!l.del)await put(p,out[p]);continue}
      if(w===l&&l.b&&(!there.has(id)||(r&&l.t>r.t))){if(l.size<=50*1048576){waiting.push({p,l,id});if(r)out[p]=r}continue}
      if(there.has(id)){out[p]={t:w.t,size:w.size,remote:id};
        if(!l||l.del||w!==l){await put(p,{...out[p]});touched=true}else if(!l.remote)await put(p,{...l,remote:id})}}}
  // Les notes partent d'abord ; les pièces jointes suivent, par lots (GitHub limite le rythme d'écriture).
  let sha=st?.sha,sent=JSON.stringify(R);const save=async()=>{const text=JSON.stringify(out);if(text!==sent){sha=await a.write("work.enc",await T.seal(key,te.encode(text)),sha);sent=text}};
  await save();
  await KV.set("wbase",Object.fromEntries(Object.entries(out).filter(([p,v])=>isMd(p)&&!v.del).map(([p,v])=>[p,v.c])));
  let done=0;
  for(const{p,l,id}of waiting.slice(0,BATCH)){report(`Uploading attachment ${done+1} of ${Math.min(BATCH,waiting.length)}…`);
    try{await a.write("work-files/"+id,await T.seal(key,new Uint8Array(await l.b.arrayBuffer())),there.get(id))}catch(e){if(e.conflict)throw e;break} // limite atteinte : reprise à la prochaine mise à jour
    out[p]={t:l.t,size:l.size,remote:id};await put(p,{...l,remote:id});done++;if(done%10==0)await save();await new Promise(r=>setTimeout(r,PAUSE))}
  await save();
  Work.pending=waiting.length-done;
  if(touched){version++;if(root?.isConnected&&q("#wk")){tree();if(cur&&ed){const v=F.get(cur);if(v&&!v.del&&!ed.view.hasFocus)ed.set(v.c)}else if(!cur)show(location.hash.split("/").slice(1))}}}
Sync.extras.push(syncWork);

async function show([view,arg]){await open();shell();leaveNote();q("#wk").classList.remove("side");cur=null;
  if(view=="note")note(decodeURIComponent(arg));else if(view=="tasks")tasks();else if(view=="projects")projectView();else if(view=="search")search(decodeURIComponent(arg));else week();tree()}
window.Work={show:(el,parts)=>{root=el;return show(parts)},leave:()=>{leaveNote();cur=null}};
})();
