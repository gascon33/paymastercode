// Сервер NDA. Не зависит от среды: получает sql, секрет шифрования, почтовик и адрес сайта.
import { normalize, bodyText, readBody, ALL, EMAIL } from '../src/text.js';
const te = new TextEncoder(), td = new TextDecoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const b64 = b => { let s = ''; const u = new Uint8Array(b); for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s) };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const sha = async s => hex(await crypto.subtle.digest('SHA-256', typeof s === 'string' ? te.encode(s) : s));
const token = () => b64(crypto.getRandomValues(new Uint8Array(24))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
export class UserError extends Error { constructor(code, status = 400) { super(code); this.status = status } }
const need = (ok, m, s) => { if (!ok) throw new UserError(m, s) };

export function makeApi({ sql, secret, mail, site }) {
  let keyP;
  const key = () => keyP ??= crypto.subtle.importKey('raw', unb64(secret), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const encB = async u => { const iv = crypto.getRandomValues(new Uint8Array(12)); const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), u)); const o = new Uint8Array(12 + c.length); o.set(iv); o.set(c, 12); return o };
  const decB = async u => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, await key(), u.slice(12)));
  const enc = async o => b64(await encB(te.encode(JSON.stringify(o))));
  const dec = async s => s ? JSON.parse(td.decode(await decB(unb64(s)))) : null;
  const log = (q, doc, party, event, ip, note = null, actor = null) => q`insert into nda.log(doc_id,party_id,event,ip,note,actor) values(${doc},${party},${event},${ip},${note},${actor})`;
  const isMail = v => { v = String(v || '').trim().toLowerCase(); need(EMAIL.test(v) && v.length < 200, 'email'); return v };
  const isLang = (v, d = 'en') => ALL.includes(v) ? v : d;

  async function rate(k, n, sec) {
    const h = await sha(k);
    const [r] = await sql`insert into nda.rates as r(k,expires) values(${h},now()+${sec}*interval '1 second') on conflict(k) do update set n=case when r.expires<now() then 1 else r.n+1 end, expires=case when r.expires<now() then excluded.expires else r.expires end returning n`;
    need(r.n <= n, 'too_many', 429);
  }
  async function pass(p, salt) {
    const k = await crypto.subtle.importKey('raw', te.encode(p), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(salt), iterations: 210000 }, k, 256));
  }
  const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0 };
  async function newSession(admin, q = sql) { const t = token(); await q`delete from nda.sessions where expires<now()`; await q`insert into nda.sessions(token_hash,expires,admin_id) values(${await sha(t)},now()+interval '14 days',${admin})`; return { session: t } }
  async function who(auth) { need(auth, 'login', 401); const [a] = await sql`select a.* from nda.sessions s join nda.admins a on a.id=s.admin_id where s.token_hash=${await sha(auth)} and s.expires>now()`; need(a, 'login', 401); return a }
  const newPass = async p => { need(typeof p === 'string' && p.length >= 10 && p.length <= 200, 'weak'); const salt = token(); return salt + '.' + await pass(p, salt) };
  async function bySetup(code) { const [a] = await sql`select * from nda.admins where setup_hash=${await sha(String(code || ''))} and setup_expires>now()`; need(a, 'setup', 404); return a }

  const line = (v, max, req, code) => { v = String(v ?? '').replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim(); need(!req || v.length >= 2, code); need(v.length <= max, 'too_long'); return v };
  function details(x) {
    need(['person', 'company'].includes(x?.kind), 'kind');
    const o = { kind: x.kind, name: line(x.name, 120, true, 'name'), country: line(x.country, 80, true, 'country'), address: line(x.address, 240, true, 'address') };
    if (x.kind === 'company') { o.company = line(x.company, 160, true, 'company'); o.reg = line(x.reg, 80, true, 'reg'); o.position = line(x.position, 100, true, 'position') }
    return o;
  }
  const companyOf = x => ({ kind: 'company', company: line(x?.company, 160, true, 'company'), country: line(x?.country, 80, true, 'country'), reg: line(x?.reg, 80, true, 'reg'), name: line(x?.name, 120, true, 'name'), position: line(x?.position, 100, true, 'position') });
  const signature = s => { need(typeof s === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s) && s.length > 400 && s.length < 400000, 'signature'); return s };

  const link = t => `${site}/#s=${t}`;
  // Письма кабинета: PayMaster на его почту, админу - копия. Пока PayMaster не вошёл, всё идёт админу.
  async function notify(type, doc, { party, note, only } = {}) {
    const all = await sql`select * from nda.admins where joined_at is not null`, pm = all.find(a => a.role === 'paymaster');
    for (const a of all.filter(a => !only || a.role === only)) {
      try { await mail(type, { to: a.email, link: site + '/', langs: [a.lang], title: doc?.data.title, number: doc?.number, role: party?.label, note, copy: a.role === 'owner' && !!pm && !only }) } catch (e) { console.error('notify', type, e.message) }
    }
  }
  async function send(p, doc, type) {
    let status; const langs = type === 'invite' ? [...new Set(['en', isLang(p.lang)])] : [isLang(p.lang)];
    try { status = await mail(type, { to: p.email, link: link(await dec(p.token_enc)), langs, title: doc.data.title, number: doc.number, role: p.label }) ? 'sent' : 'off' } catch (e) { console.error('mail', e.message); status = 'failed' }
    await sql`update nda.parties set mail_status=${status},mail_at=now() where id=${p.id}`; await log(sql, doc.id, p.id, `mail_${type}_${status}`, null);
    if (status === 'failed') await notify('failed', doc, { party: p, note: p.email });
    return status;
  }
  const getDoc = async id => { need(/^[0-9a-f-]{36}$/.test(id || ''), 'not_found', 404); const [d] = await sql`select * from nda.docs where id=${id}`; need(d, 'not_found', 404); return d };
  const partiesOf = id => sql`select id,doc_id,pos,role,label,is_agent,code,email,lang,token_enc,opened_at,signed_at,details_enc,signature_enc,passport_type,passport_at,(passport_enc is not null) has_passport,evidence_hash,ip,payout_enc,payout_at,mail_status,mail_at,issue,issue_at from nda.parties where doc_id=${id} order by pos`;
  const base = d => ({ id: d.id, number: d.number, data: d.data, sample: !!d.data.sample, text: readBody(d.body, d.data.langs), hash: d.body_hash, status: d.status, created: d.created, completed: d.completed_at });

  // Что видит участник: до последней подписи чужие данные не отдаются вообще, агенты закрыты всегда.
  async function partyView(me, d) {
    const done = ['signed', 'closed'].includes(d.status), all = await partiesOf(d.id);
    const parties = await Promise.all(all.map(async p => {
      const mine = p.id === me.id, open = mine || (done && !p.is_agent);
      return { pos: p.pos, label: p.label, agent: p.is_agent, code: p.code, signed: p.signed_at, mine, details: open ? await dec(p.details_enc) : null, signature: open ? await dec(p.signature_enc) : null, evidence: done || mine ? p.evidence_hash : null, ip: mine ? p.ip : null };
    }));
    return { ...base(d), operator: await dec(d.operator_enc), parties, me: { pos: me.pos, signed: !!me.signed_at, payout: !!me.payout_at, issue: !!me.issue } };
  }
  async function byToken(t) { need(typeof t === 'string' && t.length > 20 && t.length < 80, 'link', 404); const [p] = await sql`select * from nda.parties where token_hash=${await sha(t)}`; need(p, 'link', 404); return [p, await getDoc(p.doc_id)] }

  async function ownerView(d) {
    const parties = await Promise.all((await partiesOf(d.id)).map(async p => ({ id: p.id, pos: p.pos, label: p.label, agent: p.is_agent, code: p.code, email: p.email, lang: p.lang, link: link(await dec(p.token_enc)), opened: p.opened_at, signed: p.signed_at, details: await dec(p.details_enc), signature: await dec(p.signature_enc), evidence: p.evidence_hash, ip: p.ip, passport: p.has_passport, passportAt: p.passport_at, payout: !!p.payout_enc, payoutAt: p.payout_at, mail: p.mail_status, issue: p.issue })));
    const events = await sql`select l.event,l.at,l.ip,l.note,l.actor,p.pos from nda.log l left join nda.parties p on p.id=l.party_id where l.doc_id=${d.id} order by l.id desc limit 200`;
    return { ...base(d), operator: await dec(d.operator_enc), parties, events };
  }

  const actions = {
    async setupInfo({ code }, { ip }) {
      await rate('setup' + ip, 20, 900); const a = await bySetup(code), [c] = await sql`select * from nda.company`;
      return { role: a.role, lang: a.lang, email: a.email, company: a.role === 'paymaster' && !c.signed_at ? { details: await dec(c.details_enc) } : null };
    },
    async setup(x, { ip }) {
      await rate('setup' + ip, 20, 900); const a = await bySetup(x.code), h = await newPass(x.password), [c] = await sql`select signed_at from nda.company`, first = !a.joined_at;
      let d, s; if (a.role === 'paymaster' && !c.signed_at) { d = companyOf(x.details); s = signature(x.signature); need(x.agree === true, 'agree') }
      await sql.begin(async q => {
        const r = await q`update nda.admins set pass_hash=${h},setup_hash=null,setup_expires=null,lang=${isLang(x.lang, a.lang)},joined_at=coalesce(joined_at,now()) where id=${a.id} and setup_hash=${a.setup_hash} returning id`; need(r.length, 'setup', 404);
        await q`delete from nda.sessions where admin_id=${a.id}`;
        if (d) { await q`update nda.company set details_enc=${await enc(d)},signature_enc=${await enc(s)},signed_at=now(),updated_at=now()`; await log(q, null, null, 'company_signed', ip, null, a.role) }
      });
      if (first && a.role === 'paymaster') await notify('pm_ready', null, { only: 'owner' });
      return newSession(a.id);
    },
    async login({ email, password }, { ip }) {
      await rate('login' + ip, 8, 900); await rate('login-all', 80, 900);
      const [a] = await sql`select * from nda.admins where email=${String(email || '').trim().toLowerCase()}`, [salt, h] = (a?.pass_hash || 'x.' + '0'.repeat(64)).split('.');
      const ok = same(await pass(String(password || '').slice(0, 200), salt), h); need(ok && a?.pass_hash, 'password', 401); return newSession(a.id);
    },
    async forgot({ email }, { ip }) {
      await rate('forgot' + ip, 5, 3600); const [a] = await sql`select * from nda.admins where email=${String(email || '').trim().toLowerCase()} and joined_at is not null`;
      if (a) { const c = token(); await sql`update nda.admins set setup_hash=${await sha(c)},setup_expires=now()+interval '1 hour' where id=${a.id}`; try { await mail('reset', { to: a.email, link: `${site}/#setup=${c}`, langs: [a.lang] }) } catch (e) { console.error('reset', e.message) } }
      return { ok: true };
    },
    // ---- участник
    async open({ t }, { ip }) {
      const [p, d] = await byToken(t);
      if (!p.opened_at) { await sql`update nda.parties set opened_at=now() where id=${p.id}`; await log(sql, d.id, p.id, 'opened', ip) }
      return partyView(p, d);
    },
    async sign(x, { ip, ua }) {
      const [p, d] = await byToken(x.t); need(!p.signed_at, 'already'); need(d.status === 'open', 'closed'); need(x.agree === true && x.hash === d.body_hash, 'agree');
      const det = details(x.details), sig = signature(x.signature);
      const m = /^data:(image\/jpeg|image\/png|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(x.passport || ''); need(m || (d.data.sample && !x.passport), 'passport'); let file = null; if (m) { file = unb64(m[2]); need(file.length > 2000 && file.length < 4.5e6, 'passport_size');
      const head = hex(file.slice(0, 4)); need({ 'image/jpeg': 'ffd8ff', 'image/png': '89504e47', 'application/pdf': '25504446' }[m[1]] && head.startsWith({ 'image/jpeg': 'ffd8ff', 'image/png': '89504e47', 'application/pdf': '25504446' }[m[1]]), 'passport') }
      const at = new Date(), ev = await sha([d.body_hash, JSON.stringify(det), await sha(sig), file ? await sha(file) : '-', at.toISOString()].join('|'));
      const dE = await enc(det), sE = await enc(sig), fE = file ? await encB(file) : null;
      const finished = await sql.begin(async q => {
        const [doc] = await q`select status from nda.docs where id=${d.id} for update`; need(doc.status === 'open', 'closed');
        const r = await q`update nda.parties set signed_at=${at},details_enc=${dE},signature_enc=${sE},passport_enc=${fE},passport_type=${m ? m[1] : null},passport_at=${m ? at : null},evidence_hash=${ev},ip=${ip},ua=${ua},lang=${isLang(x.lang, p.lang || 'en')},issue=null where id=${p.id} and signed_at is null returning id`; need(r.length, 'already');
        await log(q, d.id, p.id, 'signed', ip, ev);
        const [{ n }] = await q`select count(*)::int n from nda.parties where doc_id=${d.id} and signed_at is null`;
        if (n) return false; await q`update nda.docs set status='signed',completed_at=${at} where id=${d.id}`; await log(q, d.id, null, 'completed', null); return true;
      });
      const [p2, d2] = await byToken(x.t);
      if (finished) { for (const z of await partiesOf(d.id)) await send(z, d2, 'done'); await notify('all', d2) } else await notify('signed', d2, { party: p2 });
      return partyView(p2, d2);
    },
    async payout(x, { ip }) {
      const [p, d] = await byToken(x.t); need(d.status === 'signed', 'closed'); need(!p.payout_at, 'locked');
      const w = line(x.wallet, 120, false), net = line(x.network, 30, false), iban = line(x.iban, 60, false), o = { wallet: w, network: net, holder: line(x.holder, 160, false), iban, swift: line(x.swift, 20, false), bank: line(x.bank, 160, false) };
      need(w || iban, 'payout'); need(!w || net, 'network'); need(!iban || (o.holder && o.bank), 'bank');
      if (net === 'USDT TRC-20') need(/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(w), 'wallet'); if (['USDT ERC-20', 'USDT BEP-20'].includes(net)) need(/^0x[0-9a-fA-F]{40}$/.test(w), 'wallet');
      const r = await sql`update nda.parties set payout_enc=${await enc(o)},payout_at=now() where id=${p.id} and payout_at is null returning id`; need(r.length, 'locked');
      await log(sql, d.id, p.id, 'payout_saved', ip); const [p2] = await byToken(x.t); return partyView(p2, d);
    },
    async issue(x, { ip }) {
      const [p, d] = await byToken(x.t); await rate('issue' + p.id, 5, 3600); const text = line(x.text, 600, true, 'issue');
      await sql`update nda.parties set issue=${text},issue_at=now() where id=${p.id}`; await log(sql, d.id, p.id, 'issue', ip, text);
      await notify('issue', d, { party: p, note: text });
      return { ok: true };
    },
  };
  const own = {
    async logout(_, { auth }) { await sql`delete from nda.sessions where token_hash=${await sha(auth)}`; return { ok: true } },
    async check() { return { ok: true } },
    async settings(_, { me }) {
      const [pm] = await sql`select email,lang,joined_at,setup_expires from nda.admins where role='paymaster'`, [c] = await sql`select * from nda.company`;
      return { me: { role: me.role, email: me.email, lang: me.lang }, pm: pm ? { email: pm.email, joined: pm.joined_at, expired: !pm.joined_at && !(pm.setup_expires > new Date()) } : null, company: { details: await dec(c.details_enc), signature: await dec(c.signature_enc), signed: c.signed_at } };
    },
    async saveMe(x, { me }) {
      const email = isMail(x.email), [z] = await sql`select 1 from nda.admins where email=${email} and id<>${me.id}`; need(!z, 'email_used');
      await sql`update nda.admins set email=${email},lang=${isLang(x.lang, me.lang)} where id=${me.id}`; return { ok: true };
    },
    async setLang(x, { me }) { await sql`update nda.admins set lang=${isLang(x.lang, me.lang)} where id=${me.id}`; return { ok: true } },
    async invitePm(x, { me, ip }) {
      need(me.role === 'owner', 'forbidden', 403); const email = isMail(x.email); need(email !== me.email, 'email_used'); const [pm] = await sql`select joined_at from nda.admins where role='paymaster'`; need(!pm?.joined_at, 'pm_joined');
      const c = token(), lang = isLang(x.lang); await sql`insert into nda.admins(role,email,lang,setup_hash,setup_expires) values('paymaster',${email},${lang},${await sha(c)},now()+interval '7 days') on conflict(role) do update set email=excluded.email,lang=excluded.lang,setup_hash=excluded.setup_hash,setup_expires=excluded.setup_expires`;
      await log(sql, null, null, 'pm_invited', ip, null, me.role); let status = 'failed'; try { status = await mail('pm_invite', { to: email, link: `${site}/#setup=${c}`, langs: [...new Set(['en', lang])] }) ? 'sent' : 'off' } catch (e) { console.error('pm_invite', e.message) } return { mail: status };
    },
    // Подпись компании ставит только сам PayMaster. Если данные меняет админ, прежняя подпись снимается.
    async saveCompany(x, { me, ip }) {
      const d = companyOf(x.details), [c] = await sql`select * from nda.company`, old = await dec(c.details_enc);
      if (me.role === 'paymaster') { need(x.agree === true, 'agree'); await sql`update nda.company set details_enc=${await enc(d)},signature_enc=${await enc(signature(x.signature))},signed_at=now(),updated_at=now()`; await log(sql, null, null, 'company_signed', ip, null, me.role); return { signed: true } }
      if (JSON.stringify(old) === JSON.stringify(d)) return { signed: !!c.signed_at };
      await sql`update nda.company set details_enc=${await enc(d)},signature_enc=null,signed_at=null,updated_at=now()`; await log(sql, null, null, 'company_changed', ip, null, me.role); await notify('company_changed', null, { only: 'paymaster' }); return { signed: false };
    },
    async list() { return { docs: await sql`select d.id,d.number,d.title,d.status,d.created,count(p.id)::int total,count(p.signed_at)::int signed,count(p.issue)::int issues from nda.docs d join nda.parties p on p.doc_id=d.id group by d.id order by d.created desc limit 300` } },
    async create(x, { ip, me }) {
      const [c] = await sql`select * from nda.company`, op = c.signed_at ? { ...await dec(c.details_enc), signature: await dec(c.signature_enc) } : null;
      let data; try { data = normalize(x.data) } catch (e) { throw new UserError(e.message.startsWith('v:') ? e.message : 'server') } if (!op) data.sample = true;
      const codes = new Set; const code = () => { let c; do c = 'AG-' + String(100 + crypto.getRandomValues(new Uint32Array(1))[0] % 900); while (codes.has(c)); codes.add(c); return c };
      const ps = data.parties.map(p => ({ ...p, code: p.agent ? code() : null, token: token() }));
      const number = (op ? 'NDA-' : 'TEST-') + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + token().replace(/[^A-Z0-9]/gi, '').slice(0, 4).toUpperCase();
      data.parties = ps.map(p => ({ label: p.label, agent: p.agent, code: p.code }));
      const body = bodyText(data, number), h = await sha(body), at = new Date().toISOString(), opE = await enc(op && { ...op, signedAt: at, evidence: await sha([h, JSON.stringify({ ...op, signature: undefined }), await sha(op.signature), at].join('|')) });
      const rows = await Promise.all(ps.map(async p => ({ ...p, th: await sha(p.token), tE: await enc(p.token) })));
      const id = await sql.begin(async q => {
        const [d] = await q`insert into nda.docs(number,title,data,body,body_hash,operator_enc) values(${number},${data.title[me.lang] || data.title.en},${q.json(data)},${body},${h},${opE}) returning id`;
        for (const [i, p] of rows.entries()) await q`insert into nda.parties(doc_id,pos,role,label,is_agent,code,email,lang,token_hash,token_enc) values(${d.id},${i + 1},${p.role},${q.json(p.label)},${p.agent},${p.code},${p.email},${p.lang},${p.th},${p.tE})`;
        await log(q, d.id, null, 'created', ip, null, me.role); return d.id;
      });
      const d = await getDoc(id); for (const p of await partiesOf(id)) await send(p, d, 'invite'); await notify('sent', d);
      return ownerView(await getDoc(id));
    },
    async doc(x) { return ownerView(await getDoc(x.id)) },
    async remind(x, { ip, me }) { const p = await one(x.party), d = await getDoc(p.doc_id); need(['open', 'signed'].includes(d.status), 'closed'); const s = await send(p, d, d.status === 'signed' ? 'done' : 'remind'); return { mail: s, ...await ownerView(d) } },
    // Новая почта = новая ссылка: старая сразу перестаёт работать.
    async email(x, { ip, me }) {
      const p = await one(x.party), d = await getDoc(p.doc_id); need(d.status === 'open' && !p.signed_at, 'closed'); const email = isMail(x.email), t = token();
      await sql`update nda.parties set email=${email},token_hash=${await sha(t)},token_enc=${await enc(t)},opened_at=null where id=${p.id}`; await log(sql, d.id, p.id, 'email_changed', ip, null, me.role); await send((await one(p.id)), d, 'invite'); return ownerView(d);
    },
    async resign(x, { ip, me }) {
      const p = await one(x.party), d = await getDoc(p.doc_id); need(d.status === 'open' && p.signed_at, 'closed');
      await sql`update nda.parties set signed_at=null,details_enc=null,signature_enc=null,passport_enc=null,passport_type=null,passport_at=null,evidence_hash=null,ip=null,ua=null where id=${p.id}`; await log(sql, d.id, p.id, 'resign_requested', ip, p.evidence_hash, me.role); await send(p, d, 'remind'); return ownerView(d);
    },
    async unlock(x, { ip, me }) { const p = await one(x.party), d = await getDoc(p.doc_id); need(d.status === 'signed', 'closed'); await sql`update nda.parties set payout_enc=null,payout_at=null where id=${p.id}`; await log(sql, d.id, p.id, 'payout_unlocked', ip, null, me.role); return ownerView(d) },
    async passport(x, { ip, me }) { const p = await one(x.party); const [f] = await sql`select passport_enc,passport_type from nda.parties where id=${p.id}`; need(f?.passport_enc, 'not_found', 404); await log(sql, p.doc_id, p.id, 'passport_viewed', ip, null, me.role); return { file: `data:${f.passport_type};base64,${b64(await decB(new Uint8Array(f.passport_enc)))}` } },
    async payoutView(x, { ip, me }) { const p = await one(x.party); need(p.payout_enc, 'not_found', 404); await log(sql, p.doc_id, p.id, 'payout_viewed', ip, null, me.role); return dec(p.payout_enc) },
    async cancel(x, { ip, me }) { const d = await getDoc(x.id); const r = await sql`update nda.docs set status='cancelled',closed_at=now() where id=${d.id} and status='open' returning id`; need(r.length, 'closed'); await wipe(d, ip, 'cancelled', me.role); return ownerView(await getDoc(d.id)) },
    async close(x, { ip, me }) { const d = await getDoc(x.id); const r = await sql`update nda.docs set status='closed',closed_at=now() where id=${d.id} and status='signed' returning id`; need(r.length, 'closed'); await wipe(d, ip, 'deal_closed', me.role); return ownerView(await getDoc(d.id)) },
  };
  const wipe = async (d, ip, ev, role) => { await sql`update nda.parties set passport_enc=null,passport_type=null,payout_enc=null where doc_id=${d.id}`; await log(sql, d.id, null, ev, ip, null, role) };
  const one = async id => { need(/^[0-9a-f-]{36}$/.test(id || ''), 'not_found', 404); const [p] = await sql`select * from nda.parties where id=${id}`; need(p, 'not_found', 404); return p };

  return async (x, ctx) => {
    if (Object.hasOwn(actions, x?.action)) { await rate('ip' + ctx.ip, 240, 300); return actions[x.action](x, ctx) }
    need(Object.hasOwn(own, x?.action), 'not_found', 404); const me = await who(ctx.auth); return own[x.action](x, { ...ctx, me });
  };
}
