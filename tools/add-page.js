// Add (or replace) a study page, encrypted, and list it in the catalog.
// node tools/add-page.js my-notes.html my-id "Title" "Author" "History/French history"
const fs=require('fs'),t=require('./common');
const [file,id,title,author,theme]=process.argv.slice(2);
if(!theme||!/^[a-z][a-z0-9_]*$/i.test(id)){console.error('Usage: node tools/add-page.js file.html id "Title" "Author" "Theme/Subtheme"  (id: letters, digits, _)');process.exit(1)}
(async()=>{const html=fs.readFileSync(file,'utf8'),key=await t.contentKey(await t.unlock());
  const data=JSON.parse(await t.unseal(key,t.jsonOf(t.read('data.js'))));
  const old=data.books.find(b=>b.id===id),entry={parts:[],cards:[],gen:-1,color:'#8b6f47',...old,id,title,author,theme,page:true};
  data.books=old?data.books.map(b=>b.id===id?entry:b):[...data.books,entry];
  t.write(`pages/${id}.js`,`window.PAGES.${id}=${await t.seal(key,html)};\n`);
  t.write('data.js',`window.DATA=${await t.seal(key,JSON.stringify(data))};\n`);
  require('./make-sw');})();
