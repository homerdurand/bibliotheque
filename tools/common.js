// Shared helpers: unlock the content key stored (wrapped) in key.js.
const fs=require('fs'),path=require('path'),readline=require('readline'),{webcrypto:c}=require('crypto');
const root=path.join(__dirname,'..'),enc=new TextEncoder();
const b64=b=>Buffer.from(b).toString('base64'),un=s=>Buffer.from(s,'base64');
const read=f=>fs.readFileSync(path.join(root,f),'utf8'),write=(f,t)=>fs.writeFileSync(path.join(root,f),t);
const jsonOf=t=>JSON.parse(t.slice(t.indexOf('=')+1).trim().replace(/;$/,''));
function ask(q,hidden){return new Promise(ok=>{const rl=readline.createInterface({input:process.stdin,output:process.stdout,terminal:true});process.stdout.write(q);if(hidden)rl._writeToOutput=()=>{};rl.question('',a=>{rl.close();if(hidden)process.stdout.write('\n');ok(a)})})}
async function derive(u,p,salt){const m=await c.subtle.importKey('raw',enc.encode(u.trim().toLowerCase()+'\n'+p),'PBKDF2',false,['deriveKey']);return c.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},m,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
async function unlock(){const u=await ask('Current username: '),p=await ask('Current password: ',true),k=jsonOf(read('key.js'));
  try{return new Uint8Array(await c.subtle.decrypt({name:'AES-GCM',iv:un(k.iv)},await derive(u,p,un(k.salt)),un(k.wrap)))}catch(e){console.error('Wrong username or password.');process.exit(1)}}
const contentKey=raw=>c.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
async function seal(key,text){const iv=c.getRandomValues(new Uint8Array(12));return JSON.stringify({iv:b64(iv),ct:b64(await c.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(text)))})}
const unseal=async(key,o)=>new TextDecoder().decode(await c.subtle.decrypt({name:'AES-GCM',iv:un(o.iv)},key,un(o.ct)));
module.exports={c,b64,read,write,jsonOf,ask,derive,unlock,contentKey,seal,unseal};
