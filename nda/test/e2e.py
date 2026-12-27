import json,re
from playwright.sync_api import sync_playwright
B='http://localhost:8099'
def draw(p):
    b=p.locator('.pad canvas'); b.scroll_into_view_if_needed(); r=b.bounding_box(); m=p.mouse
    m.move(r['x']+50,r['y']+100); m.down()
    for i in range(24): m.move(r['x']+50+i*9,r['y']+100+(35 if i%4<2 else -35))
    m.up()
with sync_playwright() as w:
    br=w.chromium.launch(); c=br.new_context(viewport={'width':390,'height':844},device_scale_factor=2,locale='ru-RU',has_touch=True,is_mobile=True,accept_downloads=True)
    errs=[]
    def page(ctx):
        p=ctx.new_page(); p.on('pageerror',lambda e:errs.append(str(e))); p.on('console',lambda m:m.type=='error' and errs.append(m.text)); return p
    p=page(c); p.goto(B+'/#setup=SETUP1'); p.fill('#pw','test-pass-123'); p.fill('#pw2','test-pass-123'); p.click('.main'); p.wait_for_selector('#new'); p.click('#new')
    p.wait_for_selector('.pad'); p.click('[data-v=company]')
    for k,v in dict(company='PayMaster Test Ltd',reg='123456',name='Test Operator',position='Director',country='France',address='1 rue Test, 33000 Bordeaux',em='owner@test.io').items(): p.fill('#'+k,v)
    draw(p); p.click('.main'); p.wait_for_selector('#ti'); p.screenshot(path='/tmp/1.png')
    p.fill('#ti','Поставка дизельного топлива'); p.fill('#es','Поставка дизельного топлива EN590, пробная партия 100 000 тонн, далее ежемесячно, FOB, регион Персидского залива'); p.click('#nx')
    p.wait_for_selector('[data-chips=n]'); p.click('[data-chips=n] [data-v="4"]')
    for i,(r,e) in enumerate([('seller','s@t.io'),('buyer','b@t.io'),('buyerAgent','a@t.io'),('other','o@t.io')]):
        p.click(f'[data-chips=role{i}] [data-v={r}]'); p.fill(f'#em{i}',e)
    p.fill('#ol3','Инспектор'); p.screenshot(path='/tmp/2.png',full_page=True); p.click('#nx'); p.wait_for_selector('#t2'); p.wait_for_timeout(300); p.screenshot(path='/tmp/3.png',full_page=True)
    p.click('#nx'); p.wait_for_selector('.pt'); p.wait_for_timeout(300); p.screenshot(path='/tmp/4.png',full_page=True)
    ms=[m for m in json.load(open('/tmp/mails.json')) if m[0]=='invite'][-4:]; print([m[1] for m in ms])
    names=['Seller Man','Buyer Dame','Agent Secret','Inspector Ivan']
    for i,m in enumerate(ms):
        c2=br.new_context(viewport={'width':390,'height':844},device_scale_factor=2,locale='ru-RU' if i%2==0 else 'en-US',has_touch=True,is_mobile=True,accept_downloads=True); q=page(c2); q.goto(m[2]); q.wait_for_selector('#form')
        if i==0: q.click('#go'); q.wait_for_timeout(200); print('empty:',q.inner_text('#toast')); q.screenshot(path='/tmp/5.png',full_page=True)
        co=i<2; q.click('[data-v=%s]'%('company' if co else 'person'))
        d=dict(name=names[i],country='UAE',address='Dubai, Test street 5'); 
        if co: d.update(company=['Oil Seller FZE','Acheteur SARL'][i],reg='R-77',position='CEO')
        for k,v in d.items(): q.fill('#'+k,v)
        assert names[i] in q.inner_text('#paper')
        q.set_input_files('#pf','/tmp/pass.jpg'); q.wait_for_selector('.file img'); draw(q)
        if i==1:
            q.click('[data-l=ru]'); assert q.input_value('#name')==names[1]; q.click('[data-l=en]'); draw(q)
        q.check('#agree')
        if i==0: q.screenshot(path='/tmp/6.png',full_page=True)
        raw=q.evaluate("async t=>JSON.stringify(await (await fetch('/api/nda',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'open',t})})).json())",m[2].split('#s=')[1])
        assert not any(n in raw for n in names),'leak before'
        q.click('#go'); q.wait_for_selector('.okbox'); 
        if i==0: q.screenshot(path='/tmp/7.png',full_page=True)
        c2.close()
    q=page(c); q.goto(ms[0][2]); q.wait_for_selector('#pdf'); raw=q.content(); assert 'Buyer Dame' in raw and 'Agent Secret' not in raw,'final view'
    raw=q.evaluate("async t=>JSON.stringify(await (await fetch('/api/nda',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'open',t})})).json())",ms[0][2].split('#s=')[1]); assert 'Agent Secret' not in raw
    with q.expect_download() as dl: q.click('#pdf')
    dl.value.save_as('/tmp/nda.pdf')
    q.click('[data-v="USDT TRC-20"]'); q.fill('#wallet','bad'); q.click('#pay .main'); q.wait_for_timeout(300); print('wallet:',q.inner_text('#toast')); q.fill('#wallet','TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'); q.screenshot(path='/tmp/8.png',full_page=True); q.click('#pay .main'); q.wait_for_selector('#pay',state='detached')
    p.click('#bk'); p.wait_for_selector('.docs button'); p.screenshot(path='/tmp/9.png'); p.click('.docs button'); p.wait_for_selector('[data-a=pass]'); assert 'Agent Secret' in p.content(); p.screenshot(path='/tmp/10.png',full_page=True)
    p.locator('[data-a=pass]').first.click(); p.wait_for_selector('.pass'); p.screenshot(path='/tmp/11.png'); p.click('dialog .ghost'); p.locator('[data-a=pay]').first.click(); p.wait_for_selector('dl'); print(p.inner_text('dl')); p.click('dialog .ghost')
    p.click('#close'); p.click('dialog .main'); p.wait_for_selector('#close',state='detached'); assert p.locator('[data-a=pass]').count()==0
    print('overflow',p.evaluate('document.documentElement.scrollWidth')); print('ERR',errs)
