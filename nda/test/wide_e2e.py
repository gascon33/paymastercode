import json,zipfile
from playwright.sync_api import sync_playwright
B='http://localhost:8099'; PC=dict(viewport={'width':1440,'height':900}); PAD=dict(viewport={'width':1180,'height':820},has_touch=True,is_mobile=True); TEL=dict(viewport={'width':390,'height':844},device_scale_factor=2,has_touch=True,is_mobile=True)
link=lambda to,t:[m for m in json.load(open('/tmp/mails.json')) if m[0]==t and m[1]==to][-1][2]
errs=[];over=[]
def shot(p,n):
    p.wait_for_timeout(350); w=p.evaluate('[document.documentElement.scrollWidth,innerWidth]'); w[0]>w[1] and over.append((n,w)); p.screenshot(path=f'/tmp/w_{n}.png')
with sync_playwright() as w:
    br=w.chromium.launch()
    def page(loc,V):
        p=br.new_context(locale=loc,accept_downloads=True,**V).new_page(); p.set_default_timeout(9000); p.on('pageerror',lambda e:errs.append(str(e))); p.on('console',lambda m:m.type=='error' and errs.append(m.text)); p.on('response',lambda r:r.status>=400 and print('HTTP',r.status,r.url,(r.request.post_data or '')[:60],r.text()[:80])); return p
    def say(p,t): p.fill('#tx',t); p.press('#tx','Enter') if p.viewport_size['width']==1440 else p.click('#say .main'); p.wait_for_function("document.querySelector('#tx').value===''")
    p=page('ru-RU',PC); p.goto(B); p.click('#go'); p.click('[data-v=admin]'); p.fill('#em','owner@test.io'); p.fill('#pw','test-pass-123'); p.click('.main'); p.wait_for_selector('#nav [data-go=nc]'); shot(p,'home0')
    p.click('#nav [data-go=nc]'); p.wait_for_selector('#ti'); shot(p,'newchat'); p.fill('#ti','x'*5); p.click('#nav [data-go=set]'); p.wait_for_selector('dialog .main'); p.click('dialog .main'); p.wait_for_selector('#cc'); shot(p,'settings')
    p.click('#nav [data-go=nc]'); p.click('[data-v=deal]'); p.wait_for_selector('#bm'); p.click('#bm summary'); p.fill('#ti','Поставка дизельного топлива')
    for k,m in dict(seller='s@t.io',buyer='b@t.io',S1_0='a1@t.io',B1_0='a2@t.io').items(): p.fill('#em_'+k,m)
    p.click('#nx'); p.wait_for_selector('#msgs')
    s=page('ru-RU',TEL); s.goto(link('s@t.io','chat')); s.click('#ok'); s.wait_for_selector('#msgs'); b=page('ar-AE',PAD); b.goto(link('b@t.io','chat')); b.click('#ok'); b.wait_for_selector('#msgs')
    for i in range(9): say(p,f'Сообщение {i}: обсуждаем объём и условия поставки.')
    say(b,'هل السعر CIF ممكن؟'); p.wait_for_function("document.querySelector('#msgs').innerText.includes('CIF')"); p.wait_for_timeout(500); r=p.evaluate("(()=>{const m=document.querySelector('#msgs');return [m.scrollTop+m.clientHeight,m.scrollHeight,document.documentElement.scrollHeight,innerHeight]})()"); assert r[1]-r[0]<4 and r[2]<=r[3],r; shot(p,'chat'); shot(b,'chat_pad')
    # видео вместе с чатом
    p.click('#vc'); p.click('dialog .main'); p.wait_for_selector('#call iframe'); say(p,'Пишу во время звонка'); shot(p,'call'); p.click('#call .ct'); shot(p,'call_full'); p.evaluate("window.fr=document.querySelector('#call iframe').contentWindow"); p.click('#call .ct'); assert p.evaluate("window.fr===document.querySelector('#call iframe').contentWindow")
    s.wait_for_selector('[data-join]'); s.click('[data-join]'); s.click('dialog .main'); s.wait_for_selector('#call iframe'); shot(s,'tel_full'); say(p,'Видно счётчик?'); s.wait_for_selector('#call .ct .cnt'); shot(s,'tel_cnt'); s.click('#call .ct'); s.wait_for_timeout(200); say(s,'Да, пишу и говорю'); shot(s,'tel_dock')
    s.set_viewport_size({'width':390,'height':500}); shot(s,'tel_kb'); s.set_viewport_size({'width':390,'height':844}); s.click('#call .lv'); assert s.evaluate("document.body.className").find('dock')<0; shot(s,'tel_after'); b.click('#vc'); b.click('dialog .main'); b.wait_for_selector('#call iframe'); shot(b,'pad_call'); b.click('#call .lv')
    p.click('#call .lv'); p.wait_for_selector('#acts'); p.wait_for_timeout(200); assert p.locator('#nav').is_visible()
    # вкладка в фоне: счётчик
    p.evaluate("Object.defineProperty(document,'hidden',{get:()=>window.H,configurable:true});window.H=true"); say(s,'Вы здесь?'); p.wait_for_function("document.title.startsWith('(')",timeout=16000); print('вкладка:',p.title()); p.evaluate("window.H=false;document.dispatchEvent(new Event('visibilitychange'))"); assert not p.title().startswith('(')
    # почта участника
    o=p.evaluate("1"); p.click('#nav [data-go=nc]'); p.fill('#ti','Просто поговорить'); p.click('#nx'); p.wait_for_selector('#sh'); p.evaluate("navigator.share=async x=>{window.shared=x}"); p.click('#sh'); g=page('fr-FR',PC); g.goto(p.evaluate('window.shared.url')); g.fill('#nk','Anne'); g.click('#ok'); g.wait_for_selector('#ml'); shot(g,'guest'); g.click('#ml'); g.fill('#dv','anne@t.io'); shot(g,'mail'); g.click('dialog .main'); g.wait_for_function("document.querySelector('#acts').innerText.includes('anne@t.io')"); g.click('#ml'); g.click('#off'); g.wait_for_function("!document.querySelector('#acts').innerText.includes('anne@t.io')")
    say(g,'Bonjour'); p.wait_for_function("document.querySelector('#msgs').innerText.includes('Bonjour')"); p.click('#nav li:last-child [data-nv]'); p.wait_for_timeout(500); say(g,'Encore'); p.wait_for_selector('#nav .cnt',timeout=25000); print('вкладка:',p.title())
    # NDA из чата
    p.click('#nd'); p.wait_for_selector('#es'); p.wait_for_selector('#sk article'); p.fill('#ti','Поставка топлива EN590'); assert 'EN590' in p.inner_text('#sk'); shot(p,'nda1'); p.click('#nx'); p.wait_for_selector('#em_seller'); shot(p,'nda2'); p.click('#nx'); p.wait_for_selector('#t_title'); shot(p,'nda3'); p.click('#nx'); p.wait_for_timeout(400)
    if p.locator('dialog .main').is_visible(): p.click('dialog .main')
    p.wait_for_selector('#see article'); shot(p,'deal')
    # подписание на компьютере, подпись - с телефона
    for i,(m,n) in enumerate([('s@t.io','Ivan Petrov'),('b@t.io','John Buyer'),('a1@t.io','Agent One'),('a2@t.io','Agent Two')]):
        q=page('ru-RU',PC); q.goto(link(m,'invite')); q.wait_for_selector('#form'); 
        if i==0: shot(q,'sign')
        q.click('[data-v=person]'); q.fill('#name',n); q.fill('#country','UAE'); q.fill('#address','Dubai, Street 5'); q.set_input_files('#pf','/tmp/pass.jpg')
        q.locator('.qr').click(); q.wait_for_selector('.qrc svg'); k=q.get_attribute('.qrc','data-k')
        if i==0: shot(q,'qr')
        t=page('ru-RU',TEL); t.goto(f'{B}/#p={k}'); t.wait_for_selector('.pad canvas'); bx=t.locator('.pad canvas').bounding_box(); t.mouse.move(bx['x']+60,bx['y']+100); t.mouse.down(); [t.mouse.move(bx['x']+60+j*20,bx['y']+100+(j%2)*50) for j in range(10)]; t.mouse.up()
        if i==0: shot(t,'tel_pad')
        t.click('#ok'); t.wait_for_selector('.okbox'); q.wait_for_selector('.pad .ext',timeout=8000); q.check('#agree')
        if i==0: q.locator('.pad').scroll_into_view_if_needed(); shot(q,'signed_pad')
        q.click('#go'); q.wait_for_selector('.okbox'); 
        if i==3: shot(q,'done')
        q.context.close(); t.context.close()
    p.click('#nav [data-go=home]'); p.wait_for_selector('[data-deal]'); shot(p,'home'); p.click('[data-deal]'); p.wait_for_selector('#see article'); p.click('[data-doc]'); p.wait_for_selector('.pt'); shot(p,'card'); p.click('#bk'); p.wait_for_selector('#cf'); p.click('#cf'); p.fill('#va','5'); shot(p,'com'); p.click('#bk'); p.wait_for_selector('#zip')
    with p.expect_download(timeout=30000) as d: p.click('#zip')
    d.value.save_as('/tmp/a.zip'); z=zipfile.ZipFile('/tmp/a.zip'); print(d.value.suggested_filename); assert z.testzip() is None; [print('  ',i.filename,i.file_size) for i in z.infolist()]; z.extractall('/tmp/az')
    p.wait_for_timeout(500); p.click('#nav [data-go=arc]'); p.wait_for_selector('h1'); shot(p,'arc'); p.click('#nav li button'); p.wait_for_selector('#msgs'); 
    p.click('#nav li:has-text("Просто") button'); p.wait_for_function("document.querySelector('#msgs').innerText.includes('Encore')"); p.click('.zp summary'); 
    with p.expect_download(timeout=30000) as d: p.click('#zip')
    print(d.value.suggested_filename); p.click('#del'); p.wait_for_selector('main [data-chat]'); p.click('main [data-chat]'); p.wait_for_selector('#pg'); shot(p,'trash'); p.click('#pg'); p.wait_for_timeout(200); assert 'ещё не скачана' not in p.inner_text('dialog'); p.click('dialog .main'); p.wait_for_selector('#pg',state='detached')
    print('OVER',over); print('ERR',errs)
