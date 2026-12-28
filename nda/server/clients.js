// Постоянные клиенты: карточка у админов, личный кабинет клиента, Face ID и пуш для всех, у кого есть кабинет.
import { sha, token, need, same, b64, isMail, isLang, line, details, passFile } from './util.js';
import { payoutOf } from './deal.js';
import { goodSub, newKeys, sendPush, u64, un64 } from './push.js';
import { brief } from './mail.js';
const uuid = id => need(/^[0-9a-f-]{36}$/.test(id || ''), 'not_found', 404), tail = s => '•••• ' + String(s).slice(-4);
export const maskPay = p => !p ? null : [p.wallet && `${p.network} ${tail(p.wallet)}`, p.iban && `IBAN ${tail(p.iban)}`].filter(Boolean).join(', ');
const hideMail = e => e.replace(/^(.)(.*)(@.*)$/, (_, a, b, d) => a + '•'.repeat(Math.min(b.length, 6)) + d);
const deviceOf = ua => (/iPhone|iPad|Android|Windows|Macintosh|Linux/.exec(ua || '') || ['?'])[0].replace('Macintosh', 'Mac') + ' · ' + (/(Edg|OPR|CriOS|FxiOS|Firefox|Chrome|Safari)/.exec(ua || '') || ['?'])[0].replace('CriOS', 'Chrome').replace('FxiOS', 'Firefox').replace('Edg', 'Edge').replace('OPR', 'Opera');
export function clients({ sql, enc, dec, encB, decB, who, rate, mail, site, later, link, webauthn, pushFetch, newSession }) {
  const log = (id, event, ip, actor, note = null) => sql`insert into log(client_id,event,ip,actor,note) values(${id},${event},${ip},${actor},${note})`, home = `${site}/#client`, card = id => `${site}/#cl=${id}`;
  const post = async (type, m) => { try { return await mail(type, m) ? 'sent' : 'off' } catch (e) { console.error('client mail', type, e.message); return 'failed' } };
  const toAdmins = async (type, c, only) => { const all = await sql`select * from admins where joined_at is not null`, pm = all.some(a => a.role === 'paymaster'), nm = await dec(c.name_enc); for (const a of all.filter(a => !only || !pm || a.role === only)) await post(type, { to: a.email, link: card(c.id), langs: [a.lang], note: nm }) };
  const toClient = (type, c, x = {}) => post(type, { to: c.email, link: home, langs: [c.lang], ...x });
  const live = async (id, q = sql) => { uuid(id); const [c] = await q`select * from clients where id=${id}`; need(c, 'not_found', 404); return c };

  // ---- вход: сессия клиента живёт 30 минут без действий и не дольше 12 часов
  async function session(c, x, { ip, ua }, how) {
    const t = token(), dev = typeof x.device === 'string' && x.device.length > 20 && x.device.length < 80 ? await sha(x.device) : null; await sql`delete from client_sessions where expires<now()`;
    await sql`insert into client_sessions(token_hash,client_id,expires,until) values(${await sha(t)},${c.id},now()+interval '30 minutes',now()+interval '12 hours')`; await sql`update clients set seen_at=now(),lang=${isLang(x.lang, c.lang)} where id=${c.id}`; await log(c.id, how, ip, 'client', deviceOf(ua));
    const known = dev && !(await sql`insert into client_devices(client_id,hash) values(${c.id},${dev}) on conflict do nothing returning hash`).length;
    if (!known && c.seen_at) later(toClient('client_device', c, { note: `${deviceOf(ua)} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC` })); return { client: t };
  }
  async function bySession(cs) {
    if (typeof cs !== 'string' || cs.length < 20 || cs.length > 80) return null;
    const [r] = await sql`update client_sessions s set expires=least(now()+interval '30 minutes',s.until) from clients c where s.token_hash=${await sha(cs)} and s.expires>now() and c.id=s.client_id and c.trashed_at is null returning s.client_id`; return r ? live(r.client_id) : null;
  }
  const inside = async x => { const c = await bySession(x.cs); need(c, 'client_login', 401); return c }, agreed = async x => { const c = await inside(x); need(c.agreed_at, 'client_agree', 403); return c };
  const find = async x => { let c; if (x.id) { uuid(x.id); [c] = await sql`select * from clients where id=${x.id} and trashed_at is null` } else [c] = await sql`select * from clients where email=${isMail(x.email)} and trashed_at is null`; return c };
  // Клиент, чьи данные можно подставить в документ на эту почту.
  const byMail = async email => (await sql`select * from clients where email=${email} and agreed_at is not null and trashed_at is null`)[0];

  async function docsOf(c) {
    const rows = await sql`select d.id,d.number,d.data->'title' title,d.kind,d.status,d.created,d.due_at,p.label,p.signed_at,p.required,p.token_enc from parties p join docs d on d.id=p.doc_id left join deals z on z.id=d.deal_id where p.email=${c.email} and d.status<>'cancelled' and z.trashed_at is null order by d.created desc limit 100`;
    return Promise.all(rows.map(async r => ({ number: r.number, title: r.title, kind: r.kind, status: r.status, created: r.created, due: r.due_at, role: r.label, signed: !!r.signed_at, wait: !r.signed_at && (r.status === 'open' ? !(r.due_at && r.required && new Date(r.due_at) < new Date()) : r.status === 'signed' && !r.required), link: link(await dec(r.token_enc)) })));
  }
  async function chatsOf(c) {
    const rows = await sql`select c.number,c.title_enc,s.token_enc,c.last_at,(select count(*)::int from messages m where m.chat_id=c.id and m.no>s.seen_rev and m.seat_id is distinct from s.id) unread from seats s join chats c on c.id=s.chat_id where s.email=${c.email} and s.role not in('owner','paymaster') and s.gone_at is null and c.trashed_at is null and not exists(select 1 from deals d where d.id=c.deal_id and d.trashed_at is not null) order by c.last_at desc limit 50`;
    return Promise.all(rows.map(async r => ({ number: r.number, title: await dec(r.title_enc), at: r.last_at, unread: r.unread, link: `${site}/#c=${await dec(r.token_enc)}` })));
  }
  // Паспорт обратно не отдаётся, реквизиты видны только последними знаками.
  async function view(c) {
    const base = { name: await dec(c.name_enc), email: c.email, lang: c.lang, agreed: !!c.agreed_at }; if (!c.agreed_at) return base;
    return { ...base, details: await dec(c.details_enc), passport: c.passport_at, payout: maskPay(await dec(c.payout_enc)), payoutNew: maskPay(await dec(c.payout_new_enc)), docs: await docsOf(c), chats: await chatsOf(c), keys: (await sql`select 1 from passkeys where client_id=${c.id}`).length };
  }
  // В незакрытых сделках паспорт нужен до их закрытия: перед удалением кабинета файл переходит в сделку.
  const erase = (q, id) => q`update parties p set passport_enc=c.passport_enc,passport_type=c.passport_type from clients c where c.id=${id} and p.passport_client=c.id and p.passport_hash=c.passport_hash`.then(() => q`delete from clients where id=${id}`);
  // Замена паспорта: подписанные, но не закрытые сделки сохраняют тот файл, с которым подписаны.
  const keepOld = (q, id) => q`update parties p set passport_enc=c.passport_enc,passport_type=c.passport_type,passport_client=null from clients c where c.id=${id} and p.passport_client=c.id`;

  const pub = {
    // Есть ли такой клиент, ответ не выдаёт. Письмо уходит в фоне, поэтому и время ответа одинаковое.
    async clientCode(x, { ip }) {
      await rate('ccode' + ip, 12, 3600); const c = await find(x), key = x.id || isMail(x.email); await rate('ccode' + key, 5, 900);
      if (c) { const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0'); await sql`insert into client_codes(client_id,hash,expires) values(${c.id},${await sha(c.id + code)},now()+interval '10 minutes') on conflict(client_id) do update set hash=excluded.hash,expires=excluded.expires,tries=0`; later(toClient('client_code', { ...c, lang: isLang(x.lang, c.lang) }, { code })) }
      return { to: x.id && c ? hideMail(c.email) : null };
    },
    async clientLogin(x, ctx) {
      await rate('clogin' + ctx.ip, 20, 900); const c = await find(x), code = String(x.code || '').replace(/\D/g, ''); need(c, 'code', 401);
      const [r] = await sql`update client_codes set tries=tries+1 where client_id=${c.id} and expires>now() and tries<5 returning *`; need(r && same(await sha(c.id + code), r.hash), r && r.tries >= 5 ? 'code_new' : r ? 'code' : 'code_new', 401);
      need((await sql`delete from client_codes where client_id=${c.id} and hash=${r.hash} returning client_id`).length, 'code_new', 401); return session(c, x, ctx, 'client_in');
    },
    async clientMe(x) { return view(await inside(x)) },
    async clientAgree(x, { ip }) { const c = await inside(x); need(x.agree === true, 'agree'); await sql`update clients set agreed_at=coalesce(agreed_at,now()),agreed_ip=coalesce(agreed_ip,${ip}) where id=${c.id}`; await log(c.id, 'client_agreed', ip, 'client'); return view(await live(c.id)) },
    async clientDetails(x, { ip }) { const c = await agreed(x), d = details(x.details), first = !c.details_at; await sql`update clients set details_enc=${await enc(d)},details_at=now() where id=${c.id}`; await log(c.id, 'client_details', ip, 'client'); if (!first) later(toAdmins('client_changed', c)); return view(await live(c.id)) },
    async clientPassport(x, { ip }) {
      const c = await agreed(x); await rate('cpass' + c.id, 10, 3600); const { file, type } = passFile(x.file), h = await sha(file), e = await encB(file);
      await sql.begin(async q => { await q`select 1 from clients where id=${c.id} for update`; await keepOld(q, c.id); await q`update clients set passport_enc=${e},passport_type=${type},passport_hash=${h},passport_at=now() where id=${c.id}` });
      await log(c.id, 'client_passport', ip, 'client'); if (c.passport_at) later(Promise.all([toClient('client_upd', c), toAdmins('client_changed', c)])); return view(await live(c.id));
    },
    async clientPayout(x, { ip }) {
      const c = await agreed(x); await rate('cpay' + c.id, 10, 3600); const o = payoutOf(x.payout); await sql`update clients set payout_new_enc=${await enc(o)},payout_new_at=now() where id=${c.id}`;
      await log(c.id, 'client_payout', ip, 'client'); later(Promise.all([toClient('client_upd', c), toAdmins('client_payout', c)])); return view(await live(c.id));
    },
    async clientOut(x) { await sql`delete from client_sessions where token_hash=${await sha(String(x.cs || ''))}`; return { ok: true } },
    async clientErase(x, { ip }) { const c = await inside(x); need(x.sure === true, 'agree'); await toAdmins('client_erased', c); await sql.begin(async q => { await erase(q, c.id); await q`insert into log(event,ip,actor) values('client_erased',${ip},'client')` }); return { ok: true } },
  };

  // ---- карточки у админов
  const canOk = async me => me.role === 'paymaster' || !(await sql`select 1 from admins where role='paymaster' and joined_at is not null`).length;
  const row = async c => ({ id: c.id, name: await dec(c.name_enc), email: c.email, lang: c.lang, agreed: !!c.agreed_at, ready: !!(c.details_at && c.passport_at), wait: !!c.payout_new_at, trashed: c.trashed_at });
  async function full(id, me) {
    const c = await live(id), events = await sql`select event,at,actor,note from log where client_id=${c.id} order by id desc limit 100`;
    return { ...await row(c), link: `${home}=${c.id}`, mail: c.mail_status, created: c.created, seen: c.seen_at, details: await dec(c.details_enc), passport: c.passport_at, hash: c.passport_hash, payout: maskPay(await dec(c.payout_enc)), payoutAt: c.payout_at, payoutNew: maskPay(await dec(c.payout_new_enc)), newAt: c.payout_new_at, canOk: await canOk(me), docs: (await sql`select distinct on(coalesce(d.deal_id,d.id)) d.deal_id deal,d.id,d.number,d.data->'title' title,d.created,p.label role from parties p join docs d on d.id=p.doc_id left join deals z on z.id=d.deal_id where p.email=${c.email} and d.status<>'cancelled' and z.trashed_at is null order by coalesce(d.deal_id,d.id),d.created`), events };
  }
  const invite = async c => { const s = await post('client_invite', { to: c.email, link: `${home}=${c.id}`, langs: [...new Set(['en', c.lang])] }); await sql`update clients set mail_status=${s} where id=${c.id}`; return s };
  const free = async (email, id) => { const [a] = await sql`select 1 from admins where email=${email}`; need(!a, 'email_used'); const [z] = await sql`select 1 from clients where email=${email} and id is distinct from ${id ?? null}`; need(!z, 'client_exists') };
  const own = {
    async clients() { return Promise.all((await sql`select * from clients order by created desc limit 500`).map(row)) },
    async client(x, { me }) { return full(x.id, me) },
    async clientNew(x, { ip, me }) { const email = isMail(x.email), name = line(x.name, 120, true, 'name'); await free(email); const [c] = await sql`insert into clients(email,name_enc,lang) values(${email},${await enc(name)},${isLang(x.lang)}) returning *`; await log(c.id, 'client_new', ip, me.role); if (x.quiet !== true) await invite(c); return full(c.id, me) },
    // Почту можно исправить только до первого входа: потом она принадлежит клиенту.
    async clientSave(x, { ip, me }) { const c = await live(x.id), email = isMail(x.email); need(email === c.email || !c.seen_at, 'client_mail'); await free(email, c.id); await sql`update clients set name_enc=${await enc(line(x.name, 120, true, 'name'))},email=${email},lang=${isLang(x.lang, c.lang)} where id=${c.id}`; if (email !== c.email) { await sql`delete from client_codes where client_id=${c.id}`; await invite({ ...c, email }) } await log(c.id, 'client_edit', ip, me.role); return full(c.id, me) },
    async clientRemind(x, { me }) { const c = await live(x.id); need(!c.trashed_at, 'closed'); await rate('cinv' + c.id, 5, 3600); await invite(c); return full(c.id, me) },
    async clientFile(x, { ip, me }) { const c = await live(x.id); need(c.passport_enc, 'not_found', 404); await log(c.id, 'passport_viewed', ip, me.role); return { file: `data:${c.passport_type};base64,${b64(await decB(new Uint8Array(c.passport_enc)))}` } },
    async clientPay(x, { ip, me }) { const c = await live(x.id), e = x.fresh ? c.payout_new_enc : c.payout_enc; need(e, 'not_found', 404); await log(c.id, 'payout_viewed', ip, me.role); return dec(e) },
    // Подтверждает PayMaster. Пока он не вошёл на сайт, это может сделать админ.
    async clientPayOk(x, { ip, me }) {
      need(await canOk(me), 'pm_only', 403); const c = await live(x.id), at = new Date(x.at || 0);
      await sql.begin(async q => {
        const [r] = await q`update clients set payout_enc=payout_new_enc,payout_at=now(),payout_new_enc=null,payout_new_at=null where id=${c.id} and date_trunc('milliseconds',payout_new_at)=${at} returning payout_enc`; need(r, 'client_payold');
        await q`update parties p set payout_enc=${r.payout_enc},payout_at=now(),change_enc=null,change_at=null,change_ok=null from docs d join deals z on z.id=d.deal_id where d.id=p.doc_id and p.email=${c.email} and d.kind='pay' and p.payout_enc is not null and z.status='open'`;
      });
      await log(c.id, 'client_payok', ip, me.role); later(toClient('client_payok', c)); return full(c.id, me);
    },
    async clientPayNo(x, { ip, me }) { need(await canOk(me), 'pm_only', 403); const c = await live(x.id); await sql`update clients set payout_new_enc=null,payout_new_at=null where id=${c.id}`; await log(c.id, 'client_payno', ip, me.role); later(toClient('client_payno', c)); return full(c.id, me) },
    async clientTrash(x, { ip, me }) { const c = await live(x.id); await sql`update clients set trashed_at=now() where id=${c.id}`; await sql`delete from client_sessions where client_id=${c.id}`; await sql`delete from client_codes where client_id=${c.id}`; await log(c.id, 'trashed', ip, me.role); return full(c.id, me) },
    async clientRestore(x, { ip, me }) { const c = await live(x.id); await sql`update clients set trashed_at=null where id=${c.id}`; await log(c.id, 'restored', ip, me.role); return full(c.id, me) },
    async clientPurge(x, { ip, me }) { const c = await live(x.id); need(c.trashed_at, 'closed'); await sql.begin(async q => { await erase(q, c.id); await q`insert into log(event,ip,actor) values('client_erased',${ip},${me.role})` }); return { ok: true } },
  };

  // ---- Face ID: ключ лежит в телефоне, у сайта только открытая его часть
  const rpID = new URL(site).hostname, whoAny = async (x, { auth }) => x.cs ? { client_id: (await inside(x)).id } : { admin_id: (await who(auth)).id };
  const hold = async (challenge, o = {}) => { const k = token(); await sql`delete from challenges where expires<now()`; await sql`insert into challenges(k,challenge,admin_id,client_id,expires) values(${await sha(k)},${challenge},${o.admin_id ?? null},${o.client_id ?? null},now()+interval '5 minutes')`; return k };
  const take = async k => { const [r] = await sql`delete from challenges where k=${await sha(String(k || ''))} and expires>now() returning *`; need(r, 'key_old', 401); return r };
  const mineKeys = o => o.client_id ? sql`client_id=${o.client_id}` : sql`admin_id=${o.admin_id}`;
  Object.assign(pub, {
    async keyStart(_, { ip }) { await rate('key' + ip, 60, 900); const options = await webauthn.generateAuthenticationOptions({ rpID, userVerification: 'required', allowCredentials: [] }); return { k: await hold(options.challenge), options } },
    async keyIn(x, ctx) {
      await rate('keyin' + ctx.ip, 30, 900); const h = await take(x.k); need(!h.admin_id && !h.client_id, 'key_old', 401); const [p] = await sql`select * from passkeys where id=${String(x.resp?.id || '')}`; need(p, 'key_none', 401);
      let v; try { v = await webauthn.verifyAuthenticationResponse({ response: x.resp, expectedChallenge: h.challenge, expectedOrigin: site, expectedRPID: rpID, requireUserVerification: true, credential: { id: p.id, publicKey: un64(p.pub), counter: Number(p.counter), transports: p.transports ? p.transports.split(',') : undefined } }) } catch (e) { console.error('key', e.message) } need(v?.verified, 'key_bad', 401);
      await sql`update passkeys set counter=${v.authenticationInfo.newCounter},used_at=now() where id=${p.id}`; if (p.admin_id) return newSession(p.admin_id);
      const c = await live(p.client_id); need(!c.trashed_at, 'key_none', 401); return session(c, x, ctx, 'client_face');
    },
    async keyAddStart(x, ctx) {
      const o = await whoAny(x, ctx), have = await sql`select id,transports from passkeys where ${mineKeys(o)}`; need(have.length < 10, 'too_many', 429);
      const [u] = o.client_id ? await sql`select email from clients where id=${o.client_id}` : await sql`select email from admins where id=${o.admin_id}`;
      const options = await webauthn.generateRegistrationOptions({ rpName: 'PayMasterCode', rpID, userName: u.email, userID: new TextEncoder().encode(o.client_id ? 'c' + o.client_id : 'a' + o.admin_id), attestationType: 'none', excludeCredentials: have.map(k => ({ id: k.id, transports: k.transports ? k.transports.split(',') : undefined })), authenticatorSelection: { residentKey: 'required', userVerification: 'required' } }); return { k: await hold(options.challenge, o), options };
    },
    async keyAdd(x, ctx) {
      const o = await whoAny(x, ctx), h = await take(x.k); need((h.client_id || null) === (o.client_id || null) && (h.admin_id || null) === (o.admin_id || null), 'key_old', 401);
      let v; try { v = await webauthn.verifyRegistrationResponse({ response: x.resp, expectedChallenge: h.challenge, expectedOrigin: site, expectedRPID: rpID, requireUserVerification: true }) } catch (e) { console.error('key', e.message) } need(v?.verified, 'key_bad', 401); const q = v.registrationInfo.credential;
      const r = await sql`insert into passkeys(id,admin_id,client_id,pub,counter,transports,name) values(${q.id},${o.admin_id ?? null},${o.client_id ?? null},${u64(q.publicKey)},${q.counter},${(q.transports || []).join() || null},${deviceOf(ctx.ua)}) on conflict do nothing returning id`; need(r.length, 'key_bad');
      if (o.client_id) { const c = await live(o.client_id); await log(c.id, 'key_added', ctx.ip, 'client'); later(toClient('key_added', c, { note: deviceOf(ctx.ua) })) } else { const [a] = await sql`select * from admins where id=${o.admin_id}`; await log(null, 'key_added', ctx.ip, a.role); later(post('key_added', { to: a.email, link: site + '/#cab', langs: [a.lang], note: deviceOf(ctx.ua) })) } return keysOf(o);
    },
    async keys(x, ctx) { return keysOf(await whoAny(x, ctx)) },
    async keyDel(x, ctx) { const o = await whoAny(x, ctx); await sql`delete from passkeys where id=${String(x.id || '')} and ${mineKeys(o)}`; return keysOf(o) },
    // ---- пуш
    async pushKey() { return { key: (await vapid()).pub } },
    async pushOn(x, ctx) { const o = await whoAny(x, ctx), s = { endpoint: String(x.sub?.endpoint || ''), keys: { p256dh: String(x.sub?.keys?.p256dh || ''), auth: String(x.sub?.keys?.auth || '') } }; need(goodSub(s), 'push'); await sql`insert into pushes(id,sub_enc,admin_id,client_id,lang) values(${await sha(s.endpoint)},${await enc(s)},${o.admin_id ?? null},${o.client_id ?? null},${isLang(x.lang)}) on conflict(id) do update set sub_enc=excluded.sub_enc,admin_id=excluded.admin_id,client_id=excluded.client_id,lang=excluded.lang`; if (x.quiet !== true) later(deliver(await sql`select * from pushes where id=${await sha(s.endpoint)}`, 'push_test', { link: x.cs ? home : site + '/#cab' })); return { ok: true } },
    async pushOff(x, ctx) { const o = await whoAny(x, ctx); await sql`delete from pushes where id=${await sha(String(x.endpoint || ''))} and ${mineKeys(o)}`; return { ok: true } },
  });
  const keysOf = async o => (await sql`select id,name,created,used_at used from passkeys where ${mineKeys(o)} order by created`);
  let keyP; const vapid = () => keyP ??= (async () => { const get = async () => (await sql`select val_enc from app_keys where name='vapid'`)[0]; let r = await get(); if (!r) { await sql`insert into app_keys(name,val_enc) values('vapid',${await enc(await newKeys())}) on conflict do nothing`; r = await get() } return dec(r.val_enc) })().catch(e => { keyP = null; throw e });
  async function deliver(rows, type, m) {
    if (!rows.length) return; const keys = await vapid();
    await Promise.all(rows.map(async r => { try { const b = brief(type, m, r.lang), st = await sendPush(await dec(r.sub_enc), keys, 'https://nda.craft4sense.co', { ...b, url: m.link, tag: m.number || type }, pushFetch); if (st === 404 || st === 410) await sql`delete from pushes where id=${r.id}`; else if (st >= 300) console.error('push', st) } catch (e) { console.error('push', e.message) } }));
  }
  // Пуш повторяет письма. На экране блокировки только событие и номер: ни сторон, ни сумм, ни текста сообщений.
  const pushTo = async (type, m) => { const e = String(m.to || '').toLowerCase(); await deliver(await sql`select p.* from pushes p left join admins a on a.id=p.admin_id left join clients c on c.id=p.client_id where a.email=${e} or (c.email=${e} and c.trashed_at is null)`, type, m) };
  const hasPush = async () => (await sql`select 1 from pushes limit 1`).length > 0;
  const waiting = async () => (await sql`select count(*)::int n from clients where payout_new_at is not null and trashed_at is null`)[0].n;
  return { pub, own, bySession, byMail, pushTo, hasPush, waiting };
}
