// Change the username/password in key.js:  node tools/set-password.js
const t=require('./common');
(async()=>{const raw=await t.unlock();
  const u=await t.ask('New username: '),p=await t.ask('New password: ',true);
  if(p!==await t.ask('Repeat it: ',true))return console.error('The passwords differ.');
  if(p.length<12)console.warn('Warning: short passwords can be guessed from a public repository.');
  const salt=t.c.getRandomValues(new Uint8Array(16)),iv=t.c.getRandomValues(new Uint8Array(12));
  const wrap=await t.c.subtle.encrypt({name:'AES-GCM',iv},await t.derive(u,p,salt),raw);
  t.write('key.js',`window.KEY=${JSON.stringify({salt:t.b64(salt),iv:t.b64(iv),wrap:t.b64(wrap)})};\n`);
  require('./make-sw');})();
