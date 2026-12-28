// Кабинет клиента, раздел «Клиенты» у админов, вход по Face ID и пуш.
import { WORDS, EMAIL } from './text.js';
import { T } from './i18n.js';
import { K7 } from './cab-i18n.js';
import { DC } from './deal-i18n.js';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { root, $, $$, esc, of, f, c, lang, S, api, run, say, fail, toast, stay, field, langSel, ask, confirmBox, ownerHead, home, dateOf, actor, store, head, setLang, layout, load, showFile, payList, details, bindDetails, checkDetails, readFile, payFields, bindPay, start, adminIn, wide, ownerDoc } from './app.js';
import { dealPage } from './deal.js';
import { CH } from './chat-i18n.js';
const k = () => K7[lang], when = t => dateOf(t, true), standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1), sw = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const faceOk = () => !!window.PublicKeyCredential;

// ---------- вход клиента: по коду или Face ID. Кабинет закрывается сам через 30 минут без действий
export let cs = (() => { try { return localStorage.getItem('pmc-cl') || '' } catch { return '' } })(); const keep = s => { cs = s; store('pmc-cl', s) };
const device = () => { let d = store('pmc-dev'); if (!d) { d = [...crypto.getRandomValues(new Uint8Array(24))].map(x => x.toString(16).padStart(2, '0')).join(''); store('pmc-dev', d) } return d };
let used = Date.now(); for (const e of ['pointerdown', 'keydown', 'scroll']) addEventListener(e, () => used = Date.now(), { passive: true }); setInterval(() => { if (cs && Date.now() - used > 18e5) { keep(''); if ($('#cabin')) start() } }, 2e4);
export async function capi(action, x = {}) { try { return await api(action, { cs, ...x }) } catch (e) { if (e.message === 'client_login') { keep(''); if ($('#cabin')) { stay(); start.login('client') } } throw e } }
// Ответ телефона готовим заранее: iPhone показывает Face ID только сразу после нажатия.
let ready = null; const prepare = async () => { try { ready = { at: Date.now(), ...await api('keyStart') } } catch { ready = null } };
async function face() {
  if (!ready || Date.now() - ready.at > 24e4) await prepare(); if (!ready) fail('network_down'); const { k, options } = ready; ready = null; let resp;
  try { resp = await startAuthentication({ optionsJSON: options }) } catch (e) { prepare(); if (e.name === 'NotAllowedError' || e.name === 'AbortError') return null; fail('key_bad') }
  try { return await api('keyIn', { k, resp, device: device(), lang }) } catch (e) { prepare(); throw e }
}
export const faceBtn = () => faceOk() ? `<button type="button" class="ghost face" id="fid"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M9 9.5v1M15 9.5v1M12 9.5v3h-.8M9 15.2c1.7 1.3 4.3 1.3 6 0"/></svg><span>${k().fid}</span></button>` : '';
// Один ключ открывает либо кабинет админа, либо кабинет клиента: сервер сам знает, чей он.
export const onFace = (r, done) => { const b = $('#fid', r); if (!b) return; prepare(); b.onclick = () => run(b, async () => { const x = await face(); if (!x) return; if (x.session) await adminIn(x.session); else { keep(x.client); await done() } }) };
// Почта, затем код. id - приглашение или документ: тогда почту вводить не нужно.
export function codeForm(box, { id, done, wide: other }) {
  let who = id ? { id } : null; const step1 = () => { box.innerHTML = `<form novalidate>${who?.id ? '' : field('ce', c.email, who?.email || '', { type: 'email', attr: 'autocomplete="email" autocapitalize="off" inputmode="email"' })}<p class="note">${k().cP}</p><button class="main">${k().cG}</button></form>`; $('form', box).onsubmit = e => { e.preventDefault(); if (!who?.id) { const m = $('#ce', box).value.trim().toLowerCase(); if (!EMAIL.test(m)) { toast(say(Error('email'))); $('#ce', box).focus(); return } who = { email: m } } run($('.main', box), ask1) } };
  const ask1 = async () => { const r = await api('clientCode', { ...who, lang }); step2(r.to) };
  const step2 = to => {
    box.innerHTML = `<form novalidate><p class="note">${to ? f(k().cT, { m: `<b dir="ltr">${esc(to)}</b>` }) : k().cS}</p>${field('cc', k().cC, '', { ltr: true, max: 6, attr: 'inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*"' })}<button class="main">${c.enter}</button><div class="two"><button type="button" class="link" id="ca">${k().cA}</button><button type="button" class="link" id="co">${k().cO}</button></div></form>`; const I = $('#cc', box); I.focus();
    const go = () => run($('.main', box), async () => { const code = I.value.replace(/\D/g, ''); if (code.length !== 6) fail('code', I); try { keep((await api('clientLogin', { ...who, code, device: device(), lang })).client) } catch (e) { I.value = ''; I.focus(); throw e } await done() });
    I.oninput = () => { I.value = I.value.replace(/\D/g, ''); if (I.value.length === 6) go() }; $('form', box).onsubmit = e => { e.preventDefault(); go() }; $('#ca', box).onclick = () => run(null, ask1); $('#co', box).onclick = () => { who = null; step1(); other?.() };
  }; step1();
}
// Вход поверх документа: после него данные подставляются в открытую форму.
export const authBox = (id, done) => ask(`<h2>${k().cab}</h2>${faceBtn()}<div id="cx"></div><button type="button" class="ghost gapt" data-x="no">${c.cancel}</button>`, d => { const ok = async () => { d.close(); await done() }; onFace(d, ok); codeForm($('#cx', d), { id, done: ok }) });

// ---------- кабинет клиента
const stateOf = d => d.wait ? ['ok', T[lang].send] : d.signed || d.status !== 'open' ? ['ok', c.p_signed] : ['', c.p_wait];
export async function clientCab(v) {
  store('pmc-role', 'client'); if (!v) { load(); try { v = await capi('clientMe') } catch (e) { if (e.message !== 'client_login') { root.innerHTML = `<section class="card center" id="cabin"><p>${say(e)}</p><button class="main" id="again">${c.retry}</button></section>`; $('#again').onclick = () => clientCab() } else start.login('client'); return } }
  setLang(store('pmc-lang') || v.lang); const t = T[lang], redraw = () => clientCab(v), y = $('#cabin') ? scrollY : 0; head('', redraw); document.title = k().cab + ' · PayMasterCode'; clearBadge();
  if (!v.agreed) {
    root.innerHTML = `<div id="cabin" class="slim"><section class="intro"><small dir="ltr">${esc(v.email)}</small><h1 dir="auto">${esc(v.name)}</h1></section><section class="card"><h2>${k().agT}</h2><ul class="rules">${['a1', 'a2', 'a3', 'a4', 'a5'].map(x => `<li>${k()[x]}</li>`).join('')}</ul><button class="main" id="ok">${k().agB}</button></section><button class="link" id="out">${c.logout}</button></div>`;
    $('#ok').onclick = e => run(e.target, async () => clientCab(await capi('clientAgree', { agree: true }))); $('#out').onclick = out; scrollTo(0, 0); return;
  }
  const q = v.details, wait = v.docs.filter(d => d.wait), rest = v.docs.filter(d => !d.wait), row = d => `<li><a class="rowa" href="${esc(d.link)}"><span><b dir="auto">${esc(of(d.title))}</b><small>${esc(d.number)} · ${esc(of(d.role))}</small></span><span class="st ${stateOf(d)[0]}">${stateOf(d)[1]}</span></a></li>`;
  layout('wd'); root.innerHTML = `<div id="cabin" class="hm cl"><div class="hb"><section class="intro"><small dir="ltr">${esc(v.email)}</small><h1 dir="auto">${esc(v.name)}</h1></section>${wait.length ? `<h3>${k().wt}</h3><ul class="docs">${wait.map(row).join('')}</ul>` : ''}${v.chats.length ? `<h3>${CH[lang].chats}</h3><ul class="docs">${v.chats.map(x => `<li><a class="rowa" href="${esc(x.link)}"><span><b dir="auto">${esc(of(x.title))}</b><small>${esc(x.number)} · ${when(x.at)}</small></span>${x.unread ? `<span class="cnt">${x.unread}</span>` : ''}</a></li>`).join('')}</ul>` : ''}${rest.length || !wait.length ? `<h3>${k().docs}</h3>` : ''}${rest.length ? `<ul class="docs">${rest.map(row).join('')}</ul>` : wait.length ? '' : `<p class="note">${k().nod}</p>`}</div>
  <div class="ha"><section class="card" id="cd"><h2>${k().data}</h2>${q ? `<p dir="auto">${q.kind === 'company' ? `<b>${esc(q.company)}</b>, ${WORDS[lang].reg} ${esc(q.reg)}<br>${esc(q.name)}, ${esc(q.position)}` : `<b>${esc(q.name)}</b>`}<br>${esc(q.address)}, ${esc(q.country)}</p>` : `<p class="note">${k().fill}</p>`}<button class="${q ? 'ghost' : 'main'}" id="ed">${q ? c.edit : k().add}</button></section>
  <section class="card"><h2>${c.passport}</h2><p class="note">${v.passport ? f(k().paY, { d: dateOf(v.passport) }).replace('..', '.') : t.photo}</p><label class="ghost up"><input type="file" id="pf" accept="image/*,application/pdf"><span>${v.passport ? k().rep : k().add}</span></label></section>
  <section class="card" id="cp"><h2>${k().payT}</h2>${v.payout ? `<p class="ok">${f(k().payY, { m: `<span dir="ltr">${esc(v.payout)}</span>` })}</p>` : ''}${v.payoutNew ? `<p class="warn">${f(k().payW, { m: `<span dir="ltr">${esc(v.payoutNew)}</span>` })}</p>` : ''}<p class="note">${k().payP}</p><button class="ghost" id="ep">${v.payout || v.payoutNew ? k().rep : k().add}</button></section>
  <section class="card" id="sec"></section><button class="link" id="out">${c.logout}</button><button class="link bad" id="er">${k().del}</button></div></div>`;
  $('#ed').onclick = () => { const b = $('#cd'), z = { ...(q || {}) }; b.innerHTML = `<h2>${k().data}</h2><form novalidate>${details(t, z)}<div class="two"><button type="button" class="ghost" id="cn">${c.cancel}</button><button class="main">${c.save}</button></div></form>`; bindDetails(b, t, z); $('#cn').onclick = redraw; $('form', b).onsubmit = e => { e.preventDefault(); run($('.main', b), async () => { checkDetails(z); v = await capi('clientDetails', { details: z }); toast(c.saved); stay(); redraw() }) } };
  $('#pf').onchange = e => { const file = e.target.files[0]; if (file) run(null, async () => { const p = await readFile(file); $('.up').classList.add('wt2'); try { v = await capi('clientPassport', { file: p.data }) } finally { $('.up')?.classList.remove('wt2') } toast(c.saved); stay(); redraw() }) };
  $('#ep').onclick = () => { const b = $('#cp'); b.innerHTML = `<h2>${k().payT}</h2><form novalidate>${payFields(t)}<div class="two"><button type="button" class="ghost" id="cn">${c.cancel}</button><button class="main">${c.save}</button></div></form>`; const get = bindPay(b); $('#cn').onclick = redraw; $('form', b).onsubmit = e => { e.preventDefault(); run($('.main', b), async () => { v = await capi('clientPayout', { payout: get() }); toast(c.saved); stay(); redraw() }) } };
  $('#out').onclick = out; $('#er').onclick = async () => { if (await confirmBox(k().del, k().delP, k().delB)) run(null, async () => { await capi('clientErase', { sure: true }); keep(''); toast(k().delD); stay(); start() }) };
  safety($('#sec'), () => ({ cs })); scrollTo(0, y);
}
const out = () => run(null, async () => { try { await pushOff({ cs }); await api('clientOut', { cs }) } catch { } keep(''); start() });

// ---------- Face ID и пуш: один и тот же блок у админа, PayMaster и клиента
const reg = async () => (await navigator.serviceWorker.getRegistration('/sw.js')) || navigator.serviceWorker.register('/sw.js'), sub = async () => { const r = await navigator.serviceWorker.getRegistration('/sw.js'); return r ? r.pushManager.getSubscription() : null };
export async function pushOff(a) { if (!sw) return; const s = await sub(); if (!s) return; try { await api('pushOff', { ...a, endpoint: s.endpoint }) } finally { await s.unsubscribe() } }
async function pushOn(a) {
  if (await Notification.requestPermission() !== 'granted') return; await reg(); const r = await navigator.serviceWorker.ready, { key } = await api('pushKey'), raw = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/') + '='), x => x.charCodeAt(0));
  let s; try { s = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw }) } catch (e) { console.error(e); fail('push') } await api('pushOn', { ...a, sub: s.toJSON(), lang });
}
// Подписка принадлежит тому, кто сейчас вошёл на этом телефоне.
export const pushSync = async a => { try { if (!sw || Notification.permission !== 'granted') return; const s = await sub(); if (s) await api('pushOn', { ...a, sub: s.toJSON(), lang, quiet: true }) } catch { } };
export const clearBadge = () => { try { navigator.clearAppBadge?.().catch(() => { }) } catch { } };
export async function safety(box, auth) {
  let keys = []; try { ({ keys = [] } = { keys: await api('keys', auth()) }) } catch { return } if (!box.isConnected) return; const s = sw ? await sub().catch(() => null) : null, on = s && Notification.permission === 'granted', again = () => safety(box, auth);
  const face = !faceOk() ? `<p class="note">${k().fNo}</p>` : `${keys.length ? `<p class="ok">${k().fOk}</p><ul class="stat">${keys.map(x => `<li><span dir="ltr">${esc(x.name || '')}<br><small>${when(x.used || x.created)}</small></span><button type="button" class="tl" data-kx="${esc(x.id)}">${k().fX}</button></li>`).join('')}</ul>` : ''}<button type="button" class="${keys.length ? 'ghost' : 'main'}" id="fa">${keys.length ? k().fAdd : k().fOn}</button><p class="note gap0">${k().fP}</p>`;
  const push = on ? `<p class="ok">${k().pY}</p><button type="button" class="ghost" id="po">${k().pX}</button>` : ios && !standalone() ? `<p><b>${k().pI}</b></p><ol class="rules">${[k().pI1, k().pI2, k().pI3].map(x => `<li>${x}</li>`).join('')}</ol>` : !sw ? `<p class="note">${k().pZ}</p>` : Notification.permission === 'denied' ? `<p class="warn">${k().pN}</p>` : `<button type="button" class="main" id="pn">${k().pOn}</button><p class="note gap0">${k().pP}</p>`;
  box.innerHTML = `<h2>${k().sec}</h2>${face}<hr>${push}`;
  $('#fa', box)?.addEventListener('click', e => run(e.currentTarget, async () => { const { k: id, options } = await api('keyAddStart', auth()); let resp; try { resp = await startRegistration({ optionsJSON: options }) } catch (x) { if (x.name === 'NotAllowedError' || x.name === 'AbortError') return; if (x.name === 'InvalidStateError') { toast(k().fOk); return } console.error(x); fail('key_bad') } await api('keyAdd', { ...auth(), k: id, resp }); toast(k().fOk); again() }));
  $$('[data-kx]', box).forEach(b => b.onclick = async () => { if (await confirmBox(k().fX + '?', k().fXP, k().fX)) run(b, async () => { await api('keyDel', { ...auth(), id: b.dataset.kx }); again() }) });
  $('#pn', box)?.addEventListener('click', e => run(e.currentTarget, async () => { try { await pushOn(auth()) } finally { again() } })); $('#po', box)?.addEventListener('click', e => run(e.currentTarget, async () => { await pushOff(auth()); again() }));
}

// ---------- клиенты у админов
const badgeOf = x => x.wait ? ['warn', k().s3] : x.ready ? ['ok', k().s2] : x.agreed ? ['', k().s1] : ['', k().s0];
const clientRow = x => `<li><button data-cl="${x.id}"><span><b dir="auto">${esc(x.name)}</b><small dir="ltr">${esc(x.email)}</small></span><span class="st ${badgeOf(x)[0]}">${x.trashed ? '' : badgeOf(x)[1]}</span></button></li>`;
export async function clientsPage() {
  const all = await api('clients'), live = all.filter(x => !x.trashed), old = all.filter(x => x.trashed); ownerHead(() => run(null, clientsPage), 'cls'); document.title = k().cl + ' · PayMasterCode'; scrollTo(0, 0);
  root.innerHTML = `<button class="link back nw" id="bk">${DC[lang].all}</button><h1>${k().cl}</h1><button class="main big" id="nw">${k().clN}</button>${live.length ? `<ul class="docs">${live.map(clientRow).join('')}</ul>` : `<section class="card center"><p>${k().cl0}</p></section>`}${old.length ? `<h3>${DC[lang].arcDel}</h3><ul class="docs">${old.map(clientRow).join('')}</ul>` : ''}`;
  $('#bk').onclick = home; $('#nw').onclick = newClient; $$('[data-cl]').forEach(b => b.onclick = () => run(b, async () => clientCard(await api('client', { id: b.dataset.cl }))));
}
function newClient() {
  const old = { n: $('#cn')?.value || '', e: $('#ce')?.value || '', l: $('#cl')?.value || 'en' }; ownerHead(newClient, 'cls'); scrollTo(0, 0);
  root.innerHTML = `<button class="link back" id="bk">${k().cl}</button><h1>${k().clN}</h1><form class="card" id="nf" novalidate>${field('cn', k().clNm, old.n, { max: 120, attr: 'autocomplete="off"' })}${field('ce', c.email, old.e, { type: 'email', attr: 'inputmode="email" autocapitalize="off" autocomplete="off"' })}<label class="f"><span>${c.mailLang}</span>${langSel('cl', old.l, 1)}</label><p class="note">${k().clP}</p><button class="main">${k().clC}</button></form>`;
  $('#bk').onclick = () => run(null, clientsPage); $('#nf').onsubmit = e => { e.preventDefault(); run($('#nf .main'), async () => { if ($('#cn').value.trim().length < 2) fail('name', $('#cn')); if (!EMAIL.test($('#ce').value.trim().toLowerCase())) fail('email', $('#ce')); const x = await api('clientNew', { name: $('#cn').value, email: $('#ce').value, lang: $('#cl').value }); toast(x.mail === 'sent' ? k().clD : k().clF); stay(); clientCard(x) }) };
}
export function clientCard(x) {
  const q = x.details, act = (name, b, more) => run(b, async () => { const r = await api(name, { id: x.id, ...more }); const y = scrollY; stay(); clientCard(r); scrollTo(0, y); return r }), ev = e => `${e.actor === 'client' ? k().me_ : actor(e.actor)}: ${k()['e_' + e.event] || e.event}${e.note ? ` (${e.note})` : ''}`;
  ownerHead(() => clientCard(x), 'cls'); layout('wd'); document.title = x.name + ' · PayMasterCode'; const [cls, st] = badgeOf(x);
  root.innerHTML = `<button class="link back" id="bk">${k().cl}</button><section class="intro"><small dir="ltr">${esc(x.email)}</small><h1 dir="auto">${esc(x.name)}</h1><p class="${cls}">${x.trashed ? DC[lang].arcDel : st}</p></section>${x.trashed ? `<section class="card slim2"><p>${k().trP}</p><button class="main" id="rs">${DC[lang].restore}</button><button class="link bad" id="pg">${DC[lang].purge}</button></section>` : ''}<div class="split"><div class="sl">
  ${x.payoutNew ? `<section class="card tmode on"><h2>${f(k().fr, { m: `<span dir="ltr">${esc(x.payoutNew)}</span>` })}</h2><p>${k().okP}</p><button class="ghost" id="ps">${k().see}</button>${x.canOk ? `<div class="two"><button class="ghost" id="pn">${k().okN}</button><button class="main" id="py">${k().okB}</button></div>` : `<p>${k().okM}</p>`}</section>` : ''}
  <section class="card"><h2>${k().cdt}</h2>${q ? `<p dir="auto">${q.kind === 'company' ? `<b>${esc(q.company)}</b>, ${WORDS[lang].reg} ${esc(q.reg)}<br>${esc(q.name)}, ${esc(q.position)}` : `<b>${esc(q.name)}</b>`}<br>${esc(q.address)}, ${esc(q.country)}</p>` : `<p class="note">${k().no}</p>`}<div class="btns">${x.trashed ? '' : `<button id="sh">${c.share}</button>${x.agreed ? '' : `<button id="rm">${c.remind}</button>`}<button id="ed">${c.edit}</button>`}</div></section>
  <section class="card"><h2>${c.passport}</h2>${x.passport ? `<p>${when(x.passport)}<br><small class="hash" dir="ltr">${k().hs}: ${esc(x.hash.slice(0, 16))}…</small></p><div class="btns"><button id="pv">${k().see}</button></div>` : `<p class="note">${k().noP}</p>`}</section>
  <section class="card"><h2>${k().payT}</h2>${x.payout ? `<p><span dir="ltr">${esc(x.payout)}</span></p><div class="btns"><button id="pp">${k().see}</button></div>` : `<p class="note">${k().noM}</p>`}</section></div><div class="sr"><h3>${k().dls}</h3>${x.docs.length ? `<ul class="docs">${x.docs.map(d => `<li><button data-dl="${d.deal || ''}" data-id="${d.id}"><span><b dir="auto">${esc(of(d.title))}</b><small>${esc(d.number)} · ${esc(of(d.role))}</small></span></button></li>`).join('')}</ul>` : `<p class="note">${DC[lang].none}</p>`}<details class="card" ${wide.matches ? 'open' : ''}><summary>${c.journal}</summary><ul class="log">${x.events.map(e => `<li><time>${when(e.at)}</time><span>${esc(ev(e))}</span></li>`).join('')}</ul></details>${x.trashed ? '' : `<button class="link bad" id="tr">${DC[lang].trash}</button>`}</div></div>`;
  $('#bk').onclick = () => run(null, clientsPage); const on = (id, fn) => $('#' + id)?.addEventListener('click', e => fn(e.currentTarget));
  on('sh', async () => { if (navigator.share) { try { await navigator.share({ text: K7[x.lang].sh, url: x.link }) } catch { } } else { try { await navigator.clipboard.writeText(x.link); toast(c.copied) } catch { ask(`<h2>${c.linkT}</h2><p class="brk" dir="ltr">${esc(x.link)}</p><button class="main" data-x="no">${c.closeB}</button>`) } } });
  on('rm', async b => { const r = await act('clientRemind', b); if (r) toast(r.mail === 'sent' ? c.reminded : c.mailFail) }); on('pv', () => run(null, async () => showFile((await api('clientFile', { id: x.id })).file)));
  on('pp', () => run(null, async () => payList(await api('clientPay', { id: x.id })))); on('ps', () => run(null, async () => payList(await api('clientPay', { id: x.id, fresh: true })))); on('pn', b => act('clientPayNo', b)); on('py', async b => { if (await act('clientPayOk', b, { at: x.newAt })) toast(k().okD) });
  on('ed', async () => { let get; const v = await ask(`<h2>${c.edit}</h2>${field('cn', k().clNm, x.name, { max: 120 })}${field('ce', c.email, x.email, { type: 'email', attr: `autocapitalize="off" ${x.seen ? 'readonly' : ''}` })}<label class="f"><span>${c.mailLang}</span>${langSel('cl', x.lang, 1)}</label><div class="two"><button class="ghost" data-x="no">${c.cancel}</button><button class="main" data-x="ok">${c.save}</button></div>`, d => get = () => ({ name: $('#cn', d).value, email: $('#ce', d).value, lang: $('#cl', d).value })); if (v) act('clientSave', null, get()) });
  on('tr', async () => { if (await confirmBox(DC[lang].trash + '?', k().trP, DC[lang].trash)) act('clientTrash') }); on('rs', b => act('clientRestore', b)); on('pg', async b => { if (await confirmBox(DC[lang].purge + '?', k().puP, DC[lang].trash)) run(b, async () => { await api('clientPurge', { id: x.id }); toast(DC[lang].purged); stay(); await clientsPage() }) });
  $$('[data-dl]').forEach(b => b.onclick = () => run(b, async () => { if (b.dataset.dl) dealPage(await api('deal', { id: b.dataset.dl })); else ownerDoc(await api('doc', { id: b.dataset.id })); scrollTo(0, 0) }));
}

// ---------- выбор клиента вместо ввода почты
let book = [], bookAt = 0;
export const loadBook = async redo => { if (Date.now() - bookAt < 2e4) return; bookAt = Date.now(); try { const had = book.length; book = (await api('clients')).filter(x => !x.trashed); if (!!had !== !!book.length) redo?.() } catch { } };
export const pickBtn = id => book.length ? `<button type="button" class="inl pick" data-pick="${id}">${k().pk}</button>` : '';
export const nameOf = email => { const x = book.find(x => x.email === String(email || '').trim().toLowerCase()); return x ? `<p class="note pn" dir="auto">${esc(x.name)} · ${badgeOf(x)[1]}</p>` : '' };
export async function pickClient() { let id = null; await ask(`<h2>${k().pk}</h2><ul class="docs">${book.map(clientRow).join('')}</ul><button class="ghost" data-x="no">${c.cancel}</button>`, d => $$('[data-cl]', d).forEach(b => b.onclick = () => { id = b.dataset.cl; d.close() })); return book.find(x => x.id === id) || null }

