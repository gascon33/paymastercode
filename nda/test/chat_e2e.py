import json,re
from playwright.sync_api import sync_playwright
B='http://localhost:8099'; V=dict(viewport={'width':390,'height':844},device_scale_factor=2,has_touch=True,is_mobile=True)
mails=lambda t:[m for m in json.load(open('/tmp/mails.json')) if m[0]==t]
link=lambda to,t:[m for m in mails(t) if m[1]==to][-1][2]
errs=[];over=[]
def shot(p,n,full=False):
    p.wait_for_timeout(250); w=p.evaluate('document.documentElement.scrollWidth'); w>390 and over.append((n,w)); p.screenshot(path=f'/tmp/c_{n}.png',full_page=full)
with sync_playwright() as w:
    br=w.chromium.launch()
    def page(loc):
        p=br.new_context(locale=loc,**V).new_page(); p.set_default_timeout(9000); p.on('pageerror',lambda e:errs.append(str(e))); p.on('console',lambda m:m.type=='error' and errs.append(m.text)); return p
    def say(p,t): p.fill('#tx',t); p.click('#say .main'); p.wait_for_function("document.querySelector('#tx').value===''")
    p=page('ru-RU'); p.goto(B); p.click('#go'); p.fill('#em','owner@test.io'); p.fill('#pw','test-pass-123'); p.click('.main'); p.wait_for_selector('#nc'); shot(p,'home'); p.click('#tp'); p.wait_for_selector('#trs'); assert not p.locator('#trs').is_checked(); p.locator('#trs').scroll_into_view_if_needed(); shot(p,'tr_off'); p.click('#trs'); p.wait_for_selector('#trs:checked'); p.wait_for_timeout(300); assert p.locator('#trs').is_checked(); p.click('#bk'); p.wait_for_selector('#nc'); p.click('#nc'); p.wait_for_selector('#ti'); p.fill('#ti','Поставка дизельного топлива'); p.click('#nx'); p.wait_for_selector('#toast:visible'); print('пусто:',p.inner_text('#toast'))
    for k,m in dict(seller='s@t.io',buyer='b@t.io',S1_0='a1@t.io',B1_0='a2@t.io').items(): p.fill('#em_'+k,m)
    p.select_option('#lg_buyer','ar'); shot(p,'form',True); p.click('#nx'); p.wait_for_selector('#msgs'); print(p.inner_text('#toast'))
    s=page('ru-RU'); s.goto(link('s@t.io','chat')); s.wait_for_selector('.rules'); shot(s,'rules',True); s.click('#ok'); s.wait_for_selector('#msgs')
    b=page('ar-AE'); b.goto(link('b@t.io','chat')); b.wait_for_selector('.rules'); shot(b,'rules_ar',True); b.click('#ok'); b.wait_for_selector('#msgs')
    say(s,'Здравствуйте. Предлагаем EN590, 50 000 тонн в месяц, FOB Роттердам.'); say(s,'Мой телефон +7 912 345-67-89'); print('скрыто:',s.inner_text('#toast')); b.wait_for_function("document.querySelectorAll('.msgs li').length>=2&&!document.querySelector('.msgs').innerText.includes('ترجمة')"); assert '912' not in b.inner_text('#msgs'); say(b,'هل السعر CIF ممكن؟'); say(p,'Добрый день, помогу с документами.'); s.wait_for_function("document.querySelectorAll('.msgs li').length>=4"); s.wait_for_timeout(4500); r=s.evaluate("[document.querySelector('.msgs li:last-child').getBoundingClientRect().bottom,document.querySelector('#say').getBoundingClientRect().top]"); assert r[0]<=r[1]+1,r; shot(s,'chat_s'); shot(b,'chat_ar')
    f=s.locator('[data-flip]').first; f.click(); assert 'هل' in s.inner_text('#msgs'); s.click('#ppl summary'); shot(s,'people'); assert '@' not in s.inner_text('#ppl'); s.click('#ppl summary')
    s.click('#vc'); shot(s,'call_q'); s.click('dialog .main'); s.wait_for_selector('#call iframe'); s.wait_for_timeout(500); shot(s,'call'); print('комната:',s.frame_locator('#call iframe').locator('body').inner_text()); s.click('#call button'); assert s.locator('#call').count()==0
    b.wait_for_selector('[data-join]'); b.click('[data-join]'); b.click('dialog .main'); b.wait_for_selector('#call iframe'); b.click('#call button')
    s.click('#nd'); s.click('dialog .main'); s.wait_for_timeout(600); p.wait_for_selector('[data-nda]'); shot(p,'admin'); p.click('#ppl summary'); shot(p,'admin_ppl'); p.click('#ppl summary')
    p.click('#bk'); p.wait_for_selector('#nc'); say(b,'نعم'); p.reload(); p.wait_for_selector('.cnt'); shot(p,'home2'); p.click('[data-chat]'); p.wait_for_selector('[data-nda]'); p.click('[data-nda]'); p.wait_for_selector('#es'); print('черновик:',p.input_value('#es')); shot(p,'nda1'); p.click('#nx'); p.wait_for_selector('#em_seller'); assert p.input_value('#em_buyer')=='b@t.io' and p.input_value('#lg_buyer')=='ar'; p.click('#nx'); p.wait_for_selector('#t_title'); p.click('#nx'); p.wait_for_timeout(400)
    if p.locator('dialog .main').is_visible(): p.click('dialog .main')
    p.wait_for_selector('#ch'); shot(p,'deal'); p.click('#ch'); p.wait_for_selector('#msgs'); assert p.locator('#del').count()==0
    s.wait_for_selector('#acts a.main',timeout=9000); shot(s,'sign'); s.click('#acts a.main'); s.wait_for_selector('#form'); s.go_back(); s.wait_for_selector('#msgs')
    n=p.context.new_page(); n.goto(p.evaluate("fetch('/api/nda',{method:'POST',headers:{'X-Session':localStorage['pmc-nda']},body:JSON.stringify({action:'list'})}).then(r=>r.json()).then(r=>location.origin+'/#chat='+r.chats[0].id)")); n.wait_for_selector('#msgs'); n.close()
    p.click('#bk'); p.wait_for_selector('.stp'); p.click('#bk'); p.wait_for_selector('#nc'); p.click('#nc'); p.fill('#ti','Второй чат'); p.click('[data-chips=gS] [data-v="0"]'); p.click('[data-chips=gB] [data-v="0"]'); p.fill('#em_seller','x@t.io'); p.fill('#em_buyer','x@t.io'); p.click('#nx'); p.wait_for_selector('#del'); p.click('#del'); p.wait_for_selector('[data-chat]'); shot(p,'arc'); p.click('[data-chat]'); p.wait_for_selector('#pg'); shot(p,'trash'); p.click('#pg'); p.click('dialog .main'); p.wait_for_selector('#pg',state='detached'); p.wait_for_timeout(300)
    for l in ['en','de','fr','zh']: s.select_option('#lg',l); shot(s,'chat_'+l)
    print('OVER',over); print('ERR',errs)
