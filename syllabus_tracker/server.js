// Zero-dependency multi-user server. Accounts: scrypt-hashed passwords, HttpOnly session cookies. Storage: one JSON file per user under DATA_DIR.
// Legacy unauthenticated /api/state (single shared data.json) keeps working for the already-installed old app unless LEGACY_API=off.
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),merge=require('./public/merge.js');
const PORT=process.env.PORT||3000,DIR=process.env.DATA_DIR||path.join(__dirname,'userdata'),PUB=path.join(__dirname,'public'),LEG=process.env.LEGACY_FILE||path.join(__dirname,'data.json');
const UD=path.join(DIR,'users');fs.mkdirSync(UD,{recursive:true});
const T={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.png':'image/png','.webmanifest':'application/manifest+json'};
const rd=(f,d)=>{try{return JSON.parse(fs.readFileSync(f))}catch(e){return d}},wr=(f,o)=>{fs.writeFileSync(f+'.tmp',JSON.stringify(o));fs.renameSync(f+'.tmp',f)};
const IDX=path.join(DIR,'accounts.json'),SES=path.join(DIR,'sessions.json');let acc=rd(IDX,{}),ses=rd(SES,{});
const h=t=>crypto.createHash('sha256').update(t).digest('hex'),J=(s,c,o,x)=>{s.writeHead(c,{'content-type':'application/json','cache-control':'no-store',...(x||{})});s.end(JSON.stringify(o))};
const tries={};const limited=k=>{const n=Date.now();tries[k]=(tries[k]||[]).filter(t=>n-t<6e4);return tries[k].length>=8};
function hash(pw,salt){return crypto.scryptSync(pw,salt,64).toString('hex')}
const uf=id=>path.join(UD,id+'.json'),blank=(name)=>({v:2,u:Date.now(),profile:{name,email:'',u:Date.now()},settings:{u:0,hours:[2,3,3,3,3,3,2],start:'18:00',end:'22:30',session:50,brk:10,unav:[],theme:'',pf:25,pb:5},subjects:[],hist:[],done:{},plan:{u:0,sessions:[]}});
function sess(q){const m=/(?:^|;\s*)sid=([a-f0-9]+)/.exec(q.headers.cookie||'');if(!m)return null;const s=ses[h(m[1])];if(!s||s.exp<Date.now())return null;return s}
function body(q,cb){let b='';q.on('data',d=>{b+=d;if(b.length>5e6)q.destroy()});q.on('end',()=>{try{cb(JSON.parse(b||'{}'))}catch(e){cb(null)}})}
function login(s,q,uid,name){const tok=crypto.randomBytes(32).toString('hex');ses[h(tok)]={uid,exp:Date.now()+30*864e5};wr(SES,ses);
 const sec=(q.headers['x-forwarded-proto']||'')=='https'||q.socket.encrypted?'; Secure':'';J(s,200,{username:uid,name},{'set-cookie':`sid=${tok}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${sec}`})}
http.createServer((q,s)=>{const u=new URL(q.url,'http://x');
 if(u.pathname.startsWith('/api/')){
  if(q.method!='GET'&&q.headers.origin&&new URL(q.headers.origin).host!=q.headers.host)return J(s,403,{error:'bad origin'});
  const ss=sess(q),P=u.pathname;
  if(P=='/api/state'&&!ss){ // legacy single-user compatibility
   if(process.env.LEGACY_API=='off')return J(s,401,{error:'login required'});
   if(q.method=='GET')return J(s,200,rd(LEG,{ts:0}));
   if(q.method=='PUT')return body(q,n=>{if(!n)return J(s,400,{});const o=rd(LEG,{ts:0}),r=(n.ts||0)>=(o.ts||0)?n:o;wr(LEG,r);J(s,200,r)});}
  if(P=='/api/register'&&q.method=='POST')return body(q,b=>{if(!b)return J(s,400,{error:'bad request'});const un=String(b.username||'').toLowerCase(),pw=String(b.password||'');
   if(limited('r'+q.socket.remoteAddress))return J(s,429,{error:'too many attempts'});tries['r'+q.socket.remoteAddress].push(Date.now());
   if(!/^[a-z0-9_.-]{3,32}$/.test(un))return J(s,400,{error:'Username: 3-32 letters, numbers, . _ -'});if(pw.length<8)return J(s,400,{error:'Password must be at least 8 characters'});
   if(acc[un])return J(s,409,{error:'Username already taken'});const id=crypto.randomBytes(12).toString('hex'),salt=crypto.randomBytes(16).toString('hex'),name=String(b.name||un).slice(0,60);
   acc[un]={id,salt,hash:hash(pw,salt),name,created:Date.now()};wr(IDX,acc);wr(uf(id),{rev:1,doc:blank(name)});login(s,q,un,name)});
  if(P=='/api/login'&&q.method=='POST')return body(q,b=>{if(!b)return J(s,400,{});const un=String(b.username||'').toLowerCase(),k='l'+un+q.socket.remoteAddress;if(limited(k))return J(s,429,{error:'Too many attempts, wait a minute'});
   const a=acc[un],ok=a&&crypto.timingSafeEqual(Buffer.from(hash(String(b.password||''),a.salt)),Buffer.from(a.hash));if(!ok){tries[k].push(Date.now());return J(s,401,{error:'Wrong username or password'})}login(s,q,un,a.name)});
  if(!ss)return J(s,401,{error:'login required'});
  const un=ss.uid,a=acc[un];if(!a){return J(s,401,{error:'login required'})}
  if(P=='/api/me')return J(s,200,{username:un,name:a.name});
  if(P=='/api/logout'&&q.method=='POST'){const m=/sid=([a-f0-9]+)/.exec(q.headers.cookie);delete ses[h(m[1])];wr(SES,ses);return J(s,200,{ok:1},{'set-cookie':'sid=; HttpOnly; Path=/; Max-Age=0'})}
  if(P=='/api/state'){const f=uf(a.id);
   if(q.method=='GET'){const r=rd(f,{rev:0,doc:blank(a.name)});return J(s,200,u.searchParams.get('rev')==r.rev?{same:1,rev:r.rev}:r)}
   if(q.method=='PUT')return body(q,b=>{if(!b||!b.doc)return J(s,400,{});const r=rd(f,{rev:0,doc:null}),m=merge(r.doc,b.doc);const o={rev:r.rev+1,doc:m};wr(f,o);if(m.profile&&m.profile.name!=a.name){a.name=String(m.profile.name||un).slice(0,60);wr(IDX,acc)}J(s,200,o)})}
  if(P=='/api/password'&&q.method=='POST')return body(q,b=>{if(!b||!crypto.timingSafeEqual(Buffer.from(hash(String(b.old||''),a.salt)),Buffer.from(a.hash)))return J(s,403,{error:'Current password is wrong'});if(String(b.new||'').length<8)return J(s,400,{error:'Password must be at least 8 characters'});
   a.salt=crypto.randomBytes(16).toString('hex');a.hash=hash(b.new,a.salt);wr(IDX,acc);for(const k in ses)if(ses[k].uid==un)delete ses[k];wr(SES,ses);J(s,200,{ok:1},{'set-cookie':'sid=; HttpOnly; Path=/; Max-Age=0'})});
  if(P=='/api/account'&&q.method=='DELETE')return body(q,b=>{if(!b||!crypto.timingSafeEqual(Buffer.from(hash(String(b.password||''),a.salt)),Buffer.from(a.hash)))return J(s,403,{error:'Password is wrong'});try{fs.unlinkSync(uf(a.id))}catch(e){}delete acc[un];wr(IDX,acc);for(const k in ses)if(ses[k].uid==un)delete ses[k];wr(SES,ses);J(s,200,{ok:1},{'set-cookie':'sid=; HttpOnly; Path=/; Max-Age=0'})});
  return J(s,404,{error:'not found'})}
 let p=path.normalize(decodeURIComponent(u.pathname));if(p=='/'||p=='\\')p='/index.html';const f=path.join(PUB,p);
 if(!f.startsWith(PUB)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);return s.end('Not found')}
 s.writeHead(200,{'content-type':T[path.extname(f)]||'application/octet-stream','cache-control':'no-cache','x-content-type-options':'nosniff'});fs.createReadStream(f).pipe(s)
}).listen(PORT,()=>console.log('Study planner on http://localhost:'+PORT));
