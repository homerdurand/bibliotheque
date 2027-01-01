// New encryption key AND password: re-encrypts data.js and pages/.  node tools/rotate-key.js
// Afterwards: redeploy, delete state.enc, work.enc, books/ and work-files/ in the data repo, then sync from your main device.
const fs=require('fs'),path=require('path'),t=require('./common');
(async()=>{const oldKey=await t.contentKey(await t.unlock());
  const u=await t.ask('New username: '),p=await t.ask('New password: ',true);
  if(p!==await t.ask('Repeat it: ',true))return console.error('The passwords differ.');
  if(p.length<12)return console.error('Use at least 12 characters.');
  const raw=t.c.getRandomValues(new Uint8Array(32)),key=await t.contentKey(raw),out={};
  const files=['data.js',...fs.readdirSync(path.join(__dirname,'..','pages')).map(f=>'pages/'+f)];
  for(const f of files){const src=t.read(f),head=src.slice(0,src.indexOf('=')+1);out[f]=head+await t.seal(key,await t.unseal(oldKey,t.jsonOf(src)))+';\n'}
  const salt=t.c.getRandomValues(new Uint8Array(16)),iv=t.c.getRandomValues(new Uint8Array(12));
  const wrap=await t.c.subtle.encrypt({name:'AES-GCM',iv},await t.derive(u,p,salt),raw);
  out['key.js']=`window.KEY=${JSON.stringify({salt:t.b64(salt),iv:t.b64(iv),wrap:t.b64(wrap)})};\n`;
  for(const[f,text]of Object.entries(out))t.write(f,text);require('./make-sw');})();
