// Multi-user server. Accounts: scrypt-hashed passwords, HttpOnly session cookies.
// Storage: Neon Postgres when DATABASE_URL is set, otherwise one JSON file per user under DATA_DIR.
// Legacy unauthenticated /api/state keeps working for the already-installed old app unless LEGACY_API=off.
const http=require('http'),fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto'),merge=require('./public/merge.js');

// Minimal .env / .env.local loader (does not override variables already set in process.env)
(function loadEnv(){
 for(const name of ['.env.local','.env']){
  try{
   const raw=fs.readFileSync(path.join(__dirname,name),'utf8');
   for(const line of raw.split(/\r?\n/)){
    const m=/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if(!m||process.env[m[1]]!==undefined)continue;
    process.env[m[1]]=m[2].replace(/^(['"])(.*)\1$/,'$2');
   }
  }catch(e){}
 }
})();

const PORT=process.env.PORT||3000,PUB=path.join(__dirname,'public'),LEG=process.env.LEGACY_FILE||path.join(__dirname,'data.json');
const DB_URL=(process.env.DATABASE_URL||'').trim();
const RT_URL=(process.env.NEON_REALTIME_URL||'').trim();
const RT_SECRET=(process.env.NEON_REALTIME_SECRET||'').trim();
let rtModPromise=null;
async function getRealtimeServer(){
 if(!RT_URL||!RT_SECRET||!DB_URL)return null;
 if(!rtModPromise){
  rtModPromise=(async()=>{
   const {createRealtime,rawSql}=await import('@neon/realtime/server');
   const db=decodeURIComponent(new URL(DB_URL).pathname.replace(/^\//,''))||'neondb';
   return{realtime:createRealtime({secret:RT_SECRET,db}),rawSql};
  })().catch(e=>{rtModPromise=null;throw e});
 }
 return rtModPromise;
}
const T={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.png':'image/png','.webmanifest':'application/manifest+json'};
const h=t=>crypto.createHash('sha256').update(t).digest('hex'),J=(s,c,o,x)=>{s.writeHead(c,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer',...(x||{})});s.end(JSON.stringify(o))};
const safeEq=(a,b)=>{const ba=Buffer.from(String(a||'')),bb=Buffer.from(String(b||''));return ba.length===bb.length&&crypto.timingSafeEqual(ba,bb)};
const isSecureReq=q=>(q.headers['x-forwarded-proto']||'')=='https'||!!(q.socket&&q.socket.encrypted);
const clearSidHeader=q=>`sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${isSecureReq(q)?'; Secure':''}`;
const DISPOSABLE_DOMAINS=new Set(['mailinator.com','tempmail.com','10minutemail.com','guerrillamail.com','yopmail.com','throwaway.email','trashmail.com','sharklasers.com','fakeinbox.com','dispostable.com','getnada.com','maildrop.cc']);
const isDisposableEmail=v=>isEmail(v)&&DISPOSABLE_DOMAINS.has(v.split('@')[1]);
const tries={};const limited=k=>{const n=Date.now();tries[k]=(tries[k]||[]).filter(t=>n-t<6e4);return tries[k].length>=8};
const clientIp=q=>String(q.headers['x-forwarded-for']||'').split(',')[0].trim()||q.socket.remoteAddress||'unknown';
function hash(pw,salt){return crypto.scryptSync(pw,salt,64).toString('hex')}
const blank=(name,email)=>({v:2,u:Date.now(),profile:{name,email:email||'',u:Date.now()},settings:{u:0,hours:[2,3,3,3,3,3,2],start:'18:00',end:'22:30',session:50,brk:10,unav:[],theme:'light',pf:25,pb:5},subjects:[],hist:[],done:{},plan:{u:0,sessions:[]}});
const isEmail=v=>/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)&&v.length<=120;
const isUsername=v=>/^[a-z0-9_.-]{3,32}$/.test(v);
const isValidId=v=>isUsername(v)||isEmail(v);
function normId(b){return String(b.username||b.email||'').trim().toLowerCase()}

// ---- Storage layer: Neon Postgres (when DATABASE_URL is set) or local JSON files ----
function createFileStore(){
 function resolveDataDir(){
  const preferred=process.env.DATA_DIR||path.join(__dirname,'userdata');
  try{fs.mkdirSync(path.join(preferred,'users'),{recursive:true});return preferred}
  catch(e){
   if(e&&(e.code==='EROFS'||e.code==='EACCES')&&!process.env.DATA_DIR){
    const fb=path.join(os.tmpdir(),'study-planner-userdata');
    fs.mkdirSync(path.join(fb,'users'),{recursive:true});
    console.warn('WARN: DATA_DIR is read-only; falling back to ephemeral '+fb+'. Set DATABASE_URL for persistent storage.');
    return fb;
   }
   throw e;
  }
 }
 const DIR=resolveDataDir(),UD=path.join(DIR,'users');
 const rd=(f,d)=>{try{return JSON.parse(fs.readFileSync(f,'utf8'))}catch(e){return d}};
 const wr=(f,o)=>{fs.writeFileSync(f+'.tmp',JSON.stringify(o));fs.renameSync(f+'.tmp',f)};
 const IDX=path.join(DIR,'accounts.json'),SES=path.join(DIR,'sessions.json'),RST=path.join(DIR,'resets.json');
 const uf=id=>path.join(UD,id+'.json');
 const acc=rd(IDX,{}),ses=rd(SES,{}),rst=rd(RST,{});
 return {
  mode:'file',
  async init(){},
  async getAccount(un){return acc[un]||null},
  async createAccount(un,a,doc){acc[un]=a;wr(IDX,acc);wr(uf(a.id),{rev:1,doc})},
  async updateAccountName(un,name){if(acc[un]){acc[un].name=name;wr(IDX,acc)}},
  async updateAccountPassword(un,salt,pwHash){
   if(acc[un]){acc[un].salt=salt;acc[un].hash=pwHash;wr(IDX,acc)}
   for(const k in ses)if(ses[k].uid===un)delete ses[k];
   wr(SES,ses);
  },
  async deleteAccount(un,id){
   try{fs.unlinkSync(uf(id))}catch(e){}
   delete acc[un];wr(IDX,acc);
   for(const k in ses)if(ses[k].uid===un)delete ses[k];
   wr(SES,ses);
  },
  async getSession(th){const s=ses[th];if(!s)return null;if(s.exp<Date.now()){delete ses[th];wr(SES,ses);return null}return s},
  async createSession(th,uid,exp){ses[th]={uid,exp};wr(SES,ses)},
  async deleteSession(th){if(ses[th]){delete ses[th];wr(SES,ses)}},
  async saveResetToken(uid,th,exp){
   for(const k in rst)if(rst[k].uid===uid)delete rst[k];
   rst[th]={uid,exp};wr(RST,rst);
  },
  async getResetToken(th,uid){
   const r=rst[th];
   if(!r||r.uid!==uid)return null;
   if(r.exp<Date.now()){delete rst[th];wr(RST,rst);return null}
   return r;
  },
  async consumeResetToken(uid){
   for(const k in rst)if(rst[k].uid===uid)delete rst[k];
   wr(RST,rst);
  },
  async getState(id,fallbackName){return rd(uf(id),{rev:0,doc:blank(fallbackName)})},
  async saveState(id,incomingDoc){
   const r=rd(uf(id),{rev:0,doc:null});
   const m=merge(r.doc,incomingDoc);
   const o={rev:r.rev+1,doc:m};
   wr(uf(id),o);
   return o;
  },
  async getLegacy(){return rd(LEG,{ts:0})},
  async saveLegacy(n){const o=rd(LEG,{ts:0}),r=(n.ts||0)>=(o.ts||0)?n:o;wr(LEG,r);return r}
 };
}

function createPgStore(connectionString){
 const {Pool}=require('pg');
 const isLocal=/localhost|127\.0\.0\.1/.test(connectionString);
 const pool=new Pool({
  connectionString,
  max:5,
  idleTimeoutMillis:15000,
  ssl:isLocal?false:(/sslmode=/.test(connectionString)?undefined:{rejectUnauthorized:false})
 });
 let initPromise=null;
 const ensureInit=()=>{
  if(!initPromise){
   initPromise=(async()=>{
    await pool.query(`
     CREATE TABLE IF NOT EXISTS accounts (
      username TEXT PRIMARY KEY,
      id TEXT UNIQUE NOT NULL,
      salt TEXT NOT NULL,
      hash TEXT NOT NULL,
      name TEXT NOT NULL,
      created BIGINT NOT NULL
     );
     CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      uid TEXT NOT NULL REFERENCES accounts(username) ON DELETE CASCADE,
      exp BIGINT NOT NULL
     );
     CREATE INDEX IF NOT EXISTS idx_sessions_uid ON sessions(uid);
     CREATE TABLE IF NOT EXISTS user_states (
      user_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      rev INTEGER NOT NULL DEFAULT 0,
      doc JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
     );
     CREATE TABLE IF NOT EXISTS legacy_state (
      id SMALLINT PRIMARY KEY DEFAULT 1,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
     );
     CREATE TABLE IF NOT EXISTS study_live_notes (
      id SERIAL PRIMARY KEY,
      uid TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
     );
     CREATE TABLE IF NOT EXISTS password_resets (
      token_hash TEXT PRIMARY KEY,
      uid TEXT NOT NULL REFERENCES accounts(username) ON DELETE CASCADE,
      exp BIGINT NOT NULL
     );
     CREATE INDEX IF NOT EXISTS idx_password_resets_uid ON password_resets(uid);
    `);
   })().catch(e=>{initPromise=null;throw e});
  }
  return initPromise;
 };
 return {
  mode:'postgres',
  init:ensureInit,
  async getAccount(un){
   await ensureInit();
   const {rows}=await pool.query('SELECT id,salt,hash,name,created FROM accounts WHERE username=$1',[un]);
   if(!rows.length)return null;
   return{...rows[0],created:Number(rows[0].created)};
  },
  async createAccount(un,a,doc){
   await ensureInit();
   const c=await pool.connect();
   try{
    await c.query('BEGIN');
    await c.query('INSERT INTO accounts (username,id,salt,hash,name,created) VALUES ($1,$2,$3,$4,$5,$6)',[un,a.id,a.salt,a.hash,a.name,a.created]);
    await c.query('INSERT INTO user_states (user_id,rev,doc) VALUES ($1,1,$2)',[a.id,JSON.stringify(doc)]);
    await c.query('COMMIT');
   }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
  },
  async updateAccountName(un,name){
   await ensureInit();
   await pool.query('UPDATE accounts SET name=$2 WHERE username=$1',[un,name]);
  },
  async updateAccountPassword(un,salt,pwHash){
   await ensureInit();
   const c=await pool.connect();
   try{
    await c.query('BEGIN');
    await c.query('UPDATE accounts SET salt=$2,hash=$3 WHERE username=$1',[un,salt,pwHash]);
    await c.query('DELETE FROM sessions WHERE uid=$1',[un]);
    await c.query('COMMIT');
   }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
  },
  async deleteAccount(un){
   await ensureInit();
   await pool.query('DELETE FROM accounts WHERE username=$1',[un]);
  },
  async getSession(th){
   await ensureInit();
   const {rows}=await pool.query('SELECT uid,exp FROM sessions WHERE token_hash=$1',[th]);
   if(!rows.length)return null;
   const exp=Number(rows[0].exp);
   if(exp<Date.now()){await pool.query('DELETE FROM sessions WHERE token_hash=$1',[th]).catch(()=>{});return null}
   return{uid:rows[0].uid,exp};
  },
  async createSession(th,uid,exp){
   await ensureInit();
   await pool.query('INSERT INTO sessions (token_hash,uid,exp) VALUES ($1,$2,$3)',[th,uid,exp]);
  },
  async deleteSession(th){
   await ensureInit();
   await pool.query('DELETE FROM sessions WHERE token_hash=$1',[th]);
  },
  async saveResetToken(uid,th,exp){
   await ensureInit();
   const c=await pool.connect();
   try{
    await c.query('BEGIN');
    await c.query('DELETE FROM password_resets WHERE uid=$1',[uid]);
    await c.query('INSERT INTO password_resets (token_hash,uid,exp) VALUES ($1,$2,$3)',[th,uid,exp]);
    await c.query('COMMIT');
   }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
  },
  async getResetToken(th,uid){
   await ensureInit();
   const {rows}=await pool.query('SELECT uid,exp FROM password_resets WHERE token_hash=$1 AND uid=$2',[th,uid]);
   if(!rows.length)return null;
   const exp=Number(rows[0].exp);
   if(exp<Date.now()){await pool.query('DELETE FROM password_resets WHERE token_hash=$1',[th]).catch(()=>{});return null}
   return{uid:rows[0].uid,exp};
  },
  async consumeResetToken(uid){
   await ensureInit();
   await pool.query('DELETE FROM password_resets WHERE uid=$1',[uid]);
  },
  async getState(id,fallbackName){
   await ensureInit();
   const {rows}=await pool.query('SELECT rev,doc FROM user_states WHERE user_id=$1',[id]);
   if(!rows.length)return{rev:0,doc:blank(fallbackName)};
   return{rev:Number(rows[0].rev),doc:rows[0].doc};
  },
  async saveState(id,incomingDoc){
   await ensureInit();
   const c=await pool.connect();
   try{
    await c.query('BEGIN');
    const {rows}=await c.query('SELECT rev,doc FROM user_states WHERE user_id=$1 FOR UPDATE',[id]);
    const r=rows.length?{rev:Number(rows[0].rev),doc:rows[0].doc}:{rev:0,doc:null};
    const m=merge(r.doc,incomingDoc);
    const o={rev:r.rev+1,doc:m};
    await c.query(
     `INSERT INTO user_states (user_id,rev,doc,updated_at) VALUES ($1,$2,$3,NOW())
      ON CONFLICT (user_id) DO UPDATE SET rev=$2,doc=$3,updated_at=NOW()`,
     [id,o.rev,JSON.stringify(o.doc)]
    );
    await c.query('COMMIT');
    return o;
   }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
  },
  async getLegacy(){
   await ensureInit();
   const {rows}=await pool.query('SELECT data FROM legacy_state WHERE id=1');
   return rows.length?rows[0].data:{ts:0};
  },
  async saveLegacy(n){
   await ensureInit();
   const c=await pool.connect();
   try{
    await c.query('BEGIN');
    const {rows}=await c.query('SELECT data FROM legacy_state WHERE id=1 FOR UPDATE');
    const o=rows.length?rows[0].data:{ts:0};
    const r=(n.ts||0)>=(o.ts||0)?n:o;
    await c.query(
     `INSERT INTO legacy_state (id,data,updated_at) VALUES (1,$1,NOW())
      ON CONFLICT (id) DO UPDATE SET data=$1,updated_at=NOW()`,
     [JSON.stringify(r)]
    );
    await c.query('COMMIT');
    return r;
   }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
  },
  async addLiveNote(uid,noteBody){
   await ensureInit();
   const {rows}=await pool.query(
    'INSERT INTO study_live_notes (uid,body) VALUES ($1,$2) RETURNING id,pg_current_xact_id()::text AS txid',
    [uid,noteBody]
   );
   return{kind:'committed',id:Number(rows[0].id),txid:rows[0].txid};
  }
 };
}

const store=DB_URL?createPgStore(DB_URL):createFileStore();

async function sess(q){
 const m=/(?:^|;\s*)sid=([a-f0-9]+)/.exec(q.headers.cookie||'');
 if(!m)return null;
 return store.getSession(h(m[1]));
}
function body(q){
 return new Promise(resolve=>{
  if(q.body!=null){
   if(typeof q.body==='object'&&!Buffer.isBuffer(q.body))return resolve(q.body);
   try{return resolve(JSON.parse(Buffer.isBuffer(q.body)?q.body.toString('utf8'):String(q.body)||'{}'))}catch(e){return resolve(null)}
  }
  let b='',done=false;const fin=v=>{if(!done){done=true;resolve(v)}};
  q.on('data',d=>{b+=d;if(b.length>5e6){q.destroy();fin(null)}});
  q.on('error',()=>fin(null));
  q.on('end',()=>{try{fin(JSON.parse(b||'{}'))}catch(e){fin(null)}});
 });
}
function checkOrigin(q){
 if(q.method==='GET'||!q.headers.origin)return true;
 const expected=String(q.headers['x-forwarded-host']||q.headers.host||'').split(',')[0].trim();
 if(!expected)return true;
 try{return new URL(q.headers.origin).host===expected}catch(e){return false}
}
async function sendResetEmail(to,code){
 const key=(process.env.RESEND_API_KEY||'').trim();
 if(!key)return false;
 const from=(process.env.MAIL_FROM||process.env.RESEND_FROM||'Study Planner <onboarding@resend.dev>').trim();
 const ctl=typeof AbortController!='undefined'?new AbortController():null;
 const tid=ctl?setTimeout(()=>ctl.abort(),10000):null;
 try{
  const res=await fetch('https://api.resend.com/emails',{
   method:'POST',
   headers:{authorization:'Bearer '+key,'content-type':'application/json'},
   ...(ctl?{signal:ctl.signal}:{}),
   body:JSON.stringify({
    from,
    to:[to],
    subject:'Your Study Planner password reset code',
    text:`Your Study Planner password reset code is: ${code}\n\nThis code expires in 15 minutes. If you did not request a reset, you can safely ignore this email.`,
    html:`<div style="font-family:system-ui,-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#111827"><h2 style="margin:0 0 8px">Reset your password</h2><p style="margin:0 0 16px;color:#374151">Use this 6-digit code to reset your Study Planner password:</p><div style="font-size:32px;font-weight:700;letter-spacing:6px;background:#eef2ff;color:#3730a3;padding:14px 18px;border-radius:10px;text-align:center;margin-bottom:16px">${code}</div><p style="margin:0;font-size:13px;color:#6b7280">This code expires in 15 minutes. If you didn&rsquo;t request this, you can safely ignore this email.</p></div>`
   })
  });
  if(!res.ok){
   const msg=await res.text().catch(()=>'');
   console.error(`[RESEND] Email send failed (${res.status}): ${msg.slice(0,240)}`);
   const err=new Error('Could not send reset email right now. Please try again later.');
   err.status=502;
   throw err;
  }
  return true;
 }finally{if(tid)clearTimeout(tid)}
}
async function login(s,q,uid,name){
 const tok=crypto.randomBytes(32).toString('hex');
 await store.createSession(h(tok),uid,Date.now()+30*864e5);
 const sec=isSecureReq(q)?'; Secure':'';
 J(s,200,{username:uid,name},{'set-cookie':`sid=${tok}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${sec}`});
}
async function handle(q,s){
 try{
  const u=new URL(q.url,'http://x');
  if(u.pathname.startsWith('/api/')){
   if(!checkOrigin(q))return J(s,403,{error:'Request blocked: origin mismatch'});
   const ss=await sess(q),P=u.pathname;
   if(P=='/api/health'&&q.method=='GET')return J(s,200,{ok:1,storage:store.mode});
   if(P=='/api/state'&&!ss){ // legacy single-user compatibility
    if(process.env.LEGACY_API=='off')return J(s,401,{error:'login required'});
    if(/(?:^|;\s*)sid=/.test(q.headers.cookie||''))return J(s,401,{error:'login required'});
    if(q.method=='GET')return J(s,200,await store.getLegacy());
    if(q.method=='PUT'){const n=await body(q);if(!n)return J(s,400,{error:'Invalid JSON payload'});if(n.doc)return J(s,401,{error:'login required'});return J(s,200,await store.saveLegacy(n))}
   }
   if(P=='/api/register'&&q.method=='POST'){
    const b=await body(q);
    if(!b||typeof b!=='object')return J(s,400,{error:'Invalid JSON request body. Please refresh and try again.'});
    const un=normId(b),pw=String(b.password||''),ip=clientIp(q);
    if(limited('r'+ip))return J(s,429,{error:'Too many registration attempts. Please wait a minute.'});
    if(!un)return J(s,400,{error:'Please enter a username or email address.'});
    if(!isValidId(un))return J(s,400,{error:un.includes('@')?'Invalid email format. Please check your email address.':'Username must be 3-32 characters (letters, numbers, . _ -) or a valid email.'});
    if(isDisposableEmail(un))return J(s,400,{error:'Disposable or temporary email addresses are not allowed. Please use a real email address.'});
    if(!pw)return J(s,400,{error:'Please enter a password.'});
    if(pw.length<8)return J(s,400,{error:'Password must be at least 8 characters long.'});
    if(await store.getAccount(un)){tries['r'+ip].push(Date.now());return J(s,409,{error:un.includes('@')?'This email is already registered. Try signing in instead.':'This username is already taken. Choose another or sign in.'})}
    tries['r'+ip].push(Date.now());
    const id=crypto.randomBytes(12).toString('hex'),salt=crypto.randomBytes(16).toString('hex'),name=String(b.name||'').trim().slice(0,60)||un.split('@')[0];
    const email=isEmail(un)?un:String(b.email||'').trim().toLowerCase();
    try{
     await store.createAccount(un,{id,salt,hash:hash(pw,salt),name,created:Date.now()},blank(name,isEmail(email)?email:''));
    }catch(e){
     if(e&&e.code==='23505')return J(s,409,{error:un.includes('@')?'This email is already registered. Try signing in instead.':'This username is already taken. Choose another or sign in.'});
     throw e;
    }
    return login(s,q,un,name);
   }
   if(P=='/api/login'&&q.method=='POST'){
    const b=await body(q);
    if(!b||typeof b!=='object')return J(s,400,{error:'Invalid JSON request body. Please refresh and try again.'});
    const un=normId(b),pw=String(b.password||''),k='l'+un+clientIp(q);
    if(!un)return J(s,400,{error:'Please enter your username or email address.'});
    if(!pw)return J(s,400,{error:'Please enter your password.'});
    if(limited(k))return J(s,429,{error:'Too many failed attempts. Please wait a minute.'});
    const a=await store.getAccount(un),ok=a&&safeEq(hash(pw,a.salt),a.hash);
    if(!ok){tries[k].push(Date.now());return J(s,401,{error:'Incorrect username/email or password.'})}
    delete tries[k];
    return login(s,q,un,a.name);
   }
   if(P=='/api/forgot-password'&&q.method=='POST'){
    const b=await body(q);
    if(!b||typeof b!=='object')return J(s,400,{error:'Invalid JSON request body.'});
    const un=normId(b),ip=clientIp(q);
    if(!un)return J(s,400,{error:'Please enter your username or email address.'});
    if(limited('f'+ip)||limited('fu'+un))return J(s,429,{error:'Too many reset requests. Please wait a minute and try again.'});
    const hasResend=!!(process.env.RESEND_API_KEY||'').trim();
    const isProd=process.env.NODE_ENV==='production'||!!process.env.VERCEL;
    const allowDev=process.env.ALLOW_DEV_RESET_CODE==='1'||!isProd;
    if(!hasResend&&!allowDev){
     return J(s,503,{error:'Password reset email is not configured on this server yet. Please set RESEND_API_KEY in Vercel Environment Variables.'});
    }
    tries['f'+ip].push(Date.now());
    tries['fu'+un].push(Date.now());
    const a=await store.getAccount(un);
    let devCode;
    if(a){
     const code=String(crypto.randomInt(100000,1000000));
     await store.saveResetToken(un,h(un+':'+code),Date.now()+15*60*1000);
     const st=isEmail(un)?null:await store.getState(a.id,a.name);
     const recipient=isEmail(un)?un:(st&&st.doc&&st.doc.profile&&isEmail(st.doc.profile.email)?st.doc.profile.email:'');
     if(hasResend&&recipient){
      try{await sendResetEmail(recipient,code)}
      catch(e){return J(s,e&&e.status||502,{error:e&&e.status?e.message:'Could not send reset email right now. Please try again later.'})}
     }else if(allowDev){
      devCode=code;
      console.log(`[PASSWORD RESET DEV] code for ${un}: ${code}`);
     }else{
      console.warn(`[PASSWORD RESET] No email address on file for account ${un}`);
     }
    }
    return J(s,200,{
     ok:1,
     message:'If an account matches that email or username, a 6-digit reset code has been sent (valid for 15 minutes).',
     ...(devCode?{devCode}:{})
    });
   }
   if(P=='/api/reset-password'&&q.method=='POST'){
    const b=await body(q);
    if(!b||typeof b!=='object')return J(s,400,{error:'Invalid JSON request body.'});
    const un=normId(b),code=String(b.code||'').trim(),pw=String(b.password||b.newPassword||''),k='rp'+un+clientIp(q);
    if(!un)return J(s,400,{error:'Please enter your username or email address.'});
    if(!/^\d{6}$/.test(code))return J(s,400,{error:'Please enter the 6-digit reset code.'});
    if(!pw||pw.length<8)return J(s,400,{error:'New password must be at least 8 characters long.'});
    if(limited(k))return J(s,429,{error:'Too many invalid reset attempts. Please wait a minute.'});
    const tok=await store.getResetToken(h(un+':'+code),un);
    if(!tok){tries[k].push(Date.now());return J(s,400,{error:'Invalid or expired reset code. Request a new code and try again.'})}
    const a=await store.getAccount(un);
    if(!a)return J(s,400,{error:'Invalid or expired reset code. Request a new code and try again.'});
    const salt=crypto.randomBytes(16).toString('hex');
    await store.updateAccountPassword(un,salt,hash(pw,salt));
    await store.consumeResetToken(un);
    return J(s,200,{ok:1,message:'Password updated! Sign in with your new password.'},{'set-cookie':clearSidHeader(q)});
   }
   if(!ss)return J(s,401,{error:'login required'});
   const un=ss.uid,a=await store.getAccount(un);
   if(!a)return J(s,401,{error:'login required'});
   if(P=='/api/me')return J(s,200,{username:un,name:a.name});
   if(P=='/api/realtime/notes/live'&&q.method=='POST'){
    const rt=await getRealtimeServer();
    if(!rt)return J(s,503,{error:'Neon Realtime is not configured on this server.'});
    const query=rt.rawSql('SELECT id,uid,body,created_at FROM study_live_notes WHERE uid = $1 ORDER BY id DESC LIMIT 20',[un]);
    const sealed=await rt.realtime.seal({query});
    return J(s,200,{url:RT_URL,...sealed});
   }
   if(P=='/api/realtime/notes'&&q.method=='POST'){
    if(!store.addLiveNote)return J(s,503,{error:'Postgres storage is required for live notes.'});
    const b=await body(q);
    const text=String(b&&b.body||'').trim().slice(0,500);
    if(!text)return J(s,400,{error:'Note body is required.'});
    const res=await store.addLiveNote(un,text);
    return J(s,200,res);
   }
   if(P=='/api/logout'&&q.method=='POST'){
    const m=/sid=([a-f0-9]+)/.exec(q.headers.cookie||'');
    if(m)await store.deleteSession(h(m[1]));
    return J(s,200,{ok:1},{'set-cookie':clearSidHeader(q)});
   }
   if(P=='/api/state'){
    if(q.method=='GET'){const r=await store.getState(a.id,a.name);return J(s,200,u.searchParams.get('rev')==r.rev?{same:1,rev:r.rev}:r)}
    if(q.method=='PUT'){
     const b=await body(q);
     if(!b||!b.doc)return J(s,400,{error:'Missing document payload'});
     const o=await store.saveState(a.id,b.doc);
     if(o.doc&&o.doc.profile&&o.doc.profile.name!=a.name){
      a.name=String(o.doc.profile.name||un).slice(0,60);
      await store.updateAccountName(un,a.name);
     }
     return J(s,200,o);
    }
   }
   if(P=='/api/password'&&q.method=='POST'){
    const b=await body(q);
    if(!b||!safeEq(hash(String(b.old||''),a.salt),a.hash))return J(s,403,{error:'Current password is wrong'});
    if(String(b.new||'').length<8)return J(s,400,{error:'Password must be at least 8 characters'});
    const salt=crypto.randomBytes(16).toString('hex');
    await store.updateAccountPassword(un,salt,hash(b.new,salt));
    return J(s,200,{ok:1},{'set-cookie':clearSidHeader(q)});
   }
   if(P=='/api/account'&&q.method=='DELETE'){
    const b=await body(q);
    if(!b||!safeEq(hash(String(b.password||''),a.salt),a.hash))return J(s,403,{error:'Password is wrong'});
    await store.deleteAccount(un,a.id);
    return J(s,200,{ok:1},{'set-cookie':clearSidHeader(q)});
   }
   return J(s,404,{error:'not found'});
  }
  let p=path.normalize(decodeURIComponent(u.pathname));if(p=='/'||p=='\\')p='/index.html';const f=path.join(PUB,p);
  if(!f.startsWith(PUB)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);return s.end('Not found')}
  s.writeHead(200,{'content-type':T[path.extname(f)]||'application/octet-stream','cache-control':'no-cache','x-content-type-options':'nosniff'});fs.createReadStream(f).pipe(s);
 }catch(e){console.error('Server error:',e&&e.message||e);if(!s.headersSent)J(s,500,{error:'Server temporarily unavailable. Please try again.'})}
}
http.createServer(handle).listen(PORT,()=>console.log(`Study planner on http://localhost:${PORT} (storage: ${store.mode})`));
module.exports=handle;
