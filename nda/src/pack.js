// Копия для админов: один ZIP, внутри одна папка. Собирается в браузере из того, что лежит на сайте, отдельно нигде не хранится.
import { MAINS } from './deal-text.js';
import { CH } from './chat-i18n.js';
import { DC } from './deal-i18n.js';
import { api, c, lang, of, f, dateOf, saveFile, fontFile } from './app.js';
import { fmt, evText } from './deal.js';
import { makePdf, makeBook, utc } from './pdf.js';
import { zip } from './zip.js';
const clean = s => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70).replace(/[. ]+$/, ''), full = q => !q ? '' : q.kind === 'company' ? `${q.company}, ${q.reg}, ${q.name}, ${q.position}` : q.name;
export async function savePack(ref) {
  const r = await api('pack', ref), h = CH[lang], D = DC[lang], x = r.deal, ch = r.chat, files = [], memo = {}, load = n => memo[n] ??= fontFile(n), text = new TextEncoder(); let n = 1;
  const title = x ? of(x.data.title) : of(ch.title), number = x ? x.number : ch.number, sample = x ? x.sample : ch.sample, dir = clean(`${number} ${title}`), add = (name, data) => files.push([`${dir}/${name}`, data]), who = m => !m.who ? '' : m.who.actor === 'owner' ? c.r_owner : of(m.who.label) + (m.who.code ? ` · ${m.who.code}` : '');
  const book = (name, sub, blocks) => makeBook({ number, title: name, sub, sample, lang, blocks }, load);
  if (ch) {
    const blocks = ch.msgs.flatMap(m => { const w = who(m), at = utc(m.at); if (m.kind !== 'text') return [[`${at} · ${m.kind === 'sent' ? h.mSent : f(m.kind === 'nda' ? h.mNda : h.mCall, { r: w })}`, 's']]; const t = m.tr?.[lang]; return [[`${w} · ${at}`, 'b'], [m.text, 'p'], ...(t && m.tr.src !== lang && t !== m.text ? [[`${h.trn}: ${t}`, 's']] : [])] });
    const name = `${n++} ${h.fTalk}`; add(name + '.pdf', await book(h.fTalk, of(ch.title), blocks.length ? blocks : [[h.none, 's']])); add(name + '.txt', text.encode('\ufeff' + [`${ch.number} · ${of(ch.title)}`, '', ...blocks.map(b => (b[1] === 'b' ? '\r\n' : '') + b[0])].join('\r\n')));
  }
  // Здесь документы полные, с именами и подписями агентов: копию видят только админ и PayMaster.
  for (const v of r.docs) add(`${n++} ${clean(v.number)}.pdf`, await makePdf({ ...v, parties: v.parties.map(p => ({ ...p, mine: true })) }, lang, load));
  const b = []; if (x) { const nda = r.docs.find(z => z.kind === 'nda'); for (const m of x.members) { const p = nda?.parties.find(p => p.email === m.email && (p.code || null) === (m.code || null)); b.push([`${m.role === 'agent' ? D.agent : of(MAINS[m.role])}${m.code ? ` · ${m.code}` : ''}`, 'b'], [[full(p?.details) || m.name, m.email].filter(Boolean).join('\n'), 'p']); if (p?.signed) b.push([`${c.p_signed}: ${utc(p.signed)}`, 's']) } }
  const seats = ch?.seats.filter(s => !x || !s.email || !x.members.some(m => m.email === s.email)) || []; for (const s of seats) b.push([`${s.actor === 'owner' ? c.r_owner : of(s.label)}${s.code ? ` · ${s.code}` : ''}`, 'b'], [[s.email, s.joined ? `${h.in}: ${utc(s.joined)}` : h.out, s.gone && `${h.gone}: ${utc(s.gone)}`].filter(Boolean).join('\n'), 's']);
  if (x?.payments.length) { b.push([D.s4, 'h']); for (const p of x.payments) { b.push([`${f(D.pn, { a: p.n })} · ${dateOf(p.date)}${p.amount ? ` · ${fmt(p.amount, p.cur)}` : ''}`, 'b'], [p.received == null ? `${D.exp}: ${fmt(p.expected, p.cur)}` : `${D.got}: ${fmt(p.received, p.cur)}, ${utc(p.receivedAt)}`, 'p']); for (const l of x.lines.filter(l => l.n === p.n)) b.push([`${l.code} · ${fmt(l.net, l.cur)} · ${l.paid ? `${f(D.pd, { d: utc(l.paid) })}${l.ref ? ` · ${l.ref}` : ''}` : D.hold}`, 's']) } }
  if (x) { b.push([c.journal, 'h']); for (const e of [...x.events].reverse()) b.push([`${utc(e.at)} · ${evText(e)}`, 's']) }
  add(`${n} ${h.fPpl}.pdf`, await book(h.fPpl, title, b)); saveFile(zip(files), dir + '.zip'); await api('packed', ref); return files.length;
}
