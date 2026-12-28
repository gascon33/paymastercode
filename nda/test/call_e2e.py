# Кнопка «Видеозвонок»: ссылка заранее, ожидание, вход сам появляется после начала
from playwright.sync_api import sync_playwright
B='http://localhost:8099'; TEL=dict(viewport={'width':390,'height':844},device_scale_factor=2,has_touch=True,is_mobile=True); PC=dict(viewport={'width':1440,'height':900}); errs=[]; over=[]
def shot(p,n):
    p.wait_for_timeout(300); w=p.evaluate('[document.documentElement.scrollWidth,innerWidth]'); w[0]>w[1] and over.append((n,w)); p.screenshot(path=f'/tmp/w_{n}.png')
with sync_playwright() as w:
    br=w.chromium.launch()
    def page(loc,V):
        p=br.new_context(locale=loc,**V).new_page(); p.set_default_timeout(9000); p.on('pageerror',lambda e:errs.append(str(e))); p.on('console',lambda m:m.type=='error' and errs.append(m.text)); return p
    p=page('ru-RU',TEL); p.add_init_script("navigator.share=async x=>{(window.S=window.S||[]).push(x)}"); p.goto(B); p.click('#go'); p.click('[data-v=admin]'); p.fill('#em','owner@test.io'); p.fill('#pw','test-pass-123'); p.click('.main'); p.wait_for_selector('#nv'); p.wait_for_timeout(600); assert not p.locator('#nav').is_visible(); shot(p,'c_home')
    p.click('#nv'); p.wait_for_selector('#cs'); p.wait_for_function('window.S?.length===1'); shot(p,'c_ready'); p.click('#cs'); p.wait_for_function('window.S.length===2'); u=p.evaluate('S[0].url'); assert u.endswith('&v=1') and p.evaluate('S[1].url')==u; print(p.evaluate('S[0].text')); p.click('dialog [data-x=no]'); assert 'Видеозвонок' in p.inner_text('h1'); p.click('#sh'); assert p.evaluate('S[2].url')==u; shot(p,'c_chat')
    g=page('fr-FR',TEL); g.goto(u); g.fill('#nk','Anne'); g.click('#ok'); g.wait_for_selector('#lobby'); shot(g,'c_lobby'); g.click('dialog [data-x=mail]'); g.wait_for_selector('#dv'); g.fill('#dv','anne@t.io'); g.click('dialog .main'); g.wait_for_function("document.querySelector('#acts').innerText.includes('anne@t.io')")
    k=page('en-GB',PC); k.goto(u); k.fill('#nk','Bob'); k.click('#ok'); k.wait_for_selector('#lobby'); shot(k,'c_lobby_pc')
    p.click('#vc'); p.click('dialog [data-x=ok]'); p.wait_for_selector('#call iframe')
    for q in (g,k): q.wait_for_function("document.querySelector('dialog').open&&!document.querySelector('#lobby')",timeout=12000); 
    shot(g,'c_join'); 
    for q in (g,k): q.click('dialog [data-x=ok]'); q.wait_for_selector('#call iframe')
    r=page('ru-RU',PC); r.add_init_script("Object.defineProperty(navigator,'share',{value:undefined})"); r.goto(B); r.click('#go'); r.click('[data-v=admin]'); r.fill('#em','owner@test.io'); r.fill('#pw','test-pass-123'); r.click('.main'); r.click('#nav [data-go=vc]'); r.wait_for_selector('#cs'); shot(r,'c_pc'); r.click('dialog [data-x=ok]'); r.wait_for_selector('#call iframe'); assert not r.evaluate("document.querySelector('dialog').open")
    p.evaluate('1'); assert not p.locator('#nav').is_visible(); print('OVER',over); print('ERR',errs)
