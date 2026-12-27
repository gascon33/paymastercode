import { LANGS, ALL, ROLES, LAWS, SAMPLE, WORDS, RTL, EMAIL, normalize, bodyText, readBody } from './text.js';
import { T, ERR, C } from './i18n.js';
const root = document.getElementById('app'), top = document.getElementById('top'), dlg = document.getElementById('dlg');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ''; v ? localStorage.setItem(k, v) : localStorage.removeItem(k) } catch { } return '' };
let session = store('pmc-nda'); const keep = s => { session = s; store('pmc-nda', s) };
let lang = 'en', tok = '', busy = false, c = C.en;
const setLang = l => { lang = ALL.includes(l) ? l : 'en'; c = C[lang]; document.documentElement.lang = lang; document.documentElement.dir = RTL(lang) ? 'rtl' : 'ltr' };
const browserLang = () => store('pmc-lang') || (navigator.languages || [navigator.language || 'en']).map(x => x.slice(0, 2)).find(x => ALL.includes(x)) || 'en';
const f = (s, o) => s.replace(/\{(\w)\}/g, (_, k) => o[k]);
const of = (o, l = lang) => o?.[l] || o?.en || Object.values(o || {})[0] || '';
class ApiError extends Error { }
async function api(action, x = {}) {
  let r, d; try { r = await fetch('/api/nda', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(session && !tok ? { 'X-Session': session } : {}) }, body: JSON.stringify({ action, ...x }) }) } catch { throw new ApiError('network_down') }
  try { d = await r.json() } catch { throw new ApiError('server') }
  if (!r.ok) { if (d.error === 'login' && !tok) { keep(''); login() } throw new ApiError(d.error || 'server') } return d;
}
const say = e => { let k = e.message, n = ''; if (k.startsWith('v:')) { const [, a, ...b] = k.split(':'); k = 'v_' + a; n = b.join(':'); if (LANGS[n]) n = LANGS[n] } if (!ERR[k] && !(e instanceof ApiError)) console.error(e); return f(of(ERR[k] || ERR.server), { n }) };
let keepToast = false, tt; const toast = m => { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, 5000) };
async function run(btn, fn, label) { if (busy) return; busy = true; const old = btn?.innerHTML; if (btn) { btn.disabled = true; if (label) btn.textContent = label } try { return await fn() } catch (e) { toast(say(e)); if (e.focus) e.focus.focus() } finally { busy = false; if (btn?.isConnected) { btn.disabled = false; if (label) btn.innerHTML = old } } }
const when = t => new Date(t).toLocaleString({ en: 'en-GB', ar: 'ar-u-nu-latn' }[lang] || lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const field = (id, label, v = '', o = {}) => `<label class="f"><span>${label}</span>${o.area ? `<textarea id="${id}" dir="auto" rows="${o.area}" maxlength="${o.max || 1200}" placeholder="${esc(o.ph || '')}">${esc(v)}</textarea>` : `<input id="${id}" dir="${o.type === 'email' || o.ltr ? 'ltr' : 'auto'}" type="${o.type || 'text'}" value="${esc(v)}" maxlength="${o.max || 200}" placeholder="${esc(o.ph || '')}" ${o.attr || ''}>`}</label>`;
const chips = (name, opts, v) => `<div class="chips" role="group" data-chips="${name}">${opts.map(([k, t]) => `<button type="button" aria-pressed="${String(k) === String(v)}" data-v="${esc(k)}">${esc(t)}</button>`).join('')}</div>`;
const onChips = (r, name, fn) => $$(`[data-chips="${name}"] button`, r).forEach(b => b.onclick = () => { $$(`[data-chips="${name}"] button`, r).forEach(z => z.setAttribute('aria-pressed', z === b)); fn(b.dataset.v) });
const langSel = (id, v, label) => `<select id="${id}" ${label ? '' : `aria-label="${T[lang].langL}"`}>${ALL.map(l => `<option value="${l}" ${l === v ? 'selected' : ''}>${LANGS[l]}</option>`).join('')}</select>`;
const ask = html => new Promise(ok => { dlg.innerHTML = html; dlg.showModal(); dlg.onclose = () => ok(null); $$('[data-x]', dlg).forEach(b => b.onclick = () => { dlg.onclose = null; const v = b.dataset.x, val = $('#dv', dlg)?.value; dlg.close(); ok(v === 'no' ? null : val ?? true) }) });
const confirmBox = (h, p, yes) => ask(`<h2>${h}</h2><p>${p}</p><div class="two"><button class="ghost" data-x="no">${c.cancel}</button><button class="main" data-x="ok">${yes}</button></div>`);
const load = () => root.innerHTML = '<div class="load" aria-busy="true"><i></i></div>';

// ---------- документ на экране
const code = p => p.code ? ` · <span class="nb">${esc(p.code)}</span>` : '';
function paper(v, l, me) {
  if (!v.text[l]) l = v.text.en ? 'en' : Object.keys(v.text)[0]; const t = v.text[l], w = WORDS[l];
  const person = p => { const q = p.mine && me ? me : p.details, open = q && (q.name || q.company); return `<li><div><b>${esc(of(p.label, l))}${code(p)}</b>${open ? `<span dir="auto">${q.kind === 'company' ? `${esc(q.company || '…')}${q.reg ? `, ${w.reg} ${esc(q.reg)}` : ''}<br>${w.represented} ${esc(q.name || '…')}${q.position ? `, ${esc(q.position)}` : ''}` : esc(q.name)}${q.address || q.country ? `<br>${esc([q.address, q.country].filter(Boolean).join(', '))}` : ''}</span>` : ''}</div>${p.signature ? `<img src="${esc(p.signature)}" alt="">` : `<em>${p.sample ? SAMPLE[l].split(' · ')[0] : p.signed ? w.signed : w.awaiting}</em>`}</li>` };
  return `<article class="paper" lang="${l}" dir="${RTL(l) ? 'rtl' : 'ltr'}"><header><b>PayMasterCode</b><span>${esc(v.number)}</span></header><h1>${esc(t.heading)}</h1><p class="sub">${esc(t.title)}</p>${t.clauses.map(([h, x], i) => `<h2>${i + 1}. ${esc(h)}</h2><p>${esc(x)}</p>`).join('')}<h2>${w.sheet}</h2><ol class="people">${v.parties.map(person).join('')}${person({ label: { [l]: 'PayMaster · ' + w.operator }, details: v.operator, signature: v.operator?.signature, signed: true, sample: !v.operator })}</ol></article>`;
}
const head = (right = '', change) => { if (!keepToast) $('#toast').hidden = true; keepToast = false; top.innerHTML = `<div class="brand" dir="ltr">PayMaster<i>Code</i></div><div class="right">${right}${langSel('lg', lang)}</div>`; $('#lg').onchange = e => { setLang(e.target.value); store('pmc-lang', lang); change() } };
async function pdf(v) {
  const { makePdf } = await import('./pdf.js'), file = new File([await makePdf(v, lang, async n => { const r = await fetch(`/f/${n}.ttf`).catch(() => null); if (!r?.ok) throw new ApiError('network_down'); return r.arrayBuffer() })], v.number + '.pdf', { type: 'application/pdf' });
  const u = URL.createObjectURL(file), a = document.createElement('a'); a.href = u; a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
}

// ---------- поле подписи
function pad(box) {
  const c = $('canvas', box), g = c.getContext('2d'); let pts = 0, last = null, saved = null;
  const size = () => { const r = c.getBoundingClientRect(), k = Math.min(3, devicePixelRatio || 1); if (!r.width) return; const old = pts ? c.toDataURL() : saved; c.width = r.width * k; c.height = r.height * k; g.setTransform(k, 0, 0, k, 0, 0); g.lineWidth = 2.6; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = '#10235c'; if (old) { const im = new Image; im.onload = () => g.drawImage(im, 0, 0, r.width, r.height); im.src = old } };
  size(); let w = innerWidth; addEventListener('resize', () => { if (c.isConnected && innerWidth !== w) { w = innerWidth; size() } });
  const at = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] };
  c.onpointerdown = e => { e.preventDefault(); c.setPointerCapture(e.pointerId); last = at(e); g.beginPath(); g.arc(...last, 1.2, 0, 7); g.fill(); box.classList.add('on') };
  c.onpointermove = e => { if (!last) return; for (const q of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const p = at(q), m = [(last[0] + p[0]) / 2, (last[1] + p[1]) / 2]; g.beginPath(); g.moveTo(...last); g.quadraticCurveTo(...m, ...p); g.stroke(); pts += Math.hypot(p[0] - last[0], p[1] - last[1]); last = p } };
  c.onpointerup = c.onpointercancel = () => last = null;
  const clear = () => { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.restore(); pts = 0; box.classList.remove('on') }; $('.clear', box).onclick = clear;
  return () => {
    if (pts < 40) return null; const px = g.getImageData(0, 0, c.width, c.height).data; let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0; for (let y = 0; y < c.height; y++)for (let x = 0; x < c.width; x++)if (px[(y * c.width + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
    const m = 8, w = x1 - x0 + 2 * m, h = y1 - y0 + 2 * m, k = Math.min(1, 700 / w, 300 / h), o = document.createElement('canvas'); o.width = w * k; o.height = h * k; o.getContext('2d').drawImage(c, x0 - m, y0 - m, w, h, 0, 0, o.width, o.height); return o.toDataURL('image/png');
  };
}
const padHtml = t => `<div class="pad"><canvas aria-label="${t.sign}"></canvas><span class="ph">${t.signHint}</span><button type="button" class="clear">${t.clear}</button></div>`;
const fail = (code, el) => { const e = new ApiError(code); e.focus = el; throw e };
const coFields = (t, q) => field('company', t.company_, q.company, { max: 160, attr: 'autocomplete="organization"' }) + field('country', t.country, q.country, { max: 80, attr: 'autocomplete="country-name"' }) + field('reg', t.reg, q.reg, { max: 80, attr: 'autocomplete="off"' }) + field('name', t.nameC, q.name, { max: 120, attr: 'autocomplete="name"' }) + field('position', t.position, q.position, { max: 100, attr: 'autocomplete="organization-title"' });
const CO = ['company', 'country', 'reg', 'name', 'position'], readCo = r => { const q = Object.fromEntries(CO.map(k => [k, $('#' + k, r).value])); for (const k of CO) if (q[k].trim().length < 2) fail(k, $('#' + k, r)); return q };
const details = (t, q = {}) => `${chips('kind', [['person', t.person], ['company', t.company]], q.kind)}<div id="det" ${q.kind ? '' : 'hidden'}><p class="note">${t.hint}</p><div id="co" ${q.kind === 'company' ? '' : 'hidden'}>${field('company', t.company_, q.company, { max: 160, attr: 'autocomplete="organization"' })}${field('reg', t.reg, q.reg, { max: 80, attr: 'autocomplete="off"' })}</div><label class="f"><span id="nl">${q.kind === 'company' ? t.nameC : t.name}</span><input id="name" dir="auto" maxlength="120" value="${esc(q.name || '')}" autocomplete="name"></label><div id="po" ${q.kind === 'company' ? '' : 'hidden'}>${field('position', t.position, q.position, { max: 100, attr: 'autocomplete="organization-title"' })}</div>${field('country', t.country, q.country, { max: 80, attr: 'autocomplete="country-name"' })}${field('address', t.address, q.address, { max: 240, attr: 'autocomplete="street-address"' })}</div>`;
function bindDetails(r, t, q, changed = () => { }) {
  onChips(r, 'kind', k => { q.kind = k; $('#det', r).hidden = false; $('#co', r).hidden = $('#po', r).hidden = k !== 'company'; $('#nl', r).textContent = k === 'company' ? t.nameC : t.name; changed() });
  for (const k of ['company', 'reg', 'name', 'position', 'country', 'address']) $('#' + k, r).oninput = e => { q[k] = e.target.value; changed() };
}
const checkDetails = q => { if (!q.kind) fail('kind', $('[data-chips=kind] button')); for (const k of q.kind === 'company' ? ['company', 'reg', 'name', 'position', 'country', 'address'] : ['name', 'country', 'address']) if ((q[k] || '').trim().length < 2) fail(k, $('#' + k)) };
async function readFile(f) {
  const url = b => new Promise((ok, no) => { const r = new FileReader; r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b) });
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) { if (f.size > 4e6) fail('passport_size'); return { data: (await url(f)).replace(/^data:[^;]*;/, 'data:application/pdf;'), name: f.name } }
  const u = URL.createObjectURL(f), im = new Image; im.src = u; try { await im.decode() } catch { fail('passport') } const k = Math.min(1, 2000 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); return { data: c.toDataURL('image/jpeg', .86), name: f.name, img: true };
}

// ---------- страница участника
const mine = {}; let pass = null, view = null, expanded = false;
async function party() {
  setLang(browserLang()); head('', party); load();
  try { view = await api('open', { t: tok }) } catch (e) { root.innerHTML = `<section class="card center"><h1>${say(e)}</h1></section>`; return }
  drawParty();
}
function drawParty() {
  const v = view, t = T[lang], me = v.parties.find(p => p.mine), done = ['signed', 'closed'].includes(v.status), form = v.status === 'open' && !me.signed; document.title = v.number + ' · PayMasterCode';
  head('', () => { const y = scrollY; drawParty(); scrollTo(0, y) });
  const banner = v.sample ? `<p class="banner">${t.sample}</p>` : '';
  const list = `<section class="card"><h2>${t.status}</h2><ul class="stat">${v.parties.map(p => `<li><span>${esc(of(p.label))}${code(p)}${p.mine ? ` <small>${t.youMark}</small>` : ''}</span><b class="${p.signed ? 'ok' : ''}">${p.signed ? t.done : t.pending}</b></li>`).join('')}<li><span>PayMaster</span><b class="ok">${v.operator ? t.done : of(SAMPLE).split(' · ')[0]}</b></li></ul>${done ? '' : `<p class="note">${t.names}</p>`}</section>`;
  const intro = v.status === 'cancelled' ? `<section class="card center"><p>${t.cancelled}</p></section>` : form ? `<section class="intro"><small>${t.you}</small><h1>${esc(of(me.label))}</h1><p>${esc(of(v.data.title))}</p>${me.code ? `<p class="code">${t.codeYou}: <b>${esc(me.code)}</b>. ${t.codeP}</p>` : ''}</section>`
    : `<section class="card center okbox"><h1>${done ? t.allT : t.signedT}</h1><p>${v.status === 'closed' ? t.closedDeal : done ? t.allP : t.signedP}</p>${done ? `<button class="main" id="pdf">${t.pdf}</button>` : ''}</section>`;
  const doc = v.status === 'cancelled' ? '' : `<section class="doc ${expanded ? 'open' : ''}"><div class="dochead"><h2>${form ? '1. ' + t.read : esc(v.number)}</h2></div><div class="clip" id="paper">${paper(v, lang, form ? mine : null)}</div><button type="button" class="more" id="more">${expanded ? t.less : t.full}</button></section>`;
  const sform = !form ? '' : `<form id="form" novalidate><section class="card"><h2>2. ${t.data}</h2>${details(t, mine)}</section><section class="card"><h2>3. ${t.passport}</h2><label class="file ${pass ? 'has' : ''}"><input type="file" id="pf" accept="image/*,application/pdf">${pass ? `${pass.img ? `<img src="${pass.data}" alt="">` : ''}<span><b>${t.ready}</b><small>${t.replace}</small></span>` : `<span><b>${t.photo}</b></span>`}</label><p class="note">${t.passHint}</p></section><section class="card"><h2>4. ${t.sign}</h2>${padHtml(t)}<label class="check"><input type="checkbox" id="agree"><span>${t.agree}</span></label><button class="main" id="go">${t.send}</button><button type="button" class="link" id="rep">${t.report}</button></section></form>`;
  const pay = v.status !== 'signed' ? '' : `<section class="card"><h2>${t.pay}</h2>${v.me.payout ? `<p>${t.payDone}</p>` : `<p class="note">${t.payP}</p><form id="pay" novalidate><h3>${t.wallet}</h3>${chips('net', [['USDT TRC-20', 'USDT TRC-20'], ['USDT ERC-20', 'USDT ERC-20'], ['USDT BEP-20', 'USDT BEP-20'], ['other', t.other]], '')}<div id="wal" hidden><div id="no" hidden>${field('netname', t.network, '', { max: 30 })}</div>${field('wallet', t.walletA, '', { max: 120, ltr: true, attr: 'autocomplete="off" autocapitalize="off" spellcheck="false"' })}</div><h3>${t.bank}</h3>${field('holder', t.holder, '', { max: 160 })}${field('iban', t.iban, '', { max: 60, attr: 'autocomplete="off"' })}${field('swift', t.swift, '', { max: 20, attr: 'autocomplete="off"' })}${field('bank', t.bankN, '', { max: 160 })}<p class="note">${t.payCheck}</p><button class="main">${t.paySend}</button></form>`}</section>`;
  root.innerHTML = banner + intro + doc + sform + (v.status === 'cancelled' ? '' : pay + list);
  $('#more')?.addEventListener('click', () => { expanded = !expanded; $('.doc').classList.toggle('open', expanded); $('#more').textContent = expanded ? t.less : t.full; if (!expanded) $('.doc').scrollIntoView() });
  $('#pdf')?.addEventListener('click', e => run(e.target, () => pdf(v)));
  if (form) {
    const live = () => { const s = $('.people', $('#paper')); const n = document.createElement('div'); n.innerHTML = paper(v, lang, mine); s.replaceWith($('.people', n)) }; bindDetails(root, t, mine, live); const get = pad($('.pad'));
    $('#pf').onchange = e => { const f = e.target.files[0]; if (f) run(null, async () => { pass = await readFile(f); const L = $('.file'); L.classList.add('has'); $$('img,span', L).forEach(z => z.remove()); L.insertAdjacentHTML('beforeend', `${pass.img ? `<img src="${pass.data}" alt="">` : ''}<span><b>${t.ready}</b><small>${t.replace}</small></span>`) }) };
    $('#form').onsubmit = e => { e.preventDefault(); run($('#go'), async () => { checkDetails(mine); if (!pass && !v.sample) fail('passport', $('#pf')); const s = get(); if (!s) fail('signature'); if (!$('#agree').checked) fail('agree', $('#agree')); view = await api('sign', { t: tok, hash: v.hash, agree: true, details: mine, signature: s, passport: pass?.data, lang }); pass = null; expanded = false; drawParty(); scrollTo(0, 0) }, t.wait) };
    $('#rep').onclick = async () => { const s = await ask(`<h2>${t.reportT}</h2><textarea id="dv" rows="4" maxlength="600"></textarea><div class="two"><button class="ghost" data-x="no">${t.cancel}</button><button class="main" data-x="ok">${t.reportB}</button></div>`); if (s !== null) run(null, async () => { await api('issue', { t: tok, text: s }); toast(t.reported) }) };
  }
  const P = $('#pay'); if (P) { let net = ''; onChips(P, 'net', k => { net = k; $('#wal').hidden = false; $('#no').hidden = k !== 'other' }); P.onsubmit = e => { e.preventDefault(); run($('.main', P), async () => { const g = i => $('#' + i, P).value.trim(); view = await api('payout', { t: tok, wallet: g('wallet'), network: net === 'other' ? g('netname') : net, holder: g('holder'), iban: g('iban'), swift: g('swift'), bank: g('bank') }); drawParty(); toast(t.payDone) }, t.wait) } }
}

// ---------- вход
function login() {
  setLang(browserLang()); tok = ''; head('', login);
  root.innerHTML = `<section class="card narrow"><h1>${c.cab}</h1><form id="lf">${field('em', c.email, '', { type: 'email', attr: 'autocomplete="username" autocapitalize="off"' })}${field('pw', c.pw, '', { type: 'password', attr: 'autocomplete="current-password"' })}<button class="main">${c.enter}</button></form><button class="link" id="fg">${c.forgot}</button><p class="note center">${c.partyHint}</p></section>`;
  $('#lf').onsubmit = e => { e.preventDefault(); run($('.main'), async () => { keep((await api('login', { email: $('#em').value, password: $('#pw').value })).session); await enter() }) };
  $('#fg').onclick = async () => { const v = await ask(`<h2>${c.forgot}</h2><p>${c.forgotP}</p>${field('dv', c.email, $('#em').value, { type: 'email', attr: 'autocapitalize="off"' })}<div class="two"><button class="ghost" data-x="no">${c.cancel}</button><button class="main" data-x="ok">${c.sendBtn}</button></div>`); if (v) run(null, async () => { if (!EMAIL.test(v.trim().toLowerCase())) fail('email'); await api('forgot', { email: v }); toast(c.forgotOk) }) };
}
async function setup(key) {
  tok = ''; setLang(browserLang()); head('', () => setup(key)); load(); let i; try { i = await api('setupInfo', { code: key }) } catch (e) { root.innerHTML = `<section class="card center"><h1>${say(e)}</h1></section>`; return }
  if (!store('pmc-lang')) setLang(i.lang); const draw = () => {
    const t = T[lang], q = i.company?.details || {}, old = Object.fromEntries($$('input', root).map(x => [x.id, x.value])); head('', draw);
    root.innerHTML = `<form id="sf" class="slim"><section class="card"><h1>${c.newPw}</h1><p class="note">${c.pwHint}</p><input type="email" autocomplete="username" value="${esc(i.email)}" readonly class="ro" dir="ltr" aria-label="${c.email}">${field('pw', c.pw, old.pw, { type: 'password', attr: 'autocomplete="new-password"' })}${field('pw2', c.pw2, old.pw2, { type: 'password', attr: 'autocomplete="new-password"' })}${i.company ? '' : `<button class="main">${c.save}</button>`}</section>${i.company ? `<section class="card"><h2>${c.companyT}</h2><p class="note">${c.companyP}</p>${coFields(t, { ...q, ...Object.fromEntries(CO.filter(k => old[k]).map(k => [k, old[k]])) })}</section><section class="card"><h2>${t.sign}</h2>${padHtml(t)}<label class="check"><input type="checkbox" id="agree"><span>${c.pmAgree}</span></label><button class="main">${c.doneBtn}</button></section>` : ''}</form>`;
    const get = i.company && pad($('.pad')); $('#sf').onsubmit = e => { e.preventDefault(); run($('#sf .main'), async () => {
      const p = $('#pw').value; if (p.length < 10) fail('weak', $('#pw')); if (p !== $('#pw2').value) fail('pw_match', $('#pw2')); const x = { code: key, password: p, lang };
      if (i.company) { x.details = readCo(root); x.signature = get(); if (!x.signature) fail('signature'); if (!$('#agree').checked) fail('agree', $('#agree')); x.agree = true }
      keep((await api('setup', x)).session); history.replaceState(null, '', '/'); await enter();
    }) };
  }; draw();
}

// ---------- кабинет
let S = null; const enter = async () => { S = await api('settings'); setLang(store('pmc-lang') || S.me.lang); if (lang !== S.me.lang) api('setLang', { lang }).catch(() => { }); home() };
const ownerHead = again => { head(`<button class="tl" id="tp">${c.settings}</button>`, () => { api('setLang', { lang }).catch(() => { }); again() }); $('#tp').onclick = () => run(null, settings) };
async function home() {
  tok = ''; document.title = c.cab + ' · PayMasterCode'; ownerHead(home); load(); let r; try { S = await api('settings'); r = await api('list') } catch (e) { if (e.message !== 'login') { root.innerHTML = `<section class="card center"><p>${say(e)}</p><button class="main" id="again">${c.retry}</button></section>`; $('#again').onclick = home } return }
  const real = !!S.company.signed;
  root.innerHTML = `${real ? '' : `<p class="banner">${c.sampleWhy}${S.me.role === 'owner' && !S.pm ? ` <button class="inl" id="inv">${c.inviteT}</button>` : ''}</p>`}<button class="main big" id="new">${real ? c.newNda : c.newSample}</button>${r.docs.length ? `<ul class="docs">${r.docs.map(d => `<li><button data-id="${d.id}"><span><b dir="auto">${esc(d.title)}</b><small>${esc(d.number)} · ${when(d.created)}</small></span><span class="st ${d.status}">${c['st_' + d.status]}<small>${d.issues ? c.hasIssue : `${d.signed} / ${d.total}`}</small></span></button></li>`).join('')}</ul>` : `<section class="card center"><p>${c.empty}</p></section>`}`;
  $('#inv')?.addEventListener('click', () => run(null, settings)); $('#new').onclick = () => wizard(); $$('[data-id]').forEach(b => b.onclick = () => run(b, async () => ownerDoc(await api('doc', { id: b.dataset.id }))));
}
async function settings() {
  S = await api('settings'); const t = T[lang], pm = S.pm, co = S.company, owner = S.me.role === 'owner', q = co.details; ownerHead(settings); scrollTo(0, 0);
  root.innerHTML = `<button class="link back" id="bk">${c.back}</button><h1>${c.settings}</h1>${owner && !pm?.joined ? `<section class="card"><h2>${c.inviteT}</h2><p class="note">${pm ? pm.expired ? c.expired : c.invited : c.inviteP}</p><form id="iv" novalidate>${field('pe', c.pmMail, pm?.email || '', { type: 'email', attr: 'autocapitalize="off" autocomplete="off"' })}<label class="f"><span>${c.mailLang}</span>${langSel('pl', 'en', 1)}</label><button class="main">${pm ? c.againB : c.inviteB}</button></form></section>` : ''}
  <section class="card" id="cc"><h2>${c.companyT}</h2><p class="${co.signed ? 'ok' : 'note'}">${co.signed ? c.coSigned : q ? c.coNeed : c.coNone}</p>${q ? `<p dir="auto"><b>${esc(q.company)}</b><br>${esc(q.country)}, ${WORDS[lang].reg} ${esc(q.reg)}<br>${esc(q.name)}, ${esc(q.position)}</p>` : ''}${co.signature ? `<img class="sig" src="${esc(co.signature)}" alt="${t.sign}">` : ''}<button class="ghost" id="ec">${q ? c.edit : c.coAdd}</button></section>
  <section class="card"><h2>${c.meT}: ${owner ? c.r_owner : 'PayMaster'}</h2><form id="mf" novalidate>${field('me', c.email, S.me.email, { type: 'email', attr: 'autocapitalize="off"' })}<p class="note">${owner && pm?.joined ? c.copyP : c.notifyP}</p><button class="ghost">${c.save}</button></form>${owner && pm?.joined ? `<p class="note gap">${c.joined} <span dir="ltr">${esc(pm.email)}</span></p>` : ''}</section><button class="link" id="out">${c.logout}</button>`;
  $('#bk').onclick = home; $('#out').onclick = () => run(null, async () => { try { await api('logout') } finally { keep(''); login() } });
  $('#mf').onsubmit = e => { e.preventDefault(); run($('#mf button'), async () => { await api('saveMe', { email: $('#me').value, lang }); toast(c.saved) }) };
  const iv = $('#iv'); if (iv) iv.onsubmit = e => { e.preventDefault(); run($('.main', iv), async () => { const r = await api('invitePm', { email: $('#pe').value, lang: $('#pl').value }); toast(r.mail === 'sent' ? c.invited : c.mailNo); keepToast = true; await settings() }) };
  $('#ec').onclick = () => {
    const box = $('#cc'); box.innerHTML = `<h2>${c.companyT}</h2><p class="note">${owner ? co.signed ? c.coWarn : c.coNeed : c.companyP}</p><form id="cf" novalidate>${coFields(t, q || {})}${owner ? '' : `<h3>${t.sign}</h3>${padHtml(t)}<label class="check"><input type="checkbox" id="agree"><span>${c.pmAgree}</span></label>`}<div class="two"><button type="button" class="ghost" id="cx">${c.cancel}</button><button class="main">${c.save}</button></div></form>`;
    const get = !owner && pad($('.pad', box)); $('#cx').onclick = () => run(null, settings); $('#cf').onsubmit = e => { e.preventDefault(); run($('.main', box), async () => { const x = { details: readCo(box) }; if (!owner) { x.signature = get(); if (!x.signature) fail('signature'); if (!$('#agree').checked) fail('agree', $('#agree')); x.agree = true } await api('saveCompany', x); toast(c.saved); keepToast = true; await settings() }) };
  };
}

// ---------- создание NDA
let W = null; const fresh = () => ({ step: 1, raw: { title: '', essence: '', extra: '' }, tr: {}, years: 5, lawKey: 'fr', n: 2, done: {}, parties: Array.from({ length: 12 }, (_, i) => ({ role: ['seller', 'buyer'][i] || '', email: '', raw: '', lang: 'en', agent: false })) });
const dirty = () => W && (W.raw.title || W.parties.some(p => p.email));
// Переводится только то, что изменилось. Исходный текст остаётся как написан, на том языке, на котором его написали.
async function translate(items) {
  const todo = items.filter(([k, s]) => s && W.done[k] !== s); if (!todo.length) return true;
  const r = await fetch('/api/translate', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Session': session }, body: JSON.stringify({ texts: todo.map(x => x[1]) }) }).catch(() => null), d = r?.ok && await r.json().catch(() => null);
  if (!d?.texts || ALL.some(l => d.texts[l]?.length !== todo.length) || !W) return false; todo.forEach(([k, s], i) => { W.tr[k] = Object.fromEntries(ALL.map(l => [l, d.texts[l][i].trim()])); if (d.source) W.tr[k][d.source] = s; W.done[k] = s }); return true;
}
const main3 = () => ['title', 'essence', 'extra'].map(k => [k, W.raw[k].trim()]);
function wizard() {
  W ??= fresh(); ownerHead(() => { W.grab?.(); wizard() }); scrollTo(0, 0); const N = W.step, real = !!S?.company.signed, bar = `${real ? '' : `<p class="banner">${of(SAMPLE)}</p>`}<div class="steps">${[c.s1, c.s2, c.s3].map((x, i) => `<span class="${i + 1 === N ? 'now' : i + 1 < N ? 'past' : ''}">${x}</span>`).join('')}</div>`, foot = t => `<div class="two foot"><button type="button" class="ghost" id="bk">${N === 1 ? c.cancel : c.back}</button><button type="button" class="main" id="nx">${t}</button></div>`;
  if (N === 1) {
    const sum = () => `${W.years} · ${of(LAWS[W.lawKey].name)}`;
    root.innerHTML = `${bar}<section class="card">${field('ti', c.title, W.raw.title, { max: 120, ph: c.titlePh })}${field('es', c.essence, W.raw.essence, { area: 5, max: 1200, ph: c.essencePh })}<p class="note">${c.essenceNote}</p></section><details class="card" ${W.open ? 'open' : ''}><summary>${c.terms} <small>${sum()}</small></summary><h3>${c.yearsL}</h3>${chips('years', [1, 2, 3, 5, 10].map(x => [x, x]), W.years)}<h3>${c.lawL}</h3>${chips('law', Object.entries(LAWS).map(([k, x]) => [k, of(x.name)]), W.lawKey)}${field('ex', c.extra, W.raw.extra, { area: 3, max: 1500 })}</details>${foot(c.next)}`;
    W.grab = () => { W.raw = { title: $('#ti').value, essence: $('#es').value, extra: $('#ex').value }; W.open = $('details').open };
    onChips(root, 'years', v => { W.years = +v; $('summary small').textContent = sum() }); onChips(root, 'law', v => { W.lawKey = v; $('summary small').textContent = sum() });
    $('#bk').onclick = async () => { W.grab(); if (dirty() && !await confirmBox(c.leaveT, c.leaveP, c.leave)) return; W = null; home() };
    $('#nx').onclick = () => run(null, async () => { W.grab(); if (W.raw.title.trim().length < 3) fail('v:title', $('#ti')); if (W.raw.essence.trim().length < 10) fail('v:essence', $('#es')); W.pre = translate(main3()); W.step = 2; wizard() });
  } else if (N === 2) {
    const roles = [...Object.entries(ROLES).map(([k, r]) => [k, of(r)]), ['other', c.other]], list = () => W.parties.slice(0, W.n);
    root.innerHTML = `${bar}<section class="card"><h2>${c.count}</h2>${chips('n', [2, 3, 4, 5, 6, 7, 8, 9, 10].map(x => [x, x]), W.n)}<p class="note">${c.pmAuto}</p></section>${list().map((p, i) => `<section class="card" data-p="${i}"><h2>${f(c.partN, { n: i + 1 })}</h2>${chips('role' + i, roles, p.role)}<div class="oth" ${p.role === 'other' ? '' : 'hidden'}>${field('ol' + i, c.ownRole, p.raw, { max: 60 })}<label class="check"><input type="checkbox" id="oa${i}" ${p.agent ? 'checked' : ''}><span>${c.isAgent}</span></label></div>${field('em' + i, c.email, p.email, { type: 'email', attr: 'inputmode="email" autocapitalize="off" autocomplete="off"' })}<label class="f"><span>${c.mailLang}</span>${langSel('lg' + i, p.lang, 1)}</label></section>`).join('')}${foot(c.check)}`;
    W.grab = () => $$('[data-p]').forEach(s => { const i = +s.dataset.p, p = W.parties[i]; p.email = $('#em' + i).value.trim(); p.raw = $('#ol' + i).value; p.agent = $('#oa' + i).checked; p.lang = $('#lg' + i).value });
    onChips(root, 'n', v => { W.grab(); W.n = +v; const y = scrollY; wizard(); scrollTo(0, y) }); list().forEach((p, i) => onChips(root, 'role' + i, v => { p.role = v; $(`[data-p="${i}"] .oth`).hidden = v !== 'other' }));
    $('#bk').onclick = () => { W.grab(); W.step = 1; wizard() }; $('#nx').onclick = e => run(e.target, async () => {
      W.grab(); const seen = new Set; list().forEach((p, i) => { const el = $('#em' + i), m = p.email.toLowerCase(); if (!p.role || (p.role === 'other' && p.raw.trim().length < 2)) fail('v:role:' + (i + 1), p.role ? $('#ol' + i) : $(`[data-chips="role${i}"] button`)); if (!EMAIL.test(m)) fail('v:email:' + (i + 1), el); if (seen.has(m)) fail('v:twice', el); seen.add(m) });
      await W.pre; if (!await translate([...main3(), ...list().map((p, i) => ['role' + i, p.role === 'other' ? p.raw.trim() : ''])])) { toast(c.trBad); return } W.step = 3; W.view = lang; wizard();
    }, c.translating);
  } else {
    const ps = W.parties.slice(0, W.n), X = W.raw.extra.trim(), data = () => ({ title: W.tr.title, essence: W.tr.essence, extra: X ? W.tr.extra : {}, years: W.years, lawKey: W.lawKey, parties: ps.map((p, i) => ({ role: p.role, agent: p.agent, label: W.tr['role' + i], email: p.email, lang: p.lang })) });
    const items = [['title', c.title, {}], ['essence', c.essence, { area: 5, max: 3600 }], ...(X ? [['extra', c.extra, { area: 3, max: 4000 }]] : []), ...ps.map((p, i) => p.role === 'other' ? ['role' + i, f(c.partN, { n: i + 1 }), {}] : null).filter(Boolean)]; W.grab = null;
    root.innerHTML = `${bar}<section class="card"><h2>${c.trT}</h2><p class="note">${c.trOk}</p>${chips('dl', ALL.map(l => [l, LANGS[l]]), W.view)}<div id="tr"></div></section><section class="card"><h2>${c.who}</h2><ul class="stat">${ps.map((p, i) => `<li><span>${esc(p.role === 'other' ? of(W.tr['role' + i]) : of(ROLES[p.role]))}</span><b dir="ltr">${esc(p.email)}</b></li>`).join('')}</ul></section><section class="doc open"><div class="dochead"><h2>${c.docT}</h2></div><div id="paper"></div></section>${foot(c.sendAll)}`;
    const draw = () => { try { const d = normalize(data()); d.sample = !real; d.parties = d.parties.map(p => ({ ...p, code: p.agent ? 'AG-•••' : null })); $('#paper').innerHTML = paper({ data: d, text: readBody(bodyText(d, c.draft), ALL), number: c.draft, operator: real ? { ...S.company.details, kind: 'company', signature: S.company.signature } : null, parties: d.parties }, W.view) } catch (e) { $('#paper').innerHTML = `<p class="note bad pd">${esc(say(e))}</p>` } };
    const form = () => { $('#tr').innerHTML = items.map(([k, l, o]) => field('t_' + k, l, W.tr[k][W.view], { max: 300, ...o })).join(''); items.forEach(([k]) => $('#t_' + k).oninput = e => { W.tr[k][W.view] = e.target.value; draw() }) }; form(); draw(); onChips(root, 'dl', v => { W.view = v; form(); draw() });
    $('#bk').onclick = () => { W.step = 2; wizard() }; $('#nx').onclick = e => run(e.target, async () => { normalize(data()); const d = await api('create', { data: data() }); W = null; toast(d.parties.every(p => p.mail === 'sent') ? c.allSent : c.notAll); keepToast = true; ownerDoc(d); scrollTo(0, 0) }, c.sending);
  }
}

// ---------- карточка NDA
const actor = a => a === 'owner' ? c.r_owner : 'PayMaster';
function ownerDoc(v) {
  ownerHead(() => { const y = scrollY; ownerDoc(v); scrollTo(0, y) }); const t = T[lang], n = v.parties.filter(p => p.signed).length, act = (name, p, x) => run(null, async () => { const r = await api(name, { party: p?.id, id: v.id, ...x }); if (r.parties) { const y = scrollY; keepToast = true; ownerDoc(r); scrollTo(0, y) } return r });
  const ev = e => { const who = e.actor ? actor(e.actor) : e.pos ? of(v.parties[e.pos - 1].label) : '', x = e.event.startsWith('mail_') ? (e.event.endsWith('_sent') ? c.e_mail_ok : c.e_mail_no) : c['e_' + e.event] || e.event; return esc(who ? `${who}: ${x}` : x) + (e.actor && e.pos ? ` (${esc(of(v.parties[e.pos - 1].label))})` : '') };
  root.innerHTML = `<button class="link back" id="bk">${c.allNda}</button><section class="intro"><small>${esc(v.number)} · ${c['st_' + v.status]}</small><h1 dir="auto">${esc(of(v.data.title))}</h1><p>${f(c.signedOf, { a: n, b: v.parties.length })}</p></section>${v.sample ? `<p class="banner">${of(SAMPLE)}</p>` : ''}${v.parties.map(p => { const q = p.details; return `<section class="card pt" data-id="${p.id}"><div class="ph2"><h2>${esc(of(p.label))}${code(p)}</h2><b class="${p.signed ? 'ok' : ''}">${p.signed ? c.p_signed : p.opened ? c.p_opened : c.p_wait}</b></div><p class="mail"><span dir="ltr">${esc(p.email)}</span>${!p.signed && v.status === 'open' && p.mail !== 'sent' ? `<br><span class="bad">${c.mailFail}</span>` : ''}</p>${q ? `<p dir="auto">${q.kind === 'company' ? `<b>${esc(q.company)}</b>, ${WORDS[lang].reg} ${esc(q.reg)}<br>${esc(q.name)}, ${esc(q.position)}` : `<b>${esc(q.name)}</b>`}<br>${esc(q.address)}, ${esc(q.country)}</p>` : ''}${p.issue ? `<p class="iss">${c.asksFix} ${esc(p.issue)}</p>` : ''}<div class="btns">${v.status === 'open' && !p.signed ? `<button data-a="share">${c.share}</button><button data-a="remind">${c.remind}</button><button data-a="email">${c.fixMail}</button>` : ''}${p.passport ? `<button data-a="pass">${c.passport}</button>` : ''}${p.payout ? `<button data-a="pay">${c.payout}</button><button data-a="unlock">${c.unlock}</button>` : ''}${v.status === 'signed' && !p.payout ? `<button data-a="share">${c.share}</button>` : ''}${v.status === 'open' && p.signed ? `<button data-a="resign">${c.resign}</button>` : ''}</div></section>` }).join('')}${['signed', 'closed'].includes(v.status) ? `<button class="main" id="pdf">${c.pdf}</button><p class="note center gap">${c.pdfNote}</p>` : ''}<section class="doc"><div class="clip" id="paper">${paper(pub(v), lang)}</div><button class="more" id="more">${t.full}</button></section><details class="card"><summary>${c.journal}</summary><ul class="log">${v.events.map(e => `<li><time>${when(e.at)}</time><span>${ev(e)}</span></li>`).join('')}</ul></details>${v.status === 'open' ? `<button class="link bad" id="cancel">${c.cancelNda}</button>` : v.status === 'signed' ? `<button class="link bad" id="close">${c.closeDeal}</button>` : ''}`;
  $('#bk').onclick = home; $('#pdf')?.addEventListener('click', e => run(e.target, () => pdf(pub(v)))); $('#more').onclick = e => { const o = $('.doc').classList.toggle('open'); e.target.textContent = o ? t.less : t.full };
  $('#cancel')?.addEventListener('click', async () => { if (await confirmBox(c.cancelNda, c.cancelP, c.withdraw)) act('cancel') }); $('#close')?.addEventListener('click', async () => { if (await confirmBox(c.closeDeal, c.closeP, c.closeYes)) act('close') });
  $$('.pt').forEach(s => { const p = v.parties.find(z => z.id === s.dataset.id), A = {
    share: async () => { const text = v.number; if (navigator.share) { try { await navigator.share({ title: text, text, url: p.link }) } catch { } } else { try { await navigator.clipboard.writeText(p.link); toast(c.copied) } catch { ask(`<h2>${c.linkT}</h2><p class="brk" dir="ltr">${esc(p.link)}</p><button class="main" data-x="no">${c.closeB}</button>`) } } },
    remind: async () => { const r = await act('remind', p); if (r) toast(r.mail === 'sent' ? c.reminded : c.mailFail) },
    email: async () => { const e = await ask(`<h2>${c.fixMail}</h2><p>${c.newMailP}</p>${field('dv', c.email, p.email, { type: 'email', attr: 'autocapitalize="off"' })}<div class="two"><button class="ghost" data-x="no">${c.cancel}</button><button class="main" data-x="ok">${c.save}</button></div>`); if (e !== null) act('email', p, { email: e }) },
    pass: () => run(null, async () => { const r = await api('passport', { party: p.id }); if (r.file.startsWith('data:application/pdf')) { const u = URL.createObjectURL(await (await fetch(r.file)).blob()); ask(`<h2>${c.passport}</h2><p><a class="main" href="${u}" target="_blank" rel="noopener">${c.openPdf}</a></p><button class="ghost" data-x="no">${c.closeB}</button>`) } else ask(`<h2>${c.passport}</h2><img class="pass" src="${esc(r.file)}" alt="${c.passport}"><button class="ghost" data-x="no">${c.closeB}</button>`) }),
    pay: () => run(null, async () => { const r = await api('payoutView', { party: p.id }); ask(`<h2>${c.payout}</h2><dl>${[[t.network, r.network], [t.walletA, r.wallet], [t.holder, r.holder], [t.iban, r.iban], [t.swift, r.swift], [t.bankN, r.bank]].filter(x => x[1]).map(([k, x]) => `<dt>${k}</dt><dd dir="auto">${esc(x)}</dd>`).join('')}</dl><p class="note">${c.payNote}</p><button class="ghost" data-x="no">${c.closeB}</button>`) }),
    unlock: async () => { if (await confirmBox(c.unlock, c.unlockP, c.allow)) act('unlock', p) }, resign: async () => { if (await confirmBox(c.resign, c.resignP, c.request)) act('resign', p) },
  }; $$('[data-a]', s).forEach(b => b.onclick = A[b.dataset.a]) });
}
// Копия без имён агентов: в таком виде документ видят участники.
const pub = v => ({ ...v, parties: v.parties.map(p => p.agent ? { ...p, details: null, signature: null } : p) });
addEventListener('beforeunload', e => { if (dirty() || (tok && mine.name && view && !view.parties.find(p => p.mine)?.signed)) e.preventDefault() });
function route() { const h = new URLSearchParams(location.hash.slice(1)); if (h.get('s')) { tok = h.get('s'); party() } else if (h.get('setup')) setup(h.get('setup')); else { tok = ''; setLang(browserLang()); if (!session) return login(); head('', () => { }); load(); enter().catch(e => { if (e.message !== 'login') home() }) } }
addEventListener('hashchange', route); route();
