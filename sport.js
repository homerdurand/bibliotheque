"use strict";
/* Sport : course, cardio et musculation. Tout est stocké en unités métriques dans S.sport (donc synchronisé et sauvegardé). */
(()=>{
const{KV,Files}=Store;
const h=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const q=s=>document.querySelector(s),qq=s=>[...document.querySelectorAll(s)];
const day=(t=Date.now())=>new Date(t-new Date(t).getTimezoneOffset()*6e4).toISOString().slice(0,10);
const addDays=(d,n)=>{const x=new Date(d+"T12:00");x.setDate(x.getDate()+n);return day(x)};
const monday=d=>addDays(d,-((new Date(d+"T12:00").getDay()+6)%7));
const nice=d=>new Date(d+"T12:00").toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short"});
const num=v=>v===""||v==null||isNaN(+String(v).replace(",","."))?null:+String(v).replace(",",".");
const uid=p=>p+"-"+Date.now().toString(36)+Math.random().toString(36).slice(2,5);
let api,root; // api = {S, save, files}
const DB=()=>{const s=api.S().sport||={};s.runs||=[];s.lifts||=[];s.pain||={};s.removed||={};s.mine||={};s.units||={dist:"km",weight:"kg",elev:"m"};s.setup||={start:"",race:"",raceName:"Race",bodyweight:80};return s};
const save=()=>api.save();
const runs=()=>DB().runs.filter(x=>!DB().removed[x.id]).sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
const lifts=()=>DB().lifts.filter(x=>!DB().removed[x.id]).sort((a,b)=>b.date.localeCompare(a.date));

/* ---------- unités ---------- */
const U={dist:()=>DB().units.dist,w:()=>DB().units.weight,e:()=>DB().units.elev};
const KD=()=>U.dist()=="mi"?1609.344:1000,KW=()=>U.w()=="lb"?.45359237:1,KE=()=>U.e()=="ft"?.3048:1;
const dist=(m,d=1)=>m==null?"–":(m/KD()).toFixed(d),kg=v=>v==null?"–":(Math.round(v/KW()*10)/10).toString(),elev=m=>m==null?"–":Math.round(m/KE());
const clock=s=>{if(!s&&s!==0)return"–";s=Math.round(s);const H=s/3600|0,M=s%3600/60|0,S=s%60;return(H?H+":"+String(M).padStart(2,"0"):M)+":"+String(S).padStart(2,"0")};
const pace=(s,m)=>m>100&&s?clock(s/(m/KD())):"–";

/* ---------- lecture TCX (RunnerUp) ---------- */
function gain(alt){ // l'altitude GPS est bruitée : lissage puis seuil de 3 m
  if(alt.length<5)return[0,0];const k=10,sm=alt.map((_,i)=>{const w=alt.slice(Math.max(0,i-k),i+k+1);return w.reduce((a,b)=>a+b,0)/w.length});
  let ref=sm[0],up=0,down=0;for(const a of sm){if(a-ref>=3){up+=a-ref;ref=a}else if(ref-a>=3){down+=ref-a;ref=a}}return[Math.round(up),Math.round(down)]}
function efforts(pts){const out={};for(const d of[400,1000,1609,3000,5000,10000,21097]){let best=0,j=0;for(let i=0;i<pts.length;i++){while(j<pts.length&&pts[j][1]-pts[i][1]<d)j++;if(j==pts.length)break;const t=(pts[j][0]-pts[i][0])*(d/(pts[j][1]-pts[i][1]));if(t>d/7&&(!best||t<best))best=t}if(best)out[d]=Math.round(best)}return out}
function parseTCX(text){const doc=new DOMParser().parseFromString(text,"application/xml"),all=(e,n)=>[...e.getElementsByTagNameNS("*",n)],txt=(e,n)=>all(e,n)[0]?.textContent.trim();
  return all(doc,"Activity").map(a=>{const laps=all(a,"Lap").map(l=>({s:+[...l.children].find(c=>c.localName=="TotalTimeSeconds")?.textContent||0,d:Math.round(+[...l.children].find(c=>c.localName=="DistanceMeters")?.textContent||0),i:[...l.children].find(c=>c.localName=="Intensity")?.textContent||"Active"}));
    const tp=all(a,"Trackpoint"),pts=[],alt=[],hr=[],cad=[];for(const p of tp){const t=Date.parse(txt(p,"Time"))/1000,d=txt(p,"DistanceMeters"),al=txt(p,"AltitudeMeters"),hb=all(p,"HeartRateBpm")[0],c=txt(p,"Cadence")||txt(p,"RunCadence");if(d!=null&&t)pts.push([t,+d]);if(al!=null)alt.push(+al);if(hb)hr.push(+hb.textContent.trim());if(+c>0)cad.push(+c)}
    const start=txt(a,"Id"),[dplus,dminus]=gain(alt),avg=x=>x.length?Math.round(x.reduce((p,c)=>p+c,0)/x.length):null,sport=a.getAttribute("Sport");
    const notes=[...a.children].find(c=>c.localName=="Notes")?.textContent.trim()||"";
    return{id:"run-"+Date.parse(start),date:day(Date.parse(start)),start,type:sport=="Running"?"Run":sport=="Biking"?"Bike":"Walk",s:Math.round(laps.reduce((x,l)=>x+l.s,0)),d:laps.reduce((x,l)=>x+l.d,0),dplus,dminus,laps,best:sport=="Running"?efforts(pts):{},hr:avg(hr),hrmax:hr.length?Math.max(...hr):null,cad:avg(cad),note:notes,source:"runnerup"}})}
async function importFiles(files,quiet){const db=DB();let n=0;const known=new Set([...db.runs.map(r=>r.id),...Object.keys(db.removed)]);
  for(const f of files){if(!/\.tcx$/i.test(f.name))continue;try{for(const r of parseTCX(await f.text())){if(known.has(r.id)||!r.start)continue;known.add(r.id);
        const p=plannedOn(r.date,"run");if(p&&r.type=="Run")r.plan=p.id;r.mod=Date.now();db.runs.push(r);n++;
        const t=Date.now();await Files.set(r.id,{name:f.name,blob:new Blob([await f.text()],{type:"application/xml"}),t});api.files(r.id,{t})}}catch(e){console.error(e);if(!quiet)alert(f.name+" could not be read.")}}
  if(n)save();return n}
/* ---------- programme ---------- */
const P=()=>DB().program;
const startDate=()=>P()?.start||DB().setup.start||monday(day());
const weekNo=d=>Math.floor((new Date(monday(d)+"T12:00")-new Date(monday(startDate())+"T12:00"))/6048e5)+1;
const DAYS=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const dateOf=(w,dn)=>addDays(monday(startDate()),(w-1)*7+Math.max(0,DAYS.indexOf(dn)));
const mine=()=>Object.entries(DB().mine).filter(([k])=>!DB().removed[k]);
const session=id=>DB().mine[id]&&!DB().removed[id]?{id,kind:"run",...DB().mine[id]}:P()?.runSessions?.[id]?{id,kind:"run",...P().runSessions[id]}:P()?.strengthSessions?.[id]?{id,kind:"strength",...P().strengthSessions[id]}:null;
const planned=()=>(P()?.weeks||[]).flatMap(w=>w.days.map(d=>({week:w.week,date:dateOf(w.week,d.day),...session(d.session)}))).filter(x=>x.id);
const plannedOn=(d,kind)=>planned().find(x=>x.date==d&&x.kind==kind);
const doneOn=x=>x.kind=="strength"?lifts().some(l=>l.date==x.date):runs().some(r=>r.date==x.date);
const stepText=s=>s.kind=="repeat"?`${s.repeat} × ( ${s.steps.map(stepText).join(" + ")} )`:`${{warmup:"Warm-up",run:"Run",recover:"Recover",rest:"Rest",cooldown:"Cool-down"}[s.kind]||s.kind} ${s.min?s.min+"′":s.sec?s.sec+"″":s.km?dist(s.km*1000,2)+" "+U.dist():s.m?s.m+" m":"until lap button"}${s.pace?" @ "+s.pace.split("-").map(x=>{const[m,c]=x.split(":");return clock((+m*60+ +c)*KD()/1000)}).join("–")+"/"+U.dist():""}`;
const describe=x=>x.kind=="run"?`<ol>${(x.steps||[]).map(s=>`<li>${h(stepText(s))}</li>`).join("")}</ol>`:`<table><tr><th>Exercise</th><th>Sets × reps</th><th>Load (${U.w()})</th><th>RPE</th></tr>${(x.exercises||[]).map(e=>`<tr><td>${h(e.name)}${e.note?`<br><small>${h(e.note)}</small>`:""}</td><td>${h(e.sets)} × ${h(e.reps)}</td><td>${e.load==null?"–":e.load===0?"bodyweight":kg(e.load)}</td><td>${h(e.rpe||"–")}</td></tr>`).join("")}</table>`;
function download(name,text,type){const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
const startSession=x=>Recorder.start(x);
const bindStart=()=>qq("[data-ru]").forEach(b=>b.onclick=()=>startSession(session(b.dataset.ru)));
function loadProgram(text){const p=JSON.parse(text);if(p.format!="sport-program"||!Array.isArray(p.weeks)||!p.weeks.every(w=>Array.isArray(w.days)))throw new Error("Not a program file.");
  const bad=p.weeks.flatMap(w=>w.days).filter(d=>!p.runSessions?.[d.session]&&!p.strengthSessions?.[d.session]);if(bad.length)throw new Error("Unknown session: "+bad[0].session);
  const db=DB();db.program={...p,imported:Date.now()};if(p.start)db.setup.start=p.start;if(p.race?.date){db.setup.race=p.race.date;db.setup.raceName=p.race.name||"Race"}db.setMod=Date.now();save()}
function loadHistory(text){const x=JSON.parse(text);if(x.format!="sport-history")throw new Error("Not a training history file.");const db=DB();let n=0;
  for(const k of["runs","lifts"])for(const r of x[k]||[])if(!db[k].some(y=>y.id==r.id)&&!db.removed[r.id]){db[k].push(r);n++}Object.assign(db.setup,x.setup||{});db.setMod=Date.now();save();return n}

/* ---------- calculs ---------- */
const BODY=["Pull-up","Dips"],E1=["Squat","Deadlift","Hip thrust","Bench press","Barbell row","Military press",...BODY];
function e1rm(l){if(!E1.includes(l.ex)||!l.sets.length)return null;const rpe=l.rpe>=6?l.rpe:8,reps=Math.max(...l.sets.map(x=>+x||0)),load=(l.load||0)+(BODY.includes(l.ex)?DB().setup.bodyweight||0:0);return load?load*(1+(reps+10-rpe)/30):null}
const vol=l=>(l.load||0)*l.sets.reduce((a,b)=>a+(+b||0),0);
const weeks=(n=8)=>[...Array(n)].map((_,i)=>addDays(monday(day()),-7*(n-1-i)));
const inWeek=(l,w)=>l.filter(x=>x.date>=w&&x.date<=addDays(w,6));
const sum=(l,f)=>l.reduce((a,x)=>a+(f(x)||0),0);
const verdict=r=>r.painDuring==null&&r.painNext==null?r.verdict||"":r.painDuring>=5||r.painNext>=5?"red":r.painDuring>2||r.painNext>1?"orange":"green";
/* Estimations « au pouce » (Riegel). La borne lente tient compte du faible volume. */
function predict(){const since=addDays(day(),-42),rec=runs().filter(r=>r.type=="Run"&&r.date>=since),src=[];
  for(const r of rec){for(const[d,s]of Object.entries(r.best||{}))if(+d>=1000)src.push([+d,s]);if(r.d>=2000)src.push([r.d,r.s])}
  if(!src.length)return null;const longest=Math.max(...rec.map(r=>r.d)),weekly=sum(rec,r=>r.d)/6;
  return[["5 km",5000],["10 km",10000],["Half marathon",21097],["Marathon",42195]].map(([n,D])=>{const fast=Math.min(...src.map(([d,s])=>s*(D/d)**1.06)),short=Math.max(0,1-longest/D),low=Math.max(0,1-weekly/(D*1.5));
    return{n,lo:fast,hi:fast*(D/5000)**.04*(1.04+.1*short+.08*low),conf:longest>=D*.8&&weekly>=D?"fair":longest>=D*.5?"low":"very low"}})}
function chart(rows,fmt=v=>v){const m=Math.max(1e-9,...rows.map(r=>r[1]||0));return`<div class="chart">${rows.map(([l,v])=>`<div><small>${v?h(fmt(v)):""}</small><i style="height:${v?Math.max(3,100*v/m):0}%"></i><span>${h(l)}</span></div>`).join("")}</div>`}
const wl=w=>w.slice(8)+"/"+w.slice(5,7);

/* ---------- vues ---------- */
const MENU=[["run","Running & cardio"],["go","Start a run"],["runplan","Running program"],["sessions","Run sessions"],["lift","Strength"],["program","Global program"],["stats","Stats"],["log","Add activity"],["settings","Sport settings"],["","Sport overview"]];
function frame(title,body){root.innerHTML=`<div class="sp"><div class="sp-top"><button id="sm" aria-label="Menu">☰</button><h1>${h(title)}</h1></div><nav id="sd" hidden>${MENU.map(([p,t])=>`<a href="#sport${p?"/"+p:""}">${t}</a>`).join("")}</nav><p id="sn" aria-live="polite" hidden></p>${body}</div>`;
  q("#sm").onclick=()=>q("#sd").hidden=!q("#sd").hidden;qq("#sd a").forEach(a=>a.onclick=()=>q("#sd").hidden=true)}
const note=html=>{const n=q("#sn");if(n){n.innerHTML=html;n.hidden=false;n.scrollIntoView({block:"nearest"})}};
const planWeek=()=>{const w=weekNo(day()),last=Math.max(0,...(P()?.weeks||[]).map(x=>x.week));return w<1?"Not started":last&&w>last?"Plan finished":"Week "+w+(last?" of "+last:"")};
const toRace=()=>{const r=DB().setup.race;if(!r)return"";const n=Math.round((new Date(r)-new Date(day()))/864e5);return n>=0?`${n} days to ${h(DB().setup.raceName)}`:""};
const stat=(v,l)=>`<div><b>${v}</b><span>${l}</span></div>`;
const activity=r=>`<a class="act" href="#sport/activity/${h(r.id)}"><span class="v ${verdict(r)}"></span><div><b>${nice(r.date)} · ${h(r.type)}</b><small>${dist(r.d,2)} ${U.dist()} · ${clock(r.s)} · ${pace(r.s,r.d)}/${U.dist()}${r.dplus?" · D+ "+elev(r.dplus)+" "+U.e():""}</small></div></a>`;
function painPrompts(){const today=day(),need=runs().filter(r=>(r.source=="runnerup"||r.source=="app")&&((r.painDuring==null&&r.date>=addDays(today,-7))||(r.painNext==null&&r.date<today&&r.date>=addDays(today,-7))));
  const morning=DB().pain[today]==null;
  return(morning?`<div class="pain"><b>Knee this morning?</b>${scale("m:"+today)}</div>`:"")+need.slice(0,3).map(r=>`<div class="pain">${r.painDuring==null?`<b>Knee during the ${nice(r.date)} session?</b>${scale("d:"+r.id)}`:`<b>Knee the morning after ${nice(r.date)}?</b>${scale("n:"+r.id)}`}</div>`).join("")}
const scale=k=>`<div class="scale">${[...Array(11)].map((_,i)=>`<button data-pain="${h(k)}" data-v="${i}">${i}</button>`).join("")}</div>`;
function bindPain(redraw){qq("[data-pain]").forEach(b=>b.onclick=()=>{const[k,...rest]=b.dataset.pain.split(":"),id=rest.join(":"),v=+b.dataset.v,db=DB();
  if(k=="m"){db.pain[id]={v,mod:Date.now()};const prev=runs().filter(r=>r.date==addDays(id,-1)&&r.painNext==null);prev.forEach(r=>{r.painNext=v;r.mod=Date.now()})}
  else{const r=db.runs.find(x=>x.id==id);r[k=="d"?"painDuring":"painNext"]=v;r.mod=Date.now();if(k=="n")db.pain[addDays(r.date,1)]={v,mod:Date.now()}}save();redraw()})}
function overview(){const w=monday(day()),r=inWeek(runs(),w),l=inWeek(lifts(),w),last=Object.entries(DB().pain).sort().pop();
  frame("Sport",`<p class="sub">${planWeek()}${toRace()?" · "+toRace():""}</p><div class="nums">${stat(dist(sum(r.filter(x=>x.type=="Run"),x=>x.d)),U.dist()+" run this week")}${stat(Math.round(sum(r,x=>x.s)/60),"cardio min")}${stat(sum(l,x=>x.sets.length),"lifting sets")}${stat(last?last[1].v+"/10":"–","knee, last morning")}</div>
  ${painPrompts()}<div class="home"><a class="tile big" href="#sport/run"><span>Running & cardio</span><small>${runs().length} activities</small></a><a class="tile" href="#sport/lift"><span>Weight lifting</span><small>${new Set(lifts().map(x=>x.date)).size} sessions</small></a><a class="tile" href="#sport/program"><span>Program</span><small>${planWeek()}</small></a><a class="tile" href="#sport/stats"><span>Stats</span><small>Trends and estimates</small></a><a class="tile" href="#sport/settings"><span>Settings</span><small>Units, RunnerUp, files</small></a></div>
  ${P()?"":'<p class="none">To begin, open Sport settings and import your training history and program files.</p>'}`);bindPain(overview)}
function runHome(){const w=monday(day()),r=inWeek(runs(),w),rr=r.filter(x=>x.type=="Run"),month=runs().filter(x=>x.type=="Run"&&x.date>=addDays(day(),-27));
  const next=planned().filter(x=>x.kind=="run"&&x.date>=day()&&!(x.date==day()&&doneOn(x))).sort((a,b)=>a.date.localeCompare(b.date))[0];
  frame("Run",`<div class="nrc"><span class="km">${dist(sum(rr,x=>x.d))}</span><span>${U.dist()} run this week · ${planWeek()}</span></div>
  ${next&&next.date==day()?`<button class="start" data-ru="${h(next.id)}">Start today’s run<small>${h(next.name)}</small></button>`:'<a class="start" href="#sport/go">Start a run</a>'}
  <div class="row"><a class="btn pri" href="#sport/go">Quick run or session</a><a class="btn" href="#sport/log/cardio">+ Manual</a></div>${next&&next.date!=day()?`<p class="sub">Next in the plan: ${nice(next.date)} · <a href="#sport/session/${h(next.id)}">${h(next.name)}</a></p>`:""}
  <div class="nums">${stat(Math.round(sum(r,x=>x.s)/60),"cardio min")}${stat(pace(sum(month,x=>x.s),sum(month,x=>x.d)),"avg pace /"+U.dist()+", 4 wk")}${stat(rr.length,"runs this week")}</div>
  ${painPrompts()}<h2>Recent</h2>${runs().slice(0,8).map(activity).join("")||'<p class="none">No activity yet.</p>'}`);
  bindPain(runHome);bindStart()}
function programView(kind,title){const p=P();if(!p)return frame(title,'<p>No program yet. Import one in <a href="#sport/settings">Sport settings</a>.</p>');const now=weekNo(day());
  frame(title,`<p class="sub">${h(p.name)}${toRace()?" · "+toRace():""}</p>${p.notes?`<details><summary>Rules and notes</summary><p style="white-space:pre-line">${h(p.notes)}</p></details>`:""}${p.weeks.map(w=>{const items=w.days.map(d=>({date:dateOf(w.week,d.day),...session(d.session)})).filter(x=>!kind||x.kind==kind);
    return`<details class="wk" ${w.week==now?"open":""}><summary>Week ${w.week} · ${nice(dateOf(w.week,"Mon"))}<small>${h(w.focus||"")}</small></summary>${items.map(x=>`<details class="ses"><summary>${nice(x.date)} · ${x.kind=="run"?"🏃":"🏋️"} ${h(x.name)}${doneOn(x)?" ✓":""}</summary>${describe(x)}${x.note?`<p><small>${h(x.note)}</small></p>`:""}<div class="row">${x.kind=="run"?`<button class="pri" data-ru="${h(x.id)}">Start</button><a class="btn" href="#sport/session/${h(x.id)}">Details</a>`:`<a class="btn pri" href="#sport/log/strength/${h(x.id)}">Start and log</a>`}</div></details>`).join("")}</details>`}).join("")}`);
  bindStart()}
function sessions(){const l=[...mine().map(([k])=>session(k)),...Object.keys(P()?.runSessions||{}).map(session)];
  frame("Run sessions",'<div class="row"><a class="btn pri" href="#sport/build">+ Build a session</a></div>'+(l.map(x=>`<details class="ses"><summary>${h(x.name)}<small>${h(x.type||"")}</small></summary>${describe(x)}<div class="row"><button class="pri" data-ru="${h(x.id)}">Start</button><a class="btn" href="#sport/session/${h(x.id)}">Details</a></div></details>`).join("")||'<p class="none">No session yet.</p>'));bindStart()}
function sessionView(id){const x=session(id);if(!x||x.kind!="run")return sessions();const past=runs().filter(r=>r.plan==id),own=!!DB().mine[id];
  frame(x.name,`<p class="sub">${h(x.type||"")}</p>${describe(x)}${x.note?`<p>${h(x.note)}</p>`:""}<button class="start" id="go">Start</button><div class="row"><a class="btn" href="#sport/build/${h(id)}">${own?"Edit":"Copy and edit"}</a>${own?'<button id="rm">Delete session</button>':""}</div>${past.length?"<h2>Done before</h2>"+past.map(activity).join(""):""}`);
  q("#go").onclick=()=>startSession(x);if(own)q("#rm").onclick=()=>{if(confirm("Delete this session?")){DB().removed[id]=Date.now();delete DB().mine[id];save();location.hash="sport/sessions"}}}
function goView(){const today=planned().filter(x=>x.kind=="run"&&x.date==day()),last=DB().setup.quick||{};
  frame("Start a run",`${today.map(x=>`<button class="start" data-ru="${h(x.id)}">Today’s session<small>${h(x.name)}</small></button>`).join("")}
  <h2>Quick run</h2><form id="f" class="row"><input name="min" inputmode="numeric" placeholder="Time (min)" value="${h(last.min||"")}"><input name="km" inputmode="decimal" placeholder="Distance (km)" value="${h(last.km||"")}"><input name="pace" placeholder="Pace /km, e.g. 5:40-6:00" value="${h(last.pace||"")}"><button class="start">Start quick run<small>all fields are optional</small></button></form>
  <div class="row"><a class="btn" href="#sport/sessions">Choose a session</a><a class="btn" href="#sport/build">Build a session</a></div>`);bindStart();
  q("#f").onsubmit=e=>{e.preventDefault();const f=new FormData(e.target),t={min:num(f.get("min")),km:num(f.get("km")),pace:f.get("pace").trim()};DB().setup.quick=t;DB().setMod=Date.now();save();
    Recorder.start(t.pace?{name:"Quick run",steps:[{kind:"run",pace:t.pace}]}:null,t)}}
/* Constructeur de séance : des blocs répétables, chacun avec ses étapes. */
let draft;
function buildView(id){if(!draft||draft.from!==(id||"")){const x=id&&session(id);draft={from:id||"",id:x&&DB().mine[id]?id:null,name:x?x.name:"",type:x?.type||"Custom",blocks:(x?.steps||[{kind:"warmup",min:10},{kind:"repeat",repeat:4,steps:[{kind:"run",min:4},{kind:"recover",min:2}]},{kind:"cooldown",min:5}]).map(s=>s.kind=="repeat"?{repeat:s.repeat,steps:s.steps.map(c=>({...c}))}:{repeat:1,steps:[{...s}]})}}
  const amount=s=>s.min?[s.min,"min"]:s.sec?[s.sec,"sec"]:s.km?[s.km,"km"]:s.m?[s.m,"m"]:["","lap"];
  const row=(s,i,j)=>{const[v,u]=amount(s);return`<div class="row step" data-b="${i}" data-s="${j}"><select data-f="kind">${["warmup","run","recover","rest","cooldown"].map(k=>`<option ${k==s.kind?"selected":""}>${k}</option>`).join("")}</select><input data-f="v" inputmode="decimal" value="${h(v)}" aria-label="Amount"><select data-f="u">${["min","sec","km","m","lap"].map(k=>`<option ${k==u?"selected":""}>${k}</option>`).join("")}</select><input data-f="pace" placeholder="pace (optional)" value="${h(s.pace||"")}"><button data-x aria-label="Remove step">✕</button></div>`};
  frame("Build a session",`<label>Name<input id="nm" value="${h(draft.name)}" placeholder="e.g. 5 × 1 km"></label>${draft.blocks.map((b,i)=>`<fieldset class="ex"><label>Repeat <input class="rp" data-r="${i}" type="number" min="1" value="${b.repeat}"> ×</label>${b.steps.map((s,j)=>row(s,i,j)).join("")}<button data-add="${i}">+ step in this block</button></fieldset>`).join("")}<div class="row"><button id="nb">+ Block</button><button id="sv" class="pri">Save</button><button id="run">Save and start</button></div><p><small>Pace is min:sec per km, single (5:30) or a range (5:20-5:40). “lap” lasts until you press Next.</small></p>`);
  const read=()=>{draft.name=q("#nm").value;qq(".rp").forEach(x=>draft.blocks[x.dataset.r].repeat=Math.max(1,parseInt(x.value)||1));qq(".step").forEach(r=>{const g=k=>r.querySelector(`[data-f=${k}]`).value.trim(),s={kind:g("kind")},v=num(g("v")),u=g("u");if(u!="lap"&&v)s[u]=v;if(g("pace"))s.pace=g("pace");draft.blocks[r.dataset.b].steps[r.dataset.s]=s})};
  const again=f=>{read();f();buildView(id)};
  qq("[data-add]").forEach(b=>b.onclick=()=>again(()=>draft.blocks[b.dataset.add].steps.push({kind:"run",min:1})));
  qq("[data-x]").forEach(b=>b.onclick=()=>again(()=>{const r=b.closest(".step");draft.blocks[r.dataset.b].steps.splice(r.dataset.s,1);draft.blocks=draft.blocks.filter(x=>x.steps.length)}));
  q("#nb").onclick=()=>again(()=>draft.blocks.push({repeat:1,steps:[{kind:"run",min:5}]}));
  const store=()=>{read();if(!draft.name.trim()){note("Give the session a name.");return null}const key=draft.id||uid("my");DB().mine[key]={name:draft.name.trim(),type:draft.type,steps:draft.blocks.flatMap(b=>b.repeat>1?[{kind:"repeat",repeat:b.repeat,steps:b.steps}]:b.steps),mod:Date.now()};save();draft=null;return key};
  q("#sv").onclick=()=>{const k=store();if(k)location.hash="sport/session/"+k};q("#run").onclick=()=>{const k=store();if(k){location.hash="sport/session/"+k;startSession(session(k))}}}
function activityView(id){const r=runs().find(x=>x.id==id);if(!r)return runHome();const field=(k,l)=>`<label>${l}<input data-k="${k}" type="number" min="0" max="10" step="0.5" value="${r[k]??""}"></label>`;
  frame(nice(r.date)+" · "+r.type,`<div class="nrc"><span class="km">${dist(r.d,2)}</span><span>${U.dist()}</span></div><div class="nums">${stat(clock(r.s),"time")}${stat(pace(r.s,r.d),"/"+U.dist())}${stat(elev(r.dplus),"D+ "+U.e())}${r.hr?stat(r.hr,"avg HR"):""}${r.cad?stat(r.cad,"cadence"):""}</div>
  <h2>Knee</h2><div class="row">${field("painDuring","During (0–10)")}${field("painNext","Next morning")}${field("firstSymptom","First symptom (min)")}</div><p>Verdict: <b class="${verdict(r)}">${h(verdict(r)||"not rated")}</b></p><label>Note<textarea id="nt" style="min-height:5rem">${h(r.note||"")}</textarea></label>
  ${r.laps?.length?`<h2>Laps</h2><table><tr><th>#</th><th>${U.dist()}</th><th>Time</th><th>Pace</th><th></th></tr>${r.laps.map((l,i)=>`<tr><td>${i+1}</td><td>${dist(l.d,2)}</td><td>${clock(l.s)}</td><td>${pace(l.s,l.d)}</td><td>${l.i=="Resting"?"rest":""}</td></tr>`).join("")}</table>`:""}
  ${Object.keys(r.best||{}).length?`<h2>Best efforts</h2><div class="nums">${Object.entries(r.best).map(([d,s])=>stat(clock(s),d<1000?d+" m":d==1609?"1 mile":(d/1000).toFixed(0)+" km")).join("")}</div>`:""}<div class="row"><button id="del">Delete activity</button></div>`);
  qq("[data-k]").forEach(i=>i.onchange=()=>{r[i.dataset.k]=num(i.value);r.mod=Date.now();save();activityView(id)});q("#nt").onchange=e=>{r.note=e.target.value;r.mod=Date.now();save()};
  q("#del").onclick=async()=>{if(!confirm("Delete this activity on all devices?"))return;DB().removed[id]=Date.now();DB().runs=DB().runs.filter(x=>x.id!=id);await Files.del(id);api.files(id,{t:Date.now(),del:true});save();location.hash="sport/run"}}
function liftView(){const l=lifts(),best={};for(const x of l){const e=e1rm(x);if(e&&(!best[x.ex]||e>best[x.ex]))best[x.ex]=e}
  const sp=planned().filter(x=>x.kind=="strength"&&x.date>=day()&&!doneOn(x)).sort((a,b)=>a.date.localeCompare(b.date))[0],byDay={};for(const x of l)(byDay[x.date]||=[]).push(x);
  const big=["Squat","Deadlift","Bench press"].reduce((a,k)=>a+(best[k]||0),0);
  frame("Strength",`${sp?`<a class="start" href="#sport/log/strength/${h(sp.id)}">${sp.date==day()?"Start today’s session":"Next · "+nice(sp.date)}<small>${h(sp.name)}</small></a>`:""}<div class="row"><a class="btn pri" href="#sport/log/strength">+ Log a workout</a><a class="btn" href="#sport/strengthplan">Strength program</a></div>
  <div class="nums">${stat(kg(big||null),"big 3 est. 1RM, "+U.w())}</div><h2>Estimated 1RM, best so far</h2><table><tr><th>Lift</th><th>Best (${U.w()})</th><th>Since first</th></tr>${E1.filter(k=>best[k]).map(k=>{const first=e1rm([...l].reverse().find(x=>x.ex==k&&e1rm(x)));return`<tr><td>${k}</td><td>${kg(best[k])}</td><td>+${kg(best[k]-first)}</td></tr>`}).join("")}</table>
  <h2>History</h2>${Object.entries(byDay).map(([d,list],i)=>`<details ${i?"":"open"}><summary>${nice(d)}<small>${list.length} lines · ${kg(sum(list,vol))} ${U.w()}</small></summary>${list.map(x=>`<div class="set"><span><b>${h(x.ex)}</b> ${x.load?kg(x.load)+" "+U.w():"BW"} × ${h(x.sets.join(", "))}${x.rpe?" · RPE "+x.rpe:""}${x.note?`<br><small>${h(x.note)}</small>`:""}</span><button data-del="${h(x.id)}" aria-label="Delete">✕</button></div>`).join("")}</details>`).join("")}`);
  qq("[data-del]").forEach(b=>b.onclick=()=>{if(confirm("Delete this line?")){DB().removed[b.dataset.del]=Date.now();DB().lifts=DB().lifts.filter(x=>x.id!=b.dataset.del);save();liftView()}})}
function logView(kind,sid){if(!kind)return frame("Add activity",'<div class="home"><a class="tile" href="#sport/log/cardio"><span>Run / cardio</span></a><a class="tile" href="#sport/log/strength"><span>Weight lifting</span></a></div>');
  if(kind=="cardio"){frame("Run / cardio",`<form id="f"><label>Date<input type="date" name="date" value="${day()}" required></label><label>Type<select name="type">${["Run","Bike","Incline walk","Walk","Hike","Pool","Other"].map(t=>`<option>${t}</option>`).join("")}</select></label><label>Duration (min)<input name="min" inputmode="decimal" required></label><label>Distance (${U.dist()})<input name="d" inputmode="decimal"></label><label>D+ (${U.e()})<input name="up" inputmode="decimal"></label><label>Knee during (0–10)<input name="pain" inputmode="decimal"></label><label>Note<input name="note"></label><button class="pri">Save</button></form>`);
    q("#f").onsubmit=e=>{e.preventDefault();const f=new FormData(e.target),date=f.get("date"),type=f.get("type");DB().runs.push({id:uid("c"),date,type,s:(num(f.get("min"))||0)*60,d:(num(f.get("d"))||0)*KD(),dplus:num(f.get("up"))==null?0:num(f.get("up"))*KE(),painDuring:num(f.get("pain")),note:f.get("note"),source:"manual",plan:type=="Run"?plannedOn(date,"run")?.id:undefined,mod:Date.now()});save();location.hash="sport/run"};return}
  const s=sid&&session(sid),names=[...new Set([...E1,...lifts().map(x=>x.ex),...(s?.exercises||[]).map(e=>e.name)])];
  const row=(e={})=>{const last=lifts().find(x=>x.ex==e.name);return`<fieldset class="ex"><div class="row"><input list="exl" data-f="ex" placeholder="Exercise" value="${h(e.name||"")}"><input data-f="load" inputmode="decimal" placeholder="Load ${U.w()}" value="${e.load==null?"":kg(e.load)}"><input data-f="rpe" inputmode="decimal" placeholder="RPE${e.rpe?" (target "+h(e.rpe)+")":""}"></div><div class="row sets">${[...Array(Math.max(+e.sets||3,1))].map(()=>`<input data-f="set" inputmode="numeric" placeholder="${h(e.reps||"reps")}">`).join("")}<button type="button" data-more>+ set</button></div>${e.name&&last?`<small>Last time: ${last.load?kg(last.load)+" "+U.w():"BW"} × ${h(last.sets.join(", "))}</small>`:""}<input data-f="note" placeholder="Note"></fieldset>`};
  frame(s?s.name:"Log a workout",`<datalist id="exl">${names.map(n=>`<option value="${h(n)}">`).join("")}</datalist><form id="f"><label>Date<input type="date" name="date" value="${day()}" required></label><div id="rows">${(s?.exercises||[{}]).map(row).join("")}</div><div class="row"><button type="button" id="add">+ Exercise</button><button class="pri">Save workout</button></div><p><small>Load = added weight only for pull-ups and dips (0 = bodyweight). Empty sets are not saved.</small></p></form>`);
  const bind=()=>qq("[data-more]").forEach(b=>b.onclick=()=>b.insertAdjacentHTML("beforebegin",'<input data-f="set" inputmode="numeric" placeholder="reps">'));bind();
  q("#add").onclick=()=>{q("#rows").insertAdjacentHTML("beforeend",row());bind()};
  q("#f").onsubmit=e=>{e.preventDefault();const date=e.target.date.value;let n=0;for(const f of qq(".ex")){const g=k=>f.querySelector(`[data-f=${k}]`).value.trim(),sets=[...f.querySelectorAll("[data-f=set]")].map(i=>parseInt(i.value)).filter(x=>x>0);if(!g("ex")||!sets.length)continue;
      DB().lifts.push({id:uid("l"),date,ex:g("ex"),load:num(g("load"))==null?0:num(g("load"))*KW(),sets,rpe:num(g("rpe")),note:g("note"),mod:Date.now()});n++}
    if(!n)return note("Fill at least one exercise with its reps.");save();location.hash="sport/lift"}}
function stats(){const W=weeks(8),r=runs(),since=addDays(day(),-13),recent=r.filter(x=>x.date>=since&&x.type=="Run"),est=predict(),pain=[...Array(28)].map((_,i)=>{const d=addDays(day(),i-27),during=r.filter(x=>x.date==d&&x.painDuring!=null).map(x=>x.painDuring),m=DB().pain[d]?.v;const v=Math.max(m??-1,...during);return[d.slice(8),v<0?null:v+.001]});
  const hr=W.map(w=>{const x=inWeek(r,w).filter(a=>a.hr);return[wl(w),x.length?Math.round(sum(x,a=>a.hr*a.s)/sum(x,a=>a.s)):0]});
  frame("Stats",`<h2>Run ${U.dist()} per week</h2>${chart(W.map(w=>[wl(w),sum(inWeek(r,w).filter(x=>x.type=="Run"),x=>x.d)/KD()]),v=>v.toFixed(1))}<h2>D+ per week (${U.e()})</h2>${chart(W.map(w=>[wl(w),sum(inWeek(r,w),x=>x.dplus)/KE()]),Math.round)}<h2>Cardio minutes per week</h2>${chart(W.map(w=>[wl(w),sum(inWeek(r,w),x=>x.s)/60]),Math.round)}
  <h2>Heart rate</h2>${hr.some(x=>x[1])?chart(hr):'<p class="none">No heart-rate data yet.</p>'}
  <h2>Last two weeks</h2><div class="nums">${stat(dist(Math.max(0,...recent.map(x=>x.d)),2),"longest run, "+U.dist())}${stat(elev(Math.max(0,...r.filter(x=>x.date>=since).map(x=>x.dplus||0))),"most D+ in one session, "+U.e())}</div>
  <h2>Estimated race times (flat road)</h2>${est?`<table>${est.map(e=>`<tr><td>${e.n}</td><td><b>${clock(e.lo)} – ${clock(e.hi)}</b></td><td><small>confidence: ${e.conf}</small></td></tr>`).join("")}</table><p><small>Rules of thumb (Riegel) from your runs of the last 6 weeks, slowed for short long runs and low volume. Not a trail estimate.</small></p>`:'<p class="none">Import a recent run of at least 2 km.</p>'}
  <h2>Knee, last 28 days</h2>${chart(pain,v=>String(Math.round(v*10)/10))}
  <h2>Lifting volume per week (${U.w()})</h2>${chart(W.map(w=>[wl(w),sum(inWeek(lifts(),w),vol)/KW()]),Math.round)}<h2>Lifting sets per week</h2>${chart(W.map(w=>[wl(w),sum(inWeek(lifts(),w),x=>x.sets.length)]))}`)}
function settings(){const db=DB(),u=db.units,v=Recorder.voiceCfg(),sel=(k,o)=>`<select data-u="${k}">${o.map(x=>`<option ${u[k]==x?"selected":""}>${x}</option>`).join("")}</select>`,chk=(k,l)=>`<label class="ck"><input type="checkbox" data-v="${k}" ${v[k]?"checked":""}> ${l}</label>`;
  const voices=window.speechSynthesis?speechSynthesis.getVoices():[];
  frame("Sport settings",`<h2>Units</h2><div class="row"><label>Distance ${sel("dist",["km","mi"])}</label><label>Weight ${sel("weight",["kg","lb"])}</label><label>Elevation ${sel("elev",["m","ft"])}</label></div>
  <h2>Voice guidance</h2>${window.speechSynthesis?"":'<p>This browser has no speech engine. Beeps still work.</p>'}${chk("on","Speak during runs")}${chk("steps","Announce each step")}${chk("paceAlert","Warn when off the target pace")}${chk("beeps","Beeps at step changes")}
  <div class="row"><label>Every <input data-v="everyDist" inputmode="decimal" value="${v.everyDist}" style="width:4rem"> ${u.dist}</label><label>Every <input data-v="everyMin" inputmode="decimal" value="${v.everyMin}" style="width:4rem"> min</label></div><p><small>0 turns a reminder off.</small></p>
  <label>Message<textarea data-v="message" style="min-height:5rem">${h(v.message)}</textarea></label><p><small>Available: {distance} {unit} {time} {avg} (average pace) {pace} (current pace). Step phrases are in English.</small></p>
  <label>Voice<select data-v="voice"><option value="">System default</option>${voices.map(x=>`<option value="${h(x.name)}" ${v.voice==x.name?"selected":""}>${h(x.name)} (${h(x.lang)})</option>`).join("")}</select></label><label>Speed<input type="range" min="0.7" max="1.4" step="0.1" data-v="rate" value="${v.rate}"></label><button id="test">Test voice</button>
  <h2>Training files</h2><div class="row"><label class="btn">Import program<input type="file" id="ip" accept=".json" hidden></label>${db.program?'<button id="ep">Export program</button>':""}<label class="btn">Import history<input type="file" id="ih" accept=".json" hidden></label><label class="btn">Import .tcx runs<input type="file" id="tcx" accept=".tcx" multiple hidden></label></div><p><small>To change the program: export it, ask Claude to edit the file, and import the result.</small></p>
  <h2>About you</h2><div class="row"><label>Bodyweight (${U.w()})<input id="bw" inputmode="decimal" value="${kg(db.setup.bodyweight)}"></label><label>Race date<input type="date" id="race" value="${h(db.setup.race)}"></label></div>`);
  qq("[data-u]").forEach(x=>x.onchange=()=>{u[x.dataset.u]=x.value;db.setMod=Date.now();save();settings()});
  qq("[data-v]").forEach(x=>x.onchange=()=>{const k=x.dataset.v;db.setup.voice={...v,[k]:x.type=="checkbox"?x.checked:["message","voice"].includes(k)?x.value:num(x.value)||0};Object.assign(v,db.setup.voice);db.setMod=Date.now();save()});
  q("#test").onclick=()=>Recorder.say(v.message.replace(/\{distance\}/,"2.50").replace(/\{unit\}/,"kilometres").replace(/\{time\}/,"14 minutes").replace(/\{(avg|pace)\}/g,"5 minutes 36 seconds"));
  q("#bw").onchange=e=>{db.setup.bodyweight=(num(e.target.value)||0)*KW();db.setMod=Date.now();save()};q("#race").onchange=e=>{db.setup.race=e.target.value;db.setMod=Date.now();save()};
  q("#tcx").onchange=async e=>{const n=await importFiles([...e.target.files]);note(n+" new activity imported.")};
  if(q("#ep"))q("#ep").onclick=()=>{const{imported,...p}=db.program;download("sport-program.json",JSON.stringify(p,null,1),"application/json")};
  q("#ip").onchange=async e=>{try{loadProgram(await e.target.files[0].text());settings();note("Program imported.")}catch(x){note(h(x.message))}};
  q("#ih").onchange=async e=>{try{const n=loadHistory(await e.target.files[0].text());settings();note(n+" entries imported.")}catch(x){note(h(x.message))}}}
async function show([page,a,b]){window.scrollTo(0,0);a=a&&decodeURIComponent(a);b=b&&decodeURIComponent(b);
  await({run:runHome,runplan:()=>programView("run","Running program"),strengthplan:()=>programView("strength","Strength program"),program:()=>programView("","Global program"),sessions,session:()=>sessionView(a),go:goView,build:()=>buildView(a),activity:()=>activityView(a),lift:liftView,log:()=>logView(a,b),stats,settings}[page]||overview)()}
const lib={DB,save,gain,efforts,clock,dist,pace,elev,U,KD,uid,day,api:()=>api};
window.Sport={lib,init:a=>{api=a;setTimeout(()=>Recorder.recover(),300)},show:async(el,parts,a)=>{root=el;api=a;await show(parts)}};
})();
