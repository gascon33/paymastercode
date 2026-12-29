// Чат участников до NDA. Открывают его только админ и PayMaster, остальные видят друг друга под ролями и кодами.
import { ALL } from '../src/text.js';
import { GROUPS, MAINS, agentLabel } from '../src/deal-text.js';
import { hide } from '../src/contacts.js';
import { sha, token, need, isMail, isLang, UserError } from './util.js';
const GUEST = { en: 'Participant', ru: 'Участник', fr: 'Participant', es: 'Participante', de: 'Teilnehmer', zh: '参与者', ar: 'مشارك' };
const L = s => Object.fromEntries(ALL.map(l => [l, s])), PM = L('PayMaster'), AWAY = 90, ADMIN = ['owner', 'paymaster'];
export function chats({ sql, enc, dec, who, mail, site, translate, video, later, push }) {
  const uuid = id => need(/^[0-9a-f-]{36}$/.test(id || ''), 'not_found', 404), admin = s => ADMIN.includes(s.role);
  const open = () => sql`c.trashed_at is null and not exists(select 1 from deals d where d.id=c.deal_id and d.trashed_at is not null)`;
  const seatsOf = async id => Promise.all((await sql`select * from seats where chat_id=${id} order by pos`).map(async s => s.name_enc ? { ...s, name: await dec(s.name_enc) } : s));
  const labelOf = (s, all) => admin(s) ? PM : s.role === 'guest' ? (n => n ? L(n) : Object.fromEntries(ALL.map(l => [l, `${GUEST[l]} ${s.pos}`])))(all.find(z => z.id === s.id)?.name) : s.role === 'agent' ? agentLabel(s.grp, GROUPS.filter(g => all.some(z => z.grp === g)), s.rep) : MAINS[s.role];
  // У админа и PayMaster своё место в каждом чате: по нему считаются непрочитанные и уходят письма.
  const adminSeats = async (id, q = sql) => q`insert into seats(chat_id,pos,role,lang,agreed_at) select ${id},case role when 'owner' then 100 else 101 end,role,lang,now() from admins where joined_at is not null on conflict do nothing`;
  async function come(x, { auth }) {
    if (x.c !== undefined) {
      need(typeof x.c === 'string' && x.c.length > 20 && x.c.length < 80, 'link', 404);
      const [r] = await sql`select s.id seat,c.id chat from seats s join chats c on c.id=s.chat_id where s.token_hash=${await sha(x.c)} and s.gone_at is null and ${open()}`; need(r, 'link', 404);
      return { me: (await sql`select * from seats where id=${r.seat}`)[0], chat: (await sql`select * from chats where id=${r.chat}`)[0] };
    }
    const a = await who(auth); uuid(x.chat); const [chat] = await sql`select c.* from chats c where c.id=${x.chat} and ${open()}`; need(chat, 'not_found', 404); await adminSeats(chat.id);
    return { me: (await sql`select * from seats where chat_id=${chat.id} and role=${a.role}`)[0], chat };
  }
  // Номер правки растёт под блокировкой чата, поэтому ни одно сообщение не теряется между опросами.
  async function put(chat, seat, kind, text, q0, tr = null) {
    const go = async q => { const [c] = await q`update chats set rev=rev+1,last_at=now() where id=${chat} returning rev`; const [m] = await q`insert into messages(chat_id,seat_id,kind,text_enc,tr_enc,no,rev) values(${chat},${seat},${kind},${text ? await enc(text) : null},${tr},${c.rev},${c.rev}) returning *`; if (seat) await q`update seats set seen_at=now(),seen_rev=${c.rev} where id=${seat}`; return m };
    return q0 ? go(q0) : sql.begin(go);
  }
  const linkOf = async s => admin(s) ? `${site}/#chat=${s.chat_id}` : `${site}/#c=${await dec(s.token_enc)}`;
  async function letter(chat, s, type, by) {
    const all = await seatsOf(chat.id), to = admin(s) ? (await sql`select email,lang from admins where role=${s.role} and joined_at is not null`)[0] : s; if (!to?.email) return 'off'; let status;
    try { status = await mail(type, { to: to.email, link: await linkOf(s), langs: type === 'chat' ? [...new Set(['en', to.lang])] : [to.lang], test: chat.sample, title: await dec(chat.title_enc), number: chat.number, role: labelOf(by || s, all) }) ? 'sent' : 'off' } catch (e) { console.error('chat mail', e.message); status = 'failed' }
    await sql`update seats set mail_status=${status} where id=${s.id}`; return status;
  }
  // О новых сообщениях пишем одно письмо, пока человек не вернётся в чат. О звонке и просьбе об NDA - сразу.
  async function ring(chat, by, type) {
    const urgent = type !== 'chat_new', rows = await sql`update seats set mailed_at=now() where chat_id=${chat.id} and id<>${by.id} and gone_at is null and (${type !== 'chat_nda'} or role in('owner','paymaster')) and (seen_at is null or seen_at<now()-${urgent ? 30 : AWAY}*interval '1 second') and (${urgent} or mailed_at is null or mailed_at<seen_at) returning *`;
    for (const s of rows) await letter(chat, s, type, by);
    // Пуш приходит сразу на каждое сообщение, если человек не смотрит в чат прямо сейчас.
    if (!urgent) { const all = await seatsOf(chat.id); for (const s of all.filter(s => s.id !== by.id && !s.gone_at && !(s.seen_at && Date.now() - new Date(s.seen_at) < 12e3))) { const to = admin(s) ? (await sql`select email from admins where role=${s.role} and joined_at is not null`)[0]?.email : s.email; if (to) await push(type, { to, link: await linkOf(s), test: chat.sample, number: chat.number, role: labelOf(by, all) }) } }
  }
  async function trans(m, text) {
    // Только языки тех, кто в этом чате: так на сообщение уходит один запрос.
    const langs = [...new Set((await seatsOf(m.chat_id)).filter(s => !s.gone_at).map(s => s.lang))].filter(l => ALL.includes(l)); let tr = null; if (/\p{L}/u.test(text)) { try { const r = await translate([text], langs); tr = { src: r.source, ...Object.fromEntries(langs.map(l => [l, String(r.texts[l][0]).slice(0, 4000)])) } } catch (e) { console.error('chat translate', e.message) } }
    // Переводчик мог восстановить скрытое, поэтому фильтр проходит и перевод.
    if (tr) for (const l of langs) tr[l] = hide(tr[l]).text; const t = await enc(tr || { none: true });
    await sql.begin(async q => { const [c] = await q`update chats set rev=rev+1 where id=${m.chat_id} returning rev`; if (c) await q`update messages set tr_enc=${t},rev=${c.rev} where id=${m.id}` });
  }
  const msgOut = async (m, by, me, all) => { const tr = await dec(m.tr_enc); return { id: Number(m.id), kind: m.kind, at: m.at, mine: m.seat_id === me.id, who: by ? { label: labelOf(by, all), code: by.code, pm: admin(by), actor: admin(me) && admin(by) ? by.role : undefined } : null, text: await dec(m.text_enc), tr: tr && !tr.none ? tr : null, wait: m.kind === 'text' && !tr } };
  async function news(chat, me, rev) {
    const all = await seatsOf(chat.id), ms = await sql`select * from (select * from messages where chat_id=${chat.id} and rev>${rev} order by id desc limit 400) z order by id`;
    return Promise.all(ms.map(m => msgOut(m, all.find(s => s.id === m.seat_id), me, all)));
  }
  // Личная ссылка на NCNDA появляется в чате только у того, кому этот документ адресован.
  async function docOf(me) { if (!me.member_id) return null; const [p] = await sql`select p.token_enc,p.signed_at from parties p join docs d on d.id=p.doc_id where p.member_id=${me.member_id} and d.kind='nda' and d.status in('open','signed') order by d.created desc limit 1`; return p ? { link: `${site}/#s=${await dec(p.token_enc)}`, signed: !!p.signed_at } : null }
  async function state(chat, me) { const all = await seatsOf(chat.id); return { link: admin(me) && chat.mode === 'deal' && !chat.deal_id && chat.link ? { ...chat.link, max: 2 + chat.link.S + chat.link.B, in: all.filter(s => !admin(s) && !s.gone_at && s.agreed_at).length, full: !freeOf(all, chat).length, old: past(chat) } : null, call: !!chat.room_exp && new Date(chat.room_exp) > new Date(), deal: admin(me) ? chat.deal_id : !!chat.deal_id, doc: await docOf(me), here: all.filter(s => s.seen_at && Date.now() - new Date(s.seen_at) < AWAY * 1e3).map(s => s.pos) } }
  async function view(chat, me) {
    const all = await seatsOf(chat.id), a = admin(me), base = { id: a ? chat.id : undefined, number: chat.number, title: await dec(chat.title_enc), sample: chat.sample, open: chat.mode === 'open', me: { pos: me.pos, label: labelOf(me, all), code: me.code, admin: a, agreed: !!me.agreed_at, mail: a ? undefined : me.email, canMail: !a && !me.member_id }, video: !!video };
    if (!me.agreed_at) return base; await sql`update seats set seen_at=now(),seen_rev=${chat.rev} where id=${me.id}`;
    return { ...base, join: a ? await joinOf(chat) : undefined, seats: await seatsOut(all, me), rev: Number(chat.rev), msgs: await news(chat, me, -1), ...await state(chat, me) };
  }
  const seatsOut = (all, me) => { const a = admin(me); return Promise.all(all.filter(s => !admin(s) && !s.gone_at).map(async s => ({ pos: s.pos, label: labelOf(s, all), code: s.code, mine: s.id === me.id, joined: !!s.agreed_at, ...(a ? { id: s.id, role: s.role, group: s.grp, email: s.email, lang: s.lang, mail: s.mail_status, link: await linkOf(s) } : {}) }))) };
  // Общая ссылка живёт до NDA. У старых чатов она появляется при первом открытии админом.
  async function joinOf(chat, fresh) {
    if (chat.deal_id) return null; if (chat.join_enc && !fresh) return `${site}/#j=${await dec(chat.join_enc)}`;
    const k = token(); await sql`update chats set join_hash=${await sha(k)},join_enc=${await enc(k)} where id=${chat.id} and (${!!fresh} or join_enc is null)`; const [c] = await sql`select join_enc from chats where id=${chat.id}`; return `${site}/#j=${await dec(c.join_enc)}`;
  }
  const byJoin = async (j, q = sql) => { need(typeof j === 'string' && j.length > 20 && j.length < 80, 'link', 404); const [c] = await q`select c.* from chats c where c.join_hash=${await sha(j)} and c.deal_id is null and ${open()}`; need(c, 'link', 404); return c };
  // Продавец и покупатель в чате по одному: занятую роль новому человеку не предлагаем.
  const ROLES = { seller: ['seller', null], buyer: ['buyer', null], S: ['agent', 'S1'], B: ['agent', 'B1'] }, past = chat => !!chat.link?.until && new Date(chat.link.until) < new Date(), side = (all, k) => all.filter(s => s.role === 'agent' && s.grp[0] === k && !s.gone_at).length;
  // В чате по параметрам агентов входит не больше, чем назначено. Старые чаты без параметров - без предела.
  const freeOf = (all, chat) => chat.mode === 'open' ? ['guest'] : Object.keys(ROLES).filter(k => ROLES[k][1] ? !chat.link || side(all, k) < chat.link[k] : !all.some(s => s.role === k && !s.gone_at));
  const setup = (x, S = 0, B = 0, keep = null) => { const n = (v, min) => { const k = Number(v ?? 0); need(Number.isInteger(k) && k >= 0 && k <= 15, 'chat_count'); return Math.max(k, min) }, d = Number(x.days ?? 0); need([0, 1, 3, 7].includes(d), 'chat_count'); return { S: n(x.S, S), B: n(x.B, B), until: x.days === undefined ? keep : d ? new Date(Date.now() + d * 864e5).toISOString() : null } };
  const seated = async (x, ctx) => { const r = await come(x, ctx); need(r.me.agreed_at, 'chat_agree', 403); return r };
  const calm = async (me, n, sec, kind) => { const [{ k }] = await sql`select count(*)::int k from messages where seat_id=${me.id} and kind=${kind} and at>now()-${sec}*interval '1 second'`; need(k < n, 'too_many', 429) };

  // Доступно и участнику по личной ссылке (c), и кабинету (chat).
  const both = {
    async chatDoor(x) { const c = await byJoin(x.j); need(!past(c), 'link_old', 410); const free = freeOf(await seatsOf(c.id), c); need(free.length, 'link_full', 410); return { number: c.number, title: await dec(c.title_enc), sample: c.sample, open: c.mode === 'open', free } },
    async chatJoin(x, { ip }) {
      need(x.agree === true, 'agree'); const open = x.role === 'guest'; need(open || Object.hasOwn(ROLES, x.role), 'chat_role'); const k = token(), [role, grp] = open ? ['guest', null] : ROLES[x.role], h = await sha(k), e = await enc(k);
      const said = open ? hide(String(x.name ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 40)).text : '', nm = said && !/pay\s*master|admin|админ/i.test(said) ? await enc(said) : null;
      await sql.begin(async q => {
        const c0 = await byJoin(x.j, q); await q`select id from chats where id=${c0.id} for update`; const c = await byJoin(x.j, q), all = await q`select * from seats where chat_id=${c.id}`; need(!past(c), 'link_old', 410); const free = freeOf(all, c); need(free.length, 'link_full', 410); need(free.includes(x.role), 'chat_taken'); need(all.length < 42, 'too_many', 429);
        const used = new Set(all.map(s => s.code)); let code = null; if (grp) do code = 'AG-' + String(100 + crypto.getRandomValues(new Uint32Array(1))[0] % 900); while (used.has(code));
        const pos = Math.max(0, ...all.filter(s => !admin(s)).map(s => s.pos)) + 1; await q`insert into seats(chat_id,pos,role,name_enc,grp,rep,code,lang,token_hash,token_enc,agreed_at,ip) values(${c.id},${pos},${role},${nm},${grp},${!!grp && !all.some(s => s.grp === grp && s.rep && !s.gone_at)},${code},${isLang(x.lang)},${h},${e},now(),${ip})`;
        await q`update chats set rev=rev+1,last_at=now() where id=${c.id}`;
      });
      return { c: k };
    },
    async chatOpen(x, ctx) { const { me, chat } = await come(x, ctx); return view(chat, me) },
    async chatAgree(x, ctx) { const { me, chat } = await come(x, ctx); need(x.agree === true, 'agree'); await sql`update seats set agreed_at=coalesce(agreed_at,now()),ip=coalesce(ip,${ctx.ip}),lang=${isLang(x.lang, me.lang)} where id=${me.id}`; return view(chat, (await sql`select * from seats where id=${me.id}`)[0]) },
    async chatPoll(x, ctx) {
      const { me, chat } = await seated(x, ctx), rev = Number(x.rev); need(Number.isSafeInteger(rev), 'not_found', 404); if (x.away !== true) await sql`update seats set seen_at=now(),seen_rev=greatest(seen_rev,${chat.rev}),lang=${isLang(x.lang, me.lang)} where id=${me.id}`; // вкладка в фоне - человек сообщения ещё не видел
     
      return { rev: Number(chat.rev), ...(Number(chat.rev) > rev ? { msgs: await news(chat, me, rev), seats: await seatsOut(await seatsOf(chat.id), me) } : { msgs: [] }), ...await state(chat, me) };
    },
    async chatSend(x, ctx) {
      const { me, chat } = await seated(x, ctx), raw = String(x.text ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').normalize('NFC').trim(); need(raw, 'chat_empty'); need(raw.length <= 1500, 'too_long'); await calm(me, 30, 60, 'text');
      const { text, hidden } = hide(raw), [co] = await sql`select chat_translate on_ from company`, on = !!translate && co.on_, m = await put(chat.id, me.id, 'text', text, null, on ? null : await enc({ none: true })); later(Promise.all([ring(chat, me, 'chat_new'), on && trans(m, text)])); return { hidden };
    },
    // Почта для уведомлений - по желанию, пустая строка их отключает. Её видят только админ и PayMaster.
    async chatMail(x, ctx) { const { me, chat } = await seated(x, ctx); need(!admin(me) && !me.member_id, 'closed'); const email = String(x.email || '').trim() ? isMail(x.email) : null; await sql`update seats set email=${email},mail_status=null,mailed_at=null where id=${me.id}`; await sql`update chats set rev=rev+1 where id=${chat.id}`; return { email } },
    async chatNda(x, ctx) { const { me, chat } = await seated(x, ctx); need(!admin(me) && !chat.deal_id && chat.mode === 'deal', 'closed'); await calm(me, 1, 600, 'nda'); await put(chat.id, me.id, 'nda'); later(ring(chat, me, 'chat_nda')); return { ok: true } },
    // Звонок: закрытая комната на 2 часа, вход только по пропуску, имя в звонке - роль и код.
    async chatCall(x, ctx) {
      const { me, chat } = await seated(x, ctx); need(video, 'video'); const all = await seatsOf(chat.id); let fresh = false;
      const room = await sql.begin(async q => {
        const [c] = await q`select * from chats where id=${chat.id} for update`; if (c.room && new Date(c.room_exp) > new Date(Date.now() + 6e4)) return c;
        await calm(me, 6, 3600, 'call'); const exp = new Date(Date.now() + 72e5); let url; try { url = await video.open('pmc-' + token().replace(/[^A-Za-z0-9]/g, '').slice(0, 24), exp) } catch (e) { console.error('video', e.message); throw new UserError('video', 502) }
        fresh = true; const [r] = await q`update chats set room=${url},room_exp=${exp} where id=${chat.id} returning *`; await put(chat.id, me.id, 'call', null, q); return r;
      });
      let pass; try { pass = await video.pass(room.room, labelOf(me, all).en.replace(/^(.*): .*$/, '$1') + (me.code ? ' ' + me.code : ''), admin(me), new Date(room.room_exp)) } catch (e) { console.error('video', e.message); throw new UserError('video', 502) }
      if (fresh) later(ring(chat, me, 'chat_call')); return { url: `${room.room}?t=${pass}` };
    },
  };
  const mine = async (id, me) => { need(me.role === 'owner', 'forbidden', 403); uuid(id); const [c] = await sql`select * from chats where id=${id}`; need(c, 'not_found', 404); return c };
  const own = {
    async chatCreate(x, { me, ip }) {
      const open = x.mode === 'open', [co] = await sql`select signed_at from company`, sample = !open && (!co.signed_at || (typeof x.test === 'boolean' ? x.test : me.test_mode)), title = Object.fromEntries(ALL.map(l => [l, String(x.title?.[l] || '').replace(/\s+/g, ' ').trim()])); need(ALL.every(l => title[l].length >= 2 && title[l].length <= 300), 'v:title');
      const has = p => !open && !!String(p?.email || '').trim(), seen = new Set, one = p => { const e = isMail(p.email); need(sample || !seen.has(e), 'v:twice:'); seen.add(e); return { email: e, lang: isLang(p.lang) } }, given = Object.fromEntries(GROUPS.map(g => [g, (Array.isArray(x.groups?.[g]) ? x.groups[g] : []).filter(has)])), groups = GROUPS.filter(g => given[g].length); for (const s of ['S', 'B']) need(!groups.includes(s + 2) || groups.includes(s + 1), 'v:groups:');
      // Почты необязательны: без них чат открывают по общей ссылке.
      const people = [...['seller', 'buyer'].filter(r => has(x[r])).map(r => ({ role: r, ...one(x[r]) })), ...groups.flatMap(g => given[g].map((p, i) => ({ role: 'agent', grp: g, rep: !i, ...one(p) })))]; need(people.length <= 40, 'v:count'); const cnt = s => people.filter(p => p.grp?.[0] === s).length, link = open ? null : setup(x.link || {}, cnt('S'), cnt('B'));
      const codes = new Set, code = () => { let c; do c = 'AG-' + String(100 + crypto.getRandomValues(new Uint32Array(1))[0] % 900); while (codes.has(c)); codes.add(c); return c }, t = await enc(title);
      const number = (sample ? 'TEST-' : '') + 'CHAT-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + token().replace(/[^A-Z0-9]/gi, '').slice(0, 5).toUpperCase();
      const chat = await sql.begin(async q => { const [c] = await q`insert into chats(number,title_enc,sample,mode,link) values(${number},${t},${sample},${open ? 'open' : 'deal'},${link ? sql.json(link) : null}) returning *`; for (const [i, p] of people.entries()) { const k = token(); await q`insert into seats(chat_id,pos,role,grp,rep,code,email,lang,token_hash,token_enc,mailed_at) values(${c.id},${i + 1},${p.role},${p.grp ?? null},${!!p.rep},${p.role === 'agent' ? code() : null},${p.email},${p.lang},${await sha(k)},${await enc(k)},now())` } await adminSeats(c.id, q); await q`insert into log(event,ip,note,actor) values('chat_created',${ip},${number},${me.role})`; return c });
      for (const s of await seatsOf(chat.id)) if (!admin(s)) await letter(chat, s, 'chat'); return view(chat, (await sql`select * from seats where chat_id=${chat.id} and role=${me.role}`)[0]);
    },
    async chatRemind(x, ctx) { uuid(x.seat); const { chat } = await come(x, ctx); const [s] = await sql`select * from seats where id=${x.seat} and chat_id=${chat.id} and email is not null`; need(s, 'not_found', 404); await sql`update seats set mailed_at=now() where id=${s.id}`; return { mail: await letter(chat, s, 'chat') } },
    // Параметры ссылки меняет любой из двух админов. Тех, кто уже вошёл, новое число не выгоняет.
    async chatLink(x, ctx) { const { me, chat } = await come(x, ctx); need(chat.mode === 'deal' && !chat.deal_id, 'closed'); const all = await seatsOf(chat.id), [c] = await sql`update chats set link=${sql.json(setup(x, side(all, 'S'), side(all, 'B'), chat.link?.until ?? null))} where id=${chat.id} returning *`; return view(c, me) },
    // Убрать участника: его ссылка гаснет, общая меняется, чтобы он не вошёл по ней снова.
    async chatKick(x, ctx) { uuid(x.seat); const { me, chat } = await come(x, ctx); need(!chat.deal_id, 'closed'); const r = await sql`update seats set gone_at=now(),token_hash=null where id=${x.seat} and chat_id=${chat.id} and role not in('owner','paymaster') and gone_at is null returning id`; need(r.length, 'not_found', 404); await joinOf(chat, true); const [c] = await sql`update chats set rev=rev+1 where id=${chat.id} returning *`; return view(c, me) },
    // Текст для черновика NDA: его читает только функция черновика по входу админа.
    async chatText(x, ctx) { const { me, chat } = await come(x, ctx); return { title: await dec(chat.title_enc), lines: (await news(chat, me, -1)).filter(m => m.kind === 'text').slice(-120).map(m => ({ who: m.who.label.en + (m.who.code ? ' ' + m.who.code : ''), text: m.text })) } },
    // Пробный звонок для проверки субтитров: на 15 минут, без чата и без уведомлений.
    async subRoom(x, { me }) {
      need(me.role === 'owner', 'forbidden', 403); need(video, 'video');
      if (x.close) { need(/^https:\/\/[a-z0-9-]+\.daily\.co\/pmc-test-[A-Za-z0-9]{10,30}(\?|$)/.test(String(x.close)), 'not_found', 404); await video.close(String(x.close).split('?')[0]).catch(() => { }); return { ok: true } }
      const exp = new Date(Date.now() + 9e5); try { const url = await video.open('pmc-test-' + token().replace(/[^A-Za-z0-9]/g, '').slice(0, 24), exp); return { url: `${url}?t=${await video.pass(url, 'Test', true, exp)}` } } catch (e) { console.error('video', e.message); throw new UserError('video', 502) }
    },
    async chatTrash(x, { me }) { const c = await mine(x.chat, me); await sql`update chats set trashed_at=now() where id=${c.id}`; return { ok: true } },
    async chatRestore(x, { me }) { const c = await mine(x.chat, me); await sql`update chats set trashed_at=null,last_at=now() where id=${c.id}`; return { ok: true } },
    async chatPurge(x, { me }) { const c = await mine(x.chat, me); need(c.trashed_at, 'closed'); await shut(c); await sql`delete from chats where id=${c.id} and trashed_at is not null`; return { ok: true } },
  };
  const shut = async c => { if (c.room && video) await video.close(c.room).catch(e => console.error('video', e.message)) };
  // Полная копия для ZIP: вся переписка и все участники, и ушедшие тоже. Без личных ссылок.
  async function pack(c) {
    const all = await seatsOf(c.id), me = { id: null, role: 'owner' }, ms = await sql`select * from messages where chat_id=${c.id} order by id`;
    return { number: c.number, title: await dec(c.title_enc), sample: c.sample, created: c.created, seats: all.map(s => ({ label: labelOf(s, all), actor: admin(s) ? s.role : undefined, code: s.code, email: s.email, joined: s.agreed_at, gone: s.gone_at })), msgs: await Promise.all(ms.map(m => msgOut(m, all.find(s => s.id === m.seat_id), me, all))) };
  }
  // Чат без подписанного NDA через 30 дней тишины закрывается и уходит в архив «На удаление», после закрытия сделки - тоже.
  async function tick() {
    for (const c of await sql`select id,room from chats where room_exp<now()`) { await shut(c); await sql`update chats set room=null,room_exp=null where id=${c.id} and room_exp<now()` }
    for (const c of await sql`select c.* from chats c where c.trashed_at is null and c.last_at<now()-interval '30 days' and not exists(select 1 from deals d join docs n on n.deal_id=d.id and n.kind='nda' and n.status='signed' where d.id=c.deal_id and d.status='open')`) { await shut(c); await sql`update chats set trashed_at=now(),room=null,room_exp=null where id=${c.id}` }
  }
  async function list(role) {
    const r = await sql`select c.id,c.number,c.title_enc,c.sample,c.deal_id,c.created,c.last_at,c.trashed_at trashed,c.zip_at zipped,(select count(*)::int from messages m where m.chat_id=c.id and m.seat_id is distinct from s.id and m.no>coalesce(s.seen_rev,0)) unread from chats c left join seats s on s.chat_id=c.id and s.role=${role} where (${role === 'owner'} or c.trashed_at is null) and not exists(select 1 from deals d where d.id=c.deal_id and d.trashed_at is not null) order by c.last_at desc limit 200`;
    return Promise.all(r.map(async ({ title_enc, ...c }) => ({ ...c, title: await dec(title_enc) })));
  }
  // NDA создан из чата: участники те же, если почта не менялась. Коды агентов остаются прежними.
  const seatsFor = async id => { if (!id) return []; uuid(id); const [c] = await sql`select c.id from chats c left join deals d on d.id=c.deal_id where c.id=${id} and c.mode='deal' and c.trashed_at is null and (c.deal_id is null or d.status='cancelled')`; need(c, 'closed'); return (await seatsOf(id)).filter(s => !admin(s) && !s.gone_at) };
  async function bind(q, id, deal, pairs) { await q`update chats set deal_id=${deal} where id=${id}`; await q`update seats set member_id=null where chat_id=${id}`; for (const [seat, member] of pairs) await q`update seats s set member_id=m.id,email=coalesce(s.email,m.email) from members m where m.id=${member} and s.id=${seat} and s.chat_id=${id}`; await put(id, null, 'sent', null, q) }
  return { both, own, tick, list, seatsFor, bind, pack };
}
// Видеозвонок через Daily. Ключ лежит в секретах Supabase, участники видят только пропуск на один звонок.
export const daily = key => !key ? null : (() => {
  const call = async (method, path, body) => { const r = await fetch('https://api.daily.co/v1' + path, { method, headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); if (!r.ok) throw Error(`daily ${r.status} ${(await r.text()).slice(0, 200)}`); return r.json() }, name = url => new URL(url).pathname.slice(1), sec = d => Math.floor(+d / 1e3);
  return {
    open: async (n, exp) => (await call('POST', '/rooms', { name: n, privacy: 'private', properties: { exp: sec(exp), eject_at_room_exp: true, start_video_off: true, start_audio_off: true, start_audio_off: true, enable_prejoin_ui: false, enable_chat: false, enable_screenshare: false, enable_people_ui: true, max_participants: 20, lang: 'user' } })).url,
    pass: async (url, user, owner, exp) => (await call('POST', '/meeting-tokens', { properties: { room_name: name(url), user_name: user, is_owner: owner, exp: sec(exp), start_video_off: true, start_audio_off: true, start_audio_off: true } })).token,
    close: url => call('DELETE', '/rooms/' + name(url)),
  };
})();
