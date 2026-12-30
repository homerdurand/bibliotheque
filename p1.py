r=open('reader.js').read()
def rep(a,b,n=1):
    global r; assert a in r,a; r=r.replace(a,b,n)
# table des matières : niveaux, images de couverture, métadonnées
rep('if(c>=0)toc.push({c,a,t:','if(c>=0)toc.push({c,a,l:base.l||0,t:')
a=r.index('  if(nav){const d=xml(');b=r.index('\n',r.index("if(!toc.length&&ncx)"))
r=r[:a]+'''  const depth=(e,tag)=>{let n=-1;for(;e;e=e.parentElement)if(e.localName==tag)n++;return Math.min(2,Math.max(0,n))};
  if(nav){const d=xml(await text(nav.href),"text/html");(d.querySelector('nav[*|type="toc"],nav')||d).querySelectorAll("a[href]").forEach(e=>entry(Object.assign(new String(nav.href),{l:depth(e,"ol")}),e.getAttribute("href"),e.textContent))}
  if(!toc.length&&ncx)xml(await text(ncx.href)).querySelectorAll("navPoint").forEach(e=>entry(Object.assign(new String(ncx.href),{l:depth(e,"navPoint")}),e.querySelector("content").getAttribute("src"),e.querySelector("navLabel").textContent));'''+r[b:]
rep('const p=path(base,p||base.split("/").pop())','') if False else None
rep('c=spine.indexOf(path(base,p||base.split("/").pop()))','c=spine.indexOf(path(String(base),p||String(base).split("/").pop()))')
rep('const tag=e.localName;','''const tag=e.localName;
      if(/^(img|table|td|th|div|p)$/.test(tag)){e.removeAttribute("width");e.removeAttribute("height")}''')
# liens internes conservés (sommaire du livre, notes de bas de page)
rep('else if(tag=="a")e.removeAttribute("href");','''else if(tag=="a"){const u=e.getAttribute("href");e.removeAttribute("href");if(u&&!/^[a-z]+:/i.test(u)){const[x,an]=u.split("#"),t=x?spine.indexOf(path(p,x)):i;if(t>=0)e.setAttribute("data-go",t+"#"+(an||""))}}''')
rep('window.Reader=async function(root,file,s,title,back,save){','''window.BookMeta=async function(file){
  const name=file.name.replace(/\\.\\w+$/,"");
  if(/\\.pdf$/i.test(file.name)){await load("vendor/pdf.worker.min.js");await load("vendor/pdf.min.js");
    const pdf=await pdfjsLib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false}).promise,m=(await pdf.getMetadata().catch(()=>({}))).info||{},o=await pdf.getOutline()||[];
    const pg=await pdf.getPage(1),v=pg.getViewport({scale:200/pg.getViewport({scale:1}).width}),cv=document.createElement("canvas");cv.width=v.width;cv.height=v.height;await pg.render({canvasContext:cv.getContext("2d"),viewport:v}).promise;
    return{title:m.Title?.trim()||name,author:m.Author?.trim()||"",parts:o.map(x=>x.title.trim()),cover:cv.toDataURL("image/jpeg",.7)}}
  const z=await JSZip.loadAsync(file),xml=t=>new DOMParser().parseFromString(t,"application/xml"),opf=xml(await z.file("META-INF/container.xml").async("string")).querySelector("rootfile").getAttribute("full-path"),o=xml(await z.file(opf).async("string"));
  const all=n=>[...o.getElementsByTagNameNS("*",n)],tag=n=>all(n)[0]?.textContent.trim()||"",items=all("item");
  const meta=all("meta").find(m=>m.getAttribute("name")=="cover")?.getAttribute("content");
  const it=items.find(i=>(i.getAttribute("properties")||"").includes("cover-image"))||items.find(i=>i.getAttribute("id")==meta)||items.find(i=>/cover/i.test(i.getAttribute("id"))&&/^image/.test(i.getAttribute("media-type")));
  let cover="";if(it)try{const img=new Image();img.src=`data:${it.getAttribute("media-type")};base64,`+await z.file(path(opf,it.getAttribute("href"))).async("base64");await img.decode();const cv=document.createElement("canvas");cv.width=200;cv.height=Math.round(200*img.height/img.width);cv.getContext("2d").drawImage(img,0,0,cv.width,cv.height);cover=cv.toDataURL("image/jpeg",.7)}catch(e){}
  const bk=await epub(file),top=bk.toc.filter(t=>!t.l),skip=/^(cover|title|copyright|contents|table of contents|couverture|sommaire|table des matières|dedication|also by|index|notes?)\\b/i;
  return{title:tag("title")||name,author:all("creator").map(e=>e.textContent.trim()).join(", "),parts:(top.length>2?top:bk.toc).map(t=>t.t).filter(t=>t&&!skip.test(t)),cover};
};

window.Reader=async function(root,file,s,title,back,save,start){''')
# menu placé à l'opposé de la sélection
rep('function choose(target,isNew){','''function choose(target,isNew,low){
    menu.classList.toggle("up",!!low);''')
rep('choose(a,false)})}','choose(a,false,true)})}')
rep('if(mk){const a=s.hl.find(x=>x.id==mk.dataset.hl);if(a)return choose(a,false)}','''if(mk){const a=s.hl.find(x=>x.id==mk.dataset.hl);if(a)return choose(a,false,e.clientY>stage.clientHeight*.5)}
      const ln=e.target.closest("[data-go]");if(ln){const[i,an]=ln.dataset.go.split("#");return go(+i,0,an)}''')
rep('if(b>a&&box.contains(r.commonAncestorContainer))choose({c,s:a,e:b,q:r.toString().replace(/\\s+/g," ").trim()},true)','if(b>a&&box.contains(r.commonAncestorContainer))choose({c,s:a,e:b,q:r.toString().replace(/\\s+/g," ").trim()},true,r.getBoundingClientRect().bottom>stage.clientHeight*.5)')
rep('if(r.length)choose({p:n,r,q:g.toString().replace(/\\s+/g," ").trim()},true)','if(r.length)choose({p:n,r,q:g.toString().replace(/\\s+/g," ").trim()},true,g.getRangeAt(0).getBoundingClientRect().bottom>innerHeight*.5)')
rep('choose(a,false)}},true);','choose(a,false,y>.5)}},true);')
# centrage : largeur de colonne exacte, rien ne déborde
rep('#c{${scrolling()?`padding:16px ${m}px 60px`:`height:${H-32}px;margin:16px ${m}px;column-width:${W-2*m}px;column-gap:${2*m}px;column-fill:auto`}}`;',
 '#c{overflow-wrap:break-word;${scrolling()?`padding:16px ${m}px 60px;max-width:46em;margin:0 auto`:`width:${W-2*m}px;height:${H-32}px;margin:16px ${m}px;column-width:${W-2*m}px;column-gap:${2*m}px;column-fill:auto`}}\n      #c *{max-width:100%!important;box-sizing:border-box}table{width:100%;table-layout:fixed}pre{white-space:pre-wrap}[data-go]{text-decoration:underline;cursor:pointer}`;')
rep('const W=stage.clientWidth,H=stage.clientHeight,m=cfg.margin;','const W=Math.floor(stage.clientWidth),H=Math.floor(stage.clientHeight),m=Math.max(cfg.margin,cfg.mode=="pages"?Math.ceil((W-760)/2):0);frame.style.width=W+"px";')
rep('const show=()=>{const m=cfg.margin,W=frame.clientWidth;','const show=()=>{const W=parseInt(frame.style.width);')
rep('pages=Math.max(1,Math.round((box.scrollWidth+2*m)/W));page=a?Math.floor((a.getBoundingClientRect().left-m)/W):','pages=Math.max(1,Math.round((box.scrollWidth+2*m)/W));page=a?Math.floor(a.getBoundingClientRect().left/W):')
rep('page=Math.floor((m.getBoundingClientRect().left-cfg.margin)/frame.clientWidth)','page=Math.floor(m.getBoundingClientRect().left/parseInt(frame.style.width))')
rep('wrap.append(cv,tint,layer);stage.replaceChildren(wrap);','wrap.append(cv,tint,layer);stage.replaceChildren(wrap);stage.scrollLeft=(vp.width-stage.clientWidth)/2;')
rep('s.pos={p:n};done();','s.pos={p:n};s.pct=Math.round(n/pdf.numPages*100);done();')
rep('s.pos={c,f};done()};','s.pos={c,f};s.pct=Math.round(pct*100);done()};')
rep('toc=[];for(const o of await pdf.getOutline()||[]){try{const d=typeof o.dest=="string"?await pdf.getDestination(o.dest):o.dest;toc.push({p:1+await pdf.getPageIndex(d[0]),t:o.title})}catch(e){}}',
'''toc=[];const walk=async(list,l)=>{for(const o of list){try{const d=typeof o.dest=="string"?await pdf.getDestination(o.dest):o.dest;toc.push({p:1+await pdf.getPageIndex(d[0]),t:o.title,l})}catch(e){}if(l<2)await walk(o.items||[],l+1)}};await walk(await pdf.getOutline()||[],0);''')
# sommaire plein écran avec chapitre courant
rep('else if(a=="toc")list("Contents",toc,"This file has no table of contents.");','else if(a=="toc")contents();')
rep('  const list=(head,items,empty)=>{','''  function contents(){const w=where(),at=toc.reduce((k,t,i)=>(isPdf?t.p<=w.p:t.c<=w.c)?i:k,-1);hideMenu();sheet.hidden=false;sheet.classList.add("full");
    sheet.innerHTML=`<div class="toc-head"><h3>Contents</h3><button data-x>✕</button></div><nav class="toc">${toc.map((t,i)=>`<a href="#" data-i="${i}" class="l${t.l||0}${i==at?" now":""}">${h(t.t)}${isPdf?`<small>${t.p}</small>`:""}</a>`).join("")||"<p>This file has no table of contents.</p>"}</nav>`;
    sheet.querySelector("[data-x]").onclick=()=>sheet.hidden=true;sheet.querySelectorAll("[data-i]").forEach(a=>a.onclick=e=>{e.preventDefault();sheet.hidden=true;view(toc[a.dataset.i])});sheet.querySelector(".now")?.scrollIntoView({block:"center"})}
  const list=(head,items,empty)=>{''')
rep('el.querySelectorAll("[data-a]").forEach(b=>b.onclick=()=>{const a=b.dataset.a;','el.querySelectorAll("[data-a]").forEach(b=>b.onclick=()=>{const a=b.dataset.a;sheet.classList.remove("full");')
rep('  document.addEventListener("keydown",key);\n  // Comme','''  if(start!=null&&toc[start])await view(toc[start]);
  document.addEventListener("keydown",key);
  // Comme''')
# HarmonyOS 2 : anciens moteurs
r=r.replace('await load("vendor/pdf.min.js")','await load("vendor/pdf.min.js")')
open('reader.js','w').write(r)
