"use strict";
(()=>{
const TH={day:["#ffffff","#1b1b1f"],sepia:["#f4ecd8","#433422"],night:["#101114","#b9bcc4"]};
const load=src=>new Promise((ok,no)=>{if(document.querySelector(`script[src="${src}"]`))return ok();const s=document.createElement("script");s.src=src;s.onload=ok;s.onerror=no;document.head.append(s)});
const path=(base,rel)=>decodeURIComponent(new URL(rel,"http://x/"+base).pathname.slice(1));
const h=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

async function epub(blob){
  const z=await JSZip.loadAsync(blob),text=p=>z.file(p)?.async("string"),xml=(t,type="application/xml")=>new DOMParser().parseFromString(t,type);
  const opf=xml(await text("META-INF/container.xml")).querySelector("rootfile").getAttribute("full-path"),o=xml(await text(opf));
  const items={};o.querySelectorAll("manifest>item").forEach(i=>items[i.getAttribute("id")]={href:path(opf,i.getAttribute("href")),type:i.getAttribute("media-type"),prop:i.getAttribute("properties")||""});
  const spine=[...o.querySelectorAll("spine>itemref")].map(r=>items[r.getAttribute("idref")]?.href).filter(p=>p&&z.file(p));
  let toc=[];const nav=Object.values(items).find(i=>i.prop.split(" ").includes("nav")),ncx=Object.values(items).find(i=>i.type=="application/x-dtbncx+xml");
  const entry=(base,href,t)=>{const[p,a]=href.split("#"),c=spine.indexOf(path(base,p||base.split("/").pop()));if(c>=0)toc.push({c,a,t:t.trim().replace(/\s+/g," ")})};
  if(nav){const d=xml(await text(nav.href),"text/html");(d.querySelector('nav[*|type="toc"],nav')||d).querySelectorAll("a[href]").forEach(a=>entry(nav.href,a.getAttribute("href"),a.textContent))}
  if(!toc.length&&ncx)xml(await text(ncx.href)).querySelectorAll("navPoint").forEach(n=>entry(ncx.href,n.querySelector("content").getAttribute("src"),n.querySelector("navLabel").textContent));
  const size=spine.map(p=>z.file(p)._data?.uncompressedSize||1000),cache={};
  async function chapter(i){
    if(cache[i])return cache[i];
    const p=spine[i];let d=xml(await text(p),"application/xhtml+xml");if(d.querySelector("parsererror"))d=xml(await text(p),"text/html");
    d.querySelectorAll("script,iframe,object,embed,link,meta,style,form,base").forEach(e=>e.remove());
    for(const e of d.querySelectorAll("*")){
      for(const a of [...e.attributes])if(/^on|^style$/i.test(a.name)||/^\s*javascript:/i.test(a.value))e.removeAttributeNode(a);
      const tag=e.localName;
      if(tag=="img"||tag=="image"){const at=tag=="img"?"src":e.hasAttribute("href")?"href":"xlink:href",s=e.getAttribute(at),f=s&&!/^(data|https?):/.test(s)&&z.file(path(p,s));
        if(f){const ext=s.split(".").pop().toLowerCase(),mime=ext=="svg"?"image/svg+xml":ext=="jpg"?"image/jpeg":"image/"+ext;e.setAttribute(at,`data:${mime};base64,${await f.async("base64")}`)}}
      else if(tag=="a")e.removeAttribute("href");
    }
    const body=d.querySelector("body")||d.documentElement;
    return cache[i]=new XMLSerializer().serializeToString(body).replace(/^<body[^>]*>|<\/body>$/g,"");
  }
  return{spine,toc,size,chapter};
}

window.Reader=async function(root,file,s,title,back,save){
  const cfg=Object.assign({theme:"sepia",size:19,line:1.6,margin:24,font:"serif",mode:"pages"},JSON.parse(localStorage.getItem("lib-reader")||"{}"));
  const isPdf=/\.pdf$/i.test(file.name);s.marks||=[];
  root.innerHTML=`<div class="rd"><div class="rd-stage"></div><div class="rd-tap"></div>
  <div class="rd-top"><button data-a="back" aria-label="Back">←</button><span>${h(title)}</span><button data-a="toc" aria-label="Contents">☰</button><button data-a="mark" aria-label="Bookmark this page">🔖</button>${isPdf?"":'<button data-a="find" aria-label="Search">⌕</button>'}<button data-a="set" aria-label="Display settings">Aa</button></div>
  <div class="rd-bot"><input type="range" min="0" max="1000" aria-label="Position"><small></small></div><div class="rd-sheet" hidden></div><button class="rd-fab" data-a="bars" aria-label="Show toolbars" hidden>⋯</button></div>`;
  const q=x=>root.querySelector(x),el=q(".rd"),stage=q(".rd-stage"),tap=q(".rd-tap"),sheet=q(".rd-sheet"),range=q("input[type=range]"),info=q(".rd-bot small");
  stage.innerHTML="<p class='rd-load'>Opening…</p>";
  let go,move,toc,view,pos,where,restyle,find;
  const bars=()=>{el.classList.toggle("hide");sheet.hidden=true};
  const done=()=>{if(s.status=="unread")s.status="reading";s.opened=Date.now();save()};
  const paint=()=>{const[b,c]=TH[cfg.theme];el.style.setProperty("--pb",b);el.style.setProperty("--pf",c)};paint();

  if(!isPdf){
    const book=await epub(file.blob),total=book.size.reduce((a,b)=>a+b,0);
    let c=Math.min(s.pos?.c||0,book.spine.length-1),f=s.pos?.f||0,page=0,pages=1,doc,box,frame,busy=false;
    const before=i=>book.size.slice(0,i).reduce((a,b)=>a+b,0);
    const scrolling=()=>cfg.mode=="scroll";
    const report=()=>{const pct=(before(c)+f*book.size[c])/total;range.value=Math.round(pct*1000);const name=[...book.toc].reverse().find(t=>t.c<=c)?.t||"";info.textContent=`${name?name+" · ":""}${scrolling()?"":`${page+1}/${pages} · `}${Math.round(pct*100)}%`;s.pos={c,f};done()};
    const show=()=>{const m=cfg.margin,W=frame.clientWidth;page=Math.max(0,Math.min(pages-1,page));box.style.transform=`translateX(${-page*W}px)`;f=pages>1?page/pages:0;report()};
    async function render(anchor){
      busy=true;const html=await book.chapter(c),[bg,fg]=TH[cfg.theme];
      frame=document.createElement("iframe");frame.setAttribute("sandbox","allow-same-origin");frame.title="Book text";stage.replaceChildren(frame);
      const W=stage.clientWidth,H=stage.clientHeight,m=cfg.margin;
      const css=`html,body{margin:0;background:${bg};color:${fg};height:100%}body{font:${cfg.size}px/${cfg.line} ${cfg.font=="serif"?"Georgia,serif":"system-ui,sans-serif"};overflow:${scrolling()?"auto":"hidden"}}
      p{margin:0 0 .7em;text-align:justify;hyphens:auto}h1,h2,h3{line-height:1.25}img,svg{max-width:100%;max-height:${H-40}px;height:auto}a{color:inherit}table{max-width:100%}
      #c{${scrolling()?`padding:16px ${m}px 60px`:`height:${H-32}px;margin:16px ${m}px;column-width:${W-2*m}px;column-gap:${2*m}px;column-fill:auto`}}`;
      await new Promise(ok=>{frame.onload=ok;frame.srcdoc=`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>${css}</style><div id="c">${html}</div>`});
      doc=frame.contentDocument;box=doc.getElementById("c");await Promise.all([...doc.images].map(i=>i.decode().catch(()=>{})));
      const a=anchor&&doc.getElementById(anchor);
      if(scrolling()){const sc=doc.scrollingElement,max=()=>sc.scrollHeight-sc.clientHeight;a?a.scrollIntoView():sc.scrollTop=f*max();pages=1;report();doc.addEventListener("scroll",()=>{f=max()>0?sc.scrollTop/max():0;report()})}
      else{pages=Math.max(1,Math.round((box.scrollWidth+2*m)/W));page=a?Math.floor((a.getBoundingClientRect().left-m)/W):Math.round(f*pages);show()}
      tap.hidden=scrolling();q(".rd-fab").hidden=!scrolling();busy=false;
    }
    go=async(i,frac=0,anchor)=>{c=Math.max(0,Math.min(book.spine.length-1,i));f=frac;await render(anchor)};
    move=async d=>{if(busy)return;if(!scrolling()&&page+d>=0&&page+d<pages){page+=d;show()}else if(c+d>=0&&c+d<book.spine.length)await go(c+d,d<0?.999:0)};
    range.onchange=()=>{let t=range.value/1000*total,i=0;while(i<book.spine.length-1&&t>book.size[i])t-=book.size[i++];go(i,Math.min(.999,t/book.size[i]))};
    toc=book.toc.length?book.toc:book.spine.map((_,i)=>({c:i,t:"Section "+(i+1)}));view=x=>go(x.c,x.f||0,x.a);
    where=()=>({c,f,t:(doc.body.textContent.slice(Math.floor(f*doc.body.textContent.length)).trim().slice(0,60)||"Bookmark")});restyle=()=>render();
    find=async term=>{const out=[];for(let i=0;i<book.spine.length&&out.length<60;i++){const d=new DOMParser().parseFromString(await book.chapter(i),"text/html"),t=d.body.textContent.replace(/\s+/g," "),low=t.toLowerCase();let k=low.indexOf(term);while(k>=0&&out.length<60){out.push({c:i,f:k/t.length,t:"…"+t.slice(Math.max(0,k-30),k+50)+"…"});k=low.indexOf(term,k+400)}}return out};
    await render();
  }else{
    await load("vendor/pdf.worker.min.js");await load("vendor/pdf.min.js");
    const pdf=await pdfjsLib.getDocument({data:await file.blob.arrayBuffer(),isEvalSupported:false}).promise;
    let n=Math.min(s.pos?.p||1,pdf.numPages),zoom=1,task;
    async function render(){
      const pg=await pdf.getPage(n),base=pg.getViewport({scale:1}),w=stage.clientWidth,dpr=Math.min(2,devicePixelRatio||1),vp=pg.getViewport({scale:w/base.width*zoom*dpr});
      const cv=document.createElement("canvas");cv.width=vp.width;cv.height=vp.height;cv.style.width=vp.width/dpr+"px";cv.style.filter=cfg.theme=="night"?"invert(.9) hue-rotate(180deg)":cfg.theme=="sepia"?"sepia(.35)":"none";
      task?.cancel();task=pg.render({canvasContext:cv.getContext("2d"),viewport:vp});try{await task.promise}catch(e){return}
      stage.replaceChildren(cv);stage.scrollTop=0;stage.classList.add("pdf");tap.hidden=zoom>1;q(".rd-fab").hidden=zoom<=1;
      range.value=pdf.numPages>1?Math.round((n-1)/(pdf.numPages-1)*1000):0;info.textContent=`Page ${n} of ${pdf.numPages}`;s.pos={p:n};done();
    }
    move=d=>{const t=n+d;if(t>=1&&t<=pdf.numPages){n=t;return render()}};
    range.onchange=()=>{n=1+Math.round(range.value/1000*(pdf.numPages-1));render()};
    toc=[];for(const o of await pdf.getOutline()||[]){try{const d=typeof o.dest=="string"?await pdf.getDestination(o.dest):o.dest;toc.push({p:1+await pdf.getPageIndex(d[0]),t:o.title})}catch(e){}}
    view=x=>{n=x.p;return render()};where=()=>({p:n,t:"Page "+n});restyle=z=>{if(z)zoom=Math.max(1,Math.min(3,zoom+z));return render()};
    await render();
  }

  const list=(head,items,empty)=>{sheet.hidden=false;sheet.innerHTML=`<h3>${head}</h3>${items.length?items.map((x,i)=>`<button data-i="${i}">${h(x.t)}</button>`).join(""):`<p>${empty}</p>`}`;sheet.querySelectorAll("[data-i]").forEach(b=>b.onclick=()=>{sheet.hidden=true;view(items[b.dataset.i])})};
  const opt=(k,v,t)=>`<button data-k="${k}" data-v="${v}" class="${String(cfg[k])==String(v)?"on":""}">${t}</button>`;
  function settings(){sheet.hidden=false;sheet.innerHTML=`<h3>Display</h3><div>${opt("theme","day","Day")}${opt("theme","sepia","Sepia")}${opt("theme","night","Night")}</div>${isPdf?'<div><button data-z="-0.25">Zoom −</button><button data-z="0.25">Zoom +</button></div>':`<div><button data-n="size:-1">A−</button><button data-n="size:1">A+</button><button data-n="line:-0.1">Tighter</button><button data-n="line:0.1">Looser</button></div><div><button data-n="margin:-6">Narrow margins</button><button data-n="margin:6">Wide margins</button></div><div>${opt("font","serif","Serif")}${opt("font","sans","Sans")}${opt("mode","pages","Pages")}${opt("mode","scroll","Scroll")}</div>`}`;
    const apply=z=>{localStorage.setItem("lib-reader",JSON.stringify(cfg));paint();restyle(z);settings()};
    sheet.querySelectorAll("[data-k]").forEach(b=>b.onclick=()=>{cfg[b.dataset.k]=b.dataset.v;apply()});
    sheet.querySelectorAll("[data-n]").forEach(b=>b.onclick=()=>{const[k,d]=b.dataset.n.split(":"),lim={size:[13,34],line:[1.2,2.2],margin:[10,70]}[k];cfg[k]=Math.round(Math.max(lim[0],Math.min(lim[1],+cfg[k]+ +d))*10)/10;apply()});
    sheet.querySelectorAll("[data-z]").forEach(b=>b.onclick=()=>apply(+b.dataset.z))}
  el.querySelectorAll("[data-a]").forEach(b=>b.onclick=()=>{const a=b.dataset.a;
    if(a=="back"){document.removeEventListener("keydown",key);back()}else if(a=="bars")bars();else if(a=="set")sheet.hidden?settings():sheet.hidden=true;
    else if(a=="toc")list("Contents",toc,"This file has no table of contents.");
    else if(a=="mark"){s.marks.unshift(where());save();list("Bookmarks",s.marks,"")}
    else{sheet.hidden=false;sheet.innerHTML=`<h3>Search</h3><form><input placeholder="Word or phrase" required><button>Search</button></form>`;const fm=sheet.querySelector("form");fm.querySelector("input").focus();fm.onsubmit=async e=>{e.preventDefault();const t=fm.querySelector("input").value.toLowerCase();sheet.innerHTML="<p>Searching…</p>";list("Results",await find(t),"Nothing found.")}}});
  let x0=null;
  tap.onpointerdown=e=>x0=e.clientX;
  tap.onpointerup=e=>{if(x0==null)return;const dx=e.clientX-x0,r=(e.clientX-tap.getBoundingClientRect().left)/tap.clientWidth;x0=null;
    if(!sheet.hidden){sheet.hidden=true;return}if(Math.abs(dx)>40)return move(dx<0?1:-1);if(r<.3)move(-1);else if(r>.7)move(1);else bars()};
  function key(e){if(!root.contains(el))return document.removeEventListener("keydown",key);if(e.target.tagName=="INPUT")return;if(["ArrowRight","PageDown"," "].includes(e.key))move(1);else if(["ArrowLeft","PageUp"].includes(e.key))move(-1)}
  document.addEventListener("keydown",key);
  // Comme dans ReadEra : les barres se retirent d'elles-mêmes après l'ouverture.
  let touched=false;el.addEventListener("pointerdown",()=>touched=true);
  setTimeout(()=>{if(!touched&&sheet.hidden)el.classList.add("hide")},3000);
};
})();
