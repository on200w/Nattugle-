import fs from 'fs';
const ub=process.argv[2], out=process.argv[3];
const {builtinScriptlets}=await import(ub+'/src/js/resources/scriptlets.js');
const m=(await import(ub+'/src/js/redirect-resources.js')).default;
const b=s=>Buffer.from(s).toString('base64');
const r=[]; const seen=new Set();
for(const s of builtinScriptlets){
  const n=s.name; const e={name:n,aliases:(s.aliases||[]).filter(a=>a!==n),kind:{mime:n.endsWith('.fn')?'fn/javascript':'application/javascript'},content:b(s.fn.toString()),dependencies:s.dependencies||[]};
  if(s.requiresTrust) e.permission=1;
  [n,...e.aliases].forEach(x=>seen.add(x)); r.push(e);
}
const mt={js:'application/javascript',gif:'image/gif',png:'image/png',html:'text/html',mp3:'audio/mp3',mp4:'video/mp4',txt:'text/plain',xml:'text/xml',css:'text/css',json:'application/json'};
for(const [n,p] of m){
  if(p.params) continue;
  const f=ub+'/src/web_accessible_resources/'+n; if(!fs.existsSync(f)) continue;
  const al=(p.alias?[].concat(p.alias):[]).filter(a=>!seen.has(a)); if(seen.has(n)) continue;
  [n,...al].forEach(x=>seen.add(x));
  r.push({name:n,aliases:al,kind:{mime:mt[n.split('.').pop()]||'text/plain'},content:fs.readFileSync(f).toString('base64')});
}
fs.writeFileSync(out,JSON.stringify(r)); console.log(r.length);
