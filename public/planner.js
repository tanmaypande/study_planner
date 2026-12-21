// Deterministic study-plan generator. Never overlaps sessions, never exceeds daily hours, warns when time is insufficient.
(function(g){
const p2=n=>String(n).padStart(2,'0'),ds=d=>d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate()),pd=s=>new Date(s+'T00:00:00');
const add=(s,n)=>{const d=pd(s);d.setDate(d.getDate()+n);return ds(d)},diff=(a,b)=>Math.round((pd(b)-pd(a))/864e5);
const tm=m=>p2(Math.floor(m/60))+':'+p2(m%60),mn=t=>{const a=t.split(':');return+a[0]*60+ +a[1]},W={H:3,M:2,L:1},FR={1:.4,2:.25,3:.15},GAP={1:1,2:3,3:5};
function plan(doc,today,o){o=o||{};
 const st=doc.settings,subs=doc.subjects.filter(s=>!s.x&&s.exam&&s.exam>today),T=[],warn=[],out=[];
 subs.forEach(s=>{const tp=s.topics.filter(t=>!t.x);if(!tp.length)return;const w=t=>(W[t.imp]||2)*(t.diff||2),sw=tp.reduce((a,t)=>a+w(t),0);
  tp.forEach((t,i)=>{const est=t.est||(s.hours?Math.max(10,Math.round(s.hours*60*w(t)/sw)):30+5*w(t)),r=t.r||[0,0,0],base=s.id+'.'+t.id;
   if(t.s!=2)T.push({sj:s.id,tp:t.id,k:'S',id:base+'.S',m:est,rem:est,o:i,pr:3});
   for(let k=1;k<=3;k++)if(!r[k-1])T.push({sj:s.id,tp:t.id,k:'R'+k,id:base+'.R'+k,m:Math.max(10,Math.round(est*FR[k])),rem:Math.max(10,Math.round(est*FR[k])),o:i,pr:2,prev:k==1?(t.s!=2?base+'.S':null):(r[k-2]?null:base+'.R'+(k-1)),gap:GAP[k]})});
  for(let i=0;i<Math.ceil(tp.length/5);i++)T.push({sj:s.id,tp:'p'+i,k:'P',id:s.id+'.p'+i+'.P',m:45,rem:45,o:1e3+i,pr:1});
  T.push({sj:s.id,tp:'m0',k:'M',id:s.id+'.m0.M',m:90,rem:90,o:2e3,pr:4,notBefore:add(s.exam,-4)})});
 const by=Object.fromEntries(T.map(t=>[t.id,t])),S=Object.fromEntries(subs.map(s=>[s.id,s])),last=subs.reduce((a,s)=>s.exam>a?s.exam:a,today),sd={};
 for(let d=today;d<last;d=add(d,1)){const dow=pd(d).getDay();if((st.unav||[]).includes(d))continue;
  let cap=Math.round((+st.hours[dow]||0)*60),clock=mn(st.start),lim=mn(st.end),n=0;if(d==today){cap-=o.used||0;clock=Math.max(clock,o.clock||0)}
  const ready=t=>S[t.sj].exam>d&&t.rem>0&&(!t.notBefore||d>=t.notBefore||T.filter(x=>x.sj==t.sj&&x.k=='S').every(x=>x.rem==0))&&(!t.prev||!by[t.prev]||by[t.prev].rem>0?!t.prev||!by[t.prev]:sd[t.prev]!=null&&diff(sd[t.prev],d)>=t.gap)&&(t.k!='P'||T.filter(x=>x.sj==t.sj&&x.k=='S').reduce((a,x)=>a+x.rem,0)<=T.filter(x=>x.sj==t.sj&&x.k=='S').reduce((a,x)=>a+x.m,0)*.5);
  while(cap>=10){const c=T.filter(ready);if(!c.length)break;
   const sc=id=>{const rem=T.filter(x=>x.sj==id&&x.k!='M'&&x.k!='P').reduce((a,x)=>a+x.rem,0);return rem/Math.max(1,diff(d,S[id].exam))*(.7+.3*(+S[id].priority||2))},sid=[...new Set(c.map(t=>t.sj))].sort((a,b)=>sc(b)-sc(a))[0];
   const t=c.filter(x=>x.sj==sid).sort((a,b)=>(b.k=='M')-(a.k=='M')||(b.pr==2)-(a.pr==2)||a.pr-b.pr&&(a.k=='S'?-1:b.k=='S'?1:0)||a.o-b.o)[0],m=Math.min(t.rem,+st.session||50,cap);
   if(clock+m>lim)break;out.push({id:t.id+'#'+d+n++,b:t.id,d,s:tm(clock),e:tm(clock+m),sj:t.sj,tp:t.tp,k:t.k,m});t.rem-=m;cap-=m;clock+=m+(+st.brk||0);if(t.rem==0)sd[t.id]=d}}
 subs.forEach(s=>{const left=T.filter(t=>t.sj==s.id&&t.rem>0),m=left.reduce((a,t)=>a+t.rem,0),core=left.filter(t=>t.k=='S'||t.k[0]=='R').reduce((a,t)=>a+t.rem,0);
  if(core>0)warn.push(s.name+': about '+(core/60).toFixed(1)+'h of study/revision cannot fit before the exam on '+s.exam+'. Add study hours, free days or move the exam.');
  else if(m>0)warn.push(s.name+': practice/mock time is short ('+Math.round(m)+' min unscheduled).');
  if(diff(today,s.exam)<=2)warn.push(s.name+': exam is in '+diff(today,s.exam)+' day(s).')});
 if(!subs.some(s=>s.topics.some(t=>!t.x)))warn.push('Add subjects with exam dates and topics to generate a plan.');
 return{sessions:out,warnings:warn}}
g.Planner={plan,ds,add,diff,pd,tm};if(typeof module!='undefined')module.exports=g.Planner})(typeof window!='undefined'?window:this);
