"use strict";
(()=>{
const TH={paper:["#f7f3e9","#2c2820"],light:["#ffffff","#1c1c1e"],sepia:["#f1e3c8","#4a3826"],dark:["#121212","#c9c5bd"]};
const HL={ochre:"#e8c46a",terracotta:"#e59a7c",sage:"#aec58c",sky:"#9fc3cf"};
const load=src=>new Promise((ok,no)=>{if(document.querySelector(`script[src="${src}"]`))return ok();const s=document.createElement("script");s.src=src;s.onload=ok;s.onerror=no;document.head.append(s)});
const path=(base,rel)=>decodeURIComponent(new URL(rel,"http://x/"+base).pathname.slice(1));
const h=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

async function epub(blob){
  const z=await JSZip.loadAsync(blob),text=p=>z.file(p)?.async("string"),xml=(t,type="application/xml")=>new DOMParser().parseFromString(t,type);
  const opf=xml(await text("META-INF/container.xml")).querySelector("rootfile").getAttribute("full-path"),o=xml(await text(opf));
  const items={};o.querySelectorAll("manifest>item").forEach(i=>items[i.getAttribute("id")]={href:path(opf,i.getAttribute("href")),type:i.getAttribute("media-type"),prop:i.getAttribute("properties")||""});
  const spine=[...o.querySelectorAll("spine>itemref")].map(r=>items[r.getAttribute("idref")]?.href).filter(p=>p&&z.file(p));
  let toc=[];const nav=Object.values(items).find(i=>i.prop.split(" ").includes("nav")),ncx=Object.values(items).find(i=>i.type=="application/x-dtbncx+xml");
  const entry=(base,href,t)=>{const[p,a]=href.split("#"),c=spine.indexOf(path(String(base),p||String(base).split("/").pop()));if(c>=0)toc.push({c,a,l:base.l||0,t:t.trim().replace(/\s+/g," ")})};
  const depth=(e,tag)=>{let n=-1;for(;e;e=e.parentElement)if(e.localName==tag)n++;return Math.min(2,Math.max(0,n))};
  if(nav){const d=xml(await text(nav.href),"text/html");(d.querySelector('nav[*|type="toc"],nav')||d).querySelectorAll("a[href]").forEach(e=>entry(Object.assign(new String(nav.href),{l:depth(e,"ol")}),e.getAttribute("href"),e.textContent))}
  if(!toc.length&&ncx)xml(await text(ncx.href)).querySelectorAll("navPoint").forEach(e=>entry(Object.assign(new String(ncx.href),{l:depth(e,"navPoint")}),e.querySelector("content").getAttribute("src"),e.querySelector("navLabel").textContent));
  const size=spine.map(p=>z.file(p)._data?.uncompressedSize||1000),cache={};
  async function chapter(i){
    if(cache[i])return cache[i];
    const p=spine[i];let d=xml(await text(p),"application/xhtml+xml");if(d.querySelector("parsererror"))d=xml(await text(p),"text/html");
    d.querySelectorAll("script,iframe,object,embed,link,meta,style,form,base").forEach(e=>e.remove());
    for(const e of d.querySelectorAll("*")){
      for(const a of [...e.attributes])if(/^on|^style$/i.test(a.name)||/^\s*javascript:/i.test(a.value))e.removeAttributeNode(a);
      const tag=e.localName;
      if(/^(img|table|td|th|div|p)$/.test(tag)){e.removeAttribute("width");e.removeAttribute("height")}
      if(tag=="img"||tag=="image"){const at=tag=="img"?"src":e.hasAttribute("href")?"href":"xlink:href",s=e.getAttribute(at),f=s&&!/^(data|https?):/.test(s)&&z.file(path(p,s));
        if(f){const ext=s.split(".").pop().toLowerCase(),mime=ext=="svg"?"image/svg+xml":ext=="jpg"?"image/jpeg":"image/"+ext;e.setAttribute(at,`data:${mime};base64,${await f.async("base64")}`)}}
      else if(tag=="a"){const u=e.getAttribute("href");e.removeAttribute("href");if(u&&!/^[a-z]+:/i.test(u)){const[x,an]=u.split("#"),t=x?spine.indexOf(path(p,x)):i;if(t>=0)e.setAttribute("data-go",t+"#"+(an||""))}}
    }
    const body=d.querySelector("body")||d.documentElement;
    return cache[i]=new XMLSerializer().serializeToString(body).replace(/^<body[^>]*>|<\/body>$/g,"");
  }
  return{spine,toc,size,chapter};
}

window.BookMeta=async function(file){
  const name=file.name.replace(/\.\w+$/,"");
  if(/\.pdf$/i.test(file.name)){await load("vendor/pdf.worker.min.js");await load("vendor/pdf.min.js");
    const pdf=await pdfjsLib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false}).promise,m=(await pdf.getMetadata().catch(()=>({}))).info||{},o=await pdf.getOutline()||[];
    const pg=await pdf.getPage(1),v=pg.getViewport({scale:200/pg.getViewport({scale:1}).width}),cv=document.createElement("canvas");cv.width=v.width;cv.height=v.height;await pg.render({canvasContext:cv.getContext("2d"),viewport:v}).promise;
    return{title:m.Title?.trim()||name,author:m.Author?.trim()||"",parts:o.map(x=>x.title.trim()),cover:cv.toDataURL("image/jpeg",.7)}}
  const z=await JSZip.loadAsync(file),xml=t=>new DOMParser().parseFromString(t,"application/xml"),opf=xml(await z.file("META-INF/container.xml").async("string")).querySelector("rootfile").getAttribute("full-path"),o=xml(await z.file(opf).async("string"));
  const all=n=>[...o.getElementsByTagNameNS("*",n)],tag=n=>all(n)[0]?.textContent.trim()||"",items=all("item");
  const meta=all("meta").find(m=>m.getAttribute("name")=="cover")?.getAttribute("content");
  const it=items.find(i=>(i.getAttribute("properties")||"").includes("cover-image"))||items.find(i=>i.getAttribute("id")==meta)||items.find(i=>/cover/i.test(i.getAttribute("id"))&&/^image/.test(i.getAttribute("media-type")));
  let cover="";if(it)try{const img=new Image();img.src=`data:${it.getAttribute("media-type")};base64,`+await z.file(path(opf,it.getAttribute("href"))).async("base64");await img.decode();const cv=document.createElement("canvas");cv.width=200;cv.height=Math.round(200*img.height/img.width);cv.getContext("2d").drawImage(img,0,0,cv.width,cv.height);cover=cv.toDataURL("image/jpeg",.7)}catch(e){}
  const bk=await epub(file),top=bk.toc.filter(t=>!t.l),skip=/^(cover|title|copyright|contents|table of contents|couverture|sommaire|table des matières|dedication|also by|index|notes?)\b/i;
  return{title:tag("title")||name,author:all("creator").map(e=>e.textContent.trim()).join(", "),parts:(top.length>2?top:bk.toc).map(t=>t.t).filter(t=>t&&!skip.test(t)),cover};
};

window.Reader=async function(root,file,s,title,back,save,start){
  const cfg=Object.assign({theme:"paper",size:19,line:1.6,margin:24,font:"serif",mode:"pages",bg:"#f5f1e8",fg:"#2e2a23",align:"justify",bright:100},window.Prefs.get());
  const isPdf=/\.pdf$/i.test(file.name);s.marks||=[];s.hl||=[];s.quick||=[];s.del||={};if(cfg.theme!="custom"&&!TH[cfg.theme])cfg.theme="paper";
  root.innerHTML=`<div class="rd"><div class="rd-stage"></div><div class="rd-menu" hidden></div><div class="rd-zoom" hidden></div>
  <div class="rd-top"><button data-a="back" aria-label="Back">←</button><span>${h(title)}</span><button data-a="toc" aria-label="Contents">☰</button><button data-a="mark" aria-label="Bookmark this page">🔖</button><button data-a="notes" aria-label="Notes">✎</button><button data-a="quick" aria-label="Add a quick note here">＋</button>${isPdf?"":'<button data-a="find" aria-label="Search">⌕</button>'}<button data-a="set" aria-label="Display settings">Aa</button></div>
  <div class="rd-bot"><input type="range" min="0" max="1000" aria-label="Position"><small></small></div><div class="rd-sheet" hidden></div></div>`;
  const q=x=>root.querySelector(x),el=q(".rd"),stage=q(".rd-stage"),menu=q(".rd-menu"),lens=q(".rd-zoom"),sheet=q(".rd-sheet"),range=q("input[type=range]"),info=q(".rd-bot small");
  stage.innerHTML="<p class='rd-load'>Opening…</p>";
  let go,move,toc,view,where,restyle,find,paintHl,clearSel=()=>{},zoomBy;
  const bars=()=>{el.classList.toggle("hide");sheet.hidden=true};
  const hideMenu=()=>menu.hidden=true;
  const done=()=>{if(s.status=="unread")s.status="reading";s.opened=Date.now();save()};
  const colors=()=>TH[cfg.theme]||[cfg.bg,cfg.fg];
  const paint=()=>{const[b,c]=colors();el.style.setProperty("--pb",b);el.style.setProperty("--pf",c);stage.style.filter=`brightness(${cfg.bright}%)`};paint();
  const keep=()=>window.Prefs.set(cfg);
  /* ----- surlignage et notes ----- */
  function choose(target,isNew,low){
    menu.classList.toggle("up",!!low); // palette : nouvelle sélection ou annotation existante
    menu.hidden=false;sheet.hidden=true;
    menu.innerHTML=`<div>${Object.entries(HL).map(([n,c])=>`<button class="sw" data-c="${n}" style="background:${c}" aria-label="Highlight ${n}"></button>`).join("")}<button data-m="ul"><u>U</u></button><button data-m="note">Note</button><button data-m="copy">Copy</button>${isNew?"":'<button data-m="del">Delete</button>'}<button data-m="x" aria-label="Close">✕</button></div>${!isNew&&target.note?`<p>${h(target.note)}</p>`:""}`;
    const commit=chg=>{Object.assign(target,chg);if(isNew){target.id=Date.now().toString(36);s.hl.push(target);isNew=false}save();clearSel();paintHl()};
    menu.querySelectorAll("[data-c]").forEach(b=>b.onclick=()=>{commit({type:"hl",color:b.dataset.c});hideMenu()});
    menu.querySelectorAll("[data-m]").forEach(b=>b.onclick=()=>{const m=b.dataset.m;
      if(m=="ul"){commit({type:"ul",color:target.color||"terracotta"});hideMenu()}
      else if(m=="copy"){navigator.clipboard?.writeText(target.q);hideMenu()}
      else if(m=="del"){s.del[target.id]=Date.now();s.hl=s.hl.filter(x=>x!==target);save();paintHl();hideMenu()}
      else if(m=="x"){clearSel();hideMenu()}
      else{menu.innerHTML=`<blockquote>${h(target.q.slice(0,160))}</blockquote><textarea aria-label="Note">${h(target.note||"")}</textarea><div><button data-ok>Save note</button></div>`;const t=menu.querySelector("textarea");t.focus();menu.querySelector("[data-ok]").onclick=()=>{commit({note:t.value.trim(),type:target.type||"hl",color:target.color||"ochre"});hideMenu()}}})}
  function quick(){sheet.hidden=true;menu.hidden=false;const loc=info.textContent,w=where();
    menu.innerHTML=`<small>${h(loc)}</small><textarea aria-label="Quick note"></textarea><div><button data-ok>Save note</button><button data-x>Cancel</button></div>`;const t=menu.querySelector("textarea");t.focus();
    menu.querySelector("[data-x]").onclick=hideMenu;menu.querySelector("[data-ok]").onclick=()=>{if(t.value.trim())s.quick.unshift({...w,id:Date.now().toString(36),t:t.value.trim(),loc,d:new Date().toISOString().slice(0,10)});save();hideMenu()}}
  function notes(){sheet.hidden=false;hideMenu();
    sheet.innerHTML=`<h3>Quick notes</h3>${s.quick.map((a,i)=>`<button data-q="${i}">${h(a.t)}<br><small>${h(a.loc)}</small></button><button data-d="${i}"><small>Delete note above</small></button>`).join("")||"<p>Use ＋ to note something about this page.</p>"}<h3>Highlights</h3>${s.hl.map((a,i)=>`<button data-i="${i}" style="border-left:5px solid ${HL[a.color]||"#999"}">${h(a.q.slice(0,140))}${a.note?`<br><em>✎ ${h(a.note)}</em>`:""}</button>`).join("")||"<p>Select text (long press on a phone) to highlight it.</p>"}`;
    sheet.querySelectorAll("[data-q]").forEach(b=>b.onclick=()=>{sheet.hidden=true;view(s.quick[b.dataset.q])});
    sheet.querySelectorAll("[data-d]").forEach(b=>b.onclick=()=>{const a=s.quick.splice(b.dataset.d,1)[0];s.del[a.id]=Date.now();save();notes()});
    sheet.querySelectorAll("[data-i]").forEach(b=>b.onclick=async()=>{const a=s.hl[b.dataset.i];sheet.hidden=true;await view(isPdf?{p:a.p}:{c:a.c,at:a.s});choose(a,false,true)})}
  /* ----- gestes communs ----- */
  function gestures(node,sel,width,paged){let x0=null,y0=0,d0=0,d1=0,swiped=false,had=false;
    const dist=t=>Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY);
    node.onpointerdown=()=>had=!menu.hidden||!sheet.hidden||!(sel()?.isCollapsed??true);
    node.ontouchstart=e=>{swiped=false;if(e.touches.length==2){d0=d1=dist(e.touches);x0=null}else{x0=e.touches[0].clientX;y0=e.touches[0].clientY}};
    node.ontouchmove=e=>{if(e.touches.length==2&&d0){d1=dist(e.touches);e.preventDefault()}};
    node.ontouchend=e=>{if(d0){const r=d1/d0;d0=0;swiped=true;if(Math.abs(r-1)>.08)zoomBy(r);return}
      if(x0==null)return;const t=e.changedTouches[0],dx=t.clientX-x0;x0=null;if(paged()&&sel().isCollapsed&&Math.abs(dx)>45&&Math.abs(dx)>Math.abs(t.clientY-y0)){swiped=true;hideMenu();move(dx<0?1:-1)}};
    node.onclick=e=>{if(swiped){swiped=false;return}if(!sel().isCollapsed)return;
      const mk=e.target.closest("[data-hl]");if(mk){const a=s.hl.find(x=>x.id==mk.dataset.hl);if(a)return choose(a,false,e.clientY>stage.clientHeight*.5)}
      const ln=e.target.closest("[data-go]");if(ln){const[i,an]=ln.dataset.go.split("#");return go(+i,0,an)}
      if(had){had=false;hideMenu();sheet.hidden=true;return}
      if(e.target.tagName=="IMG"){lens.hidden=false;lens.innerHTML=`<img src="${h(e.target.src)}" alt=""><button>✕</button>`;let z=1;const im=lens.querySelector("img");im.onclick=ev=>{ev.stopPropagation();z=z>=3?1:z+1;im.style.width=z*100+"%"};lens.querySelector("button").onclick=()=>lens.hidden=true;return}
      const r=(e.clientX-(node.getBoundingClientRect?node.getBoundingClientRect().left:0))/width();if(paged()&&r<.28)move(-1);else if(paged()&&r>.72)move(1);else bars()}}

  if(!isPdf){
    const book=await epub(file.blob),total=book.size.reduce((a,b)=>a+b,0);
    let c=Math.min(s.pos?.c||0,book.spine.length-1),f=s.pos?.f||0,page=0,pages=1,doc,box,frame,busy=false;
    const before=i=>book.size.slice(0,i).reduce((a,b)=>a+b,0);
    const scrolling=()=>cfg.mode=="scroll";
    const report=()=>{const pct=(before(c)+f*book.size[c])/total;range.value=Math.round(pct*1000);const name=[...book.toc].reverse().find(t=>t.c<=c)?.t||"";info.textContent=`${name?name+" · ":""}${scrolling()?"":`${page+1}/${pages} · `}${Math.round(pct*100)}%`;s.pos={c,f};s.pct=Math.round(pct*100);done()};
    const show=()=>{const W=parseInt(frame.style.width);page=Math.max(0,Math.min(pages-1,page));box.style.transform=`translateX(${-page*W}px)`;f=pages>1?page/pages:0;report()};
    async function render(anchor){
      busy=true;const html=await book.chapter(c),[bg,fg]=colors();
      frame=document.createElement("iframe");frame.setAttribute("sandbox","allow-same-origin allow-scripts");frame.title="Book text";stage.replaceChildren(frame);
      const W=Math.floor(stage.clientWidth),H=Math.floor(stage.clientHeight),m=Math.max(cfg.margin,cfg.mode=="pages"?Math.ceil((W-760)/2):0);frame.style.width=W+"px";hideMenu();
      const css=`html,body{margin:0;background:${bg};color:${fg};height:100%}body{font:${cfg.size}px/${cfg.line} ${{serif:"Georgia,serif",sans:"system-ui,sans-serif",mono:"ui-monospace,monospace"}[cfg.font]};overflow:${scrolling()?"auto":"hidden"};touch-action:${scrolling()?"pan-y":"none"}}
      mark{color:inherit;cursor:pointer}mark.hl{color:#221d16}
      p{margin:0 0 .7em;text-align:${cfg.align};hyphens:auto}h1,h2,h3{line-height:1.25}img,svg{max-width:100%;max-height:${H-40}px;height:auto}a{color:inherit}table{max-width:100%}
      #c{overflow-wrap:break-word;${scrolling()?`padding:16px ${m}px 60px;max-width:46em;margin:0 auto`:`width:${W-2*m}px;height:${H-32}px;margin:16px ${m}px;column-width:${W-2*m}px;column-gap:${2*m}px;column-fill:auto`}}
      #c *{max-width:100%!important;box-sizing:border-box}table{width:100%;table-layout:fixed}pre{white-space:pre-wrap}[data-go]{text-decoration:underline;cursor:pointer}`;
      await new Promise(ok=>{frame.onload=ok;frame.srcdoc=`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>${css}</style><div id="c">${html}</div>`});
      doc=frame.contentDocument;box=doc.getElementById("c");await Promise.all([...doc.images].map(i=>i.decode().catch(()=>{})));
      paintHl();let timer;clearSel=()=>doc.getSelection().removeAllRanges();
      doc.onselectionchange=()=>{clearTimeout(timer);timer=setTimeout(()=>{const g=doc.getSelection();if(!g.rangeCount||g.isCollapsed)return;const r=g.getRangeAt(0),off=(n,o)=>{const x=doc.createRange();x.selectNodeContents(box);x.setEnd(n,o);return x.toString().length};const a=off(r.startContainer,r.startOffset),b=off(r.endContainer,r.endOffset);if(b>a&&box.contains(r.commonAncestorContainer))choose({c,s:a,e:b,q:r.toString().replace(/\s+/g," ").trim()},true,r.getBoundingClientRect().bottom>stage.clientHeight*.5)},350)};
      gestures(doc,()=>doc.getSelection(),()=>frame.clientWidth,()=>!scrolling());
      doc.addEventListener("keydown",key);
      const a=anchor&&doc.getElementById(anchor);
      if(scrolling()){const sc=doc.scrollingElement,max=()=>sc.scrollHeight-sc.clientHeight;a?a.scrollIntoView():sc.scrollTop=f*max();pages=1;report();doc.addEventListener("scroll",()=>{f=max()>0?sc.scrollTop/max():0;report()})}
      else{pages=Math.max(1,Math.round((box.scrollWidth+2*m)/W));page=a?Math.floor(a.getBoundingClientRect().left/W):Math.round(f*pages);show()}
      busy=false;
    }
    paintHl=()=>{ // réapplique les annotations du chapitre
      box.querySelectorAll("mark").forEach(m=>m.replaceWith(...m.childNodes));box.normalize();
      for(const a of s.hl.filter(x=>x.c===c)){const w=doc.createTreeWalker(box,4),list=[];let n,p=0;while(n=w.nextNode()){const e=p+n.length;if(e>a.s&&p<a.e)list.push([n,Math.max(0,a.s-p),Math.min(n.length,a.e-p)]);p=e}
        for(let[t,from,to]of list){if(to<t.length)t.splitText(to);if(from)t=t.splitText(from);const m=doc.createElement("mark");m.dataset.hl=a.id;if(a.type=="ul"){m.style.cssText=`background:none;border-bottom:2px solid ${HL[a.color]}`}else{m.className="hl";m.style.background=HL[a.color]}t.replaceWith(m);m.append(t)}}};
    zoomBy=r=>{cfg.size=Math.round(Math.max(13,Math.min(40,cfg.size*r)));keep();restyle()};
    go=async(i,frac=0,anchor)=>{c=Math.max(0,Math.min(book.spine.length-1,i));f=frac;await render(anchor)};
    move=async d=>{if(busy)return;if(!scrolling()&&page+d>=0&&page+d<pages){page+=d;show()}else if(c+d>=0&&c+d<book.spine.length)await go(c+d,d<0?.999:0)};
    range.onchange=()=>{let t=range.value/1000*total,i=0;while(i<book.spine.length-1&&t>book.size[i])t-=book.size[i++];go(i,Math.min(.999,t/book.size[i]))};
    toc=book.toc.length?book.toc:book.spine.map((_,i)=>({c:i,t:"Section "+(i+1)}));view=async x=>{await go(x.c,x.f||0,x.a);if(x.at!=null){const m=[...box.querySelectorAll("mark")].find(m=>{const r=doc.createRange();r.selectNodeContents(box);r.setEnd(m,0);return r.toString().length>=x.at});if(m){if(scrolling())m.scrollIntoView({block:"center"});else{page=0;box.style.transform="none";page=Math.floor(m.getBoundingClientRect().left/parseInt(frame.style.width));show()}}}};
    where=()=>({c,f,t:(doc.body.textContent.slice(Math.floor(f*doc.body.textContent.length)).trim().slice(0,60)||"Bookmark")});restyle=()=>render();
    find=async term=>{const out=[];for(let i=0;i<book.spine.length&&out.length<60;i++){const d=new DOMParser().parseFromString(await book.chapter(i),"text/html"),t=d.body.textContent.replace(/\s+/g," "),low=t.toLowerCase();let k=low.indexOf(term);while(k>=0&&out.length<60){out.push({c:i,f:k/t.length,t:"…"+t.slice(Math.max(0,k-30),k+50)+"…"});k=low.indexOf(term,k+400)}}return out};
    await render();
  }else{
    await load("vendor/pdf.worker.min.js");await load("vendor/pdf.min.js");
    const pdf=await pdfjsLib.getDocument({data:await file.blob.arrayBuffer(),isEvalSupported:false}).promise;
    let n=Math.min(s.pos?.p||1,pdf.numPages),zoom=1,task,wrap;
    stage.classList.add("pdf");
    paintHl=()=>{if(!wrap)return;wrap.querySelectorAll(".mk").forEach(e=>e.remove());for(const a of s.hl.filter(x=>x.p===n))for(const[x,y,w,ht]of a.r){const d=document.createElement("div");d.className="mk "+a.type;d.dataset.hl=a.id;d.style.cssText=`left:${x*100}%;top:${y*100}%;width:${w*100}%;height:${ht*100}%;--hl:${HL[a.color]}`;wrap.append(d)}};
    async function render(){
      const pg=await pdf.getPage(n),base=pg.getViewport({scale:1}),scale=stage.clientWidth/base.width*zoom,dpr=Math.min(2.5,devicePixelRatio||1),vp=pg.getViewport({scale}),hi=pg.getViewport({scale:scale*dpr});
      const cv=document.createElement("canvas");cv.width=hi.width;cv.height=hi.height;cv.style.cssText=`width:${vp.width}px;height:${vp.height}px;display:block`;
      task?.cancel();task=pg.render({canvasContext:cv.getContext("2d"),viewport:hi});try{await task.promise}catch(e){return}
      const[bg]=colors(),dark=cfg.theme=="dark";cv.style.filter=dark?"invert(.9) hue-rotate(180deg)":"none";
      wrap=document.createElement("div");wrap.className="pg-wrap";wrap.style.cssText=`width:${vp.width}px;height:${vp.height}px`;
      const tint=document.createElement("div"),layer=document.createElement("div");tint.className="tint";tint.style.background=dark?"transparent":bg;layer.className="textLayer";layer.style.setProperty("--scale-factor",scale);
      wrap.append(cv,tint,layer);stage.replaceChildren(wrap);stage.scrollLeft=(vp.width-stage.clientWidth)/2;
      await pdfjsLib.renderTextLayer({textContentSource:await pg.getTextContent(),container:layer,viewport:vp,textDivs:[]}).promise;
      paintHl();hideMenu();layer.style.touchAction=zoom>1?"pan-x pan-y":"none";
      range.value=pdf.numPages>1?Math.round((n-1)/(pdf.numPages-1)*1000):0;info.textContent=`Page ${n} of ${pdf.numPages}${zoom>1?` · ${Math.round(zoom*100)}%`:""}`;s.pos={p:n};s.pct=Math.round(n/pdf.numPages*100);done();
    }
    clearSel=()=>getSelection().removeAllRanges();
    let timer;const onSel=()=>{if(!root.contains(el))return document.removeEventListener("selectionchange",onSel);clearTimeout(timer);timer=setTimeout(()=>{const g=getSelection();if(!wrap||!g.rangeCount||g.isCollapsed||!wrap.contains(g.anchorNode))return;const W=wrap.getBoundingClientRect(),r=[...g.getRangeAt(0).getClientRects()].filter(x=>x.width>1&&x.width<W.width*.99).map(x=>[(x.left-W.left)/W.width,(x.top-W.top)/W.height,x.width/W.width,x.height/W.height]);if(r.length)choose({p:n,r,q:g.toString().replace(/\s+/g," ").trim()},true,g.getRangeAt(0).getBoundingClientRect().bottom>innerHeight*.5)},350)};
    document.addEventListener("selectionchange",onSel);
    stage.addEventListener("click",e=>{ // surlignage touché : la couche texte est au-dessus, on teste la position
      if(!wrap)return;const W=wrap.getBoundingClientRect(),x=(e.clientX-W.left)/W.width,y=(e.clientY-W.top)/W.height;const a=s.hl.find(k=>k.p===n&&k.r.some(([l,t,w,h2])=>x>=l&&x<=l+w&&y>=t&&y<=t+h2));if(a&&getSelection().isCollapsed){e.stopImmediatePropagation();choose(a,false,y>.5)}},true);
    gestures(stage,()=>getSelection(),()=>stage.clientWidth,()=>zoom<=1);
    zoomBy=r=>{zoom=Math.max(1,Math.min(5,zoom*r));return render()};
    move=d=>{const t=n+d;if(t>=1&&t<=pdf.numPages){n=t;return render()}};
    range.onchange=()=>{n=1+Math.round(range.value/1000*(pdf.numPages-1));render()};
    toc=[];const walk=async(list,l)=>{for(const o of list){try{const d=typeof o.dest=="string"?await pdf.getDestination(o.dest):o.dest;toc.push({p:1+await pdf.getPageIndex(d[0]),t:o.title,l})}catch(e){}if(l<2)await walk(o.items||[],l+1)}};await walk(await pdf.getOutline()||[],0);
    view=x=>{n=x.p;return render()};where=()=>({p:n,t:"Page "+n});restyle=()=>render();
    await render();
  }

  function contents(){const w=where(),at=toc.reduce((k,t,i)=>(isPdf?t.p<=w.p:t.c<=w.c)?i:k,-1);hideMenu();sheet.hidden=false;sheet.classList.add("full");
    sheet.innerHTML=`<div class="toc-head"><h3>Contents</h3><button data-x>✕</button></div><nav class="toc">${toc.map((t,i)=>`<a href="#" data-i="${i}" class="l${t.l||0}${i==at?" now":""}">${h(t.t)}${isPdf?`<small>${t.p}</small>`:""}</a>`).join("")||"<p>This file has no table of contents.</p>"}</nav>`;
    sheet.querySelector("[data-x]").onclick=()=>sheet.hidden=true;sheet.querySelectorAll("[data-i]").forEach(a=>a.onclick=e=>{e.preventDefault();sheet.hidden=true;view(toc[a.dataset.i])});sheet.querySelector(".now")?.scrollIntoView({block:"center"})}
  const list=(head,items,empty)=>{sheet.hidden=false;sheet.innerHTML=`<h3>${head}</h3>${items.length?items.map((x,i)=>`<button data-i="${i}">${h(x.t)}</button>`).join(""):`<p>${empty}</p>`}`;sheet.querySelectorAll("[data-i]").forEach(b=>b.onclick=()=>{sheet.hidden=true;view(items[b.dataset.i])})};
  const opt=(k,v,t)=>`<button data-k="${k}" data-v="${v}" class="${String(cfg[k])==String(v)?"on":""}">${t}</button>`;
  function settings(){sheet.hidden=false;hideMenu();const[bg,fg]=colors();
    sheet.innerHTML=`<h3>Appearance</h3><div>${Object.entries(TH).map(([k,[b,f]])=>`<button data-k="theme" data-v="${k}" class="${cfg.theme==k?"on":""}" style="background:${b};color:${f}">${k}</button>`).join("")}</div>
    <div><label>Background <input type="color" data-col="bg" value="${bg}"></label>${isPdf?"":`<label>Text <input type="color" data-col="fg" value="${fg}"></label>`}<label>Brightness <input type="range" min="50" max="100" value="${cfg.bright}" data-br></label></div>
    <h3>Zoom</h3><div><button data-z="0.8">−</button><button data-z="1.25">+</button><small>${isPdf?"Or pinch with two fingers.":"Changes text size. Pinching works too; tap an image to enlarge it."}</small></div>
    ${isPdf?"":`<h3>Text</h3><div><button data-n="line:-0.1">Tighter</button><button data-n="line:0.1">Looser</button><button data-n="margin:-6">Narrow margins</button><button data-n="margin:6">Wide margins</button></div><div>${opt("font","serif","Serif")}${opt("font","sans","Sans")}${opt("font","mono","Mono")}${opt("align","justify","Justified")}${opt("align","left","Left")}${opt("mode","pages","Pages")}${opt("mode","scroll","Scroll")}</div>`}`;
    const apply=async()=>{keep();paint();await restyle();settings()};
    sheet.querySelectorAll("[data-k]").forEach(b=>b.onclick=()=>{cfg[b.dataset.k]=b.dataset.v;apply()});
    sheet.querySelectorAll("[data-col]").forEach(i=>i.onchange=()=>{const[b,f]=colors();cfg.bg=b;cfg.fg=f;cfg[i.dataset.col]=i.value;cfg.theme="custom";apply()});
    sheet.querySelector("[data-br]").oninput=e=>{cfg.bright=+e.target.value;keep();paint()};
    sheet.querySelectorAll("[data-n]").forEach(b=>b.onclick=()=>{const[k,d]=b.dataset.n.split(":"),lim={line:[1.2,2.2],margin:[10,70]}[k];cfg[k]=Math.round(Math.max(lim[0],Math.min(lim[1],+cfg[k]+ +d))*10)/10;apply()});
    sheet.querySelectorAll("[data-z]").forEach(b=>b.onclick=async()=>{await zoomBy(+b.dataset.z);settings()})}
  el.querySelectorAll("[data-a]").forEach(b=>b.onclick=()=>{const a=b.dataset.a;sheet.classList.remove("full");
    if(a=="back"){document.removeEventListener("keydown",key);back()}else if(a=="notes")notes();else if(a=="quick")quick();else if(a=="set")!sheet.hidden&&sheet.querySelector("[data-br]")?sheet.hidden=true:settings();
    else if(a=="toc")contents();
    else if(a=="mark"){s.marks.unshift({id:Date.now().toString(36),...where()});save();list("Bookmarks",s.marks,"")}
    else{sheet.hidden=false;sheet.innerHTML=`<h3>Search</h3><form><input placeholder="Word or phrase" required><button>Search</button></form>`;const fm=sheet.querySelector("form");fm.querySelector("input").focus();fm.onsubmit=async e=>{e.preventDefault();const t=fm.querySelector("input").value.toLowerCase();sheet.innerHTML="<p>Searching…</p>";list("Results",await find(t),"Nothing found.")}}});
  function key(e){if(!root.contains(el))return document.removeEventListener("keydown",key);if(e.target.tagName=="INPUT")return;if(["ArrowRight","PageDown"," "].includes(e.key))move(1);else if(["ArrowLeft","PageUp"].includes(e.key))move(-1)}
  if(s.wanted){const k=toc.find(t=>t.t.trim()===s.wanted);delete s.wanted;if(k)await view(k)}
  document.addEventListener("keydown",key);
  // Comme dans ReadEra : les barres se retirent d'elles-mêmes après l'ouverture.
  let touched=false;el.addEventListener("pointerdown",()=>touched=true);
  setTimeout(()=>{if(!touched&&sheet.hidden)el.classList.add("hide")},3000);
};
})();
