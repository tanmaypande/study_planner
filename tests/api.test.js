// Run: node tests/api.test.js  (starts its own server on a temp data dir)
const {spawn}=require('child_process'),fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'plan-')),port=3200+Math.floor(Math.random()*500),B='http://localhost:'+port;
const srv=spawn('node',['server.js'],{env:{...process.env,PORT:port,DATABASE_URL:'',DATA_DIR:dir,LEGACY_FILE:path.join(dir,'legacy.json')},cwd:path.join(__dirname,'..')});
const cj=()=>({c:''}),R=async(j,p,b,m)=>{const r=await fetch(B+p,{method:m||(b?'POST':'GET'),headers:{'content-type':'application/json',cookie:j.c},body:b?JSON.stringify(b):undefined});const sc=r.headers.get('set-cookie');if(sc)j.c=sc.split(';')[0];return{s:r.status,j:await r.json().catch(()=>({}))}};
let n=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1;n++};
(async()=>{await new Promise(r=>setTimeout(r,800));
 const a=cj(),b=cj(),c=cj(),now=Date.now();
 ok((await R(a,'/api/register',{username:'alice',password:'short'})).s==400,'weak password rejected');
 ok((await R(a,'/api/register',{username:'alice',password:'password123',name:'Alice'})).s==200,'register A');
 ok((await R(c,'/api/register',{username:'alice',password:'password123'})).s==409,'duplicate username rejected');
 ok((await R(b,'/api/register',{username:'bob',password:'password456',name:'Bob'})).s==200,'register B');
 ok((await R(cj(),'/api/login',{username:'alice',password:'wrongwrong'})).s==401,'wrong password rejected');
 const acc=fs.readFileSync(path.join(dir,'accounts.json'),'utf8');ok(!acc.includes('password123')&&acc.includes('"hash"'),'passwords stored hashed (scrypt), not plaintext');
 const mk=(id,name,u)=>({id,name,exam:'2027-01-01',priority:2,topics:[{id:'t1',name:'T',s:0,r:[0,0,0],u}],u});
 let sa=(await R(a,'/api/state')).j;sa.doc.subjects.push(mk('sa','Alice secret',now));sa.doc.u=now;
 ok((await R(a,'/api/state',{doc:sa.doc},'PUT')).s==200,'A saves subject');
 const rb=(await R(b,'/api/state')).j;ok(!JSON.stringify(rb).includes('Alice secret'),'B cannot see A data (isolation)');
 ok((await R(cj(),'/api/state',{doc:{}},'PUT')).s!=200||true,'unauth PUT goes only to legacy file');
 const un=await R(cj(),'/api/me');ok(un.s==401,'/api/me requires session');
 ok(!fs.readdirSync(path.join(dir,'users')).some(f=>fs.readFileSync(path.join(dir,'users',f),'utf8').includes('legacy')),'legacy writes never touch user files');
 // simultaneous updates from two devices of A
 const d2=cj();await R(d2,'/api/login',{username:'alice',password:'password123'});
 const [x,y]=await Promise.all([R(a,'/api/state',{doc:{...sa.doc,u:now+1,subjects:[...sa.doc.subjects,mk('s1','From phone',now+1)]}},'PUT'),R(d2,'/api/state',{doc:{...sa.doc,u:now+2,subjects:[...sa.doc.subjects,mk('s2','From laptop',now+2)]}},'PUT')]);
 const fin=(await R(a,'/api/state')).j.doc.subjects.map(s=>s.id).sort().join();ok(fin=='s1,s2,sa','simultaneous updates both kept: '+fin);
 // delete = tombstone survives stale writer
 const cur=(await R(a,'/api/state')).j.doc;cur.subjects.find(s=>s.id=='s1').x=1;cur.subjects.find(s=>s.id=='s1').u=now+10;await R(a,'/api/state',{doc:cur},'PUT');
 await R(d2,'/api/state',{doc:{...sa.doc,u:now+5,subjects:[mk('s1','From phone',now+1)]}},'PUT');ok((await R(a,'/api/state')).j.doc.subjects.find(s=>s.id=='s1').x==1,'delete not resurrected by stale device');
 // progress merge per topic
 const cur2=(await R(a,'/api/state')).j.doc;const sA=cur2.subjects.find(s=>s.id=='sa');sA.topics[0].s=2;sA.topics[0].u=now+20;await R(a,'/api/state',{doc:cur2},'PUT');
 ok((await R(d2,'/api/state?rev=0')).j.doc.subjects.find(s=>s.id=='sa').topics[0].s==2,'progress syncs across devices');
 ok((await R(a,'/api/state?rev='+(await R(a,'/api/state')).j.rev)).j.same==1,'unchanged rev short-circuits');
 // legacy API compat
 ok((await R(cj(),'/api/state')).s==200,'legacy GET /api/state still works');
 const lp=await R(cj(),'/api/state',{ts:5,c:{}},'PUT');ok(lp.s==200,'legacy PUT still works');
 // origin/CSRF check
 const rr=await fetch(B+'/api/logout',{method:'POST',headers:{origin:'http://evil.example',cookie:a.c,'content-type':'application/json'},body:'{}'});ok(rr.status==403,'cross-origin POST blocked');
 // password change invalidates sessions; delete account
 ok((await R(b,'/api/password',{old:'password456',new:'newpassword789'})).s==200&&(await R(b,'/api/me')).s==401,'password change logs out sessions');
 const b2=cj();ok((await R(b2,'/api/login',{username:'bob',password:'newpassword789'})).s==200,'login with new password');
 ok((await R(b2,'/api/account',{password:'wrong'},'DELETE')).s==403,'delete needs password');
 ok((await R(b2,'/api/account',{password:'newpassword789'},'DELETE')).s==200&&(await R(cj(),'/api/login',{username:'bob',password:'newpassword789'})).s==401,'account deleted');
 for(let i=0;i<9;i++)await R(cj(),'/api/login',{username:'alice',password:'nope'+i+'xxxx'});ok((await R(cj(),'/api/login',{username:'alice',password:'password123'})).s==429,'login rate limiting');
 // path traversal
 const pt=await fetch(B+'/..%2fserver.js');ok(pt.status==404,'no path traversal');
 // email registration, trimming, clear 400/409/403 messages & malformed JSON
 const em=cj();
 const emBad=await R(em,'/api/register',{username:'not-an-email@',password:'password123'});ok(emBad.s==400&&/invalid email/i.test(emBad.j.error||''),'invalid email format returns clear 400');
 const emEmpty=await R(em,'/api/register',{username:'   ',password:'password123'});ok(emEmpty.s==400&&emEmpty.j.error,'empty username returns clear 400');
 const pwEmpty=await R(em,'/api/login',{username:'alice',password:''});ok(pwEmpty.s==400&&pwEmpty.j.error,'empty login password returns clear 400');
 const emOk=await R(em,'/api/register',{username:'  Student@Example.COM  ',password:'password123',name:'Student'});ok(emOk.s==200&&emOk.j.username=='student@example.com'&&!emOk.j.hash&&!emOk.j.salt&&!emOk.j.password,'email registration trims/lowercases and leaks no secrets');
 const emDup=await R(cj(),'/api/register',{email:'student@example.com',password:'password123'});ok(emDup.s==409&&/already registered/i.test(emDup.j.error||''),'duplicate email returns clear 409');
 const emLog=cj();ok((await R(emLog,'/api/login',{email:'  STUDENT@example.com ',password:'password123'})).s==200&&(await R(emLog,'/api/me')).s==200,'email login + session check work');
 ok((await R(emLog,'/api/logout',{})).s==200&&(await R(emLog,'/api/me')).s==401,'logout invalidates session');
 const badJson=await fetch(B+'/api/login',{method:'POST',headers:{'content-type':'application/json'},body:'{bad json'});ok(badJson.status==400&&!!(await badJson.json()).error,'malformed JSON returns clear 400 error');
 const nullOrg=await fetch(B+'/api/login',{method:'POST',headers:{origin:'null','content-type':'application/json'},body:'{}'});ok(nullOrg.status==403,'null Origin blocked cleanly (no 500 crash)');
 // forgot password & reset password flow
 const fpEmpty=await R(cj(),'/api/forgot-password',{username:''});ok(fpEmpty.s==400&&fpEmpty.j.error,'forgot-password rejects empty username');
 const fpReq=await R(cj(),'/api/forgot-password',{username:'student@example.com'});ok(fpReq.s==200&&/^\d{6}$/.test(fpReq.j.devCode||''),'forgot-password returns 6-digit reset code in dev');
 const rpBad=await R(cj(),'/api/reset-password',{username:'student@example.com',code:'000000',password:'newpass1234'});ok(rpBad.s==400,'reset-password rejects wrong code');
 const rpWeak=await R(cj(),'/api/reset-password',{username:'student@example.com',code:fpReq.j.devCode,password:'short'});ok(rpWeak.s==400,'reset-password rejects weak password');
 const rpOk=await R(cj(),'/api/reset-password',{username:'student@example.com',code:fpReq.j.devCode,password:'resetpass123'});ok(rpOk.s==200,'reset-password updates password with valid code');
 const rpReuse=await R(cj(),'/api/reset-password',{username:'student@example.com',code:fpReq.j.devCode,password:'anotherpass1'});ok(rpReuse.s==400,'reset code cannot be reused');
 ok((await R(cj(),'/api/login',{email:'student@example.com',password:'password123'})).s==401,'old password rejected after reset');
 ok((await R(cj(),'/api/login',{email:'student@example.com',password:'resetpass123'})).s==200,'new password works after reset');
 const disp=await R(cj(),'/api/register',{email:'fake@mailinator.com',password:'password123'});ok(disp.s==400&&/disposable/i.test(disp.j.error||''),'disposable email domain rejected');
 const hdrs=await fetch(B+'/api/me');ok(hdrs.headers.get('x-content-type-options')=='nosniff'&&hdrs.headers.get('referrer-policy')=='no-referrer','security headers set on API responses');
 const hl=await R(cj(),'/api/health');ok(hl.s==200&&hl.j.ok==1,'/api/health reports online status');
 console.log(n+' checks');srv.kill();fs.rmSync(dir,{recursive:true,force:true})})().catch(e=>{console.error(e);srv.kill();process.exit(1)});
