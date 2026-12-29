// Проверка субтитров для админа: на своём телефоне, с настоящим видеозвонком. Другие участники её не видят.
import { root, $, esc, f, c, lang, api, run, toast, ownerHead, session, settings } from './app.js';
import { ALL, LANGS, RTL } from './text.js';
import { canVoice, listen, kill, sizeOf } from './voice.js';
import { SB } from './subs-i18n.js';
const k = () => SB[lang] || SB.en, opt = v => ALL.map(l => `<option value="${l}" ${l === v ? 'selected' : ''}>${LANGS[l]}</option>`).join('');
let R = null;
export const subsOff = () => { const r = R; if (!r) return; R = null; clearInterval(r.t); clearTimeout(r.q); r.on?.cancel(); r.cam?.getTracks().forEach(t => t.stop()); kill(); if (r.url) api('subRoom', { close: r.url }).catch(() => { }) };
export function subsPage(from = lang, to = lang === 'en' ? 'ru' : 'en') {
  subsOff(); ownerHead(() => subsPage(from, to), 'set'); scrollTo(0, 0);
  root.innerHTML = `<button class="link back" id="bk">${c.settings}</button><section class="intro"><h1>${k().t}</h1><p>${k().p}</p></section>${canVoice() ? `<section class="card"><label class="f"><span>${k().from}</span><select id="sf">${opt(from)}</select></label><label class="f"><span>${k().to}</span><select id="st">${opt(to)}</select></label><p class="note" id="sz"></p><button class="main" id="s1">${k().b1}</button><button class="ghost gapt" id="s2">${k().b2}</button></section>` : `<section class="card"><p>${k().old}</p></section>`}`;
  $('#bk').onclick = () => run(null, settings); if (!canVoice()) return; const z = () => { from = $('#sf').value; to = $('#st').value; $('#sz').textContent = f(k().size, { n: sizeOf(from) }) }; z(); $('#sf').onchange = $('#st').onchange = z;
  $('#s1').onclick = e => begin(e.target, from, to, false); $('#s2').onclick = e => begin(e.target, from, to, true);
}
const begin = (b, from, to, call) => run(b, async () => {
  let url, cam; if (call) url = (await api('subRoom')).url; else try { cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } }) } catch { }
  const r = R = { from, to, call, url, cam, at: Date.now(), lines: [], buf: [], used: 0, seen: 0, work: 0, lag: 0, max: 0, tr: [], bad: 0, mute: 0, load: 0 };
  root.innerHTML = `<div class="sbx">${call ? `<iframe id="sv" allow="camera; microphone; autoplay; fullscreen" title="${k().t}"></iframe>` : '<video id="sv" autoplay muted playsinline></video>'}<div class="cap"><p id="c1" dir="${RTL(to) ? 'rtl' : 'ltr'}" lang="${to}"></p><small id="c2" dir="${RTL(from) ? 'rtl' : 'ltr'}" lang="${from}"></small></div></div><p class="note" id="sm">${call ? k().h2 : k().h1}</p><p class="warn" id="sw" hidden>${k().mute}</p><button class="main" id="sx">${k().stop}</button>`;
  if (cam) $('#sv').srcObject = cam; $('#sx').onclick = () => done(r); scrollTo(0, 0);
  try {
    r.on = await listen({
      lang: from, raw: false, onLoad: n => { r.load = n; if (R === r && n < 1) $('#c1').textContent = f(k().load, { n: Math.round(n * 100) }); else if (R === r) $('#c1').textContent = '' }, onFail: m => { if (R === r) { toast(k().fail); console.warn('subs', m); subsPage(from, to) } }, onText: t => { if (R === r) $('#c2').textContent = t.slice(-160) },
      onLost: x => { if (R !== r) return; const off = x !== 'unmute'; if (off) r.mute++; $('#sw').hidden = !off },
      onEvents: (d, words) => { if (R !== r) return; if (d.t === 'audio') { r.seen = d.seen; r.work = d.work; r.lag = Math.max(0, r.on ? r.on.heard - d.seen : 0); if (r.load === 1 && d.seen > 3) r.max = Math.max(r.max, r.lag) } phrase(r, words) },
    });
    if (R !== r) return r.on.cancel(); if (call) $('#sv').src = url;
  } catch (e) { console.warn('subs', e.message); toast(e.name === 'NotAllowedError' ? k().mic : k().fail); return subsPage(from, to) }
});
// Переводим законченными фразами; если точки долго нет - по паузе или по длине.
function phrase(r, words) {
  const w = words.slice(r.used); if (!w.length) return; const text = w.reduce((s, q, i) => s + (i && !q.join ? ' ' : '') + q.text, '').trim(), go = () => { if (R !== r) return; r.used += w.length; translate(r, text) };
  clearTimeout(r.q); if (/[.?!…。？！؟]["»”]?$/.test(text) || w.length >= 16) go(); else r.q = setTimeout(go, 1400);
}
async function translate(r, text) {
  if (!text) return; const x = { a: text, b: '' }, t = Date.now(); r.lines.push(x);
  try { if (r.from === r.to) x.b = text; else { const q = await fetch('/api/translate', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Session': session }, body: JSON.stringify({ texts: [text.slice(0, 1500)], chat: true, langs: [r.to] }) }), d = q.ok && await q.json(); if (!d) throw 0; x.b = d.texts[r.to][0]; r.tr.push(Date.now() - t) } } catch { r.bad++ }
  if (R === r) $('#c1').textContent = r.lines.filter(x => x.b).slice(-2).map(x => x.b).join(' ');
}
function done(r) {
  const sec = Math.round((Date.now() - r.at) / 1000), n = x => (Math.round(x * 10) / 10).toLocaleString(lang === 'ar' ? 'en' : lang), speed = r.work ? r.seen * 1000 / r.work : 0, mid = r.tr.length ? r.tr.reduce((a, b) => a + b, 0) / r.tr.length / 1000 : 0, heard = r.on?.heard || 0; subsOff(); kill(); const K = k(), good = r.lines.length && speed >= 2 && r.max < 2 && !r.mute && !r.bad;
  const rows = [[K.mode, r.call ? K.mCall : K.mCam], [K.len, `${sec} ${K.s}`], [K.heard, `${Math.round(heard)} ${K.s}`], [K.speed, speed ? `×${n(speed)}` : '-'], [K.lag, `${n(r.max)} ${K.s}`], [K.tran, mid ? `${n(mid)} ${K.s}` : '-'], [K.err, r.bad], [K.lost, r.mute]], txt = [K.t, ...rows.map(x => x.join(': ')), navigator.userAgent].join('\n');
  ownerHead(() => done(r), 'set'); root.innerHTML = `<button class="link back" id="bk">${K.t}</button><section class="card"><h2 class="${good ? 'ok' : 'warn'}">${r.lines.length ? good ? K.good : K.weak : K.none}</h2><dl class="terms">${rows.map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl><button class="main" id="cp">${K.copy}</button></section>${r.lines.length ? `<section class="card"><h2>${K.said}</h2>${r.lines.map(x => `<p dir="auto">${esc(x.b || '-')}<br><small class="note" dir="auto">${esc(x.a)}</small></p>`).join('')}</section>` : ''}`; scrollTo(0, 0);
  $('#bk').onclick = () => subsPage(r.from, r.to); $('#cp').onclick = async () => { try { await navigator.clipboard.writeText(txt); toast(c.copied) } catch { toast(K.fail) } };
}
addEventListener('hashchange', subsOff); addEventListener('pagehide', subsOff);
