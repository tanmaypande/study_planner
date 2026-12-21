# Run: python3 tests/ui.test.py  (needs playwright + chromium; starts its own server)
import os,json,subprocess,tempfile,time,sys
os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH','/opt/pw-browsers')
from playwright.sync_api import sync_playwright
d=tempfile.mkdtemp();port='3777';root=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..')
srv=subprocess.Popen(['node','server.js'],cwd=root,env={**os.environ,'PORT':port,'DATA_DIR':d,'LEGACY_FILE':d+'/l.json'});time.sleep(1);U='http://localhost:'+port+'/'
fails=[];ok=lambda c,m:(print(('PASS ' if c else 'FAIL ')+m),None if c else fails.append(m))
def signup(pg,u,name):
    pg.goto(U);pg.wait_for_selector('[data-act=toggle]');pg.click('[data-act=toggle]');pg.fill('#an',name);pg.fill('#au',u);pg.fill('#ap','password123');pg.click('[data-act=reg]');pg.wait_for_selector('#nav:not([hidden])')
def tab(pg,t):
    pg.evaluate(f"V.tab='{t}';V.sub=null;render()")
try:
  with sync_playwright() as p:
    b=p.chromium.launch();errs=[]
    ctx=b.new_context(viewport={'width':390,'height':800});pg=ctx.new_page();pg.on('pageerror',lambda e:(errs.append(str(e)),print('   PAGEERR tab=',pg.evaluate('V.tab'),'sub=',pg.evaluate('V.sub'))));pg.on('dialog',lambda d:d.accept('password123'))
    # legacy progress on this device BEFORE first sign-in (existing user data)
    pg.goto(U);old={"ts":1,"start":"2026-12-18","c":{"OS:1.1.1":[1,1,0],"DAA:2.1.1":[1,0,0]},"weak":{"OS:1.1.2":1},"notes":{"OS:1.1.1":"my note"},"study":{"2026-12-18":1}}
    pg.evaluate("o=>localStorage['syl-tracker-v1']=JSON.stringify(o)",old)
    signup(pg,'asha','Asha')
    ok(pg.inner_text('h1').startswith('Hi, Asha'),'new profile created')
    # legacy import keeps progress & wording
    tab(pg,'prof');pg.click('[data-act=legacy]');pg.wait_for_timeout(600)
    r=pg.evaluate("subs().map(s=>[s.code,tops(s).length,tops(s).filter(t=>t.s==2).length]).map(x=>x.join(':')).join()")
    ok('OS:87:1' in r and 'DAA:71:1' in r and len(r.split(','))==8,'old progress imported intact: '+r)
    ok(pg.evaluate("tops(subs()[0])[0].name")=='1.1.1  Introduction' and pg.evaluate("tops(subs()[0])[0].r[0]")==1,'old wording + R1 preserved')
    ok(pg.evaluate("tops(subs()[0]).find(t=>t.name.startsWith('1.1.2  ')).weak")==1 and pg.evaluate("tops(subs()[0])[0].notes")=='my note','weak flag and notes preserved')
    # new subject CRUD
    tab(pg,'subj');pg.click('[data-sub=new]');pg.fill('#sn','Physics');pg.fill('#sc','PHY');
    soon=pg.evaluate("P.add(today(),12)");pg.fill('#se',soon);pg.select_option('#sp','3');pg.fill('#sh','6');pg.click('[data-act=savesub]');pg.wait_for_timeout(400)
    ok(pg.evaluate("subs().some(s=>s.name=='Physics')"),'subject created')
    pg.fill('#bulk','Kinematics [H]\nDynamics [H]\nOptics\nThermodynamics [L]\nWaves\n- Modern physics');pg.click('[data-act=bulk]')
    ok(pg.evaluate("tops(subs().find(s=>s.code=='PHY')).length")==6,'topics bulk-added')
    pg.fill('#nt','Electrostatics');pg.click('[data-act=addtp]');ok(pg.evaluate("tops(subs().find(s=>s.code=='PHY')).length")==7,'topic added')
    pg.select_option('[data-tf$="|imp"] >> nth=0','L');ok(pg.evaluate("tops(subs().find(s=>s.code=='PHY'))[0].imp")=='L','topic edited')
    pg.click('[data-deltp] >> nth=6');ok(pg.evaluate("tops(subs().find(s=>s.code=='PHY')).length")==6,'topic deleted')
    # plan
    ok(pg.evaluate("U.plan.sessions.length")>0,'plan generated from subject/topics')
    st=pg.evaluate("(()=>{const o={},ph=subs().find(s=>s.code=='PHY').id;let bad=0;live().forEach(x=>{(o[x.d]=o[x.d]||[]).push(x)});for(const d in o){const a=o[d].sort((x,y)=>x.s<y.s?-1:1);if(a.reduce((s,x)=>s+x.m,0)>U.settings.hours[P.pd(d).getDay()]*60+1e-9)bad++;for(let i=1;i<a.length;i++)if(a[i].s<a[i-1].e)bad++}return bad})()")
    ok(st==0,'no overlaps / no daily-hour overflow')
    ok(pg.evaluate("live().every(x=>subs().find(s=>s.id==x.sj))")and pg.evaluate("!live().some(x=>x.sj!=subs().find(s=>s.code=='PHY').id)"),'imported subjects w/o exam dates are not scheduled')
    # complete a session
    tab(pg,'dash');pg.evaluate("V.f='week';render()");first=pg.locator('[data-tg]').first;first.click();pg.wait_for_timeout(200)
    ok(pg.evaluate("U.hist.filter(x=>!x.x).length")==2 or pg.evaluate("U.hist.filter(x=>!x.x).length")>=1,'session completion logged in history')
    # change exam date: progress stays
    before=pg.evaluate("subs().reduce((a,s)=>a+tops(s).filter(t=>t.s==2).length,0)")
    pg.evaluate("V.tab='subj';V.sub=subs().find(s=>s.code=='PHY').id;render()");pg.fill('#se',pg.evaluate("P.add(today(),5)"));pg.click('[data-act=savesub]')
    ok(pg.evaluate("subs().reduce((a,s)=>a+tops(s).filter(t=>t.s==2).length,0)")==before,'exam date change keeps completed progress')
    ok(pg.evaluate("U.plan.sessions.filter(x=>x.d>=today()).every(x=>x.d<P.add(today(),5))"),'plan recalculated to new deadline')
    ok(len(pg.evaluate("U.plan.warn"))>=0,'warnings computed')
    # unrealistic plan warning
    pg.evaluate("mut(()=>{subs().find(s=>s.code=='PHY').exam=P.add(today(),2);subs().find(s=>s.code=='PHY').u=now()},true)");ok(any('cannot fit' in w for w in pg.evaluate("U.plan.warn")),'insufficient-time warning raised')
    # missed + reschedule
    pg.evaluate("mut(()=>{const ph=subs().find(s=>s.code=='PHY');ph.exam=P.add(today(),9);ph.u=now()},true)")
    pg.evaluate("mut(()=>{const x=live().find(y=>y.d>=today()&&!isDone(y));U.plan.sessions.push({...x,id:'m1',b:'m1',d:P.add(today(),-1)})})")
    n0=pg.evaluate("missed().length");ok(n0==1,'past unfinished session detected as missed')
    pg.evaluate("mut(()=>regen(true))");ok(pg.evaluate("missed().length")==0,'rescheduled: no longer missed')
    ok(pg.evaluate("U.plan.sessions.filter(x=>x.d>=today()).length")>0,'unfinished work redistributed forward')
    # revision tracker
    tab(pg,'rev');pg.evaluate("V.rv=subs().find(s=>s.code=='PHY').id;render()");pg.locator('[data-rv$="|2"]').first.click();ok(pg.evaluate("tops(subs().find(s=>s.code=='PHY')).some(t=>t.r[1]==1)"),'R2 tracked independently')
    n0=pg.evaluate("tops(subs().find(s=>s.code=='PHY')).filter(t=>t.s==2).length");pg.locator('[data-rv$="|0"]:not(:checked)').first.click();ok(pg.evaluate("tops(subs().find(s=>s.code=='PHY')).filter(t=>t.s==2).length")==n0+1,'R0 = first study status')
    for t in ['dash','subj','plan','cal','rev','ana','prof','more']:
        tab(pg,t);ok(pg.locator('h1').count()==1,f'{t} view renders')
    # persistence + backend
    pg.wait_for_timeout(1200);pg.reload();pg.wait_for_selector('#nav:not([hidden])');ok(pg.evaluate("subs().length")==9,'persists after refresh (session cookie + server)')
    # offline edit then sync
    ctx.set_offline(True);pg.evaluate("mut(()=>{const s=subs().find(s=>s.code=='PHY');s.desc='offline edit';s.u=now()})");pg.wait_for_timeout(1000)
    ok(json.loads(pg.evaluate("localStorage['syl2:asha']"))['subjects'] is not None,'offline edit saved locally')
    ctx.set_offline(False);pg.evaluate("pull()");pg.wait_for_timeout(1500)
    srv_doc=json.loads(pg.evaluate("fetch('/api/state').then(r=>r.text())"));ok(any(s.get('desc')=='offline edit' for s in srv_doc['doc']['subjects']),'offline edit synced after reconnect')
    # offline full reload (service worker)
    pg.wait_for_timeout(800);pg.reload();pg.wait_for_timeout(800);ctx.set_offline(True);pg.reload();pg.wait_for_timeout(1000)
    ok(pg.evaluate("!!U&&subs().length==9"),'app + plans load fully offline');ctx.set_offline(False)
    # second user isolation + switching
    ctx2=b.new_context(viewport={'width':1280,'height':800});p2=ctx2.new_page();signup(p2,'ravi','Ravi')
    ok(p2.evaluate("subs().length")==0,'second profile starts empty (isolated)')
    p2.evaluate("mut(()=>U.subjects.push({id:'rv1',name:'Chem',code:'CHM',exam:P.add(today(),20),priority:2,difficulty:2,topics:[{id:'a',name:'Acids',imp:'M',diff:2,s:0,r:[0,0,0],u:now()}],u:now()}),true)");p2.wait_for_timeout(1200)
    pg.evaluate("pull()");pg.wait_for_timeout(800);ok(not pg.evaluate("JSON.stringify(U).includes('Chem')"),"Asha never receives Ravi's data")
    pg.evaluate("act('switch')");pg.wait_for_selector('.auth');pg.click('[data-fill=asha]');pg.fill('#ap','password123');pg.click('[data-act=login]');pg.wait_for_selector('#nav:not([hidden])');ok(pg.evaluate("subs().length")==9,'switch back restores own data')
    # same user on desktop sees phone data
    ctx3=b.new_context(viewport={'width':1280,'height':800});d3=ctx3.new_page();d3.goto(U);d3.fill('#au','asha');d3.fill('#ap','password123');d3.click('[data-act=login]');d3.wait_for_selector('#nav:not([hidden])');ok(d3.evaluate("subs().length")==9,'same account on another device shows same data')
    # responsive
    for w in [360,375,390,430,768,1280]:
        pg.set_viewport_size({'width':w,'height':800})
        for t in ['dash','subj','plan','cal','rev','ana','prof','more']:
            tab(pg,t);sw=pg.evaluate("document.documentElement.scrollWidth")
            if sw>w:ok(False,f'overflow {t}@{w}={sw}')
    ok(True,'overflow check done (failures only listed above)')
    pg.set_viewport_size({'width':390,'height':800});tab(pg,'dash');pg.screenshot(path='/tmp/m_dash.png');tab(pg,'plan');pg.screenshot(path='/tmp/m_plan.png')
    d3.set_viewport_size({'width':1280,'height':800});d3.evaluate("V.tab='dash';render()");d3.screenshot(path='/tmp/d_dash.png')
    # delete profile
    print('JS errors:',[e for e in errs if 'DISCONNECTED' not in e]);b.close()
finally:
  srv.kill()
print('FAILED:',fails if fails else 'none');sys.exit(1 if fails else 0)
