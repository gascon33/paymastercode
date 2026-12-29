// Чат до NDA: одна страница для кабинета и для участника по личной ссылке.
import { SAMPLE } from './text.js';
import { MAINS } from './deal-text.js';
import { CH } from './chat-i18n.js';
import { DC } from './deal-i18n.js';
import { root, $, $$, esc, of, f, c, lang, S, api, run, say, toast, stay, confirmBox, ask, ownerHead, head, home, dateOf, tokOf, session, store, chips, onChips, field, wide, layout, ping, badge, zipBox, getZip } from './app.js';
import { dealPage, archive, ndaFrom } from './deal.js';
import { ALL, LANGS } from './text.js';
import { canVoice, listen, sizeOf, kill } from './voice.js';
const h = () => CH[lang], when = t => dateOf(t, true), name = w => !w ? '' : w.actor === 'owner' ? c.r_owner : of(w.label) + (w.code ? ` · ${w.code}` : '');
let V = null, ref = null, timer = 0, draft = '', flip = new Set, beat = 0;
let fresh = 0, unread = 0; // пришло, пока вкладка в фоне; пришло, пока видео на весь экран
const body = document.body, inner = () => wide.matches || body.classList.contains('dock');
const stop = () => { clearTimeout(timer); beat++ }, alive = b => b === beat && V && $('#msgs');
export const chatRow = x => `<li><button data-chat="${x.id}"><span><b dir="auto">${esc(of(x.title))}</b><small>${esc(x.number)} · ${when(x.last_at)}</small></span>${x.unread ? `<span class="cnt">${x.unread}</span>` : ''}</button></li>`;
export const openChats = (list = []) => $$('[data-chat]').forEach(b => b.onclick = () => run(b, async () => { const x = list.find(x => x.id === b.dataset.chat); if (x?.trashed) return trashChat(x); await chatPage(b.dataset.chat) }));

// id - чат из кабинета; без него открывается участник по своей ссылке.
export async function chatPage(id, ready, video) { stop(); endCall(); draft = ''; flip = new Set; ref = id ? { chat: id } : { c: tokOf() }; V = ready || await api('chatOpen', ref); draw(true); if (video && V.me.agreed) { if (V.call) call(); else lobby() } }
// Пришли по ссылке раньше времени: ждём, вход появится сам при следующем опросе.
let waiting = false; const dlgEl = document.querySelector('dialog');
async function lobby() { waiting = true; const mail = V.me.canMail && !V.me.mail; if (await ask(`<div id="lobby"><h2>${h().lbT}</h2><p>${h().lbP}</p></div>${mail ? `<button class="main" data-x="mail">${h().mlB}</button>` : ''}<button class="ghost gapt" data-x="no">${h().lbC}</button>`)) myMail() }
const arrive = () => { if (!waiting || !V?.call || (dlgEl.open && !$('#lobby', dlgEl))) return; waiting = false; if (dlgEl.open) dlgEl.close(); ping(); setTimeout(call) };
// Звонок одной кнопкой: открытый чат без темы, сразу со ссылкой именно на звонок.
const isCall = () => V.open && V.title.en === CH.en.call;
export async function newCall(b) {
  let ok = false; await run(b, async () => { const v = await api('chatCreate', { title: Object.fromEntries(Object.keys(CH).map(l => [l, CH[l].call])), mode: 'open' }); await chatPage(v.id, v); scrollTo(0, 0); ok = true }); if (!ok) return;
  const p = ask(`<h2>${h().cR}</h2><p>${h().cRP}</p><button class="main" id="cs">${h().share}</button><div class="two gapt"><button class="ghost" data-x="no">${h().cLt}</button><button class="ghost" data-x="ok">${h().cGo}</button></div>`, d => $('#cs', d).onclick = () => invite(true)); if (navigator.share) invite(true); if (await p) call(null, true);
}
// Параметры ссылки: сколько агентов с каждой стороны и срок. Продавец и покупатель всегда по одному.
export const linkForm = (x, K = h()) => `<h3>${K.nS}</h3>${chips('lS', [0, 1, 2, 3, 4, 5].map(n => [n, n]), x.S)}<h3>${K.nB}</h3>${chips('lB', [0, 1, 2, 3, 4, 5].map(n => [n, n]), x.B)}<h3>${K.days}</h3>${chips('lD', [0, 1, 3, 7].map(n => [n, K['d' + n]]), x.days)}<p class="note" id="lsum">${f(K.sum, { n: 2 + x.S + x.B })}</p>`;
export const onLink = (r, x) => { for (const [n, k] of [['lS', 'S'], ['lB', 'B'], ['lD', 'days']]) onChips(r, n, v => { x[k] = +v; $('#lsum', r).textContent = f(h().sum, { n: 2 + x.S + x.B }) }) };
async function editLink() {
  const x = { S: V.link?.S ?? 0, B: V.link?.B ?? 0, days: V.link?.until ? undefined : 0 }, p = ask(`<h2>${h().edit}</h2>${linkForm(x)}<div class="two"><button class="ghost" data-x="no">${c.cancel}</button><button class="main" data-x="ok">${h().save}</button></div>`); onLink(document.querySelector('dialog'), x); if (!await p) return;
  run(null, async () => { grab(); V = await api('chatLink', { chat: V.id, ...x }); toast(h().saved); stay(); draw() });
}
// Общая ссылка: человек выбирает роль, принимает правила и получает своё место. Повторный вход с этого телефона ведёт туда же.
export async function chatDoor(j, video) {
  stop(); V = null; const go = c => location.replace(`#c=${c}${video ? '&v=1' : ''}`), mine = store('pmc-j-' + j); if (mine) return go(mine);
  const x = await api('chatDoor', { j }); let role = x.open ? 'guest' : '';
  let nick = '';
  const show = () => {
    head('', show); document.title = x.number + ' · PayMasterCode'; const N = { seller: of(MAINS.seller), buyer: of(MAINS.buyer), S: h().aS, B: h().aB };
    root.innerHTML = `${x.sample ? `<p class="banner">${of(SAMPLE)}</p>` : ''}<section class="intro"><small>${h().chat}</small><h1 dir="auto">${esc(of(x.title))}</h1></section>${x.open ? `<section class="card">${field('nk', h().nick, nick, { max: 40 })}<p class="note">${h().nickP}</p><button class="main" id="ok">${h().enter}</button><ul class="rules sm">${['o3', 'r4', 'o5'].map(k => `<li>${h()[k]}</li>`).join('')}</ul></section>` : `<section class="card"><h2>${h().iam}</h2>${chips('role', x.free.map(k => [k, N[k]]), role)}</section><section class="card"><h2>${h().rules}</h2>${rules()}<button class="main" id="ok">${h().ok}</button></section>`}`;
    if (x.open) $('#nk').oninput = e => nick = e.target.value; onChips(root, 'role', v => role = v); $('#ok').onclick = e => run(e.target, async () => { if (!role) { scrollTo(0, 0); throw Error('chat_role') } try { const { c: t } = await api('chatJoin', { j, role, name: nick, agree: true, lang }); store('pmc-j-' + j, t); go(t) } catch (e) { if (e.message === 'chat_taken') { x.free = (await api('chatDoor', { j })).free; role = ''; show(); scrollTo(0, 0) } throw e } });
  }; show();
}
const rules = () => `<ul class="rules">${['r1', 'r2', 'r3', 'r4', 'r5'].map(k => `<li>${h()[k]}</li>`).join('')}</ul>`;
// Меню «Поделиться» телефона: WhatsApp, Telegram, почта и всё остальное. На компьютере без него ссылка копируется.
async function send(url, text) {
  if (navigator.share) { try { await navigator.share({ text, url }) } catch { } return } try { await navigator.clipboard.writeText(url); toast(c.copied) } catch { ask(`<h2>${c.linkT}</h2><p class="brk" dir="ltr">${esc(url)}</p><button class="main" data-x="no">${c.closeB}</button>`) }
}
const invite = video => send(V.join + (video ? '&v=1' : ''), V.open ? (video ? h().shOV : h().shO) : video ? h().shV : h().shT);
const headOf = () => { const again = () => { grab(); draw() }; V.me.admin ? ownerHead(again, V.id) : head('', again) }, grab = () => { const e = $('#tx'); if (e) draft = rec ? rec.base : e.value };
function draw(first) {
  hush();
  headOf(); document.title = V.number + ' · PayMasterCode'; const a = V.me.admin, banner = V.sample ? `<p class="banner">${of(SAMPLE)}</p>` : '', back = a ? `<button class="link back" id="bk">${V.deal ? DC[lang].toDeal : DC[lang].all}</button>` : '';
  if (!V.me.agreed) {
    root.innerHTML = `${banner}<section class="intro"><small>${h().role}</small><h1>${esc(of(V.me.label))}${V.me.code ? ` · <span class="nb">${esc(V.me.code)}</span>` : ''}</h1><p dir="auto">${esc(of(V.title))}</p></section><section class="card"><h2>${h().rules}</h2>${rules()}<button class="main" id="ok">${h().ok}</button></section>`;
    $('#ok').onclick = e => run(e.target, async () => { V = await api('chatAgree', { ...ref, agree: true, lang }); draw(true); scrollTo(0, 0) }); return;
  }
  layout('cht'); if ($('#call')) callOn(true); const muted = !!store('pmc-mute');
  root.innerHTML = `<div class="cv"><div class="ctop">${back}${banner}<section class="intro chat"><small>${esc(V.number)}</small><h1 dir="auto">${esc(of(V.title))}</h1></section></div><div class="cside"><details class="card" id="ppl" ${wide.matches ? 'open' : ''}><summary>${h().who}: <span id="num"></span> <small id="cnt"></small></summary><ul class="stat" id="seats"></ul><label class="sw"><span>${h().snd}</span><input type="checkbox" role="switch" id="snd" ${muted ? '' : 'checked'}></label></details><div class="two acts" id="acts"></div></div><div class="cmain"><ol class="msgs" id="msgs" role="log"></ol><form class="say" id="say"><div class="vbar" id="vbar" hidden><i></i><span id="vt" aria-live="off"></span><select id="vl" aria-label="${h().vL}">${ALL.map(l => `<option value="${l}">${LANGS[l]}</option>`).join('')}</select><button type="button" class="inl" id="vx">${c.cancel}</button></div><p class="note vh" id="vh" hidden>${h().vC}</p><textarea id="tx" rows="1" maxlength="1500" dir="auto" placeholder="${h().ph}" aria-label="${h().ph}"></textarea>${canVoice() ? `<button type="button" class="mic" id="mic" aria-label="${h().vB}"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3ZM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>` : ''}<button class="main" aria-label="${h().send}"><svg class="ok1" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M5 12.5l4.6 4.6L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg><svg class="go1" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 20V5M5 11.5 12 4.5l7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button></form></div>${a ? `<div class="cfoot"><details class="plain zp"><summary>${h().zip}</summary>${zipBox()}</details>${S.me.role === 'owner' && !V.deal ? `<button class="link bad" id="del">${DC[lang].trash}</button>` : ''}</div>` : ''}</div>`;
  $('#snd').onchange = e => { store('pmc-mute', e.target.checked ? '' : '1'); if (e.target.checked) ping() }; $('#zip')?.addEventListener('click', e => getZip(e.target, V.deal ? { deal: V.deal } : { chat: V.id }));
  const T = $('#tx'), grow = () => { T.style.height = 'auto'; T.style.height = Math.min(T.scrollHeight + 2, 160) + 'px' }; T.value = draft; T.oninput = () => { grow(); $('#vh').hidden = true }; grow();
  T.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover:hover) and (pointer:fine)').matches) { e.preventDefault(); $('#say').requestSubmit() } };
  $('#mic')?.addEventListener('click', () => dictate(grow)); $('#vx').onclick = () => hush(true); $('#vl').onchange = e => { store('pmc-vl', e.target.value); if (rec) { rec.text = ''; rec.on?.setLang(e.target.value) } };
  $('#say').onsubmit = e => { e.preventDefault(); if (rec) return written(); const text = T.value.trim(); if (!text) return; run($('#say .main'), async () => { const r = await api('chatSend', { ...ref, text }); T.value = draft = ''; $('#vh').hidden = true; grow(); if (r.hidden) toast(h().hid); await poll(true) }) };
  $('#bk')?.addEventListener('click', () => V.deal ? run(null, async () => { const x = await api('deal', { id: V.deal }); leave(); dealPage(x); scrollTo(0, 0) }) : (leave(), home()));
  $('#del')?.addEventListener('click', e => run(e.target, async () => { await api('chatTrash', { chat: V.id }); leave(); toast(h().trashed); stay(); await archive() }));
  $('#msgs').onclick = e => { const b = e.target.closest('[data-flip]'); if (b) { const k = +b.dataset.flip; flip.has(k) ? flip.delete(k) : flip.add(k); msgs() } else if (e.target.closest('[data-join]')) call(e.target); else if (e.target.closest('[data-shv]')) invite(true); else if (e.target.closest('[data-nda]')) makeNda(e.target) };
  side(); msgs(); if (first) bottom(); stop(); const b = beat; timer = setTimeout(() => loop(b), 3000);
}
export const leave = () => { stop(); hush(); kill(); endCall(); V = null; waiting = false; fresh = 0; badge('chat', 0) };
const bottom = () => { const m = $('#msgs'); if (inner() && m) m.scrollTop = m.scrollHeight; else scrollTo(0, document.documentElement.scrollHeight) };
function side() {
  const a = V.me.admin, here = new Set(V.here), open = $('#ppl').open; $('#num').textContent = V.seats.length; $('#cnt').textContent = V.here.length ? `${V.here.length} ${h().now}` : '';
  $('#seats').innerHTML = V.seats.map(s => `<li><span>${esc(of(s.label))}${s.code ? ` · <span class="nb">${esc(s.code)}</span>` : ''}${s.mine ? ` <small>${h().you}</small>` : ''}${a ? `${s.email ? `<br><small dir="ltr">${esc(s.email)}</small>` : ''}${s.mail === 'failed' ? `<br><small class="bad">${c.mailFail}</small>` : ''}<span class="btns"><button type="button" data-sh="${s.id}">${c.share}</button>${s.email ? `<button type="button" data-rm="${s.id}">${c.remind}</button>` : ''}${V.deal ? '' : `<button type="button" data-kick="${s.id}">${h().kick}</button>`}</span>` : ''}</span><b class="${s.joined ? 'ok' : ''}">${here.has(s.pos) ? h().now : s.joined ? h().in : h().out}</b></li>`).join(''); $('#ppl').open = open;
  $$('[data-sh]').forEach(b => b.onclick = async () => { const s = V.seats.find(s => s.id === b.dataset.sh); await send(s.link, h().shT) });
  $$('[data-kick]').forEach(b => b.onclick = async () => { if (await confirmBox(h().kick + '?', h().kickP, h().kick)) run(b, async () => { grab(); V = await api('chatKick', { chat: V.id, seat: b.dataset.kick }); draw(); $('#ppl').open = true }) });
  $$('[data-rm]').forEach(b => b.onclick = () => run(b, async () => { const r = await api('chatRemind', { chat: V.id, seat: b.dataset.rm }); toast(r.mail === 'sent' ? c.reminded : c.mailFail) }));
  const B = [a && V.join && !V.deal ? `<button class="main wide" id="sh">${h().share}</button>` : '', V.doc ? `<a class="${V.doc.signed ? 'ghost' : 'main'}" href="${esc(V.doc.link)}">${V.doc.signed ? h().signed : h().sign}</a>` : V.deal || V.open ? '' : a ? `<button class="ghost" id="nd">${h().mkNda}</button>` : `<button class="main" id="nd">${h().nda}</button>`, V.video ? `<button class="ghost${V.open ? ' wide' : ''}" id="vc">${V.call ? h().join : h().call}</button>` : ''].filter(Boolean);
  if (V.link) { const k = V.link; B.push(`<p class="note wide lk">${f(h().inOf, { a: k.in, n: k.max })}${k.full ? ` · ${h().shut}` : k.old ? ` · ${h().stale}` : k.until ? ` · ${f(h().till, { d: when(k.until) })}` : ''} <button type="button" class="inl" id="le">${h().edit}</button></p>`) } else if (a && V.join && !V.deal && !V.open) B.push(`<p class="note wide lk"><button type="button" class="inl" id="le">${h().edit}</button></p>`);
  if (V.me.canMail) B.push(`<p class="note wide lk">${V.me.mail ? `${f(h().mlOn, { m: `<span dir="ltr">${esc(V.me.mail)}</span>` })} <button type="button" class="inl" id="ml">${h().mlE}</button>` : `<button type="button" class="inl" id="ml">${h().mlB}</button>`}</p>`);
  const A = $('#acts'), key = B.join(''); if (A.dataset.k !== key) { A.dataset.k = key; A.className = B.length > 1 ? 'two acts' : 'acts';  A.innerHTML = key; $('#sh')?.addEventListener('click', () => invite(V.call || isCall())); $('#le')?.addEventListener('click', editLink); $('#ml')?.addEventListener('click', myMail); $('#vc')?.addEventListener('click', e => call(e.currentTarget)); $('#nd')?.addEventListener('click', e => a ? makeNda(e.currentTarget) : offer(e.currentTarget)) }
}
// ---------- голосовой ввод: говорят на своём языке, в поле появляется текст, отправляет его сам человек
let rec = null; const MAX = 120, voiceLang = () => { const l = store('pmc-vl'); return ALL.includes(l) ? l : '' };
async function dictate(grow) {
  if (rec) return; let l = voiceLang();
  if (!l) {
    l = lang; const ok = await ask(`<h2>${h().vT}</h2><p>${h().vP}</p><h3>${h().vL}</h3>${chips('vl', ALL.map(k => [k, LANGS[k]]), l)}<p class="note" id="vs">${f(h().vS, { n: sizeOf(l) })}</p><div class="two"><button class="ghost" data-x="no">${c.cancel}</button><button class="main" data-x="ok">${h().vG}</button></div>`, d => onChips(d, 'vl', k => { l = k; $('#vs', d).textContent = f(h().vS, { n: sizeOf(k) }) })); if (!ok || !$('#say')) return; store('pmc-vl', l);
  }
  const T = $('#tx'), me = rec = { base: T.value.trim(), text: '', load: null, on: null, t: 0, grow }; T.blur(); T.readOnly = true; $('#vl').value = l; $('#say').classList.add('rec'); $('#vbar').hidden = false; $('#vh').hidden = $('#toast').hidden = true; $('#say .main').setAttribute('aria-label', h().vD); tickRec();
  const bad = m => { if (rec !== me) return; hush(true); toast(m) };
  try {
    const on = await listen({ lang: l, onText: t => { if (rec === me && !me.end) { me.text = t; T.value = [me.base, t].filter(Boolean).join(' '); grow(); T.scrollTop = T.scrollHeight } }, onLoad: n => { me.load = n < 1 ? n : null; if (rec === me) tickRec() }, onLost: k => { if (k !== 'unmute' && rec === me) written() }, onFail: () => bad(h().vE) });
    if (rec !== me) return on.cancel(); me.on = on; me.t = setInterval(() => { tickRec(); if (on.heard > MAX) written() }, 250);
  } catch (e) { console.warn('voice', e.message); bad(['NotAllowedError', 'NotFoundError', 'NotReadableError'].includes(e.name) ? h().vM : h().vE) }
}
const tickRec = () => { const e = $('#vt'), s = Math.floor(rec?.on?.heard || 0); if (e && rec) e.textContent = rec.end ? h().vF : rec.load !== null ? f(h().vW, { n: Math.round(rec.load * 100) }) : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` };
// Без аргумента - просто закрыть запись; back - ещё и вернуть в поле то, что было до неё.
function hush(back) { const me = rec; if (!me) return; rec = null; clearInterval(me.t); me.on?.cancel(); const T = $('#tx'); if (!T) return; if (back) T.value = me.base; T.readOnly = false; $('#say').classList.remove('rec'); $('#vbar').hidden = true; const b = $('#say .main'); b.disabled = false; b.setAttribute('aria-label', h().send); me.grow() }
async function written() {
  const me = rec; if (!me?.on || me.end) return; me.end = true; clearInterval(me.t); $('#say .main').disabled = true; tickRec(); let t = '';
  try { t = await me.on.finish() } catch (e) { console.warn('voice', e.message); t = me.text } if (rec !== me) return; me.on = null; t ||= me.text; hush(!t); if (!t) return toast(h().vN);
  const T = $('#tx'); T.value = [me.base, t].filter(Boolean).join(' '); me.grow(); T.scrollTop = T.scrollHeight; $('#toast').hidden = true; $('#vh').hidden = false; if (!inner()) bottom();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) written() });

// Почта для уведомлений: участник вводит её сам и сам отключает.
async function myMail() {
  const v = await ask(`<h2>${h().mlB}</h2><p>${h().mlP}</p>${field('dv', c.email, V.me.mail || '', { type: 'email', attr: 'autocapitalize="off" autocomplete="email"' })}<div class="two"><button class="ghost" data-x="no">${c.cancel}</button><button class="main" data-x="ok">${c.save}</button></div>${V.me.mail ? `<button type="button" class="link" id="off">${h().mlO}</button>` : ''}`, r => $('#off', r)?.addEventListener('click', () => { $('#dv', r).value = ''; $('[data-x=ok]', r).click() })); if (v === null || (!v.trim() && !V.me.mail)) return;
  run(null, async () => { V.me.mail = (await api('chatMail', { ...ref, email: v })).email; toast(c.saved); side() });
}
function msgs() {
  const calls = V.msgs.filter(m => m.kind === 'call').at(-1)?.id, box = $('#msgs');
  box.innerHTML = V.msgs.map(m => {
    if (m.kind !== 'text') return `<li class="sys"><p>${esc(m.kind === 'sent' ? h().mSent : f(m.kind === 'nda' ? h().mNda : h().mCall, { r: name(m.who) }))}</p><time>${when(m.at)}</time>${m.kind === 'nda' && V.me.admin && !V.deal ? `<button class="main" data-nda>${h().mkNda}</button>` : m.kind === 'call' && m.id === calls && V.call ? `<button class="main" data-join>${h().join}</button>${V.me.admin && V.join && !V.deal ? `<button class="ghost" data-shv>${h().share}</button>` : ''}` : m.kind === 'sent' && V.doc && !V.doc.signed ? `<a class="main" href="${esc(V.doc.link)}">${h().sign}</a>` : ''}</li>`;
    const has = m.tr?.[lang] && m.tr.src !== lang && !m.mine, back = flip.has(m.id), text = has && !back ? m.tr[lang] : m.text;
    return `<li class="${m.mine ? 'mine' : ''}">${m.mine ? '' : `<b class="${m.who?.pm ? 'pm' : ''}">${esc(name(m.who))}</b>`}<p dir="auto">${esc(text)}</p><time>${when(m.at)}${m.wait && !m.mine ? ` · ${h().wait}` : ''}${has ? ` · <button type="button" data-flip="${m.id}">${back ? h().trn : h().orig}</button>` : ''}</time></li>`;
  }).join('') || `<li class="sys"><p>${h().none}</p></li>`;
}
// Опрос раз в 4 секунды, только пока чат на экране.
async function poll(down) {
  const b = beat, r = await api('chatPoll', { ...ref, rev: V.rev, lang, away: document.hidden }); if (!alive(b)) return; const M0 = $('#msgs'), near = inner() ? M0.scrollTop + M0.clientHeight > M0.scrollHeight - 160 : innerHeight + scrollY > document.documentElement.scrollHeight - 160, last = V.msgs.at(-1)?.id || 0, old = JSON.stringify([V.call, V.deal, V.doc]);
  if (r.seats) V.seats = r.seats; V.rev = r.rev; for (const k of ['call', 'deal', 'doc', 'here', 'link']) V[k] = r[k]; if (r.msgs.length) { const M = new Map(V.msgs.map(m => [m.id, m])); r.msgs.forEach(m => M.set(m.id, m)); V.msgs = [...M.values()].sort((a, b) => a.id - b.id) }
  for (const m of r.msgs) if (m.kind === 'text' && !m.mine) { const s = V.seats.find(s => s.code === m.who.code && of(s.label) === of(m.who.label)); if (s) s.joined = true } V.seats.forEach(s => { if (r.here.includes(s.pos)) s.joined = true });
  const come = r.msgs.filter(m => m.id > last && !m.mine && m.kind !== 'sent').length; if (come) { ping(); if (document.hidden) badge('chat', fresh += come); if (body.classList.contains('oncall') && !body.classList.contains('dock')) { unread += come; callUi() } }
  arrive(); side(); if (r.msgs.length || old !== JSON.stringify([V.call, V.deal, V.doc])) msgs(); if (down || (near && (V.msgs.at(-1)?.id || 0) > last)) bottom();
}
async function loop(b) { if (!alive(b)) return; try { await poll() } catch (e) { if (['link', 'not_found', 'login'].includes(e.message)) { leave(); if (e.message !== 'login') root.innerHTML = `<section class="card center"><h1>${say(e)}</h1></section>`; return } } if (alive(b)) timer = setTimeout(() => loop(b), document.hidden ? 9000 : 4000) }
document.addEventListener('visibilitychange', () => { if (document.hidden || !V || !$('#msgs')) return; badge('chat', fresh = 0); clearTimeout(timer); loop(beat) });
const offer = b => confirmBox(h().nda, h().ndaP, h().nda).then(y => y && run(b, async () => { await api('chatNda', ref); await poll(true) }));
// NDA из чата: участники и тема берутся готовыми, суть сделки - черновик по переписке, его правит админ.
const makeNda = b => run(b, async () => {
  const v = V; let essence = ''; try { const r = await fetch('/api/draft', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Session': session }, body: JSON.stringify({ chat: v.id, lang }) }); if (r.ok) essence = (await r.json()).essence || '' } catch { }
  leave(); ndaFrom(v, essence, essence ? h().draftP : h().draftNo);
}, h().draft);

// ---------- видеозвонок рядом с перепиской: на компьютере слева, на телефоне полосой сверху. Окно звонка не пересоздаётся, меняется только его место.
const endCall = () => { if (!$('#call')) return; $('#call').remove(); body.classList.remove('oncall', 'dock'); unread = 0; if (V) bottom() };
const callOn = dock => { body.classList.add('oncall'); body.classList.toggle('dock', dock); callUi() };
function callUi() { const b = $('#call .ct'); if (!b) return; const d = body.classList.contains('dock'); if (d) unread = 0; b.innerHTML = d ? h().full : `${h().chat}${unread ? ` <i class="cnt">${unread}</i>` : ''}`; const s = $('#call .sh'); if (s) s.textContent = h().share; $('#call .lv').textContent = h().leave }
// Клавиатура телефона сжимает видимую часть экрана: полоса видео и чат подстраиваются под неё.
const vv = window.visualViewport, fit = () => { const r = document.documentElement.style; r.setProperty('--vh', vv.height + 'px'); r.setProperty('--vt', vv.offsetTop + 'px') }; if (vv) { vv.addEventListener('resize', () => { fit(); if (body.classList.contains('dock') && !wide.matches && $('#msgs')) bottom() }); vv.addEventListener('scroll', fit); fit() }
async function call(b, sure) {
  if ($('#call') || !sure && !await confirmBox(h().call, h().callP, V.call ? h().join : h().call)) return;
  hush(true); run(b, async () => { const { url } = await api('chatCall', ref); endCall(); const d = document.createElement('div'); d.id = 'call'; d.innerHTML = `<header><span dir="auto">${esc(of(V.title))}</span><span class="cb">${V.me.admin && V.join && !V.deal ? `<button type="button" class="sh"></button>` : ''}<button type="button" class="ct"></button><button type="button" class="lv"></button></span></header>`; const i = document.createElement('iframe'); i.allow = 'camera; microphone; autoplay; fullscreen; display-capture'; i.title = h().call; i.src = url; d.append(i); document.body.append(d); $('.lv', d).onclick = endCall; $('.ct', d).onclick = () => { callOn(!body.classList.contains('dock')); if (body.classList.contains('dock')) bottom() }; $('.sh', d)?.addEventListener('click', () => invite(true)); callOn(wide.matches); await poll(true) });
}
addEventListener('hashchange', leave);

// ---------- удалённый чат в архиве
function trashChat(x) {
  ownerHead(() => trashChat(x), 'arc'); root.innerHTML = `<button class="link back" id="bk">${DC[lang].arc}</button><section class="intro"><small>${esc(x.number)} · ${DC[lang].arcDel}</small><h1 dir="auto">${esc(of(x.title))}</h1></section><section class="card"><p>${h().trashP}</p>${zipBox(x.zipped)}<button class="main gapt" id="rs">${DC[lang].restore}</button><button class="link bad" id="pg">${DC[lang].purge}</button></section>`;
  $('#zip').onclick = e => getZip(e.target, { chat: x.id }, () => { x.zipped = new Date; trashChat(x) }); $('#bk').onclick = () => run(null, archive); $('#rs').onclick = e => run(e.target, async () => { await api('chatRestore', { chat: x.id }); toast(h().restored); stay(); await chatPage(x.id) });
  $('#pg').onclick = async e => { if (await confirmBox(DC[lang].purge + '?', (x.zipped ? '' : `<b class="warn">${h().zipNo}</b> `) + h().purgeP, DC[lang].trash)) run(e.target, async () => { await api('chatPurge', { chat: x.id }); toast(DC[lang].purged); stay(); await archive() }) };
}
