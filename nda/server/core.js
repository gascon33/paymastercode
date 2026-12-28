// Сервер NDA. Не зависит от среды: получает sql, секрет шифрования, почтовик и адрес сайта.
import { normalize, bodyText, readBody } from '../src/text.js';
import { b64, unb64, hex, sha, token, need, UserError, box, pass, same, newPass, isMail, isLang, line, details, companyOf, signature, passFile, deviceOf } from './util.js';
import { deals, payoutOf } from './deal.js';
import { chats } from './chat.js';
import { clients, maskPay } from './clients.js';
export { UserError };
export function makeApi({ sql, secret, mail: post, site, translate, video, webauthn, pushFetch, later = p => void p.catch(e => console.error('later', e.message)) }) {
  // Каждое письмо о событии повторяется пушем тем, кто включил уведомления. Коды входа и пароли пушем не уходят.
  const mail = (type, m) => { if (!['client_code', 'client_invite', 'reset', 'pm_invite', 'chat_new'].includes(type)) later(C.pushTo(type, m)); return post(type, m) };
  const { encB, decB, enc, dec } = box(secret);
  const log = (q, doc, party, event, ip, note = null, actor = null) => q`insert into log(doc_id,party_id,event,ip,note,actor) values(${doc},${party},${event},${ip},${note},${actor})`;
  async function rate(k, n, sec) {
    const h = await sha(k);
    const [r] = await sql`insert into rates as r(k,expires) values(${h},now()+${sec}*interval '1 second') on conflict(k) do update set n=case when r.expires<now() then 1 else r.n+1 end, expires=case when r.expires<now() then excluded.expires else r.expires end returning n`;
    need(r.n <= n, 'too_many', 429);
  }
  async function newSession(admin, ua, q = sql) { const t = token(); await q`delete from sessions where expires<now()`; await q`insert into sessions(token_hash,expires,admin_id,device,seen_at) values(${await sha(t)},now()+interval '14 days',${admin},${deviceOf(ua)},now())`; return { session: t } }
  async function who(auth) { need(auth, 'login', 401); const [a] = await sql`select a.* from sessions s join admins a on a.id=s.admin_id where s.token_hash=${await sha(auth)} and s.expires>now()`; need(a, 'login', 401); await sql`update sessions set seen_at=now() where token_hash=${await sha(auth)} and (seen_at is null or seen_at<now()-interval '5 minutes')`; return a }
  // Пропуск на 2 минуты, по которому сервер сам обращается к переводчику.
  const ticket = async exp => `tk.${exp}.${await sha(`${secret}|translate|${exp}`)}`, isTicket = async t => { const [, exp] = String(t || '').split('.'); return /^\d{13}$/.test(exp || '') && Number(exp) > Date.now() && same(await ticket(exp), t) };
  async function proof(me, p) { await rate('proof' + me.id, 8, 900); const [salt, h] = (me.pass_hash || 'x.' + '0'.repeat(64)).split('.'); need(same(await pass(String(p || '').slice(0, 200), salt), h) && me.pass_hash, 'pass_old', 403) }
  async function bySetup(code) { const [a] = await sql`select * from admins where setup_hash=${await sha(String(code || ''))} and setup_expires>now()`; need(a, 'setup', 404); return a }

  const link = t => `${site}/#s=${t}`;
  // Письма кабинета: PayMaster на его почту, админу - копия. Пока PayMaster не вошёл, всё идёт админу.
  async function notify(type, doc, { party, note, only } = {}) {
    const all = await sql`select * from admins where joined_at is not null`, pm = all.find(a => a.role === 'paymaster');
    for (const a of all.filter(a => !only || a.role === only)) {
      try { await mail(type, { to: a.email, link: site + '/#cab', langs: [a.lang], test: !!doc?.data.sample, title: doc?.data.title, number: doc?.number, role: party?.label, note, deal: !!doc?.deal_id, copy: a.role === 'owner' && !!pm && !only }) } catch (e) { console.error('notify', type, e.message) }
    }
  }
  // Вид письма зависит от документа: у старых NDA всё как было.
  const letterOf = (doc, type) => !doc.deal_id ? type : type === 'invite' ? { nda: 'invite', com: 'com', pay: 'pay' }[doc.kind] : type === 'done' ? { nda: 'nda_on', com: 'com_on', pay: 'pay_on' }[doc.kind] : type === 'remind' ? 'remind2' : type;
  async function send(p, doc, type, note) {
    let status; const langs = type === 'invite' ? [...new Set(['en', isLang(p.lang)])] : [isLang(p.lang)];
    try { status = await mail(letterOf(doc, type), { to: p.email, link: link(await dec(p.token_enc)), langs, test: !!doc.data.sample, title: doc.data.title, number: doc.number, role: p.label, note, due: p.required && doc.status === 'open' ? doc.due_at : null }) ? 'sent' : 'off' } catch (e) { console.error('mail', e.message); status = 'failed' }
    await sql`update parties set mail_status=${status},mail_at=now() where id=${p.id}`; await log(sql, doc.id, p.id, `mail_${type}_${status}`, null);
    if (status === 'failed') await notify('failed', doc, { party: p, note: p.email });
    return status;
  }
  const getDoc = async id => { need(/^[0-9a-f-]{36}$/.test(id || ''), 'not_found', 404); const [d] = await sql`select * from docs where id=${id}`; need(d, 'not_found', 404); return d };
  const partiesOf = id => sql`select id,doc_id,member_id,required,pos,role,label,is_agent,code,email,lang,token_enc,opened_at,signed_at,details_enc,signature_enc,passport_type,passport_at,(passport_enc is not null or passport_client is not null) has_passport,passport_hash,evidence_hash,ip,payout_enc,payout_at,mail_status,mail_at,issue,issue_at from parties where doc_id=${id} order by pos`;
  const C = clients({ sql, enc, dec, encB, decB, who, rate, mail, site, later, link, webauthn, pushFetch, newSession });
  const H = chats({ push: (type, m) => C.pushTo(type, m), sql, enc, dec, who, mail, site, video, later, translate: translate && (async (texts, langs) => translate(texts, await ticket(Date.now() + 12e4), langs)) });
  const D = deals({ chat: H, sql, enc, dec, log, notify, send, getDoc, partiesOf, link, mail, site });
  const base = d => ({ kind: d.kind, deal: d.deal_id, id: d.id, number: d.number, data: d.kind === 'pay' ? { ...d.data, terms: undefined } : d.data, sample: !!d.data.sample, text: readBody(d.body, d.data.langs), hash: d.body_hash, status: d.status, created: d.created, completed: d.completed_at });

  // Что видит участник: до последней подписи чужие данные не отдаются вообще, агенты закрыты всегда.
  async function prefill(p, cs) {
    if (p.signed_at) return; const c = await C.byMail(p.email); if (!c) return; if ((await C.bySession(cs))?.id !== c.id) return { in: false, id: c.id };
    return { in: true, details: await dec(c.details_enc), passport: c.passport_at, payout: maskPay(await dec(c.payout_enc)), wait: !!c.payout_new_enc };
  }
  async function partyView(me, d, cs) {
    const done = ['signed', 'closed', 'replaced'].includes(d.status), all = await partiesOf(d.id), more = await D.extra(me, d);
    const parties = await Promise.all(all.map(async p => {
      const mine = p.id === me.id, open = mine || (done && !p.is_agent), seen = open ? await dec(p.details_enc) : null;
      return { pos: p.pos, label: p.label, agent: p.is_agent, code: p.code, signed: p.signed_at, mine, details: seen || (d.kind === 'com' ? await D.known(p.member_id) : null), signature: open ? await dec(p.signature_enc) : null, evidence: done || mine ? p.evidence_hash : null, ip: mine ? p.ip : null };
    }));
    if (more.nda) { const n = more.nda, seen = !!me.signed_at; more.nda = { ...base(n), operator: await dec(n.operator_enc), parties: await Promise.all((await partiesOf(n.id)).map(async p => ({ label: p.label, agent: p.is_agent, code: p.code, signed: p.signed_at, details: seen && !p.is_agent ? await dec(p.details_enc) : null, signature: seen && !p.is_agent ? await dec(p.signature_enc) : null, evidence: seen ? p.evidence_hash : null }))) } }
    return { ...base(d), ...more, client: await prefill(me, cs), operator: await dec(d.operator_enc), parties, me: { pos: me.pos, signed: !!me.signed_at, payout: !!me.payout_at, issue: !!me.issue } };
  }
  // Документы удалённой сделки не открываются, пока админ её не вернёт.
  const kept = () => sql`not exists(select 1 from docs z join deals y on y.id=z.deal_id where z.id=parties.doc_id and y.trashed_at is not null)`;
  async function byToken(t) { need(typeof t === 'string' && t.length > 20 && t.length < 80, 'link', 404); const [p] = await sql`select * from parties where token_hash=${await sha(t)} and ${kept()}`; need(p, 'link', 404); return [p, await getDoc(p.doc_id)] }

  async function ownerView(d) {
    const parties = await Promise.all((await partiesOf(d.id)).map(async p => ({ id: p.id, pos: p.pos, required: p.required, label: p.label, agent: p.is_agent, code: p.code, email: p.email, lang: p.lang, link: link(await dec(p.token_enc)), opened: p.opened_at, signed: p.signed_at, details: await dec(p.details_enc), signature: await dec(p.signature_enc), evidence: p.evidence_hash, ip: p.ip, passport: p.has_passport, passportHash: p.passport_hash, passportAt: p.passport_at, payout: !!p.payout_enc, payoutAt: p.payout_at, mail: p.mail_status, issue: p.issue })));
    const events = await sql`select l.event,l.at,l.ip,l.note,l.actor,p.pos from log l left join parties p on p.id=l.party_id where l.doc_id=${d.id} order by l.id desc limit 200`;
    return { ...base(d), due: d.due_at, accepted: d.pm_at, operator: await dec(d.operator_enc), parties, events };
  }

  const actions = {
    async setupInfo({ code }, { ip }) {
      await rate('setup' + ip, 20, 900); const a = await bySetup(code), [c] = await sql`select * from company`;
      return { role: a.role, lang: a.lang, email: a.email, company: a.role === 'paymaster' && !c.signed_at ? { details: await dec(c.details_enc) } : null };
    },
    async setup(x, { ip, ua }) {
      await rate('setup' + ip, 20, 900); const a = await bySetup(x.code), h = await newPass(x.password), [c] = await sql`select signed_at from company`, first = !a.joined_at;
      let d, s; if (a.role === 'paymaster' && !c.signed_at) { d = companyOf(x.details); s = signature(x.signature); need(x.agree === true, 'agree') }
      await sql.begin(async q => {
        const r = await q`update admins set pass_hash=${h},setup_hash=null,setup_expires=null,lang=${isLang(x.lang, a.lang)},joined_at=coalesce(joined_at,now()) where id=${a.id} and setup_hash=${a.setup_hash} returning id`; need(r.length, 'setup', 404);
        await q`delete from sessions where admin_id=${a.id}`;
        if (d) { await q`update company set details_enc=${await enc(d)},signature_enc=${await enc(s)},signed_at=now(),updated_at=now()`; await log(q, null, null, 'company_signed', ip, null, a.role) }
      });
      if (first && a.role === 'paymaster') await notify('pm_ready', null, { only: 'owner' });
      return newSession(a.id, ua);
    },
    async login({ email, password }, { ip, ua }) {
      await rate('login' + ip, 8, 900); await rate('login-all', 80, 900);
      const [a] = await sql`select * from admins where email=${String(email || '').trim().toLowerCase()}`, [salt, h] = (a?.pass_hash || 'x.' + '0'.repeat(64)).split('.');
      const ok = same(await pass(String(password || '').slice(0, 200), salt), h); need(ok && a?.pass_hash, 'password', 401); return newSession(a.id, ua);
    },
    async forgot({ email }, { ip }) {
      await rate('forgot' + ip, 5, 3600); const [a] = await sql`select * from admins where email=${String(email || '').trim().toLowerCase()} and joined_at is not null`;
      if (a) { const c = token(); await sql`update admins set setup_hash=${await sha(c)},setup_expires=now()+interval '1 hour' where id=${a.id}`; try { await mail('reset', { to: a.email, link: `${site}/#setup=${c}`, langs: [a.lang] }) } catch (e) { console.error('reset', e.message) } }
      return { ok: true };
    },
    // ---- участник
    async open({ t, cs }, { ip }) {
      const [p, d] = await byToken(t);
      if (!p.opened_at) { await sql`update parties set opened_at=now() where id=${p.id}`; await log(sql, d.id, p.id, 'opened', ip) }
      return partyView(p, d, cs);
    },
    async sign(x, { ip, ua }) {
      const [p, d] = await byToken(x.t); need(!p.signed_at, 'already'); const late = !p.required && d.status === 'signed'; need(d.status === 'open' || late, 'closed'); need(!(d.due_at && p.required && new Date(d.due_at) < new Date()), 'expired'); need(x.agree === true && x.hash === d.body_hash, 'agree');
      const det = details(x.details), sig = signature(x.signature);
      // Постоянный клиент: паспорт и подтверждённые реквизиты берутся из его кабинета, но только если он сам в него вошёл.
      const cl = await C.byMail(p.email), cin = !!cl && (await C.bySession(x.cs))?.id === cl.id, cp = !x.passport && cin && cl.passport_hash ? cl : null; need(x.passport || cp || d.data.sample || await D.hasPassport(p.member_id), 'passport');
      let pay = null, pE = null; if (d.kind === 'pay' && !p.payout_enc) { if (cl) { need(cin, 'client_login', 403); need(cl.payout_enc, cl.payout_new_enc ? 'client_paywait' : 'client_nopay'); pE = cl.payout_enc; pay = await dec(pE) } else { pay = payoutOf(x.payout); pE = await enc(pay) } }
      const m = x.passport ? passFile(x.passport) : null, file = m?.file || null;
      const at = new Date(), ev = await sha([d.body_hash, JSON.stringify(det), await sha(sig), file ? await sha(file) : cp ? cp.passport_hash : '-', ...(pay ? [JSON.stringify(pay)] : []), at.toISOString()].join('|'));
      const dE = await enc(det), sE = await enc(sig), fE = file ? await encB(file) : null;
      const finished = await sql.begin(async q => {
        const [doc] = await q`select status from docs where id=${d.id} for update`; need(doc.status === 'open' || (late && doc.status === 'signed'), 'closed');
        const r = await q`update parties set signed_at=${at},details_enc=${dE},signature_enc=${sE},passport_enc=${fE},passport_type=${m ? m.type : null},passport_at=${m ? at : cp ? cp.passport_at : null},passport_hash=${file ? await sha(file) : cp ? cp.passport_hash : null},passport_client=${cp ? cp.id : null},evidence_hash=${ev},payout_enc=coalesce(${pE},payout_enc),payout_at=case when ${pE}::text is null then payout_at else ${at} end,ip=${ip},ua=${ua},lang=${isLang(x.lang, p.lang || 'en')},issue=null where id=${p.id} and signed_at is null returning id`; need(r.length, 'already');
        await log(q, d.id, p.id, 'signed', ip, ev);
        if (d.deal_id) return D.finish(q, d);
        const [{ n }] = await q`select count(*)::int n from parties where doc_id=${d.id} and signed_at is null`;
        if (n) return false; await q`update docs set status='signed',completed_at=${at} where id=${d.id}`; await log(q, d.id, null, 'completed', null); return true;
      });
      const [p2, d2] = await byToken(x.t);
      if (finished && d.deal_id) await D.finished(d.id); else if (finished) { for (const z of await partiesOf(d.id)) await send(z, d2, 'done'); await notify('all', d2) } else { await notify('signed', d2, { party: p2 }); if (late) await send(p2, d2, 'done') }
      return partyView(p2, d2);
    },
    async payout(x, { ip }) {
      const [p, d] = await byToken(x.t); need(d.status === 'signed' && !d.deal_id, 'closed'); need(!p.payout_at, 'locked'); const o = payoutOf(x);
      const r = await sql`update parties set payout_enc=${await enc(o)},payout_at=now() where id=${p.id} and payout_at is null returning id`; need(r.length, 'locked');
      await log(sql, d.id, p.id, 'payout_saved', ip); const [p2] = await byToken(x.t); return partyView(p2, d);
    },
    async report(x, ctx) { const [p, d] = await byToken(x.t); await rate('report' + p.id, 30, 3600); await D.part.report(x, ctx, p, d); return partyView(...await byToken(x.t)) },
    async change(x, ctx) { const [p, d] = await byToken(x.t); await rate('change' + p.id, 5, 3600); need(!await C.byMail(p.email), 'client_payout'); await D.part.change(x, ctx, p, d); return partyView(...await byToken(x.t)) },
    async issue(x, { ip }) {
      const [p, d] = await byToken(x.t); await rate('issue' + p.id, 5, 3600); const text = line(x.text, 600, true, 'issue');
      await sql`update parties set issue=${text},issue_at=now() where id=${p.id}`; await log(sql, d.id, p.id, 'issue', ip, text);
      await notify('issue', d, { party: p, note: text });
      return { ok: true };
    },
  };
  // Подпись с телефона: компьютер показывает код, телефон отдаёт рисунок подписи. Ни документа, ни имени за кодом нет.
  Object.assign(actions, {
    async padNew(_, { ip }) { await rate('pad' + ip, 30, 3600); await sql`delete from pads where expires<now()`; const k = token(); await sql`insert into pads(k,expires) values(${await sha(k)},now()+interval '10 minutes')`; return { k } },
    async padPut(x) { const s = signature(x.signature), r = await sql`update pads set sig_enc=${await enc(s)} where k=${await sha(String(x.k || ''))} and expires>now() and sig_enc is null returning k`; need(r.length, 'pad', 404); return { ok: true } },
    async padGet(x) { const k = await sha(String(x.k || '')), [r] = await sql`select sig_enc from pads where k=${k} and expires>now()`; need(r, 'pad', 404); if (!r.sig_enc) return {}; await sql`delete from pads where k=${k}`; return { signature: await dec(r.sig_enc) } },
  });
  const own = {
    ...D.own, ...H.own, ...C.own,
    // Всё для ZIP одним ответом: чат, подписанные документы, участники, журнал. Паспортов и реквизитов здесь нет.
    async pack(x, ctx) {
      const boss = ctx.me.role === 'owner', id = x.deal || x.chat; need(/^[0-9a-f-]{36}$/.test(id || ''), 'not_found', 404);
      const [c] = x.deal ? await sql`select * from chats where deal_id=${id} order by created desc limit 1` : await sql`select * from chats where id=${id} and (${boss} or trashed_at is null)`; need(c || x.deal, 'not_found', 404);
      const did = x.deal || c.deal_id, deal = did && await D.own.deal({ id: did }, ctx), docs = []; if (deal) for (const d of await sql`select * from docs where deal_id=${did} and status in('signed','closed','replaced') order by created`) { const v = await ownerView(d); docs.push({ ...v, parties: v.parties.map(({ link, ip, ...p }) => p) }) }
      return { deal: deal || null, docs, chat: c ? await H.pack(c) : null };
    },
    async packed(x, { me, ip }) { const id = x.deal || x.chat; need(/^[0-9a-f-]{36}$/.test(id || ''), 'not_found', 404); if (x.deal) { const r = await sql`update deals set zip_at=now() where id=${id} returning id`; need(r.length, 'not_found', 404); await sql`insert into log(deal_id,event,ip,actor) values(${id},'zip',${ip},${me.role})`; await sql`update chats set zip_at=now() where deal_id=${id}` } else { await sql`update chats set zip_at=now() where id=${id}`; await sql`insert into log(event,ip,note,actor) select 'zip',${ip},number,${me.role} from chats where id=${id}` } return { ok: true } },
    async logout(_, { auth }) { await sql`delete from sessions where token_hash=${await sha(auth)}`; return { ok: true } },
    async check() { return { ok: true } },
    async settings(_, { me }) {
      const [pm] = await sql`select email,lang,joined_at,setup_expires from admins where role='paymaster'`, [c] = await sql`select * from company`;
      return { me: { role: me.role, email: me.email, lang: me.lang }, test: me.test_mode || !c.signed_at, tr: c.chat_translate, pm: pm ? { email: pm.email, joined: pm.joined_at, expired: !pm.joined_at && !(pm.setup_expires > new Date()) } : null, company: { details: await dec(c.details_enc), signature: await dec(c.signature_enc), signed: c.signed_at } };
    },
    async setTranslate(x, { me, ip }) { need(me.role === 'owner', 'forbidden', 403); await sql`update company set chat_translate=${x.on === true}`; await log(sql, null, null, x.on === true ? 'translate_on' : 'translate_off', ip, null, me.role); return { ok: true } },
    async setTest(x, { me, ip }) { await sql`update admins set test_mode=${x.on === true} where id=${me.id}`; await log(sql, null, null, x.on === true ? 'test_on' : 'test_off', ip, null, me.role); return { ok: true } },
    // ---- личный кабинет: у админа и у PayMaster свой, чужой не виден
    async cabinet(_, { me, auth }) {
      const h = await sha(auth), pm = me.role === 'paymaster', [co] = await sql`select signed_at from company`;
      const sessions = (await sql`select id,device,created,seen_at seen,token_hash from sessions where admin_id=${me.id} and expires>now() order by coalesce(seen_at,created) desc`).map(({ token_hash, ...s }) => ({ ...s, mine: token_hash === h }));
      const accept = await sql`select distinct on(z.id) z.id,z.number,z.title from docs d join deals z on z.id=d.deal_id where d.kind<>'nda' and d.status='open' and d.pm_at is null and z.status='open' and z.trashed_at is null and (${pm} or coalesce((z.data->>'sample')::boolean,false))`, changes = await sql`select distinct on(z.id) z.id,z.number,z.title from parties p join docs d on d.id=p.doc_id join deals z on z.id=d.deal_id where p.change_enc is not null and p.change_ok is null and z.status='open' and z.trashed_at is null`;
      const pays = await C.canOk(me) ? await Promise.all((await sql`select id,name_enc from clients where payout_new_at is not null and trashed_at is null order by payout_new_at`).map(async c => ({ id: c.id, name: await dec(c.name_enc) }))) : [], chats = (await H.list(me.role)).filter(c => !c.trashed && c.unread).map(({ id, number, title, unread }) => ({ id, number, title, unread }));
      const log = await Promise.all((await sql`select l.event,l.at,coalesce(d.number,z.number,l.note) note,c.name_enc from log l left join docs d on d.id=l.doc_id left join deals z on z.id=l.deal_id left join clients c on c.id=l.client_id where l.actor=${me.role} order by l.id desc limit 60`).map(async ({ name_enc, ...l }) => ({ ...l, note: name_enc ? await dec(name_enc) : l.note })));
      return { role: me.role, name: await dec(me.name_enc) || '', email: me.email, lang: me.lang, sessions, wait: { company: pm && !co.signed_at, accept, changes, pays, chats }, log };
    },
    async cabinetName(x, { me }) { const n = line(x.name, 120, false); await sql`update admins set name_enc=${n ? await enc(n) : null} where id=${me.id}`; return { ok: true } },
    // Почта и пароль меняются только с текущим паролем: с чужим открытым телефоном кабинет не увести.
    async cabinetMail(x, { me, ip }) { await proof(me, x.password); const email = isMail(x.email); if (email === me.email) return { ok: true }; const [z] = await sql`select 1 from admins where email=${email} and id<>${me.id} union all select 1 from clients where email=${email}`; need(!z, 'email_used'); await sql`update admins set email=${email} where id=${me.id}`; await log(sql, null, null, 'me_mail', ip, null, me.role); return { ok: true } },
    async cabinetPass(x, { me, ip, auth }) { await proof(me, x.password); const h = await newPass(x.next); await sql.begin(async q => { await q`update admins set pass_hash=${h},setup_hash=null,setup_expires=null where id=${me.id}`; await q`delete from sessions where admin_id=${me.id} and token_hash<>${await sha(auth)}` }); await log(sql, null, null, 'me_pass', ip, null, me.role); return { ok: true } },
    async cabinetOut(x, { me, ip }) {
      if (x.id) { need(/^[0-9a-f-]{36}$/.test(x.id), 'not_found', 404); await sql`delete from sessions where id=${x.id} and admin_id=${me.id}`; await log(sql, null, null, 'me_out', ip, null, me.role); return { ok: true } }
      await sql`delete from sessions where admin_id=${me.id}`; await sql`delete from pushes where admin_id=${me.id}`; await log(sql, null, null, 'me_out_all', ip, null, me.role); return { ok: true };
    },
    async setLang(x, { me }) { await sql`update admins set lang=${isLang(x.lang, me.lang)} where id=${me.id}`; return { ok: true } },
    async invitePm(x, { me, ip }) {
      need(me.role === 'owner', 'forbidden', 403); const email = isMail(x.email); need(email !== me.email, 'email_used'); const [pm] = await sql`select joined_at from admins where role='paymaster'`; need(!pm?.joined_at, 'pm_joined');
      const c = token(), lang = isLang(x.lang); await sql`insert into admins(role,email,lang,setup_hash,setup_expires) values('paymaster',${email},${lang},${await sha(c)},now()+interval '7 days') on conflict(role) do update set email=excluded.email,lang=excluded.lang,setup_hash=excluded.setup_hash,setup_expires=excluded.setup_expires`;
      await log(sql, null, null, 'pm_invited', ip, null, me.role); let status = 'failed'; try { status = await mail('pm_invite', { to: email, link: `${site}/#setup=${c}`, langs: [...new Set(['en', lang])] }) ? 'sent' : 'off' } catch (e) { console.error('pm_invite', e.message) } return { mail: status };
    },
    // Подпись компании ставит только сам PayMaster. Если данные меняет админ, прежняя подпись снимается.
    async saveCompany(x, { me, ip }) {
      const d = companyOf(x.details), [c] = await sql`select * from company`, old = await dec(c.details_enc);
      if (me.role === 'paymaster') { need(x.agree === true, 'agree'); await sql`update company set details_enc=${await enc(d)},signature_enc=${await enc(signature(x.signature))},signed_at=now(),updated_at=now()`; await log(sql, null, null, 'company_signed', ip, null, me.role); return { signed: true } }
      if (JSON.stringify(old) === JSON.stringify(d)) return { signed: !!c.signed_at };
      await sql`update company set details_enc=${await enc(d)},signature_enc=null,signed_at=null,updated_at=now()`; await log(sql, null, null, 'company_changed', ip, null, me.role); await notify('company_changed', null, { only: 'paymaster' }); return { signed: false };
    },
    async list(_, { me }) { return { docs: await sql`select d.id,d.number,d.title,d.status,d.created,count(p.id)::int total,count(p.signed_at)::int signed,count(p.issue)::int issues from docs d join parties p on p.doc_id=d.id where d.deal_id is null group by d.id order by d.created desc limit 300`, deals: await D.list(me.role === 'owner'), chats: await H.list(me.role), clients: await C.waiting() } },
    async create(x, { ip, me }) {
      const [c] = await sql`select * from company`, op = c.signed_at ? { ...await dec(c.details_enc), signature: await dec(c.signature_enc) } : null;
      let data; try { data = normalize(x.data) } catch (e) { throw new UserError(e.message.startsWith('v:') ? e.message : 'server') } if (!op) data.sample = true;
      const codes = new Set; const code = () => { let c; do c = 'AG-' + String(100 + crypto.getRandomValues(new Uint32Array(1))[0] % 900); while (codes.has(c)); codes.add(c); return c };
      const ps = data.parties.map(p => ({ ...p, code: p.agent ? code() : null, token: token() }));
      const number = (op ? 'NDA-' : 'TEST-') + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + token().replace(/[^A-Z0-9]/gi, '').slice(0, 4).toUpperCase();
      data.parties = ps.map(p => ({ label: p.label, agent: p.agent, code: p.code }));
      const body = bodyText(data, number), h = await sha(body), at = new Date().toISOString(), opE = await enc(op && { ...op, signedAt: at, evidence: await sha([h, JSON.stringify({ ...op, signature: undefined }), await sha(op.signature), at].join('|')) });
      const rows = await Promise.all(ps.map(async p => ({ ...p, th: await sha(p.token), tE: await enc(p.token) })));
      const id = await sql.begin(async q => {
        const [d] = await q`insert into docs(number,title,data,body,body_hash,operator_enc) values(${number},${data.title[me.lang] || data.title.en},${q.json(data)},${body},${h},${opE}) returning id`;
        for (const [i, p] of rows.entries()) await q`insert into parties(doc_id,pos,role,label,is_agent,code,email,lang,token_hash,token_enc) values(${d.id},${i + 1},${p.role},${q.json(p.label)},${p.agent},${p.code},${p.email},${p.lang},${p.th},${p.tE})`;
        await log(q, d.id, null, 'created', ip, null, me.role); return d.id;
      });
      const d = await getDoc(id); for (const p of await partiesOf(id)) await send(p, d, 'invite'); await notify('sent', d);
      return ownerView(await getDoc(id));
    },
    async doc(x) { return ownerView(await getDoc(x.id)) },
    async remind(x) { const p = await one(x.party), d = await getDoc(p.doc_id); need(['open', 'signed'].includes(d.status), 'closed'); const s = await send(p, d, d.status === 'signed' && (p.signed_at || !d.deal_id) ? 'done' : 'remind'); return { mail: s, ...await ownerView(d) } },
    // Новая почта = новая ссылка: старая сразу перестаёт работать.
    async email(x, { ip, me }) {
      const p = await one(x.party), d = await getDoc(p.doc_id); need((d.status === 'open' || (d.status === 'signed' && !p.required)) && !p.signed_at, 'closed'); const email = isMail(x.email), t = token();
      if (p.member_id) { const [z] = await sql`select 1 from members m join docs d on d.deal_id=m.deal_id where d.id=${d.id} and m.email=${email} and m.id<>${p.member_id}`; need(!z || d.data.sample, 'v:twice:'); await sql`update members set email=${email} where id=${p.member_id}` }
      await sql`update parties set email=${email},token_hash=${await sha(t)},token_enc=${await enc(t)},opened_at=null where id=${p.id}`; await log(sql, d.id, p.id, 'email_changed', ip, null, me.role); await send((await one(p.id)), d, 'invite'); return ownerView(d);
    },
    async resign(x, { ip, me }) {
      const p = await one(x.party), d = await getDoc(p.doc_id); need(d.status === 'open' && p.signed_at, 'closed'); const keepPay = d.kind === 'pay';
      await sql`update parties set signed_at=null,details_enc=null,signature_enc=null,passport_enc=null,passport_type=null,passport_at=null,passport_hash=null,passport_client=null,evidence_hash=null,ip=null,ua=null where id=${p.id}`; if (keepPay) await sql`update parties set payout_enc=null,payout_at=null where id=${p.id}`; await log(sql, d.id, p.id, 'resign_requested', ip, p.evidence_hash, me.role); await send(p, d, 'remind'); return ownerView(d);
    },
    async unlock(x, { ip, me }) { const p = await one(x.party), d = await getDoc(p.doc_id); need(d.status === 'signed' && !d.deal_id, 'closed'); await sql`update parties set payout_enc=null,payout_at=null where id=${p.id}`; await log(sql, d.id, p.id, 'payout_unlocked', ip, null, me.role); return ownerView(d) },
    async passport(x, { ip, me }) { const p = await one(x.party); const [f] = await sql`select coalesce(p.passport_enc,c.passport_enc) passport_enc,coalesce(p.passport_type,c.passport_type) passport_type from parties p left join clients c on c.id=p.passport_client and c.passport_hash=p.passport_hash where p.id=${p.id}`; need(f?.passport_enc, 'not_found', 404); await log(sql, p.doc_id, p.id, 'passport_viewed', ip, null, me.role); return { file: `data:${f.passport_type};base64,${b64(await decB(new Uint8Array(f.passport_enc)))}` } },
    async payoutView(x, { ip, me }) { const p = await one(x.party); need(p.payout_enc, 'not_found', 404); await log(sql, p.doc_id, p.id, 'payout_viewed', ip, null, me.role); return dec(p.payout_enc) },
    async cancel(x, { ip, me }) { const d = await getDoc(x.id); need(!d.deal_id, 'closed'); const r = await sql`update docs set status='cancelled',closed_at=now() where id=${d.id} and status='open' returning id`; need(r.length, 'closed'); await wipe(d, ip, 'cancelled', me.role); return ownerView(await getDoc(d.id)) },
    async close(x, { ip, me }) { const d = await getDoc(x.id); need(!d.deal_id, 'closed'); const r = await sql`update docs set status='closed',closed_at=now() where id=${d.id} and status='signed' returning id`; need(r.length, 'closed'); await wipe(d, ip, 'deal_closed', me.role); return ownerView(await getDoc(d.id)) },
  };
  const wipe = async (d, ip, ev, role) => { await sql`update parties set passport_enc=null,passport_type=null,passport_client=null,payout_enc=null where doc_id=${d.id}`; await log(sql, d.id, null, ev, ip, null, role) };
  const one = async id => { need(/^[0-9a-f-]{36}$/.test(id || ''), 'not_found', 404); const [p] = await sql`select * from parties where id=${id} and ${kept()}`; need(p, 'not_found', 404); return p };

  const run = async (x, ctx) => {
    if (x?.action === 'check' && String(ctx.auth).startsWith('tk.')) { need(await isTicket(ctx.auth), 'login', 401); return { ok: true } }
    if (Object.hasOwn(H.both, x?.action)) { if (x.action !== 'chatPoll') await rate('chat' + ctx.ip, 300, 300); if (x.action === 'chatJoin') await rate('join' + ctx.ip, 20, 900); return H.both[x.action](x, ctx) }
    if (Object.hasOwn(C.pub, x?.action)) { await rate('cl' + ctx.ip, 240, 300); return C.pub[x.action](x, ctx) }
    if (Object.hasOwn(actions, x?.action)) { await rate(x.action === 'padGet' ? 'pg' + ctx.ip : 'ip' + ctx.ip, x.action === 'padGet' ? 900 : 240, 300); return actions[x.action](x, ctx) }
    need(Object.hasOwn(own, x?.action), 'not_found', 404); const me = await who(ctx.auth); return own[x.action](x, { ...ctx, me });
  };
  run.tick = async () => { const r = await D.tick(); await H.tick(); return r };
  // Пробная фраза переводчику тем же путём, что и сообщения чата.
  run.probe = async () => { try { return translate ? (await translate(['Предлагаем 300 тыс тонн дизеля в месяц'], await ticket(Date.now() + 12e4), ['en', 'ru', 'fr'])).texts : 'off' } catch (e) { return e.message } };
  return run;
}
