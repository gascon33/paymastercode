import json,os,sys
from playwright.sync_api import sync_playwright
B='http://localhost:8099'; V=dict(viewport={'width':390,'height':844},device_scale_factor=2,has_touch=True,is_mobile=True,accept_downloads=True)
mails=lambda t:[m for m in json.load(open('/tmp/mails.json')) if m[0]==t]
def link(to,t): return [m for m in mails(t) if m[1]==to][-1][2]
def draw(p,sel='.pad'):
    b=p.locator(sel+' canvas'); b.scroll_into_view_if_needed(); r=b.bounding_box(); m=p.mouse; m.move(r['x']+50,r['y']+100); m.down()
    for i in range(24): m.move(r['x']+50+i*9,r['y']+100+(35 if i%4<2 else -35))
    m.up()
errs=[]; over=[]
def shot(p,n):
    p.wait_for_timeout(200); w=p.evaluate('document.documentElement.scrollWidth')
    if w>390: over.append((n,w))
    p.screenshot(path=f'/tmp/d_{n}.png',full_page=True)
with sync_playwright() as w:
    br=w.chromium.launch()
    def page(loc):
        c=br.new_context(locale=loc,**V); p=c.new_page(); p.set_default_timeout(8000); p.on('pageerror',lambda e:errs.append(str(e))); p.on('console',lambda m:m.type=='error' and errs.append(m.text)); return p
    def person(q,n,passport=False):
        if q.locator('#det').is_hidden():
            q.click('[data-v=person]')
            for k,v in dict(name=n,country='UAE',address='Dubai, Street 5').items(): q.fill('#'+k,v)
        if passport: q.set_input_files('#pf','/tmp/pass.jpg'); q.wait_for_selector('.file img')
    def sign(q): draw(q); q.check('#agree'); q.click('#go'); q.wait_for_selector('.okbox')
    for l,loc in [('ru','ru-RU'),('ar','ar-AE'),('de','de-DE'),('zh','zh-CN')]:
        q=page(loc); q.goto(B); q.wait_for_selector('.start'); assert q.evaluate('document.documentElement.lang')==l; h=q.evaluate('[document.querySelector(".start").scrollHeight,innerHeight]'); assert h[0]<=h[1],h; shot(q,'land_'+l)
    q=page('ru-RU'); q.set_viewport_size(dict(width=320,height=568)); q.goto(B); q.wait_for_selector('.start'); print('se:',q.evaluate('[document.querySelector(".start").scrollHeight,innerHeight]')); shot(q,'land_se')
    p=page('ru-RU'); p.goto(B); p.click('[data-v=fr]'); assert 'Se connecter' in p.inner_text('#go'); p.click('[data-v=ru]'); p.click('#go'); p.click('[data-v=admin]'); p.fill('#em','owner@test.io'); p.fill('#pw','test-pass-123'); p.click('.main'); p.wait_for_selector('#new'); p.wait_for_timeout(600); assert not p.locator('#nav').is_visible(); shot(p,'home0')
    p.click('#new'); p.fill('#ti','Поставка дизельного топлива'); p.fill('#es','Поставка дизельного топлива EN590, 100 000 тонн ежемесячно, FOB'); shot(p,'w1'); p.click('#nx'); p.wait_for_selector('#em_seller')
    p.click('[data-chips=gS] [data-v="2"]'); p.click('[data-add=S1]')
    for k,m in dict(seller='s@t.io',buyer='b@t.io',S1_0='s10@t.io',S1_1='s11@t.io',S2_0='s20@t.io',B1_0='b10@t.io').items(): p.fill('#em_'+k,m)
    p.select_option('#lg_seller','fr'); p.select_option('#lg_b'+'uyer','ar'); p.select_option('#lg_S1_0','ru'); shot(p,'w2'); p.click('#nx'); p.wait_for_selector('#t_title'); assert p.locator('#nm').is_visible(); print('nums:',p.inner_text('#nm')); [ (p.click(f'[data-chips=dl] [data-v={l}]'), p.fill('#t_title','Title'), p.fill('#t_essence','EN590, 100 000, FOB')) for l in ['en','ru','fr','es','de','zh','ar'] ]; assert p.locator('#nm').is_hidden() ; shot(p,'w3'); p.click('#nx'); p.wait_for_selector('.stp'); shot(p,'deal1')
    for i,(m,loc) in enumerate([('s@t.io','fr-FR'),('b@t.io','ar-AE'),('s10@t.io','ru-RU'),('s20@t.io','de-DE'),('b10@t.io','ru-RU')]):
        q=page(loc); q.goto(link(m,'invite')); q.wait_for_selector('#form'); person(q,'Person '+m[:3],i<4)
        if i in(1,2): shot(q,f'nda_{i}')
        sign(q)
    shot(q,'nda_done')
    p.click('#bk'); p.wait_for_selector('[data-deal]'); shot(p,'home1'); p.click('[data-deal]'); p.wait_for_selector('#cf'); p.click('#cf')
    p.click('[data-chips=freq] [data-v=month]'); p.fill('#pe','12'); p.fill('#va','5'); p.click('[data-chips=r_S2] [data-v=direct]'); p.fill('#sh_S1','2,5'); p.fill('#sh_B1','2'); p.click('#go'); p.wait_for_selector('#toast:visible'); print('sum:',p.inner_text('#toast')); p.fill('#sh_B1','2,5'); p.fill('#la','0,05'); shot(p,'com_form'); p.click('#go'); p.wait_for_selector('.stp'); shot(p,'deal2')
    for m,loc in [('s@t.io','fr-FR'),('b@t.io','ar-AE')]:
        q=page(loc); q.goto(link(m,'com')); q.wait_for_selector('#form'); assert q.locator('#pf').count()==0 and q.input_value('#name').startswith('Person'); shot(q,'com_'+loc[:2]); sign(q)
    p.click('#bk'); p.wait_for_selector('[data-deal]'); p.click('[data-deal]'); p.wait_for_selector('[data-acc]'); shot(p,'deal3'); p.click('[data-acc]'); p.wait_for_selector('[data-acc]',state='detached')
    p.click('[data-pf=S1]'); p.wait_for_selector('#fe'); p.fill('#fe','5'); p.fill('#s_0','60'); p.fill('#s_1','30'); p.click('#ad'); p.fill('#e_2','new@t.io'); p.fill('#s_2','10'); shot(p,'pay_form'); p.click('#go'); p.wait_for_selector('.stp')
    q=page('fr-FR'); q.goto(link('s@t.io','com')); q.wait_for_selector('#rf'); q.fill('#ra','1 000 000'); q.click('#rf .main'); q.wait_for_selector('.stat small'); q.wait_for_timeout(300); shot(q,'report_fr')
    a=page('ru-RU'); a.goto(link('s10@t.io','pay')); a.wait_for_selector('#form'); a.click('#pw [data-v="USDT TRC-20"]'); a.fill('#wallet','TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'); a.click('#annex summary'); shot(a,'pay_sign'); sign(a)
    p.click('#bk'); p.wait_for_selector('[data-deal]'); p.click('[data-deal]'); p.wait_for_selector('[data-got]'); p.click('[data-acc]'); p.wait_for_selector('[data-acc]',state='detached'); shot(p,'deal4'); p.click('[data-got]'); p.click('dialog .main'); p.wait_for_selector('[data-paid]'); p.click('[data-det]'); p.wait_for_selector('dl dt'); print(p.inner_text('dialog dl')); p.click('dialog .ghost'); p.click('[data-paid]'); p.fill('#dv','tx-77'); shot(p,'dlg'); p.click('dialog .main'); p.wait_for_selector('[data-undo]'); shot(p,'deal5')
    p.click('#ap'); p.wait_for_selector('#pa'); p.fill('#pa','2500000.50'); shot(p,'dlg2'); p.click('dialog .main'); p.wait_for_function('document.querySelectorAll(".pmt").length==2')
    a.reload(); a.wait_for_selector('#cb'); shot(a,'agent_done'); a.click('#cb'); a.click('#chf [data-v="USDT TRC-20"]'); a.fill('#chf #wallet','TN7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'); draw(a,'#chf .pad'); a.click('#chf .main'); a.wait_for_selector('.iss'); 
    with a.expect_download() as dl: a.click('#pdf')
    dl.value.save_as('/tmp/pay_ru.pdf')
    q=page('ar-AE'); q.goto(link('b@t.io','com')); q.wait_for_selector('#pdf')
    with q.expect_download() as dl: q.click('#pdf')
    dl.value.save_as('/tmp/com_ar.pdf')
    p.click('#bk'); p.wait_for_selector('[data-deal]'); p.click('[data-deal]'); p.wait_for_selector('[data-cy]'); p.click('[data-cy]'); p.click('dialog .main'); p.wait_for_selector('[data-cy]',state='detached'); shot(p,'deal6')
    p.locator('[data-doc]').first.click(); p.wait_for_selector('.pt'); shot(p,'doc'); 
    with p.expect_download() as dl: p.click('#pdf')
    dl.value.save_as('/tmp/nda_ru.pdf'); p.click('#bk'); p.wait_for_selector('.stp')
    for l in ['en','ar','de','zh']: p.select_option('#lg',l); shot(p,'deal_'+l)
    p.click('#cf'); p.wait_for_selector('#va'); shot(p,'com_form_zh'); p.select_option('#lg','ru'); p.click('#bk'); p.wait_for_selector('#trash')
    p.click('#trash'); p.wait_for_selector('text=На удаление'); p.wait_for_selector('[data-deal]'); shot(p,'arc1'); print('toast:',p.inner_text('#toast'))
    q=page('ru-RU'); q.goto(link('s@t.io','invite')); q.wait_for_timeout(700); print('link:',q.inner_text('main')[:90])
    p.click('[data-deal]'); p.wait_for_selector('#pg'); shot(p,'trash'); p.select_option('#lg','ar'); shot(p,'trash_ar'); p.select_option('#lg','ru'); p.click('#rs'); p.wait_for_selector('.stp'); p.click('#trash'); p.wait_for_selector('[data-deal]'); p.click('[data-deal]'); p.click('#pg'); shot(p,'purge'); p.click('dialog [data-x=no]'); p.click('#pg'); p.click('dialog .main'); p.wait_for_selector('#pg',state='detached'); p.wait_for_timeout(400); assert p.locator('[data-deal]').count()==0; shot(p,'arc0'); p.click('#bk'); p.wait_for_selector('#arc'); shot(p,'home9'); p.reload(); p.wait_for_selector('#arc'); assert p.locator('#tm').is_disabled() and p.locator('#tm').is_checked()
    n=p.context.new_page(); n.goto(B); n.wait_for_selector('.start'); shot(n,'land_in'); n.click('#go'); n.wait_for_selector('#arc'); n.close(); n=p.context.new_page(); n.goto(B+'/#cab'); n.wait_for_selector('#arc'); n.close()
    os.system('psql -h 127.0.0.1 -p 5499 -U nda nda -qc "update nda.company set signed_at=now()"'); p.reload(); p.wait_for_selector('#tm:enabled'); shot(p,'mode_on'); p.click('#tm'); p.wait_for_selector('.tmode:not(.on)'); p.wait_for_timeout(300); shot(p,'mode_off'); p.click('#tm'); p.wait_for_selector('.tmode.on'); p.wait_for_timeout(300)
    p.click('#new'); p.fill('#ti','Поставка топлива'); p.fill('#es','Поставка дизельного топлива'); p.click('#nx'); p.wait_for_selector('#em_seller'); [p.fill('#em_'+k,'same@t.io') for k in ['seller','buyer','S1_0','B1_0']]; p.click('#nx'); p.wait_for_selector('#t_title'); shot(p,'same3'); p.click('#nx'); p.wait_for_timeout(400)
    if p.locator('dialog .main').is_visible(): p.click('dialog .main')
    p.wait_for_selector('.stp'); print('same:',p.inner_text('.intro small'),len([m for m in mails('invite') if m[1]=='same@t.io'])); p.click('#tp'); p.wait_for_selector('#out'); p.click('#out'); p.wait_for_selector('.start')
   
    print('OVER',over); print('ERR',errs)
