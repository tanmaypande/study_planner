// Zero-dependency Node server: serves /public and syncs progress via /api/state (JSON file, last-write-wins by ts).
const http=require('http'),fs=require('fs'),path=require('path');
const PORT=process.env.PORT||3000,DB=path.join(__dirname,'data.json'),PUB=path.join(__dirname,'public'),TOKEN=process.env.SYNC_TOKEN||'';
const T={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
http.createServer((q,s)=>{const u=new URL(q.url,'http://x');
 if(u.pathname==='/api/state'){ if(TOKEN&&q.headers['x-token']!==TOKEN){s.writeHead(401);return s.end()}
  if(q.method==='GET'){s.writeHead(200,{'content-type':'application/json'});return s.end(fs.existsSync(DB)?fs.readFileSync(DB):'{"ts":0}')}
  if(q.method==='PUT'){let b='';q.on('data',d=>{b+=d;if(b.length>5e6)q.destroy()});q.on('end',()=>{try{const n=JSON.parse(b),o=fs.existsSync(DB)?JSON.parse(fs.readFileSync(DB)):{ts:0};
   const r=(n.ts||0)>=(o.ts||0)?n:o;fs.writeFileSync(DB+'.tmp',JSON.stringify(r));fs.renameSync(DB+'.tmp',DB);s.writeHead(200,{'content-type':'application/json'});s.end(JSON.stringify(r))}catch(e){s.writeHead(400);s.end()}});return}}
 let p=path.normalize(decodeURIComponent(u.pathname));if(p==='/'||p==='\\')p='/index.html';const f=path.join(PUB,p);
 if(!f.startsWith(PUB)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);return s.end('Not found')}
 s.writeHead(200,{'content-type':T[path.extname(f)]||'application/octet-stream','cache-control':'no-cache'});fs.createReadStream(f).pipe(s);
}).listen(PORT,()=>console.log('Tracker on http://localhost:'+PORT));
