// Сделка: комиссия, договоры агентов, выплаты, сроки. Общие части приходят из core.js.
import { bodyText, normalize } from '../src/text.js';
import { checkTerms, pmGroups, GROUPS, MAINS, agentLabel, dec as decimal } from '../src/deal-text.js';
import { sha, token, need, UserError, isMail, isLang, line, signature } from './util.js';
const H = 3600e3, DUE = 48 * H, num = v => v == null ? null : Number(v), c2 = v => Math.round(v * 100), day = v => v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
// Банковские дни: понедельник - пятница, праздники не учитываются.
export const bankDays = (t, n) => { const d = new Date(t); while (n) { d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() % 6) n-- } return d };
const step = (t, f) => { const d = new Date(t), n = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + (f === 'quarter' ? 3 : 1)); d.setUTCDate(Math.min(n, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d };
const v = fn => { try { return fn() } catch (e) { if (e.message?.startsWith('v:')) throw new UserError(e.message); throw e } };
export function payoutOf(x) {
  const w = line(x?.wallet, 120, false), net = line(x?.network, 30, false), iban = line(x?.iban, 60, false), o = { wallet: w, network: net, holder: line(x?.holder, 160, false), iban, swift: line(x?.swift, 20, false), bank: line(x?.bank, 160, false) };
  need(w || iban, 'payout'); need(!w || net, 'network'); need(!iban || (o.holder && o.bank), 'bank');
  if (net === 'USDT TRC-20') need(/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(w), 'wallet'); if (['USDT ERC-20', 'USDT BEP-20'].includes(net)) need(/^0x[0-9a-fA-F]{40}$/.test(w), 'wallet');
  return o;
}
export function deals({ chat, sql, enc, dec, log, notify, send, getDoc, partiesOf, link, mail, site }) {
  const uuid = id => need(/^[0-9a-f-]{36}$/.test(id || ''), 'not_found', 404);
  const getDeal = async (id, trash) => { uuid(id); const [d] = await sql`select * from deals where id=${id}`; need(d && (trash || !d.trashed_at), 'not_found', 404); return d };
  const live = d => need(d.status === 'open', 'closed');
  const membersOf = id => sql`select * from members where deal_id=${id} order by created,role desc,grp,rep desc,id`;
  const docsOf = id => sql`select id,number,kind,status,data,member_id,due_at,pm_at,created,completed_at from docs where deal_id=${id} order by created,number`;
  const dlog = (q, deal, doc, party, event, ip, note, actor) => q`insert into log(deal_id,doc_id,party_id,event,ip,note,actor) values(${deal},${doc},${party},${event},${ip},${note ?? null},${actor ?? null})`;
  const freshCode = async (deal, busy = []) => { const used = new Set([...busy, ...(await sql`select code from members where deal_id=${deal}`).map(x => x.code)]); return () => { let c; do c = 'AG-' + String(100 + crypto.getRandomValues(new Uint32Array(1))[0] % 900); while (used.has(c)); used.add(c); return c } };
  const number = (kind, sample) => (sample ? 'TEST-' : '') + { nda: 'NDA-', com: 'COM-', pay: 'PAY-' }[kind] + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + token().replace(/[^A-Z0-9]/gi, '').slice(0, 5).toUpperCase();
  // Последние действующие данные участника: реквизиты с учётом замены через 24 часа.
  async function settle(member) { await sql`update parties set payout_enc=change_enc,payout_at=change_at,change_enc=null,change_at=null,change_ok=null where member_id=${member} and change_ok < now() - interval '24 hours'` }
  async function payoutRow(member) { await settle(member); const [p] = await sql`select p.* from parties p join docs d on d.id=p.doc_id where p.member_id=${member} and p.payout_enc is not null order by d.created desc limit 1`; return p }
  const hasPassport = async member => !!(member && (await sql`select 1 from parties where member_id=${member} and (passport_enc is not null or passport_client is not null) limit 1`).length);
  const known = async member => { if (!member) return null; const [p] = await sql`select details_enc from parties where member_id=${member} and details_enc is not null order by signed_at desc limit 1`; return dec(p?.details_enc ?? null) };
  // Создание документа внутри сделки. people: [{member, role, label, agent, code, email, lang, required}]
  async function make(q, deal, kind, data, people, { member = null, due = true, operator = null, extra, no } = {}) {
    const nr = no || number(kind, data.sample), body = bodyText(data, nr), h = await sha(body);
    const [d] = await q`insert into docs(number,title,data,body,body_hash,operator_enc,deal_id,kind,member_id,due_at) values(${nr},${deal.title},${q.json(data)},${body},${h},${await enc(operator && { ...operator, signedAt: new Date().toISOString(), evidence: await sha([h, JSON.stringify({ ...operator, signature: undefined }), await sha(operator.signature), new Date().toISOString()].join('|')) })},${deal.id},${kind},${member},${due ? new Date(Date.now() + DUE) : null}) returning *`;
    for (const [i, p] of people.entries()) { const t = token(); await q`insert into parties(doc_id,pos,role,label,is_agent,code,email,lang,token_hash,token_enc,member_id,required,payout_enc,payout_at) values(${d.id},${i + 1},${p.role},${q.json(p.label)},${!!p.agent},${p.code ?? null},${p.email},${p.lang},${await sha(t)},${await enc(t)},${p.member},${p.required !== false},${extra?.payout_enc ?? null},${extra?.payout_at ?? null})` }
    return d;
  }
  const mailAll = async d => { for (const p of await partiesOf(d.id)) if (!p.signed_at) await send(p, d, 'invite') };
  const comNow = docs => docs.filter(d => d.kind === 'com' && d.status === 'signed').at(-1), comOpen = docs => docs.filter(d => d.kind === 'com' && d.status === 'open').at(-1);
  const opOf = async () => { const [c] = await sql`select * from company`; return c.signed_at ? { ...await dec(c.details_enc), signature: await dec(c.signature_enc) } : null };

  // ---- завершение документа: вызывается после подписи и после «Принимаю»
  async function finish(q, d) {
    const [cur] = await q`select status,pm_at from docs where id=${d.id} for update`; if (cur.status !== 'open' || (d.kind !== 'nda' && !cur.pm_at)) return false;
    const [{ n }] = await q`select count(*)::int n from parties where doc_id=${d.id} and signed_at is null and required`; if (n) return false;
    await q`update docs set status='signed',completed_at=now() where id=${d.id}`; await dlog(q, d.deal_id, d.id, null, 'completed', null);
    if (d.kind === 'com') { await q`update docs set status='replaced' where deal_id=${d.deal_id} and kind='com' and status='signed' and id<>${d.id}`; const f = d.data.terms.freq; await q`update deals set next_at=${['month', 'quarter'].includes(f) ? step(new Date(), f) : null} where id=${d.deal_id}` }
    if (d.kind === 'pay') await q`update docs set status='replaced' where member_id=${d.member_id} and kind='pay' and status='signed' and id<>${d.id}`;
    return true;
  }
  async function finished(id) { const d = await getDoc(id); for (const p of await partiesOf(id)) if (p.signed_at) await send(p, d, 'done'); await notify('all', d) }

  // ---- строки выплат: каждая полученная комиссия делится по группам и агентам
  async function spread(q, deal) {
    const [{ dist }] = await q`select dist from deals where id=${deal} for update`, pays = await q`select p.*,d.data->'terms' terms from payments p join docs d on d.id=p.com_id where p.deal_id=${deal} and p.received is not null order by p.n`;
    for (const p of pays) for (const g of pmGroups(p.terms)) {
      const D = dist[g]; if (!D?.list?.length || (await q`select 1 from lines where payment_id=${p.id} and grp=${g} limit 1`).length) continue;
      const total = groupCents(p, g); let left = total, k = D.list.length;
      for (const x of D.list) { const gross = --k ? Math.floor(total * Number(x.share) / 100 + 1e-6) : left, fee = Math.round(gross * Number(D.fee) / 100); left -= gross; await q`insert into lines(payment_id,member_id,doc_id,grp,gross,fee,net) values(${p.id},${x.member},${x.doc},${g},${gross / 100},${fee / 100},${(gross - fee) / 100})` }
    }
  }
  // Доля группы от полученного, последняя группа получает остаток копеек.
  function groupCents(p, g) { const G = pmGroups(p.terms), R = c2(p.received); let used = 0; for (const [i, x] of G.entries()) { const s = i === G.length - 1 ? R - used : Math.floor(R * Number(p.terms.groups[x].share) / Number(p.terms.value) + 1e-6); if (x === g) return s; used += s } return 0 }
  const linesOf = deal => sql`select l.*,p.n,p.cur,p.received_at,p.paid_on,m.code,m.email,
    (select min(z.completed_at) from docs z where z.member_id=l.member_id and z.kind='pay' and z.completed_at is not null and z.created>=d.created) ok_at
    from lines l join payments p on p.id=l.payment_id join members m on m.id=l.member_id join docs d on d.id=l.doc_id where p.deal_id=${deal} order by p.n,l.grp,m.code`;
  const lineOut = l => { const from = l.ok_at && new Date(Math.max(new Date(l.ok_at), new Date(l.received_at))); return { id: l.id, member: l.member_id, code: l.code, group: l.grp, n: l.n, cur: l.cur, gross: num(l.gross), fee: num(l.fee), net: num(l.net), paid: l.paid_at, ref: l.ref, state: l.paid_at ? 'paid' : from ? 'due' : 'hold', due: l.paid_at || !from ? null : bankDays(from, 3) } };
  async function expect(deal, terms, amount, q = sql) {
    if (terms.basis === 'pct') { need(amount > 0, 'amount'); return Math.round(c2(amount) * Number(terms.value) / 100) / 100 } if (terms.basis === 'period') return Number(terms.value);
    const n = terms.periods || 1, [{ k }] = await q`select count(*)::int k from payments where deal_id=${deal}`, all = c2(Number(terms.value)), one = Math.floor(all / n); return (k + 1 < n ? one : k + 1 === n ? all - one * (n - 1) : 0) / 100;
  }
  // Платёж по Сделке. Если вторая сторона сообщает о том же платеже, запись не дублируется, а подтверждается.
  async function addPayment(deal, x, by, ip) {
    const com = comNow(await docsOf(deal.id)); need(com, 'no_com'); const t = com.data.terms; need(/^\d{4}-\d\d-\d\d$/.test(x.date || '') && !isNaN(Date.parse(x.date)) && Date.parse(x.date) < Date.now() + 36 * H, 'date');
    const amount = t.basis === 'pct' ? Number(v(() => decimal(x.amount, 0.01, 1e13, 'amount', 2))) : null, cur = t.basis === 'pct' ? (/^[A-Z]{3,5}$/.test(x.cur || '') ? x.cur : need(false, 'v:cur:')) : t.cur;
    return sql.begin(async q => {
      await q`select 1 from deals where id=${deal.id} for update`;
      const [same] = await q`select * from payments where deal_id=${deal.id} and paid_on=${x.date} and amount is not distinct from ${amount} and cur=${cur} and not ${by}=any(seen_by) limit 1`;
      if (same && by !== 'cabinet') { await q`update payments set seen_by=array_append(seen_by,${by}) where id=${same.id}`; await dlog(q, deal.id, null, null, 'payment_confirmed', ip, `№ ${same.n}`, by); return { ...same, again: true } }
      const [{ k }] = await q`select coalesce(max(n),0)::int k from payments where deal_id=${deal.id}`, e = await expect(deal.id, t, amount, q); need(e > 0, 'all_paid');
      const [p] = await q`insert into payments(deal_id,n,by_role,seen_by,paid_on,amount,cur,com_id,expected) values(${deal.id},${k + 1},${by},${[by]},${x.date},${amount},${cur},${com.id},${e}) returning *`;
      if (deal.next_at) { const nx = step(x.date, t.freq); await q`update deals set next_at=${t.periods && k + 1 >= t.periods ? null : nx > new Date() ? nx : deal.next_at} where id=${deal.id}` }
      await dlog(q, deal.id, null, null, 'payment_added', ip, `№ ${k + 1}`, by); return p;
    });
  }
  const payOut = (p, terms) => ({ id: p.id, n: p.n, by: p.by_role, seen: p.seen_by, date: day(p.paid_on), amount: num(p.amount), cur: p.cur, expected: num(p.expected), received: num(p.received), receivedAt: p.received_at, due: bankDays(p.paid_on, 3), ...(terms ? { groups: p.received == null ? null : Object.fromEntries(pmGroups(p.terms).map(g => [g, groupCents(p, g) / 100])) } : {}) });
  const paymentsOf = id => sql`select p.*,d.data->'terms' terms from payments p join docs d on d.id=p.com_id where p.deal_id=${id} order by p.n`;
  const blockers = async id => { const L = (await linesOf(id)).map(lineOut), P = await paymentsOf(id); let bare = 0; for (const p of P) if (p.received != null) for (const g of pmGroups(p.terms)) if (!L.some(l => l.n === p.n && l.group === g)) bare++; return { due: L.filter(l => l.state === 'due').length, hold: L.filter(l => l.state === 'hold').length + bare, wait: P.filter(p => p.received == null).length } };

  async function dealView(d) {
    const docs = await docsOf(d.id), ids = docs.map(x => x.id), M = await membersOf(d.id), op = await opOf(), ps = ids.length ? await sql`select id,doc_id,pos,label,code,member_id,required,signed_at,opened_at,mail_status,issue,change_at,change_ok,(change_enc is not null) change,(payout_enc is not null) payout from parties where doc_id in ${sql(ids)} order by pos` : [];
    const members = []; for (const m of M) { const x = await known(m.id); members.push({ id: m.id, role: m.role, group: m.grp, rep: m.rep, code: m.code, email: m.email, lang: m.lang, name: x && (x.kind === 'company' ? x.company : x.name) }) }
    const out = docs.map(x => ({ id: x.id, number: x.number, kind: x.kind, status: x.status, member: x.member_id, due: x.due_at, accepted: x.pm_at, created: x.created, completed: x.completed_at, terms: x.kind === 'com' ? x.data.terms : undefined, share: x.data.share, fee: x.data.fee, group: x.data.group, parties: ps.filter(p => p.doc_id === x.id).map(p => ({ id: p.id, label: p.label, code: p.code, signed: p.signed_at, opened: p.opened_at, required: p.required, mail: p.mail_status, issue: !!p.issue })) }));
    const changes = ps.filter(p => p.change).map(p => ({ party: p.id, code: p.code, at: p.change_at, ok: p.change_ok }));
    const events = await sql`select l.event,l.at,l.note,l.actor,p.label,p.code,d.number from log l left join parties p on p.id=l.party_id left join docs d on d.id=l.doc_id where l.deal_id=${d.id} or d.deal_id=${d.id} order by l.id desc limit 200`;
    const [ch] = await sql`select id from chats where deal_id=${d.id} and trashed_at is null limit 1`;
    return { id: d.id, chat: ch?.id, number: d.number, data: d.data, sample: !!d.data.sample, status: d.status, trashed: d.trashed_at, zipped: d.zip_at, created: d.created, next: d.next_at, operator: !!op, members, docs: out, dist: d.dist, payments: (await paymentsOf(d.id)).map(p => payOut(p, true)), lines: (await linesOf(d.id)).map(lineOut), changes, events, stop: await blockers(d.id) };
  }

  const own = {
    async dealCreate(x, { ip, me }) {
      const op = await opOf(), test = !op || (typeof x.test === 'boolean' ? x.test : me.test_mode), data = v(() => normalize({ ...x.data, v: 2, test })); if (test) data.sample = true; const seats = await chat.seatsFor(x.chat), pairs = [];
      const no = number('nda', data.sample), people = data.parties, id = await sql.begin(async q => {
        const [deal] = await q`insert into deals(number,title,data) values(${no.replace('NDA-', 'D-')},${data.title[me.lang] || data.title.en},${q.json({ title: data.title, essence: data.essence, groups: data.groups, sample: !!data.sample, years: data.years, lawKey: data.lawKey })}) returning *`;
        const code = await freshCode(deal.id, seats.map(s => s.code)); for (const p of people) { const s = seats.find(s => s.id === p.seat && s.role === p.role && s.grp === p.group && (!s.email || s.email === p.email)); p.code = p.agent ? s?.code || code() : null; const [m] = await q`insert into members(deal_id,role,grp,rep,code,email,lang) values(${deal.id},${p.role},${p.group},${p.rep},${p.code},${p.email},${p.lang}) returning id`; p.member = m.id; if (s) pairs.push([s.id, m.id]) }
        if (x.chat) await chat.bind(q, x.chat, deal.id, pairs);
        const pub = { ...data, parties: people.map(p => ({ label: p.label, agent: p.agent, code: p.code })) }, d = await make(q, deal, 'nda', pub, people, { operator: test ? null : op, no }); await dlog(q, deal.id, d.id, null, 'created', ip, null, me.role); return d;
      });
      const d = await getDoc(id.id); await mailAll(d); await notify('sent', d); return dealView(await getDeal(d.deal_id));
    },
    async deal(x, { me }) { return dealView(await getDeal(x.id, me.role === 'owner')) },
    // Шаг 2. Новая версия не отменяет подписанную, пока её не подпишут.
    async comSend(x, { ip, me }) {
      const deal = await getDeal(x.id); live(deal); const docs = await docsOf(deal.id), nda = docs.find(d => d.kind === 'nda'); need(nda?.status === 'signed', 'nda_first');
      const terms = v(() => checkTerms(x.terms, deal.data.groups)), M = await membersOf(deal.id), data = { kind: 'com', v: 2, langs: nda.data.langs, title: deal.data.title, sample: deal.data.sample, nda: nda.number, terms, parties: [{ label: MAINS.seller }, { label: MAINS.buyer }] };
      const d = await sql.begin(async q => { await q`update docs set status='cancelled',closed_at=now() where deal_id=${deal.id} and kind='com' and status='open'`; const d = await make(q, deal, 'com', data, ['seller', 'buyer'].map(r => { const m = M.find(z => z.role === r); return { member: m.id, role: r, label: MAINS[r], email: m.email, lang: m.lang } })); await dlog(q, deal.id, d.id, null, 'created', ip, null, me.role); return d });
      await mailAll(d); await notify('accept', d, { only: deal.data.sample ? undefined : 'paymaster' }); return dealView(await getDeal(deal.id));
    },
    // Шаг 3. Доли внутри группы, вместе 100%. Договор без изменений заново не подписывается.
    async paySend(x, { ip, me }) {
      const deal = await getDeal(x.id); live(deal); const docs = await docsOf(deal.id), nda = docs.find(d => d.kind === 'nda'), com = comOpen(docs) || comNow(docs), g = x.group; need(com, 'com_first'); need(deal.data.groups.includes(g) && com.data.terms.groups[g]?.route === 'pm', 'not_found', 404);
      const fee = v(() => decimal(x.fee, 0, 50, 'fee', 4)), list = Array.isArray(x.list) ? x.list : []; need(list.length && list.length <= 30, 'v:groups:'); const M = await membersOf(deal.id), taken = new Set(M.map(m => m.email)); let sum = 0;
      const rows = list.map(r => { const share = v(() => decimal(r.share, 0.0001, 100, 'share', 4)); sum += Math.round(share * 1e4); if (r.member) { const m = M.find(m => m.id === r.member && m.grp === g); need(m, 'not_found', 404); return { m, share } } const email = isMail(r.email); need(!taken.has(email) || deal.data.sample, 'v:twice:'); taken.add(email); return { email, lang: isLang(r.lang), share } });
      need(new Set(rows.filter(r => r.m).map(r => r.m.id)).size === rows.filter(r => r.m).length, 'v:twice:'); need(sum === 1e6, 'v:sum100:' + sum / 1e4);
      const made = await sql.begin(async q => {
        await q`select 1 from deals where id=${deal.id} for update`; const code = await freshCode(deal.id), out = [], dist = [];
        for (const r of rows) {
          let m = r.m; if (!m) [m] = await q`insert into members(deal_id,role,grp,rep,code,email,lang) values(${deal.id},'agent',${g},false,${code()},${r.email},${r.lang}) returning *`;
          const last = docs.filter(d => d.kind === 'pay' && d.member_id === m.id && ['open', 'signed'].includes(d.status)).at(-1); if (last && last.data.share === r.share && last.data.fee === fee) { dist.push({ member: m.id, share: r.share, doc: last.id }); continue }
          const label = agentLabel(g, deal.data.groups, m.rep), data = { kind: 'pay', v: 2, langs: nda.data.langs, title: deal.data.title, sample: deal.data.sample, nda: nda.number, terms: com.data.terms, group: g, groups: deal.data.groups, code: m.code, share: r.share, fee, parties: [{ label, agent: true, code: m.code }] };
          await q`update docs set status='cancelled',closed_at=now() where member_id=${m.id} and kind='pay' and status='open'`;
          const old = await payoutRow(m.id), d = await make(q, deal, 'pay', data, [{ member: m.id, role: 'agent', label, agent: true, code: m.code, email: m.email, lang: m.lang }], { member: m.id, due: false, extra: old }); await dlog(q, deal.id, d.id, null, 'created', ip, null, me.role); out.push(d); dist.push({ member: m.id, share: r.share, doc: d.id });
        }
        const gone = docs.filter(d => d.kind === 'pay' && d.status === 'open' && d.data.group === g && !dist.some(z => z.member === d.member_id)); for (const d of gone) if (!(await q`select 1 from lines where doc_id=${d.id} limit 1`).length) await q`update docs set status='cancelled',closed_at=now() where id=${d.id}`;
        await q`update deals set dist=dist||${q.json({ [g]: { fee, list: dist } })} where id=${deal.id}`; await spread(q, deal.id); return out;
      });
      for (const d of made) await mailAll(d); if (made.length) await notify('accept', made[0], { only: deal.data.sample ? undefined : 'paymaster' }); return dealView(await getDeal(deal.id));
    },
    // «Принимаю»: только PayMaster. В образце кнопку может нажать и админ.
    async accept(x, { ip, me }) {
      const deal = await getDeal(x.id); live(deal); need(me.role === 'paymaster' || deal.data.sample, 'pm_only', 403); const op = await opOf(); need(op || deal.data.sample, 'pm_only', 403);
      for (const d of await sql`select * from docs where deal_id=${deal.id} and kind<>'nda' and status='open' and pm_at is null ${x.doc ? sql`and id=${(uuid(x.doc), x.doc)}` : sql``}`) {
        const at = new Date(), o = op && !deal.data.sample ? { ...op, signedAt: at.toISOString(), evidence: await sha([d.body_hash, JSON.stringify({ ...op, signature: undefined }), await sha(op.signature), at.toISOString()].join('|')) } : null;
        const done = await sql.begin(async q => { const r = await q`update docs set pm_at=${at},operator_enc=${await enc(o)} where id=${d.id} and pm_at is null and status='open' returning id`; if (!r.length) return false; await dlog(q, deal.id, d.id, null, 'pm_accepted', ip, null, me.role); return finish(q, d) }); if (done) await finished(d.id);
      }
      return dealView(await getDeal(deal.id));
    },
    async extend(x, { ip, me }) {
      const d = await getDoc(x.doc); need(d.deal_id && d.status === 'open' && d.due_at, 'closed'); await sql`update docs set due_at=${new Date(Date.now() + DUE)},reminded_at=null,expired_at=null where id=${d.id}`; await dlog(sql, d.deal_id, d.id, null, 'extended', ip, null, me.role);
      const n = await getDoc(d.id); for (const p of await partiesOf(d.id)) if (!p.signed_at) await send(p, n, 'remind'); return dealView(await getDeal(d.deal_id));
    },
    async payAdd(x, { ip }) { const deal = await getDeal(x.id); live(deal); await addPayment(deal, x, 'cabinet', ip); return dealView(await getDeal(deal.id)) },
    async payDrop(x, { ip, me }) { const deal = await getDeal(x.id); live(deal); uuid(x.payment); const r = await sql`delete from payments where id=${x.payment} and deal_id=${deal.id} and received is null returning n`; need(r.length, 'closed'); await dlog(sql, deal.id, null, null, 'payment_dropped', ip, `№ ${r[0].n}`, me.role); return dealView(await getDeal(deal.id)) },
    async payGot(x, { ip, me }) {
      const deal = await getDeal(x.id); live(deal); uuid(x.payment); const sum = Number(v(() => decimal(x.amount, 0.01, 1e13, 'amount', 2)));
      await sql.begin(async q => { const [p] = await q`update payments set received=${sum},received_at=now() where id=${x.payment} and deal_id=${deal.id} and received is null returning *`; need(p, 'closed'); await dlog(q, deal.id, null, null, 'payment_received', ip, `№ ${p.n}: ${sum} ${p.cur}`, me.role); await spread(q, deal.id) });
      return dealView(await getDeal(deal.id));
    },
    async linePaid(x, { ip, me }) {
      const deal = await getDeal(x.id); live(deal); uuid(x.line); const l = (await linesOf(deal.id)).find(l => l.id === x.line); need(l, 'not_found', 404); need(lineOut(l).state === 'due', 'closed'); const ref = line(x.ref, 200, false);
      const r = await sql`update lines set paid_at=now(),ref=${ref} where id=${l.id} and paid_at is null returning id`; need(r.length, 'closed'); const sum = `${num(l.net).toFixed(2)} ${l.cur}`; await dlog(sql, deal.id, null, null, 'line_paid', ip, `${l.code}: ${sum}`, me.role);
      const [p] = await sql`select p.* from parties p join docs d on d.id=p.doc_id where p.member_id=${l.member_id} and d.kind='pay' and d.completed_at is not null order by d.created desc limit 1`; if (p) await send(p, await getDoc(p.doc_id), 'paid', sum + (ref ? ` · ${ref}` : '')); return dealView(await getDeal(deal.id));
    },
    async lineUndo(x, { ip, me }) { const deal = await getDeal(x.id); live(deal); uuid(x.line); const r = await sql`update lines l set paid_at=null,ref=null from payments p,members m where l.id=${x.line} and p.id=l.payment_id and m.id=l.member_id and p.deal_id=${deal.id} and l.paid_at is not null returning m.code`; need(r.length, 'closed'); await dlog(sql, deal.id, null, null, 'line_undone', ip, r[0].code, me.role); return dealView(await getDeal(deal.id)) },
    async lineDetails(x, { ip, me }) { const deal = await getDeal(x.id); uuid(x.line); const [l] = await sql`select l.member_id,m.code from lines l join payments p on p.id=l.payment_id join members m on m.id=l.member_id where l.id=${x.line} and p.deal_id=${deal.id}`; need(l, 'not_found', 404); const p = await payoutRow(l.member_id); need(p, 'not_found', 404); await dlog(sql, deal.id, null, p.id, 'payout_viewed', ip, null, me.role); return dec(p.payout_enc) },
    async changeView(x, { ip, me }) { const [p] = (uuid(x.party), await sql`select p.*,d.deal_id from parties p join docs d on d.id=p.doc_id where p.id=${x.party} and p.change_enc is not null`); need(p, 'not_found', 404); await dlog(sql, p.deal_id, null, p.id, 'payout_viewed', ip, null, me.role); return dec(p.change_enc) },
    async changeOk(x, { ip, me }) { uuid(x.party); const [p] = await sql`update parties set change_ok=now() where id=${x.party} and change_enc is not null and change_ok is null returning *`; need(p, 'closed'); const d = await getDoc(p.doc_id); await dlog(sql, d.deal_id, d.id, p.id, 'change_ok', ip, null, me.role); return dealView(await getDeal(d.deal_id)) },
    async changeNo(x, { ip, me }) { uuid(x.party); const [p] = await sql`update parties set change_enc=null,change_at=null,change_ok=null where id=${x.party} and change_enc is not null returning *`; need(p, 'closed'); const d = await getDoc(p.doc_id); await dlog(sql, d.deal_id, d.id, p.id, 'change_no', ip, null, me.role); return dealView(await getDeal(d.deal_id)) },
    async dealEnd(x, { ip, me }) {
      const deal = await getDeal(x.id); live(deal); const b = await blockers(deal.id); if (x.how === 'closed') { need(!b.due && !b.hold && !b.wait, 'unpaid'); const [n] = await sql`select 1 from docs where deal_id=${deal.id} and kind='nda' and status='signed'`; need(n, 'closed') } else { need(x.how === 'cancelled', 'closed'); const [n] = await sql`select 1 from docs where deal_id=${deal.id} and status in('signed','replaced') limit 1`; need(!n, 'closed') }
      await sql.begin(async q => { await q`update deals set status=${x.how},closed_at=now(),next_at=null where id=${deal.id}`; await q`update docs set status=case when status='signed' and ${x.how}='closed' then 'closed' else 'cancelled' end,closed_at=now() where deal_id=${deal.id} and status in('open','signed')`; await q`update parties set passport_enc=null,passport_type=null,passport_client=null,payout_enc=null,change_enc=null where doc_id in(select id from docs where deal_id=${deal.id})`; await dlog(q, deal.id, null, null, x.how === 'closed' ? 'deal_closed' : 'cancelled', ip, null, me.role) });
      return dealView(await getDeal(deal.id));
    },
    // Удаление в два действия, только админ. Настоящую сделку сначала закрывают или отзывают, поэтому невыплаченных денег в ней нет.
    async dealTrash(x, { ip, me }) {
      need(me.role === 'owner', 'forbidden', 403); const deal = await getDeal(x.id); need(deal.data.sample || deal.status !== 'open', 'closed');
      await sql`update deals set trashed_at=now() where id=${deal.id}`; await dlog(sql, deal.id, null, null, 'trashed', ip, null, me.role); return dealView(await getDeal(deal.id, true));
    },
    async dealRestore(x, { ip, me }) {
      need(me.role === 'owner', 'forbidden', 403); const deal = await getDeal(x.id, true); need(deal.trashed_at, 'closed');
      await sql`update deals set trashed_at=null where id=${deal.id}`; await dlog(sql, deal.id, null, null, 'restored', ip, null, me.role); return dealView(await getDeal(deal.id));
    },
    async dealPurge(x, { me }) {
      need(me.role === 'owner', 'forbidden', 403); uuid(x.id);
      await sql.begin(async q => {
        const [deal] = await q`select id from deals where id=${x.id} and trashed_at is not null for update`; need(deal, 'closed'); const docs = q`select id from docs where deal_id=${deal.id}`;
        await q`delete from log where deal_id=${deal.id} or doc_id in(${docs}) or party_id in(select id from parties where doc_id in(${docs}))`; await q`delete from payments where deal_id=${deal.id}`; await q`delete from chats where deal_id=${deal.id}`; await q`delete from parties where doc_id in(${docs})`;
        await q`delete from docs where deal_id=${deal.id}`; await q`delete from members where deal_id=${deal.id}`; await q`delete from deals where id=${deal.id}`;
      });
      return { ok: true };
    },
  };
  const part = {
    // Продавец и покупатель сообщают о платеже по Сделке.
    async report(x, { ip }, p, d) { need(d.kind === 'com' && d.status === 'signed' && ['seller', 'buyer'].includes(p.role), 'closed'); const r = await addPayment(await getDeal(d.deal_id), x, p.role, ip); await notify(r.again ? 'reported2' : 'reported', d, { party: p, note: `№ ${r.n} · ${day(r.paid_on)}${r.amount ? ` · ${num(r.amount).toFixed(2)} ${r.cur}` : ''}` }) },
    // Новые реквизиты: подпись агента, звонок PayMaster и ещё 24 часа.
    async change(x, { ip }, p, d) { need(d.kind === 'pay' && d.status === 'signed' && p.signed_at && p.payout_enc, 'closed'); const o = payoutOf(x.payout), s = signature(x.signature); need(!p.change_enc, 'change_wait'); await sql`update parties set change_enc=${await enc({ ...o, signature: s })},change_at=now(),change_ok=null where id=${p.id}`; await dlog(sql, d.deal_id, d.id, p.id, 'change_asked', ip); await notify('change', d, { party: p, note: p.code }) },
  };
  // Что дополнительно видит участник документа сделки. Чужие доли и число агентов сюда не попадают.
  async function extra(p, d) {
    if (!d.deal_id) return {}; await settle(p.member_id); const o = { kind: d.kind, due: p.required && d.status === 'open' ? d.due_at : null, passport: await hasPassport(p.member_id), late: !p.required, accepted: !!d.pm_at, before: p.signed_at ? null : await known(p.member_id) };
    if (d.kind === 'com') { o.reports = (await paymentsOf(d.deal_id)).map(z => { const { groups, ...r } = payOut(z); return r }); o.today = day(new Date()) }
    if (d.kind === 'pay') {
      const [z] = await sql`select payout_enc,change_enc,change_ok from parties where id=${p.id}`; o.hasPayout = !!z.payout_enc; o.change = z.change_enc ? (z.change_ok ? 'ok' : 'wait') : null; if (p.signed_at) o.lines = (await linesOf(d.deal_id)).filter(l => l.member_id === p.member_id).map(lineOut).map(({ id, member, ...l }) => l);
      const [n] = await sql`select * from docs where deal_id=${d.deal_id} and kind='nda' order by created desc limit 1`; o.nda = n;
    }
    return o;
  }
  // Раз в 15 минут: напоминания за 24 часа, закрытые ссылки, ежемесячные и просроченные платежи.
  async function tick() {
    let n = 0; const kept = () => sql`deal_id not in(select id from deals where trashed_at is not null)`;
    for (const d of await sql`update docs set reminded_at=now() where deal_id is not null and status='open' and reminded_at is null and expired_at is null and created<now()-interval '24 hours' and (due_at is null or due_at<now()+interval '24 hours') and (due_at is null or due_at>now()) and ${kept()} returning *`) { for (const p of await partiesOf(d.id)) if (!p.signed_at) { await send(p, d, 'remind'); n++ } if (d.kind !== 'nda' && !d.pm_at) await notify('accept', d, { only: d.data.sample ? undefined : 'paymaster' }) }
    for (const d of await sql`update docs set expired_at=now() where deal_id is not null and status='open' and expired_at is null and due_at<now() and ${kept()} returning *`) if (await sqlCount(d.id)) { await notify('expired', d); n++ }
    for (const x of await sql`select * from deals where status='open' and trashed_at is null and next_at<now()`) { const com = comNow(await docsOf(x.id)); const r = await sql`update deals set next_at=${com ? step(x.next_at, com.data.terms.freq) : null} where id=${x.id} and next_at<now() returning id`; if (com && r.length) { const d = await getDoc(com.id); for (const p of await partiesOf(d.id)) await send(p, d, 'period'); await notify('period', d); n++ } }
    const late = new Map; for (const l of await sql`select l.id,p.deal_id from lines l join payments p on p.id=l.payment_id join deals d on d.id=p.deal_id where d.status='open' and d.trashed_at is null and l.paid_at is null and l.late_at is null`) { const q = (await linesOf(l.deal_id)).find(z => z.id === l.id), o = lineOut(q); if (o.state === 'due' && o.due < new Date()) { await sql`update lines set late_at=now() where id=${l.id}`; late.set(l.deal_id, [...(late.get(l.deal_id) || []), `${o.code}: ${o.net.toFixed(2)} ${o.cur}`]) } }
    for (const [id, a] of late) { const c = comNow(await docsOf(id)); if (c) { await notify('late', await getDoc(c.id), { note: a.join(', ') }); n++ } }
    await sql`delete from rates where expires<now()`; for (const t of ["client_codes", "client_sessions", "challenges", "pads"]) await sql`delete from ${sql(t)} where expires<now()`; return { sent: n };
  }
  const sqlCount = async id => (await sql`select count(*)::int n from parties where doc_id=${id} and signed_at is null and required`)[0].n;
  const list = all => sql`select d.id,d.number,d.title,d.status,d.created,d.trashed_at trashed,d.zip_at zipped,(select json_agg(json_build_object('kind',z.kind,'status',z.status,'pm',z.pm_at is not null,'due',z.due_at,'total',(select count(*) from parties p where p.doc_id=z.id and p.required),'signed',(select count(*) from parties p where p.doc_id=z.id and p.required and p.signed_at is not null),'issue',(select count(p.issue) from parties p where p.doc_id=z.id and z.status='open')) order by z.created) from docs z where z.deal_id=d.id and z.status<>'cancelled') docs,(select count(*)::int from payments p where p.deal_id=d.id) payments,(select count(*)::int from lines l join payments p on p.id=l.payment_id where p.deal_id=d.id and l.paid_at is null) unpaid from deals d where ${all} or d.trashed_at is null order by d.created desc limit 300`;
  return { own, part, extra, finish, finished, hasPassport, known, tick, list, getDeal, dealView };
}
