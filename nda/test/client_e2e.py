# Клиент: карточка, вход по коду, согласие, данные, Face ID (виртуальный ключ), новая сделка с выбором клиента, подпись, реквизиты, удаление
import json,time
from playwright.sync_api import sync_playwright
B='http://localhost:8099'; TEL=dict(viewport={'width':390,'height':844},device_scale_factor=2,has_touch=True,is_mobile=True); PC=dict(viewport={'width':1440,'height':900}); errs=[]; over=[]
def mails(to,t): return [m for m in json.load(open('/tmp/mails.json')) if m[0]==t and m[1]==to]
def shot(p,n,full=False):
    p.wait_for_timeout(300); w=p.evaluate('[document.documentElement.scrollWidth,innerWidth]'); w[0]>w[1] and over.append((n,w)); p.screenshot(path=f'/tmp/w_{n}.png',full_page=full)
def draw(p):
    p.locator('.pad canvas').scroll_into_view_if_needed(); b=p.locator('.pad canvas').bounding_box(); p.mouse.move(b['x']+50,b['y']+90); p.mouse.down(); [p.mouse.move(b['x']+50+j*18,b['y']+90+(j%2)*40) for j in range(11)]; p.mouse.up()
with sync_playwright() as w:
    br=w.chromium.launch()
    def page(loc,V,key=False):
        x=br.new_context(locale=loc,permissions=['notifications'],**V); p=x.new_page(); p.set_default_timeout(9000); p.on('pageerror',lambda e:errs.append(str(e))); p.on('console',lambda m:m.type=='error' and errs.append(m.text))
        if key: s=x.new_cdp_session(p); s.send('WebAuthn.enable'); s.send('WebAuthn.addVirtualAuthenticator',dict(options=dict(protocol='ctap2',transport='internal',hasResidentKey=True,hasUserVerification=True,isUserVerified=True,automaticPresenceSimulation=True)))
        return p
    p=page('ru-RU',TEL,True); p.goto(B); p.click('#go'); p.wait_for_selector('#ce'); shot(p,'k_login'); p.click('[data-v=admin]'); p.fill('#em','owner@test.io'); p.fill('#pw','test-pass-123'); p.click('.main'); p.wait_for_selector('#cls'); shot(p,'k_home',True)
    # Face ID админа
    p.click('#tg'); p.wait_for_selector('#fa'); shot(p,'k_sec'); p.click('#fa'); p.wait_for_selector('[data-kx]'); shot(p,'k_sec2'); p.click('#out'); p.wait_for_selector('.start'); p.click('#go'); p.wait_for_selector('#fid'); p.wait_for_timeout(400); p.click('#fid'); p.wait_for_selector('#cls'); print('админ вошёл по Face ID')
    p.click('#tp'); p.wait_for_selector('#nf'); p.fill('#nm','Роман'); p.click('#nf button'); p.wait_for_timeout(700); assert p.inner_text('h1')=='Роман'; shot(p,'m_me',True); p.click('#cw'); p.fill('#po','wrong-pass-1'); p.fill('#p1','test-pass-123'); p.fill('#p2','test-pass-123'); p.click('#pc .main'); p.wait_for_timeout(900); print('неверный пароль:',p.inner_text('#toast')); shot(p,'m_pw'); p.click('#cn'); p.wait_for_selector('#ce'); p.click('#oa'); p.wait_for_selector('dialog .main'); shot(p,'m_all'); p.click('dialog [data-x=no]')
    for w in (360,390):
        p.set_viewport_size({'width':w,'height':780})
        for l in ('en','fr','es','de','zh','ar','ru'):
            p.select_option('#top select',l); p.wait_for_selector('#nf'); p.wait_for_timeout(250); assert p.evaluate("document.documentElement.scrollWidth<=innerWidth&&document.querySelector('#tp').offsetHeight<50&&[...document.querySelectorAll('#top *')].every(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})"),(w,l)
    p.click('#bk'); p.wait_for_selector('#st'); shot(p,'m_home',True); p.click('#st'); p.wait_for_selector('#cc'); shot(p,'m_set',True); p.click('#bk'); p.wait_for_selector('#cls')
    d=page('ru-RU',PC); d.goto(B); d.click('#go'); d.click('[data-v=admin]'); d.fill('#em','owner@test.io'); d.fill('#pw','test-pass-123'); d.click('.main'); d.wait_for_selector('#nav [data-go=me]'); d.click('#nav [data-go=me]'); d.wait_for_selector('#nf'); shot(d,'m_pc'); d.close()
    # новый клиент
    p.click('#cls'); p.wait_for_selector('#nw'); p.click('#nw'); p.fill('#cn','Иван Агентов'); p.fill('#ce','agent@t.io'); p.select_option('#cl','ru'); shot(p,'k_new'); p.click('#nf .main'); p.wait_for_selector('#sh'); shot(p,'k_card0')
    q=page('ru-RU',TEL,True); q.goto(mails('agent@t.io','client_invite')[-1][2]); q.wait_for_selector('#lb .main'); assert q.locator('#ce').count()==0; q.click('#lb .main'); q.wait_for_selector('#cc'); shot(q,'k_code'); q.fill('#cc','000001'); q.wait_for_function("!document.querySelector('#toast').hidden"); q.fill('#cc',mails('agent@t.io','client_code')[-1][5]); q.wait_for_selector('#ok'); shot(q,'k_agree'); q.click('#ok'); q.wait_for_selector('#ed'); shot(q,'k_cab',True)
    q.click('#ed'); q.click('#cd [data-v=person]'); q.fill('#name','Ivan Agentov'); q.fill('#country','UAE'); q.fill('#address','Dubai, Marina 5'); q.click('#cd .main'); q.wait_for_function("document.querySelector('#cd').innerText.includes('Dubai')"); q.set_input_files('#pf','/tmp/pass.jpg'); q.wait_for_function("document.querySelector('#cabin').innerText.includes('Загружен')")
    q.click('#fa'); q.wait_for_selector('[data-kx]'); q.click('#out'); q.wait_for_selector('.start'); q.click('#go'); q.wait_for_selector('#fid'); q.wait_for_timeout(400); q.click('#fid'); q.wait_for_selector('#ed'); print('клиент вошёл по Face ID'); shot(q,'k_cab2',True)
    # сделка с выбором клиента
    p.click('#bk'); p.wait_for_selector('[data-cl]'); shot(p,'k_list'); p.click('#bk'); p.wait_for_selector('#new'); p.click('#new'); p.fill('#ti','Поставка топлива'); p.fill('#es','Поставка дизеля EN590, 100 000 тонн'); p.click('#nx'); p.wait_for_selector('[data-pick=S1_0]'); p.fill('#em_seller','s@t.io'); p.fill('#em_buyer','b@t.io'); p.click('[data-pick=S1_0]'); shot(p,'k_pick'); p.click('dialog [data-cl]'); p.wait_for_function("document.querySelector('#em_S1_0').value==='agent@t.io'"); assert p.input_value('#em_seller')=='s@t.io'; p.fill('#em_B1_0','z@t.io'); shot(p,'k_wiz',True); p.click('#nx'); p.wait_for_selector('#t_title'); p.click('#nx'); p.wait_for_timeout(500)
    if p.locator('dialog .main').is_visible(): p.click('dialog .main')
    p.wait_for_selector('[data-doc]')
    # подпись: в кабинете, данные подставлены
    q.reload(); q.wait_for_selector('.start'); q.click('#go'); q.wait_for_selector('.rowa'); shot(q,'k_wait'); q.click('.rowa'); q.wait_for_selector('#form'); assert q.input_value('#name')=='Ivan Agentov' and q.locator('#pf').count()==0; shot(q,'k_sign',True); draw(q); q.check('#agree'); q.click('#go'); q.wait_for_selector('.okbox'); print('подписано данными из кабинета')
    # та же ссылка на чужом устройстве: данных нет, вход поверх документа
    r=page('ru-RU',PC); r.goto(mails('agent@t.io','invite')[-1][2]); r.wait_for_selector('.okbox')
    p.click('#bk'); p.wait_for_selector('#new'); p.click('#new'); p.fill('#ti','Вторая поставка'); p.fill('#es','Поставка дизеля EN590, 100 000 тонн'); p.click('#nx'); p.wait_for_selector('[data-pick=S1_0]'); p.click('[data-pick=seller]'); p.click('dialog [data-cl]'); p.wait_for_function("document.querySelector('#em_seller').value==='agent@t.io'"); p.fill('#em_buyer','b@t.io'); p.fill('#em_S1_0','y@t.io'); p.fill('#em_B1_0','z@t.io'); p.click('#nx'); p.wait_for_selector('#t_title'); p.click('#nx'); p.wait_for_timeout(500)
    if p.locator('dialog .main').is_visible(): p.click('dialog .main')
    p.wait_for_selector('[data-doc]'); r.goto(B+'/#x'); r.goto(mails('agent@t.io','invite')[-1][2]); r.reload(); r.wait_for_selector('#cin'); assert r.input_value('#name')=='' and r.locator('#pf').count()==1 and 'Dubai' not in r.content(); shot(r,'k_tip'); r.click('#cin'); r.wait_for_selector('#cx .main'); shot(r,'k_auth'); r.click('#cx .main'); r.wait_for_selector('#cc'); r.wait_for_timeout(300); r.fill('#cc',mails('agent@t.io','client_code')[-1][5]); r.wait_for_function("document.querySelector('#name')?.value==='Ivan Agentov'"); assert r.locator('#pf').count()==0; shot(r,'k_filled'); print('вход поверх документа: данные подставились')
    r.goto(B+'/#client'); r.wait_for_selector('#ed'); shot(r,'k_cabpc')
    # реквизиты и подтверждение
    r.click('#ep'); r.click('[data-v="USDT TRC-20"]'); r.fill('#wallet','TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'); r.click('#cp .main'); r.wait_for_function("document.querySelector('#cp').innerText.includes('Lj6t')"); assert 'TR7NH' not in r.content()
    u=page('ru-RU',PC); u.goto(B); u.click('#go'); u.click('[data-v=admin]'); u.fill('#em','owner@test.io'); u.fill('#pw','test-pass-123'); u.click('.main'); u.wait_for_selector('#nav [data-go=cls] .cnt'); u.click('#nav [data-go=cls]'); u.wait_for_selector('main [data-cl]'); shot(u,'k_listpc'); u.click('main [data-cl]'); u.wait_for_selector('#py'); shot(u,'k_cardpc'); u.click('#pv'); u.wait_for_selector('dialog img.pass'); u.click('dialog [data-x=no]'); u.click('#ps'); u.wait_for_selector('dialog dl'); assert 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' in u.inner_text('dialog'); u.click('dialog [data-x=no]'); u.click('#py'); u.wait_for_selector('#pp'); shot(u,'k_cardpc2')
    u.goto(mails('owner@test.io','client_payout')[-1][2]); u.wait_for_selector('#sh'); u.click('#tr'); u.click('dialog .main'); u.wait_for_selector('#rs'); shot(u,'k_trash'); u.click('#rs'); u.wait_for_selector('#sh')
    # арабский, 30 минут, удаление
    r.reload(); r.goto(B+'/#client'); r.wait_for_selector('#lb'); q.goto(B+'/#client'); q.wait_for_selector('#fid'); q.wait_for_timeout(400); q.click('#fid'); q.wait_for_selector('#er'); q.select_option('#lg','ar'); q.wait_for_function("document.dir==='rtl'"); shot(q,'k_ar',True); q.click('#er'); shot(q,'k_del'); q.click('dialog .main'); q.wait_for_selector('.start'); u.click('#bk'); u.wait_for_selector('#nw'); assert u.locator('main [data-cl]').count()==0
    print('OVER',over); print('ERR',errs)
