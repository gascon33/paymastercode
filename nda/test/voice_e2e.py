# Сервер: CSP=1 node test/local.mjs. Голосовой ввод и проверка субтитров: в микрофон браузера идёт запись живой речи. Файлы: /tmp/mic_ru.wav, /tmp/mic_en.wav
import re
from playwright.sync_api import sync_playwright
B='http://localhost:8099'; TEL=dict(viewport={'width':390,'height':844},device_scale_factor=2,has_touch=True,is_mobile=True,permissions=['microphone','camera']); errs=[]; over=[]
def till(p,js,s=40): # wait_for_function запрещён политикой страницы
    for _ in range(s*10):
        if p.evaluate(js): return
        p.wait_for_timeout(100)
    p.screenshot(path='/tmp/v_fail.png'); raise AssertionError(js)
def shot(p,n,full=False):
    p.wait_for_timeout(250); w=p.evaluate('[document.documentElement.scrollWidth,innerWidth]'); w[0]>w[1] and over.append((n,w)); p.screenshot(path=f'/tmp/v_{n}.png',full_page=full)
with sync_playwright() as w:
    def browser(f): return w.chromium.launch(args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',f'--use-file-for-fake-audio-capture={f}'])
    def page(br,loc,**V):
        p=br.new_context(locale=loc,**(V or TEL)).new_page(); p.set_default_timeout(30000); p.on('pageerror',lambda e:errs.append(str(e))); p.on('console',lambda m:m.type in('error','warning') and errs.append(m.text)); return p
    def login(p): p.goto(B); p.click('#go'); p.click('[data-v=admin]'); p.fill('#em','owner@test.io'); p.fill('#pw','test-pass-123'); p.click('.main'); p.wait_for_selector('#nv')
    ru=browser('/tmp/mic_ru.wav'); p=page(ru,'ru-RU'); p.add_init_script("navigator.share=async x=>{window.shared=x}"); reqs=[]; p.on('response',lambda r:r.status>399 and print('HTTP',r.status,r.url)); p.on('request',lambda r:reqs.append((r.method,r.url,len(r.post_data or '')))); login(p)
    p.click('#nc'); p.fill('#ti','Голосовая проверка'); p.click('#nx'); p.wait_for_selector('#mic'); shot(p,'chat'); p.fill('#tx','Коллеги.'); p.click('#mic'); p.wait_for_selector('#vs'); shot(p,'first'); p.click('dialog .main'); p.wait_for_selector('.say.rec'); till(p,"document.querySelector('#tx').value.includes('Рим')"); shot(p,'rec'); till(p,"document.querySelector('#tx').value.includes('вокруг')"); p.wait_for_timeout(800); p.click('#say .main'); p.wait_for_selector('.say:not(.rec)'); t=p.input_value('#tx'); print('текст:',t); assert t.startswith('Коллеги. ') and 'повторил он' in t and 'вокруг нас' in t; shot(p,'done'); assert p.is_visible('#vh') and not p.is_visible('#toast')
    p.click('#say .main'); till(p,"document.querySelector('.msgs .mine')?.innerText.includes('повторил он')"); shot(p,'sent'); assert all(l<3000 for m,u,l in reqs if m=='POST'), 'звук ушёл в сеть'; assert all(u.startswith(B) or u.startswith('blob:') for m,u,l in reqs)
    # отмена возвращает прежний текст; второй раз окна с языком нет и модель не скачивается
    N=lambda:len([1 for m,u,l in reqs if '/v/en-' in u])
    p.fill('#tx','Черновик'); k=N(); p.click('#mic'); p.wait_for_selector('.say.rec'); p.wait_for_timeout(2500); p.click('#vx'); assert p.input_value('#tx')=='Черновик'; assert p.locator('.say.rec').count()==0; assert N()==k; print('скачиваний модели:',k)
    p.click('#mic'); p.wait_for_selector('.say.rec'); p.reload(); p.wait_for_selector('#nv'); p.click('[data-chat]'); p.wait_for_selector('#mic'); p.click('#mic'); till(p,"document.querySelector('#tx').value.includes('Рим')"); assert N()==k,'второе скачивание'
    p.click('#vc'); p.click('dialog .main'); p.wait_for_selector('#call iframe'); assert p.locator('.say.rec').count()==0; p.click('#call .ct'); assert not p.locator('#mic').is_visible(); shot(p,'incall'); p.click('#call .lv'); assert p.locator('#mic').is_visible()
    # гость на английском
    p.click('#sh'); u=p.evaluate('shared.url').replace('&v=1',''); en=browser('/tmp/mic_en.wav'); g=page(en,'en-GB'); g.goto(u); g.fill('#nk','Anna'); g.click('#ok'); g.wait_for_selector('#mic'); g.click('#mic'); g.click('dialog .main'); till(g,"document.querySelector('#tx').value.includes('country')"); g.wait_for_timeout(5000); g.click('#say .main'); g.wait_for_selector('.say:not(.rec)'); t=g.input_value('#tx'); print('text:',t); assert 'sk not what your country' in t
    # смена языка на ходу: загружается другая модель, запись продолжается
    g.fill('#tx',''); g.click('#mic'); g.wait_for_selector('.say.rec'); g.wait_for_timeout(1500); g.select_option('#vl','fr'); g.wait_for_timeout(4000); assert g.locator('.say.rec').count()==1; g.click('#vx')
    # нет доступа к микрофону
    x=en.new_context(locale='ru-RU',viewport=TEL['viewport']).new_page(); x.add_init_script("navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('x','NotAllowedError')}"); x.goto(u); x.fill('#nk','Б'); x.click('#ok'); x.click('#mic'); x.click('dialog .main'); x.wait_for_selector('#toast:visible'); print(x.inner_text('#toast')); assert x.locator('.say.rec').count()==0
    for l in ['ar','zh','de','fr','es']: g.select_option('#lg',l); g.evaluate("localStorage.removeItem('pmc-vl')"); g.click('#mic'); g.wait_for_selector('#vs'); shot(g,'l_'+l); g.click('dialog .ghost'); assert g.locator('.say.rec').count()==0
    # субтитры: с камерой и с пробным звонком
    for call in (False,True):
        p.goto(B); p.reload(); p.wait_for_selector('#st'); p.click('#st'); p.click('#sbt'); p.wait_for_selector('#s1'); call or shot(p,'subs'); p.click('#s2' if call else '#s1'); till(p,"document.querySelector('#c1')?.textContent.length>20"); p.wait_for_timeout(700); shot(p,'subs_run'+str(int(call)))
        if call: assert 'Test' in p.frame_locator('#sv').locator('body').inner_text()
        p.click('#sx'); p.wait_for_selector('#cp'); shot(p,'subs_end'+str(int(call)),True); print(re.sub(r'\s+',' ',p.inner_text('main'))[:420])
    pc=page(ru,'ru-RU',viewport={'width':1440,'height':900},permissions=['microphone','camera']); pc.goto(u); pc.fill('#nk','ПК'); pc.click('#ok'); pc.click('#mic'); pc.click('dialog .main'); till(pc,"document.querySelector('#tx').value.includes('Рим')"); shot(pc,'pc')
    print('OVER',over); print('ERR',errs)
