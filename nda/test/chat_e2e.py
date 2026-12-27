import json,re
from playwright.sync_api import sync_playwright
B='http://localhost:8099'; V=dict(viewport={'width':390,'height':844},device_scale_factor=2,has_touch=True,is_mobile=True)
mails=lambda t:[m for m in json.load(open('/tmp/mails.json')) if m[0]==t]
link=lambda to,t:[m for m in mails(t) if m[1]==to][-1][2]
errs=[];over=[]  # 404 у убранного участника - ожидаемый ответ
def shot(p,n,full=False):
    p.wait_for_timeout(250); w=p.evaluate('document.documentElement.scrollWidth'); w>390 and over.append((n,w)); p.screenshot(path=f'/tmp/c_{n}.png',full_page=full)
with sync_playwright() as w:
    br=w.chromium.launch()
    def page(loc):
        p=br.new_context(locale=loc,**V).new_page(); p.set_default_timeout(9000); p.on('pageerror',lambda e:errs.append(str(e))); p.on('console',lambda m:m.type=='error' and errs.append(m.text)); return p
    def say(p,t): p.fill('#tx',t); p.click('#say .main'); p.wait_for_function("document.querySelector('#tx').value===''")
    p=page('ru-RU'); p.goto(B); p.click('#go'); p.fill('#em','owner@test.io'); p.fill('#pw','test-pass-123'); p.click('.main'); p.wait_for_selector('#nc'); shot(p,'home'); p.click('#tp'); p.wait_for_selector('#trs'); assert not p.locator('#trs').is_checked(); p.locator('#trs').scroll_into_view_if_needed(); shot(p,'tr_off'); p.click('#trs'); p.wait_for_selector('#trs:checked'); p.wait_for_timeout(300); assert p.locator('#trs').is_checked(); p.click('#bk'); p.wait_for_selector('#nc'); p.click('#nc'); p.wait_for_selector('#ti'); shot(p,'newchat'); p.click('#nx'); p.wait_for_selector('#toast:visible'); p.fill('#ti','Поставка дизельного топлива'); p.click('#bm summary'); p.wait_for_selector('#em_seller:visible')
    for k,m in dict(seller='s@t.io',buyer='b@t.io',S1_0='a1@t.io',B1_0='a2@t.io').items(): p.fill('#em_'+k,m)
    p.select_option('#lg_buyer','ar'); shot(p,'form',True); p.click('#nx'); p.wait_for_selector('#msgs'); print(p.inner_text('#toast'))
    s=page('ru-RU'); s.goto(link('s@t.io','chat')); s.wait_for_selector('.rules'); shot(s,'rules',True); s.click('#ok'); s.wait_for_selector('#msgs')
    b=page('ar-AE'); b.goto(link('b@t.io','chat')); b.wait_for_selector('.rules'); shot(b,'rules_ar',True); b.click('#ok'); b.wait_for_selector('#msgs')
    say(s,'Здравствуйте. Предлагаем EN590, 50 000 тонн в месяц, FOB Роттердам.'); say(s,'Мой телефон +7 912 345-67-89'); print('скрыто:',s.inner_text('#toast')); b.wait_for_function("document.querySelectorAll('.msgs li').length>=2&&!document.querySelector('.msgs').innerText.includes('ترجمة')"); assert '912' not in b.inner_text('#msgs'); say(b,'هل السعر CIF ممكن؟'); say(p,'Добрый день, помогу с документами.'); s.wait_for_function("document.querySelectorAll('.msgs li').length>=4"); s.wait_for_timeout(4500); r=s.evaluate("[document.querySelector('.msgs li:last-child').getBoundingClientRect().bottom,document.querySelector('#say').getBoundingClientRect().top]"); assert r[0]<=r[1]+1,r; shot(s,'chat_s'); shot(b,'chat_ar')
    f=s.locator('[data-flip]').first; f.click(); assert 'هل' in s.inner_text('#msgs'); s.click('#ppl summary'); shot(s,'people'); assert '@' not in s.inner_text('#ppl'); s.click('#ppl summary')
    s.click('#vc'); shot(s,'call_q'); s.click('dialog .main'); s.wait_for_selector('#call iframe'); s.wait_for_timeout(500); shot(s,'call'); print('комната:',s.frame_locator('#call iframe').locator('body').inner_text()); s.click('#call .lv'); assert s.locator('#call').count()==0
    b.wait_for_selector('[data-join]'); b.click('[data-join]'); b.click('dialog .main'); b.wait_for_selector('#call iframe'); b.click('#call .lv')
    s.click('#nd'); s.click('dialog .main'); s.wait_for_timeout(600); p.wait_for_selector('[data-nda]'); shot(p,'admin'); p.click('#ppl summary'); shot(p,'admin_ppl'); p.click('#ppl summary')
    p.click('#bk'); p.wait_for_selector('#nc'); say(b,'نعم'); p.reload(); p.wait_for_selector('.cnt'); shot(p,'home2'); p.click('[data-chat]'); p.wait_for_selector('[data-nda]'); p.click('[data-nda]'); p.wait_for_selector('#es'); print('черновик:',p.input_value('#es')); shot(p,'nda1'); p.click('#nx'); p.wait_for_selector('#em_seller'); assert p.input_value('#em_buyer')=='b@t.io' and p.input_value('#lg_buyer')=='ar'; p.click('#nx'); p.wait_for_selector('#t_title'); p.click('#nx'); p.wait_for_timeout(400)
    if p.locator('dialog .main').is_visible(): p.click('dialog .main')
    p.wait_for_selector('#ch'); shot(p,'deal'); p.click('#ch'); p.wait_for_selector('#msgs'); assert p.locator('#del').count()==0
    s.wait_for_selector('#acts a.main',timeout=9000); shot(s,'sign'); s.click('#acts a.main'); s.wait_for_selector('#form'); s.go_back(); s.wait_for_selector('#msgs')
    n=p.context.new_page(); n.goto(p.evaluate("fetch('/api/nda',{method:'POST',headers:{'X-Session':localStorage['pmc-nda']},body:JSON.stringify({action:'list'})}).then(r=>r.json()).then(r=>location.origin+'/#chat='+r.chats[0].id)")); n.wait_for_selector('#msgs'); n.close()
    p.click('#bk'); p.wait_for_selector('.stp'); p.click('#bk'); p.wait_for_selector('#nc'); p.click('#nc'); p.fill('#ti','Второй чат'); p.click('#nx'); p.wait_for_selector('#sh'); print(p.inner_text('#toast')); shot(p,'open2')
    p.evaluate("navigator.share=async x=>{window.shared=x}"); p.click('#sh'); u=p.evaluate('window.shared'); print('ссылка:',u['text']); assert '#j=' in u['url']
    g=page('fr-FR'); g.goto(u['url']); g.wait_for_selector('[data-chips=role]'); shot(g,'door',True); g.click('#ok'); g.wait_for_selector('#toast:visible'); g.click('[data-v=buyer]'); g.click('#ok'); g.wait_for_selector('#msgs'); assert g.locator('#sh').count()==0; say(g,'Bonjour'); g2=g.context.new_page(); g2.goto(u['url']); g2.wait_for_selector('#msgs'); assert 'Bonjour' in g2.inner_text('#msgs'); g2.close()
    p.wait_for_function("document.querySelector('#msgs').innerText.includes('Bonjour')"); p.click('#vc'); p.click('dialog .main'); p.wait_for_selector('#call iframe'); shot(p,'call_adm'); p.click('#call .sh'); v=p.evaluate('window.shared'); print('видео:',v['text']); assert v['url'].endswith('&v=1'); p.click('#call .lv')
    k=page('en-GB'); k.goto(v['url']); k.wait_for_selector('[data-chips=role]'); assert k.locator('[data-v=buyer]').count()==0; k.click('[data-v=S]'); k.click('#ok'); k.wait_for_selector('dialog .main'); k.click('dialog .main'); k.wait_for_selector('#call iframe'); p.wait_for_function("document.querySelectorAll('#seats li').length===2"); assert p.inner_text('#num')=='2'; p.click('#ppl summary'); shot(p,'ppl2'); p.locator('[data-kick]').last.click(); p.click('dialog .main'); p.wait_for_function("document.querySelectorAll('#seats li').length===1"); k.wait_for_selector('.card.center',timeout=9000)
    p.wait_for_selector('#del'); p.click('#del'); p.wait_for_selector('[data-chat]'); shot(p,'arc'); p.click('[data-chat]'); p.wait_for_selector('#pg'); shot(p,'trash'); p.click('#pg'); p.click('dialog .main'); p.wait_for_selector('#pg',state='detached'); p.wait_for_timeout(300)
    for l in ['en','de','fr','zh']: s.select_option('#lg',l); shot(s,'chat_'+l)
    print('OVER',over); print('ERR',errs)
