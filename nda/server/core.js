// Сервер NDA. Не зависит от среды: получает sql, секрет шифрования, почтовик и адрес сайта.
import { normalize, bodyText } from '../src/text.js';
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
  const log = (q, doc, party, event, ip, note = null) => q`insert into nda.log(doc_id,party_id,event,ip,note) values(${doc},${party},${event},${ip},${note})`;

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
  async function newSession(q = sql) { const t = token(); await q`delete from nda.sessions where expires<now()`; await q`insert into nda.sessions(token_hash,expires) values(${await sha(t)},now()+interval '14 days')`; return { session: t } }
  async function owner(auth) { need(auth, 'login', 401); const [s] = await sql`select 1 from nda.sessions where token_hash=${await sha(auth)} and expires>now()`; need(s, 'login', 401) }

  const line = (v, max, req, code) => { v = String(v ?? '').replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim(); need(!req || v.length >= 2, code); need(v.length <= max, 'too_long'); return v };
  function details(x) {
    need(['person', 'company'].includes(x?.kind), 'kind');
    const o = { kind: x.kind, name: line(x.name, 120, true, 'name'), country: line(x.country, 80, true, 'country'), address: line(x.address, 240, true, 'address') };
    if (x.kind === 'company') { o.company = line(x.company, 160, true, 'company'); o.reg = line(x.reg, 80, true, 'reg'); o.position = line(x.position, 100, true, 'position') }
    return o;
  }
  const signature = s => { need(typeof s === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s) && s.length > 400 && s.length < 400000, 'signature'); return s };

  const link = t => `${site}/#s=${t}`;
  async function send(p, doc, type) {
    let status;
    try { status = await mail(type, { to: p.email, link: p.link, langs: doc.data.langs, title: doc.data.title, number: doc.number, role: p.label, note: p.note }) ? 'sent' : 'off' } catch (e) { console.error('mail', e.message); status = 'failed' }
    if (p.id) { await sql`update nda.parties set mail_status=${status},mail_at=now() where id=${p.id}`; await log(sql, doc.id, p.id, `mail_${type}_${status}`, null) }
    return status;
  }
  const getDoc = async id => { need(/^[0-9a-f-]{36}$/.test(id || ''), 'not_found', 404); const [d] = await sql`select * from nda.docs where id=${id}`; need(d, 'not_found', 404); return d };
  const partiesOf = id => sql`select id,doc_id,pos,role,label,is_agent,code,email,token_enc,opened_at,signed_at,details_enc,signature_enc,passport_type,passport_at,(passport_enc is not null) has_passport,evidence_hash,ip,payout_enc,payout_at,mail_status,mail_at,issue,issue_at from nda.parties where doc_id=${id} order by pos`;
  const base = d => ({ id: d.id, number: d.number, data: d.data, hash: d.body_hash, status: d.status, created: d.created, completed: d.completed_at });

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
    const parties = await Promise.all((await partiesOf(d.id)).map(async p => ({ id: p.id, pos: p.pos, label: p.label, agent: p.is_agent, code: p.code, email: p.email, link: link(await dec(p.token_enc)), opened: p.opened_at, signed: p.signed_at, details: await dec(p.details_enc), signature: await dec(p.signature_enc), evidence: p.evidence_hash, ip: p.ip, passport: p.has_passport, passportAt: p.passport_at, payout: !!p.payout_enc, payoutAt: p.payout_at, mail: p.mail_status, issue: p.issue })));
    const events = await sql`select l.event,l.at,l.ip,l.note,p.pos from nda.log l left join nda.parties p on p.id=l.party_id where l.doc_id=${d.id} order by l.id desc limit 200`;
    return { ...base(d), operator: await dec(d.operator_enc), parties, events };
  }

  const actions = {
    async status() { const [o] = await sql`select pass_hash is not null ready from nda.owner`; return { ready: o.ready } },
    async setup({ code, password }, { ip }) {
      await rate('setup' + ip, 10, 900); need(typeof password === 'string' && password.length >= 10 && password.length <= 200, 'weak');
      const salt = token(), h = salt + '.' + await pass(password, salt);
      const r = await sql`update nda.owner set pass_hash=${h},setup_hash=null,setup_expires=null where setup_hash=${await sha(String(code || ''))} and setup_expires>now() returning id`;
      need(r.length, 'setup'); await sql`delete from nda.sessions`; return newSession();
    },
    async login({ password }, { ip }) {
      await rate('login' + ip, 8, 900); await rate('login-all', 60, 900);
      const [o] = await sql`select pass_hash from nda.owner`; need(o.pass_hash, 'no_owner');
      const [salt, h] = o.pass_hash.split('.'); need(same(await pass(String(password || '').slice(0, 200), salt), h), 'password', 401); return newSession();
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
      const m = /^data:(image\/jpeg|image\/png|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(x.passport || ''); need(m, 'passport'); const file = unb64(m[2]); need(file.length > 2000 && file.length < 4.5e6, 'passport_size');
      const head = hex(file.slice(0, 4)); need({ 'image/jpeg': 'ffd8ff', 'image/png': '89504e47', 'application/pdf': '25504446' }[m[1]] && head.startsWith({ 'image/jpeg': 'ffd8ff', 'image/png': '89504e47', 'application/pdf': '25504446' }[m[1]]), 'passport');
      const at = new Date(), ev = await sha([d.body_hash, JSON.stringify(det), await sha(sig), await sha(file), at.toISOString()].join('|'));
      const dE = await enc(det), sE = await enc(sig), fE = await encB(file);
      const finished = await sql.begin(async q => {
        const [doc] = await q`select status from nda.docs where id=${d.id} for update`; need(doc.status === 'open', 'closed');
        const r = await q`update nda.parties set signed_at=${at},details_enc=${dE},signature_enc=${sE},passport_enc=${fE},passport_type=${m[1]},passport_at=${at},evidence_hash=${ev},ip=${ip},ua=${ua},lang=${d.data.langs.includes(x.lang) ? x.lang : null},issue=null where id=${p.id} and signed_at is null returning id`; need(r.length, 'already');
        await log(q, d.id, p.id, 'signed', ip, ev);
        const [{ n }] = await q`select count(*)::int n from nda.parties where doc_id=${d.id} and signed_at is null`;
        if (n) return false; await q`update nda.docs set status='signed',completed_at=${at} where id=${d.id}`; await log(q, d.id, null, 'completed', null); return true;
      });
      const [p2, d2] = await byToken(x.t);
      if (finished) {
        for (const z of await partiesOf(d.id)) await send({ id: z.id, email: z.email, label: z.label, link: link(await dec(z.token_enc)) }, d2, 'done');
        const [o] = await sql`select email from nda.owner`; if (o.email) await send({ email: o.email, link: site + '/', label: {} }, d2, 'owner_done');
      }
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
      const [o] = await sql`select email from nda.owner`; if (o.email) await send({ email: o.email, link: site + '/', label: p.label, note: text }, d, 'owner_issue');
      return { ok: true };
    },
  };
  const own = {
    async logout(_, { auth }) { await sql`delete from nda.sessions where token_hash=${await sha(auth)}`; return { ok: true } },
    async check() { return { ok: true } },
    async profile() { const [o] = await sql`select email,profile_enc from nda.owner`; return { email: o.email, profile: await dec(o.profile_enc) } },
    async saveProfile(x) { const o = { ...details(x.details), signature: signature(x.signature) }, email = String(x.email || '').trim().toLowerCase(); need(/^[^\s@<>",;:]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email), 'email'); await sql`update nda.owner set email=${email},profile_enc=${await enc(o)}`; return { ok: true } },
    async list() { return { docs: await sql`select d.id,d.number,d.title,d.status,d.created,count(p.id)::int total,count(p.signed_at)::int signed,count(p.issue)::int issues from nda.docs d join nda.parties p on p.doc_id=d.id group by d.id order by d.created desc limit 300` } },
    async create(x, { ip }) {
      const [o] = await sql`select profile_enc from nda.owner`; need(o.profile_enc, 'profile'); const op = await dec(o.profile_enc);
      let data; try { data = normalize(x.data) } catch (e) { throw new UserError(e.message) }
      const codes = new Set; const code = () => { let c; do c = 'AG-' + String(100 + crypto.getRandomValues(new Uint32Array(1))[0] % 900); while (codes.has(c)); codes.add(c); return c };
      const ps = data.parties.map(p => ({ ...p, code: p.agent ? code() : null, token: token() }));
      const number = 'NDA-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + token().replace(/[^A-Z0-9]/gi, '').slice(0, 4).toUpperCase();
      data.parties = ps.map(p => ({ label: p.label, agent: p.agent, code: p.code }));
      const body = bodyText(data, number), h = await sha(body), at = new Date().toISOString(), opE = await enc({ ...op, signedAt: at, evidence: await sha([h, JSON.stringify({ ...op, signature: undefined }), await sha(op.signature), at].join('|')) });
      const rows = await Promise.all(ps.map(async p => ({ ...p, th: await sha(p.token), tE: await enc(p.token) })));
      const id = await sql.begin(async q => {
        const [d] = await q`insert into nda.docs(number,title,data,body,body_hash,operator_enc) values(${number},${data.title[data.langs[0]]},${q.json(data)},${body},${h},${opE}) returning id`;
        for (const [i, p] of rows.entries()) await q`insert into nda.parties(doc_id,pos,role,label,is_agent,code,email,token_hash,token_enc) values(${d.id},${i + 1},${p.role},${q.json(p.label)},${p.agent},${p.code},${p.email},${p.th},${p.tE})`;
        await log(q, d.id, null, 'created', ip); return d.id;
      });
      const d = await getDoc(id); for (const p of await partiesOf(id)) await send({ id: p.id, email: p.email, label: p.label, link: link(await dec(p.token_enc)) }, d, 'invite');
      return ownerView(await getDoc(id));
    },
    async doc(x) { return ownerView(await getDoc(x.id)) },
    async remind(x) { const p = await one(x.party), d = await getDoc(p.doc_id); need(['open', 'signed'].includes(d.status), 'closed'); const s = await send({ id: p.id, email: p.email, label: p.label, link: link(await dec(p.token_enc)) }, d, p.signed_at ? 'done' : 'remind'); return { mail: s, ...await ownerView(d) } },
    // Новая почта = новая ссылка: старая сразу перестаёт работать.
    async email(x, { ip }) {
      const p = await one(x.party), d = await getDoc(p.doc_id); need(d.status === 'open' && !p.signed_at, 'closed'); const email = String(x.email || '').trim().toLowerCase(); need(/^[^\s@<>",;:]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email), 'email'); const t = token();
      await sql`update nda.parties set email=${email},token_hash=${await sha(t)},token_enc=${await enc(t)},opened_at=null where id=${p.id}`; await log(sql, d.id, p.id, 'email_changed', ip); await send({ id: p.id, email, label: p.label, link: link(t) }, d, 'invite'); return ownerView(d);
    },
    async resign(x, { ip }) {
      const p = await one(x.party), d = await getDoc(p.doc_id); need(d.status === 'open' && p.signed_at, 'closed');
      await sql`update nda.parties set signed_at=null,details_enc=null,signature_enc=null,passport_enc=null,passport_type=null,passport_at=null,evidence_hash=null,ip=null,ua=null where id=${p.id}`; await log(sql, d.id, p.id, 'resign_requested', ip, p.evidence_hash); await send({ id: p.id, email: p.email, label: p.label, link: link(await dec(p.token_enc)) }, d, 'remind'); return ownerView(d);
    },
    async unlock(x, { ip }) { const p = await one(x.party), d = await getDoc(p.doc_id); need(d.status === 'signed', 'closed'); await sql`update nda.parties set payout_enc=null,payout_at=null where id=${p.id}`; await log(sql, d.id, p.id, 'payout_unlocked', ip); return ownerView(d) },
    async passport(x, { ip }) { const p = await one(x.party); const [f] = await sql`select passport_enc,passport_type from nda.parties where id=${p.id}`; need(f?.passport_enc, 'not_found', 404); await log(sql, p.doc_id, p.id, 'passport_viewed', ip); return { file: `data:${f.passport_type};base64,${b64(await decB(new Uint8Array(f.passport_enc)))}` } },
    async payoutView(x, { ip }) { const p = await one(x.party); need(p.payout_enc, 'not_found', 404); await log(sql, p.doc_id, p.id, 'payout_viewed', ip); return dec(p.payout_enc) },
    async cancel(x, { ip }) { const d = await getDoc(x.id); const r = await sql`update nda.docs set status='cancelled',closed_at=now() where id=${d.id} and status='open' returning id`; need(r.length, 'closed'); await wipe(d, ip, 'cancelled'); return ownerView(await getDoc(d.id)) },
    async close(x, { ip }) { const d = await getDoc(x.id); const r = await sql`update nda.docs set status='closed',closed_at=now() where id=${d.id} and status='signed' returning id`; need(r.length, 'closed'); await wipe(d, ip, 'deal_closed'); return ownerView(await getDoc(d.id)) },
  };
  const wipe = async (d, ip, ev) => { await sql`update nda.parties set passport_enc=null,passport_type=null,payout_enc=null where doc_id=${d.id}`; await log(sql, d.id, null, ev, ip) };
  const one = async id => { need(/^[0-9a-f-]{36}$/.test(id || ''), 'not_found', 404); const [p] = await sql`select * from nda.parties where id=${id}`; need(p, 'not_found', 404); return p };

  return async (x, ctx) => {
    if (Object.hasOwn(actions, x?.action)) { await rate('ip' + ctx.ip, 240, 300); return actions[x.action](x, ctx) }
    need(Object.hasOwn(own, x?.action), 'not_found', 404); await owner(ctx.auth); return own[x.action](x, ctx);
  };
}
