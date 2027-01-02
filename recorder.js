"use strict";
/* Enregistreur de course : GPS, séances guidées, annonces vocales, écran verrouillé. */
(()=>{
const{KV,Files}=Store,L=()=>Sport.lib,q=(s,e=document)=>e.querySelector(s);
const h=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const DEF={on:true,voice:"",rate:1,everyDist:1,everyMin:0,steps:true,paceAlert:true,beeps:true,message:"{distance} {unit}. Time {time}. Average pace {avg}."};
const voiceCfg=()=>({...DEF,...L().DB().setup.voice});
const parsePace=p=>p?p.split("-").map(x=>{const[m,s]=x.trim().split(":");return +m*60+ +(s||0)}).filter(x=>x>0).sort((a,b)=>a-b):null;
const spoken=s=>{if(!isFinite(s)||!s)return"unknown";s=Math.round(s);const H=s/3600|0,M=s%3600/60|0,S=s%60;return[H&&H+" hour"+(H>1?"s":""),M&&M+" minute"+(M>1?"s":""),(S||!M&&!H)&&S+" seconds"].filter(Boolean).join(" ")};
const NAMES={warmup:"Warm up",run:"Run",recover:"Recover",rest:"Rest",cooldown:"Cool down"};

/* ---------- voix et bips ---------- */
let audio;
function say(text){const c=voiceCfg();if(!c.on||!window.speechSynthesis||!text)return;const u=new SpeechSynthesisUtterance(text),v=speechSynthesis.getVoices().find(v=>v.name==c.voice);if(v){u.voice=v;u.lang=v.lang}else u.lang="en-GB";u.rate=c.rate;speechSynthesis.speak(u)}
function beep(f=880,d=.15){if(!voiceCfg().beeps)return;try{audio||=new AudioContext();audio.resume();const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=f;g.gain.value=.25;o.connect(g).connect(audio.destination);o.start();o.stop(audio.currentTime+d)}catch(e){}}

/* ---------- moteur ---------- */
const flat=session=>{const out=[];for(const s of session?.steps||[]){if(s.kind=="repeat")for(let i=1;i<=s.repeat;i++)s.steps.forEach(c=>out.push({...c,rep:`${i}/${s.repeat}`}));else out.push(s)}
  return out.map(s=>({kind:s.kind,time:(s.min||0)*60+(s.sec||0),dist:s.m||(s.km||0)*1000,pace:parsePace(s.pace),rep:s.rep}))};
const meters=(a,b)=>{const R=6371000,t=Math.PI/180,x=(b[2]-a[2])*t*Math.cos((a[1]+b[1])*t/2),y=(b[1]-a[1])*t;return Math.hypot(x,y)*R};
let run=null,watch=null,ticker=null,wake=null,lastSave=0;
const now=()=>Date.now();
const elapsed=()=>run?((run.pausedAt||now())-run.start-run.pausedTotal)/1000:0;
const stepLabel=s=>s?`${NAMES[s.kind]||s.kind}${s.rep?" "+s.rep:""}`:"";
const stepGoal=s=>s.time?spoken(s.time):s.dist?(s.dist>=1000?s.dist/1000+" kilometres":s.dist+" metres"):"until you press next";
function announceStep(){const s=run.steps[run.i];if(!s||!voiceCfg().steps)return;const p=s.pace?`, at ${spoken(s.pace[0]*L().KD()/1000)} to ${spoken(s.pace[s.pace.length-1]*L().KD()/1000)} per ${L().U.dist()=="mi"?"mile":"kilometre"}`:"";say(`${stepLabel(s).replace("/"," of ")}. ${stepGoal(s)}${p}.`)}
function closeLap(){const t=elapsed(),s=run.steps[run.i],d=run.dist-run.lapDist,dur=t-run.lapTime;if(dur>=1)run.laps.push({s:Math.round(dur),d:Math.round(d),i:s&&(s.kind=="rest"||s.kind=="recover")?"Resting":"Active"});run.lapDist=run.dist;run.lapTime=t;run.cue={}}
function next(){if(!run.steps.length){closeLap();say("Lap.");return}if(run.i>=run.steps.length)return;closeLap();run.i++;beep(1200,.4);if(run.i<run.steps.length)announceStep();else say("Session complete. You can keep running or stop.")}
function currentPace(){const p=run.pts,t=now();if(p.length<2||t-p[p.length-1][0]>8000)return null;let j=p.length-1,d=0;while(j>0&&t-p[j][0]<20000){d+=meters(p[j-1],p[j]);j--}const s=(p[p.length-1][0]-p[j][0])/1000;return d>8&&s>4?s/(d/1000):null}
const avgPace=()=>run.dist>30?elapsed()/(run.dist/1000):null;
function onPos(pos){if(!run||run.pausedAt)return;const c=pos.coords;run.acc=c.accuracy;if(c.accuracy>35)return;
  const p=[now(),c.latitude,c.longitude,c.altitude],last=run.pts[run.pts.length-1];
  if(last&&!run.resumed){const d=meters(last,p),dt=(p[0]-last[0])/1000;if(d<Math.max(2,c.accuracy*.15))return;if(dt<10&&d/Math.max(dt,1)>9)return; /* saut GPS */
    if(dt>=10)run.gaps++;run.dist+=d}
  run.resumed=false;run.pts.push(p)}
function tick(){if(!run)return;if(!run.pausedAt){const t=elapsed(),s=run.steps[run.i],c=voiceCfg(),U=L();
    if(s){const left=s.time?s.time-(t-run.lapTime):s.dist?s.dist-(run.dist-run.lapDist):null;
      if(s.time&&left>0&&left<=3.2&&run.cue.b!=Math.ceil(left)){run.cue.b=Math.ceil(left);beep()}
      if(s.time>=60&&left<=10&&left>4&&!run.cue.ten){run.cue.ten=1;say("Ten seconds.")}
      if((s.time||s.dist)&&left<=0)next()}
    const cur=run.steps[run.i],p=currentPace();
    if(c.paceAlert&&cur?.pace&&p&&t-run.lapTime>30&&t-(run.lastAlert||0)>30){const lo=cur.pace[0],hi=cur.pace[cur.pace.length-1];if(p<lo-8){say("Slow down.");run.lastAlert=t}else if(p>hi+8){say("Speed up.");run.lastAlert=t}}
    const kd=U.KD(),nd=c.everyDist>0?Math.floor(run.dist/(c.everyDist*kd)):0,nm=c.everyMin>0?Math.floor(t/(c.everyMin*60)):0;
    if(nd>run.saidD||nm>run.saidM){run.saidD=nd;run.saidM=nm;say(c.message.replace(/\{distance\}/g,(run.dist/kd).toFixed(2)).replace(/\{unit\}/g,U.U.dist()=="mi"?"miles":"kilometres").replace(/\{time\}/g,spoken(t)).replace(/\{avg\}/g,spoken(avgPace()*kd/1000)).replace(/\{pace\}/g,spoken(currentPace()*kd/1000)))}
    if(run.target?.min&&t>=run.target.min*60&&!run.hitT){run.hitT=1;say("Time goal reached.")}
    if(run.target?.km&&run.dist>=run.target.km*1000&&!run.hitD){run.hitD=1;say("Distance goal reached.")}
    if(now()-lastSave>5000){lastSave=now();KV.set("live-run",run)}}
  draw()}

/* ---------- écran ---------- */
let el,mode="run";
const gps=()=>run.acc==null?"Searching for GPS…":run.acc>35?`Weak GPS (±${Math.round(run.acc)} m)`:`GPS ±${Math.round(run.acc)} m`;
const altGain=()=>L().gain(run.pts.map(p=>p[3]).filter(a=>a!=null))[0];
function values(){const U=L(),kd=U.KD(),s=run.steps[run.i],t=elapsed();let step=run.target?[run.target.min&&run.target.min+"′",run.target.km&&run.target.km+" km",run.target.pace&&"@ "+run.target.pace].filter(Boolean).join(" · "):"",left="";
  if(s){step=stepLabel(s)+(s.pace?" · "+s.pace.map(x=>U.clock(x*kd/1000)).join("–")+"/"+U.U.dist():"");left=s.time?U.clock(Math.max(0,s.time-(t-run.lapTime))):s.dist?Math.max(0,Math.round(s.dist-(run.dist-run.lapDist)))+" m":U.clock(t-run.lapTime)}
  else if(run.steps.length)step="Session complete";
  const n=run.steps[run.i+1];
  return{dist:U.dist(run.dist,2),unit:U.U.dist(),time:U.clock(t),avg:U.pace(t,run.dist),cur:currentPace()?U.clock(currentPace()*kd/1000):"–",up:U.elev(altGain()),eu:U.U.e(),step,left,next:n?"Next: "+stepLabel(n)+" "+(n.time?U.clock(n.time):n.dist?n.dist+" m":""):"",gps:gps()+(run.pausedAt?" · PAUSED":"")}}
function layout(){const v=values(),m=(k,l)=>`<div><b data-v="${k}">${v[k]}</b><span>${l}</span></div>`;
  const buttons=mode=="lock"?'<button class="rec-stop" data-hold="stop"><i></i>Hold to stop</button>'
   :run.pausedAt?'<div class="rec-row"><button data-a="resume" class="go">Resume</button><button data-hold="finish" class="rec-stop"><i></i>Hold to finish</button></div><button data-a="discard">Discard run</button>'
   :'<div class="rec-row"><button data-a="pause">Pause</button><button data-a="next">'+(run.steps.length?"Next step":"Lap")+'</button><button data-a="lock" class="go">Lock screen</button></div>';
  el.className="rec "+mode;
  el.innerHTML=`<small data-v="gps">${h(v.gps)}</small><div class="rec-step"><span data-v="step">${h(v.step)}</span><b data-v="left">${v.left}</b><small data-v="next">${h(v.next)}</small></div>
  <div class="rec-main"><b data-v="dist">${v.dist}</b><span>${v.unit}</span></div><div class="rec-grid">${m("time","time")}${m("avg","average pace")}${m("cur","current pace")}${m("up","D+ "+v.eu)}</div>${buttons}`;
  el.querySelectorAll("[data-a]").forEach(b=>b.onclick=()=>act(b.dataset.a));
  el.querySelectorAll("[data-hold]").forEach(b=>{let t;const cancel=()=>{clearTimeout(t);b.classList.remove("holding")};b.onpointerdown=e=>{e.preventDefault();b.classList.add("holding");t=setTimeout(()=>act(b.dataset.hold),1200)};b.onpointerup=b.onpointerleave=b.onpointercancel=cancel;b.oncontextmenu=e=>e.preventDefault()})}
function draw(){if(!el)return;const v=values();el.querySelectorAll("[data-v]").forEach(e=>{if(e.textContent!=String(v[e.dataset.v]))e.textContent=v[e.dataset.v]})}
function pause(){if(run.pausedAt)return;run.pausedAt=now();say("Paused.");KV.set("live-run",run)}
async function act(a){if(a=="pause")pause();if(a=="resume"){run.pausedTotal+=now()-run.pausedAt;run.pausedAt=null;run.resumed=true;say("Resumed.")}
  if(a=="next")next();if(a=="lock")mode="lock";if(a=="stop"){pause();mode="run"}if(a=="finish")return finish();if(a=="discard"){if(confirm("Discard this run?"))return end();return}layout()}
async function keepAwake(){try{if(run&&!document.hidden)wake=await navigator.wakeLock?.request("screen")}catch(e){}}
document.addEventListener("visibilitychange",()=>{if(run&&!document.hidden){keepAwake();tick()}});
addEventListener("beforeunload",e=>{if(run){KV.set("live-run",run);e.preventDefault();e.returnValue=""}});

function open(){el=document.createElement("div");el.id="rec";document.body.append(el);mode="run";layout();keepAwake();
  watch=navigator.geolocation.watchPosition(onPos,e=>{if(run){run.acc=null;if(e.code==1){alert("Location permission was refused. Allow it for this site, then start again.")}}},{enableHighAccuracy:true,maximumAge:0,timeout:20000});ticker=setInterval(tick,500)}
async function end(){navigator.geolocation.clearWatch(watch);clearInterval(ticker);wake?.release().catch(()=>{});wake=null;el?.remove();el=null;run=null;await KV.del("live-run")}
function start(session,target){if(!navigator.geolocation)return alert("This device has no location service.");
  const t=now();run={start:t,pausedTotal:0,pausedAt:null,dist:0,pts:[],laps:[],steps:flat(session),i:0,lapDist:0,lapTime:0,cue:{},saidD:0,saidM:0,gaps:0,plan:session?.id,name:session?.name||"Quick run",target};
  beep(1000,.2);say(session?"Starting "+session.name+".":"Run started.");if(session)announceStep();open()}
async function finish(){closeLap();const U=L(),db=U.DB(),pts=run.pts,alt=pts.map(p=>p[3]).filter(a=>a!=null),[dplus,dminus]=U.gain(alt);let d=0;
  const cum=pts.map((p,i)=>{if(i)d+=meters(pts[i-1],p);return[p[0]/1000,d]});
  const rec={id:"run-"+run.start,date:U.day(run.start),start:new Date(run.start).toISOString(),type:"Run",s:Math.round(elapsed()),d:Math.round(run.dist),dplus,dminus,laps:run.laps,best:U.efforts(cum),plan:run.plan,note:run.gaps?`GPS was interrupted ${run.gaps} time(s): distance over gaps is a straight line.`:"",source:"app",mod:now()};
  if(rec.d<50&&!confirm("Less than 50 m recorded. Save it anyway?")){end();return}
  const gpx=`<?xml version="1.0"?><gpx version="1.1" creator="My Library"><trk><name>${h(run.name)}</name><trkseg>${pts.map(p=>`<trkpt lat="${p[1]}" lon="${p[2]}">${p[3]!=null?`<ele>${p[3]}</ele>`:""}<time>${new Date(p[0]).toISOString()}</time></trkpt>`).join("")}</trkseg></trk></gpx>`;
  db.runs.push(rec);U.save();try{await Files.set(rec.id,{name:rec.id+".gpx",blob:new Blob([gpx],{type:"application/gpx+xml"}),t:rec.mod});U.api().files(rec.id,{t:rec.mod});U.save()}catch(e){console.error(e)}
  say(`Run saved. ${U.dist(rec.d,2)} ${U.U.dist()=="mi"?"miles":"kilometres"} in ${spoken(rec.s)}.`);await end();location.hash="sport/activity/"+rec.id}
/* Reprise après une fermeture inattendue. */
async function recover(){if(run)return;const r=await KV.get("live-run");if(!r||run)return;
  if(confirm("A run was interrupted. Resume it? (Cancel deletes it.)")){run=r;if(!run.pausedAt){run.pausedAt=lastSave||(run.pts.at(-1)?.[0]??now())}open()}else await KV.del("live-run")}

window.Recorder={start,recover,say,flat,DEF,voiceCfg};
})();
