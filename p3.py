def edit(f,pairs):
    s=open(f).read()
    for a,b in pairs:
        assert a in s,(f,a); s=s.replace(a,b,1)
    open(f,'w').write(s)
edit('store.js',[
 ('init(h){hooks=h},','init(h){hooks=h;Sync.tools={seal,unseal,github,key:h.key}},\n  extras:[],'),
 ('const sha=(await github(c.repo,c.token).list("")).find(f=>f.name=="state.enc")?.sha||null;return !!(await KV.get("pending"))||sha!==((await KV.get("sha"))??null)',
  'const sig=signature(await github(c.repo,c.token).list(""));return !!(await KV.get("pending"))||sig!==((await KV.get("sha"))??"")'),
 ('let busy=false,timer,hooks,version=0;','let busy=false,timer,hooks,version=0;\nconst signature=top=>top.filter(f=>/\\.enc$/.test(f.name)).map(f=>f.name+f.sha).sort().join();'),
 ('const sha=!remote||JSON.stringify(clean(remote))!==text?await api.write("state.enc",await seal(key,te.encode(text)),st?.sha):st.sha;\n        await KV.set("sha",sha);',
  'if(!remote||JSON.stringify(clean(remote))!==text)await api.write("state.enc",await seal(key,te.encode(text)),st?.sha);\n        for(const extra of Sync.extras)await extra(api,key,report,Sync.tools,top);\n        await KV.set("sha",signature(await api.list("")));'),
])
edit('work.js',[('const c=await Sync.config();if(!c||!tools)return null;const a=api||tools.github(c.repo,c.token);','const c=await Sync.config();tools=Sync.tools;if(!c||!tools)return null;const a=api||tools.github(c.repo,c.token);')])
edit('app.js',[
 ('if(!same&&$("#view").hidden&&','if(!same&&!location.hash.startsWith("#work")&&$("#view").hidden&&'),
 ('if(v=="read")return read(id);','const m=$("main");m.classList.toggle("work",v=="work");if(v=="work"){close_();$$("header a").forEach(a=>a.toggleAttribute("aria-current",a.hash=="#work"));return Work.show(m,location.hash.slice(1).split("/").slice(1))}Work.leave();\n  if(v=="read")return read(id);'),
 ('<a class="tile" href="#library"><span>Library</span>','<a class="tile" href="#work"><span>Work</span><small>Tasks, projects and notes</small></a><a class="tile" href="#library"><span>Library</span>'),
])
edit('index.html',[
 ('<a href="#library">Library</a>','<a href="#work">Work</a><a href="#library">Library</a>'),
 ('<link rel="stylesheet" href="styles.css">','<link rel="stylesheet" href="styles.css">\n<link rel="stylesheet" href="vendor/katex.min.css">\n<link rel="stylesheet" href="work.css">'),
 ('<script src="app.js"></script>','<script src="vendor/editor.min.js"></script>\n<script src="work.js"></script>\n<script src="app.js"></script>'),
])
edit('tools/make-sw.js',[("'reader.js',","'reader.js','work.js','work.css',")])
