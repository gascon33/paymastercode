import json,os
from playwright.sync_api import sync_playwright
B='http://localhost:8099'; V=dict(viewport={'width':390,'height':844},device_scale_factor=2,has_touch=True,is_mobile=True,accept_downloads=True)
mails=lambda t:[m for m in json.load(open('/tmp/mails.json')) if m[0]==t]
def draw(p):
    b=p.locator('.pad canvas'); b.scroll_into_view_if_needed(); r=b.bounding_box(); m=p.mouse
    m.move(r['x']+50,r['y']+100); m.down()
    for i in range(24): m.move(r['x']+50+i*9,r['y']+100+(35 if i%4<2 else -35))
    m.up()
errs=[]; over=[]
def shot(p,n,full=True):
    p.wait_for_timeout(250); w=p.evaluate('document.documentElement.scrollWidth')
    if w>390: over.append((n,w))
    p.screenshot(path=f'/tmp/s_{n}.png',full_page=full)
with sync_playwright() as w:
    br=w.chromium.launch()
    def page(loc):
        c=br.new_context(locale=loc,**V); p=c.new_page(); p.on('pageerror',lambda e:errs.append(str(e))); p.on('console',lambda m:m.type=='error' and errs.append(m.text)); return p
    raw=lambda p,t:p.evaluate("async t=>JSON.stringify(await (await fetch('/api/nda',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'open',t})})).json())",t.split('#s=')[1])
    def fill_party(q,name,co=None,passport=True):
        q.click('[data-v=%s]'%('company' if co else 'person'))
        d=dict(name=name,country='UAE',address='Dubai, Test street 5')
        if co: d.update(company=co,reg='R-77',position='CEO')
        for k,v in d.items(): q.fill('#'+k,v)
        if passport: q.set_input_files('#pf','/tmp/pass.jpg'); q.wait_for_selector('.file img')
        draw(q); q.check('#agree')
    def make(p,title,ps,sample):
        p.click('#new'); p.wait_for_selector('#ti'); p.fill('#ti',title); p.fill('#es','Поставка дизельного топлива EN590, пробная партия 100 000 тонн, FOB'); p.click('#nx'); p.wait_for_selector('[data-chips=n]'); p.click(f'[data-chips=n] [data-v="{len(ps)}"]')
        for i,(r,e,l) in enumerate(ps):
            p.click(f'[data-chips=role{i}] [data-v={r}]'); p.fill(f'#em{i}',e); p.select_option(f'#lg{i}',l)
            if r=='other': p.fill(f'#ol{i}','Инспектор')
    # owner
    p=page('ru-RU'); p.goto(B); p.wait_for_selector('#lf'); shot(p,'login'); p.fill('#em','Owner@test.io'); p.fill('#pw','wrong-pass-1'); p.click('.main'); p.wait_for_selector('#toast:visible'); print('wrong:',p.inner_text('#toast')); p.fill('#pw','test-pass-123'); p.click('.main'); p.wait_for_selector('#new'); shot(p,'home0')
    # old doc
    o=page('fr-FR'); old=json.load(open('/tmp/old.json')); o.goto(old[0]); o.wait_for_selector('#form'); shot(o,'old_fr'); fill_party(o,'Vieux Vendeur','Old SARL'); o.click('#go'); o.wait_for_selector('.okbox'); print('old signed ok')
    # sample
    open('/tmp/notr','w').close(); make(p,'Поставка дизельного топлива',[('seller','x1@t.io','de'),('buyer','x2@t.io','es')],True); p.click('#nx'); p.wait_for_selector('#toast:visible'); print('notr:',p.inner_text('#toast')); shot(p,'w2'); os.remove('/tmp/notr'); p.wait_for_function('!document.querySelector("#nx").disabled'); p.click('#nx'); p.wait_for_selector('#t_title'); shot(p,'w3'); p.click('#nx'); p.wait_for_selector('.pt'); shot(p,'sample')
    ms=mails('invite')[-2:]; print(ms, mails('sent')[-1:])
    q=page('de-DE'); q.goto(ms[0][2]); q.wait_for_selector('#form'); fill_party(q,'Muster Mann',None,False); shot(q,'sample_de'); q.click('#go'); q.wait_for_selector('.okbox'); shot(q,'sample_de2')
    # invite PM
    p.click('#st'); p.wait_for_selector('#iv'); p.fill('#pe','owner@test.io'); p.click('#iv .main'); p.wait_for_timeout(400); print('same mail:',p.inner_text('#toast')); p.fill('#pe','pm@test.io'); p.select_option('#pl','ar'); p.click('#iv .main'); p.wait_for_timeout(600); shot(p,'set1')
    assert 'setup=' not in p.content()
    link=mails('pm_invite')[-1]; print(link); m=page('ar-AE'); m.goto(link[2]); m.wait_for_selector('#sf'); shot(m,'pm_setup_ar'); m.fill('#pw','pm-pass-12345'); m.fill('#pw2','pm-pass-1234X'); m.click('#sf .main'); m.wait_for_timeout(300); print('mismatch:',m.inner_text('#toast')); m.fill('#pw2','pm-pass-12345')
    for k,v in dict(company='PayMaster Global Ltd',country='United Arab Emirates',reg='CN-123456',name='John Paymaster',position='Director').items(): m.fill('#'+k,v)
    draw(m); m.check('#agree'); m.click('#sf .main'); m.wait_for_selector('#new'); shot(m,'pm_home_ar'); print('pm_ready:',mails('pm_ready'))
    m2=page('en-US'); m2.goto(link[2]); m2.wait_for_selector('h1'); print('reuse:',m2.inner_text('h1'))
    # real NDA by PM in Arabic
    make(m,'توريد وقود الديزل',[('seller','s@t.io','zh'),('buyer','b@t.io','ar'),('buyerAgent','a@t.io','en'),('other','o@t.io','es')],False); shot(m,'w2_ar'); m.click('#nx'); m.wait_for_selector('#t_title'); shot(m,'w3_ar'); m.click('[data-chips=dl] [data-v=zh]'); m.wait_for_timeout(200); assert m.locator('#paper .paper').get_attribute('lang')=='zh'; m.click('#nx'); m.wait_for_selector('.pt'); shot(m,'doc_ar')
    ms=mails('invite')[-4:]; print([x[1::3] for x in ms], [x[1::2] for x in mails('sent')[-2:]])
    names=['Seller Man','Buyer Dame','Agent Secret','Inspector Ivan']
    for i,(z,loc) in enumerate(zip(ms,['zh-CN','ar-AE','en-US','es-ES'])):
        q=page(loc); q.goto(z[2]); q.wait_for_selector('#form'); lang=q.evaluate('document.documentElement.lang'); assert lang==loc[:2],lang
        assert not any(n in raw(q,z[2]) for n in names) and 'owner@test.io' not in raw(q,z[2]) and 'Old Operator' not in raw(q,z[2])
        fill_party(q,names[i],['Oil Seller FZE','Acheteur SARL',None,None][i])
        if i==0:
            q.select_option('#lg','fr'); q.wait_for_timeout(200); assert q.input_value('#name')==names[0]; q.select_option('#lg','zh'); q.wait_for_timeout(200); draw(q) if q.locator('.pad.has').count()==0 else None
            if not q.is_checked('#agree'): q.check('#agree')
        shot(q,f'p{i}'); q.click('#go'); q.wait_for_selector('.okbox')
    print('signed mails',[x[1::2] for x in mails('signed')[-2:]],'all',[x[1::2] for x in mails('all')],'done',len(mails('done')))
    q=page('ar-AE'); q.goto(ms[0][2]); q.wait_for_selector('#pdf'); r=raw(q,ms[0][2]); assert 'Buyer Dame' in r and 'Agent Secret' not in r; shot(q,'final_ar')
    for l in ['ar','zh','en','de']:
        q.select_option('#lg',l); q.wait_for_timeout(200)
        with q.expect_download() as dl: q.click('#pdf')
        dl.value.save_as(f'/tmp/nda_{l}.pdf')
    q.click('[data-v="USDT TRC-20"]'); q.fill('#wallet','TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'); q.click('#pay .main'); q.wait_for_selector('#pay',state='detached')
    # issue mail + owner edits company
    p.click('#st'); p.wait_for_selector('#ec'); shot(p,'set2'); p.click('#ec'); p.wait_for_selector('#cf'); p.fill('#reg','CN-999'); p.click('#cf .main'); p.wait_for_timeout(600); shot(p,'set3'); print('changed:',mails('company_changed'))
    p.click('#bk'); p.wait_for_selector('.docs button'); shot(p,'home1'); p.locator('.docs button').first.click(); p.wait_for_selector('[data-a=pass]'); assert 'Agent Secret' in p.content(); p.click('summary'); shot(p,'doc_ru')
    p.locator('[data-a=pass]').first.click(); p.wait_for_selector('.pass'); p.click('dialog .ghost'); p.locator('[data-a=pay]').first.click(); p.wait_for_selector('dl'); print(p.inner_text('dl')); p.click('dialog .ghost')
    p.click('#close'); p.click('dialog .main'); p.wait_for_selector('#close',state='detached'); assert p.locator('[data-a=pass]').count()==0
    # forgot
    f=page('en-GB'); f.goto(B); f.click('#fg'); f.fill('#dv','pm@test.io'); f.click('dialog .main'); f.wait_for_timeout(500); print('forgot:',f.inner_text('#toast')); z=mails('reset')[-1]; print(z[1]); f.goto(z[2]); f.reload(); f.wait_for_selector('#sf'); assert f.locator('#company').count()==1; shot(f,'reset')
    print('OVER',over); print('ERR',errs)
