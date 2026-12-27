import { PDFDocument, rgb, degrees } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import bidiFactory from 'bidi-js';
import { WORDS, SAMPLE, RTL } from './text.js';
const W = 595.28, H = 841.89, M = 44, GAP = 22;
const ink = rgb(.09, .12, .13), soft = rgb(.38, .44, .46), teal = rgb(.04, .46, .43), rule = rgb(.82, .86, .87), pale = rgb(.93, .9, .88);
export const utc = t => new Date(t).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
const AR = /[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/, CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]/, CLOSE = /[，。、；：！？）》】」』％”’,.;:!?)\]»]/;
// Общая печатная часть: шрифты, перенос строк, порядок арабского письма, страницы, номера внизу.
// load(name) отдаёт файл шрифта. Китайский и арабский загружаются, только если они есть в документе.
async function press({ everything, sample, number, cols, load }) {
  const pdf = await PDFDocument.create(); pdf.registerFontkit(fontkit); const bidi = bidiFactory();
  const CW = cols.length === 1 ? W - 2 * M : (W - 2 * M - GAP) / 2, HALF = (W - 2 * M - GAP) / 2;
  const F = {}, add1 = async (k, file, subset) => { const f = await pdf.embedFont(await load(file), { subset }); F[k] = { f, set: new Set(f.getCharacterSet()) } };
  await add1('r', 'Regular', false); await add1('b', 'SemiBold', false); if (AR.test(everything)) { await add1('ar', 'Arabic', true); await add1('arb', 'ArabicBold', true) } if (CJK.test(everything)) await add1('zh', 'SC', true);
  const fontOf = (ch, bold, prev) => { const c = ch.codePointAt(0); if (AR.test(ch) && F.ar) return bold ? 'arb' : 'ar'; if (ch === ' ' && prev) return prev; if (F.zh && CJK.test(ch) && F.zh.set.has(c)) return 'zh'; if (F.r.set.has(c)) return bold ? 'b' : 'r'; if (F.zh?.set.has(c)) return 'zh'; return null };
  const clean = s => [...String(s ?? "").replace(/[\u064b-\u0652\u0670]/g, "")].map(c => c === '\u200c' || c === '\u200d' ? c : fontOf(c) ? c : '?').join('');
  const runs = (s, bold) => { const out = []; let prev = ''; for (const ch of s) { const k = fontOf(ch, bold, prev) || prev || 'r'; if (out.length && k === prev) out.at(-1)[1] += ch; else out.push([k, ch]); prev = k } return out };
  const width = (s, bold, z) => runs(s, bold).reduce((n, [k, t]) => n + F[k].f.widthOfTextAtSize(t, z), 0);
  function wrap(s, bold, z, w) {
    const units = []; for (const part of clean(s).split(/(?<= )/)) { let cur = ''; for (const ch of part) { if (CJK.test(ch) && !CLOSE.test(ch)) { if (cur) units.push(cur); cur = ch } else if (cur && CJK.test(cur.at(-1)) && !CLOSE.test(ch) && ch !== ' ') { units.push(cur); cur = ch } else cur += ch } if (cur) units.push(cur) }
    const out = []; let line = ''; for (let u of units) { if (width((line + u).trimEnd(), bold, z) <= w) { line += u; continue } if (line) out.push(line.trimEnd()); while (width(u.trimEnd(), bold, z) > w) { let k = u.length - 1; while (k > 1 && width(u.slice(0, k), bold, z) > w) k--; out.push(u.slice(0, k)); u = u.slice(k) } line = u } if (line.trim()) out.push(line.trimEnd()); return out;
  }
  // Строка рисуется в видимом порядке: арабские слова справа налево, числа и латиница внутри них слева направо.
  function put(pg, s, x, y, z, bold, color, rtl, w) {
    const total = width(s, bold, z); let X = rtl ? x + w - total : x; const draw = (k, t) => { const f = F[k].f; pg.drawText(t, { x: X, y, size: z, font: f, color }); if (k === 'zh' && bold) pg.drawText(t, { x: X + .3, y, size: z, font: f, color }); X += f.widthOfTextAtSize(t, z) };
    if (!AR.test(s) && !rtl) { for (const [k, t] of runs(s, bold)) draw(k, t); return }
    const e = bidi.getEmbeddingLevels(s, rtl ? 'rtl' : 'ltr'), order = bidi.getReorderedIndices(s, e), mir = bidi.getMirroredCharactersMap(s, e.levels), key = []; let prev = ''; for (const ch of s) { prev = fontOf(ch, bold, prev) || prev || 'r'; key.push(prev) }
    let i = 0; while (i < order.length) { const a = order[i], odd = e.levels[a] % 2, k = key[a]; let j = i + 1; while (j < order.length && key[order[j]] === k && e.levels[order[j]] % 2 === odd && Math.abs(order[j] - order[j - 1]) === 1) j++; const idx = order.slice(i, j); draw(k, odd && k.startsWith('ar') ? s.slice(Math.min(...idx), Math.max(...idx) + 1) : idx.map(q => mir.get(q) || s[q]).join('')); i = j }
  }
  let page, y; const add = () => { page = pdf.addPage([W, H]); y = H - M; if (sample) page.drawText('TEST', { x: 175, y: 300, size: 118, font: F.b.f, color: pale, rotate: degrees(48) }) };
  const X = i => M + i * (HALF + GAP), room = h => { if (y - h < M + 22) add() };
  const cell = (l, s, bold, z, lh, color = ink, w = CW) => wrap(s, bold, z, w).map(t => ({ t, bold, z, lh, color, rtl: RTL(l), w }));
  // Две колонки идут строка к строке и вместе переходят на следующую страницу.
  const row = cs => { const n = Math.max(...cs.map(c => c.length)); room(Math.max(...cs.map(c => c.slice(0, 3).reduce((s, q) => s + q.lh, 0)))); for (let i = 0; i < n; i++) { const lh = Math.max(...cs.map(c => c[i]?.lh || 0)); room(lh); y -= lh; cs.forEach((c, k) => c[i] && put(page, c[i].t, X(k), y + 3, c[i].z, c[i].bold, c[i].color, c[i].rtl, c[i].w)) } };
  const each = fn => row(cols.map(fn)), hr = () => { y -= 8; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: .6, color: rule }); y -= 6 };
  const lhOf = (l, a) => l === 'ar' || l === 'zh' ? a * 1.12 : a;
  const top = right => { add(); page.drawText('PayMasterCode', { x: M, y: y - 10, size: 12, font: F.b.f, color: teal }); page.drawText(right, { x: W - M - F.r.f.widthOfTextAtSize(right, 10), y: y - 10, size: 10, font: F.r.f, color: soft }); y -= 20; hr(); y -= 4 };
  const save = title => { const ps = pdf.getPages(); ps.forEach((g, i) => { const t = `${number}  ·  ${i + 1} / ${ps.length}`; g.drawText(t, { x: (W - F.r.f.widthOfTextAtSize(t, 8)) / 2, y: 24, size: 8, font: F.r.f, color: soft }) }); pdf.setTitle(title); pdf.setCreator('PayMasterCode'); pdf.setProducer('PayMasterCode'); return pdf.save() };
  return { pdf, F, HALF, CW, wrap, put, cell, row, each, hr, room, lhOf, X, top, save, get page() { return page }, get y() { return y }, set y(n) { y = n } };
}
export async function makePdf(v, lang, load) {
  const have = v.data.langs, cols = lang !== 'en' && have.includes(lang) && have.includes('en') ? ['en', lang] : have.length === 2 ? ['en', have.find(l => l !== 'en')] : ['en'];
  const lab = p => [...new Set(cols.map(l => p.label[l] || p.label.en))].join(' / '), word = k => [...new Set(cols.map(l => WORDS[l][k]))].join(' / ');
  const op = v.operator, people = [...v.parties.map(p => ({ ...p, at: p.signed })), { label: Object.fromEntries(cols.map(l => [l, 'PayMaster · ' + WORDS[l].operator])), details: op, signature: op?.signature, at: op?.signedAt, evidence: op?.evidence, operator: true }];
  const everything = JSON.stringify([cols.map(l => v.text[l]), cols, people.map(p => [p.label, p.details]), cols.map(l => WORDS[l])]);
  const K = await press({ everything, sample: v.sample, number: v.number, cols, load }), { pdf, F, HALF, wrap, put, cell, each, hr, room, lhOf, X } = K;
  K.top(v.number);
  each(l => cell(l, v.text[l].heading, true, 14.5, 19)); K.y -= 4; each(l => cell(l, v.text[l].title, false, 11, 15.5, teal)); K.y -= 10;
  v.text.en.clauses.forEach((_, i) => each(l => { const [h, t] = v.text[l].clauses[i]; return [...cell(l, `${i + 1}. ${h}`, true, 10, 17), ...cell(l, t, false, 9.6, lhOf(l, 13.2))] }));
  room(230); K.y -= 18; each(l => cell(l, WORDS[l].sheet, true, 14.5, 19)); hr();
  for (const p of people) {
    const q = p.details, lines = []; if (p.code) lines.push([p.code, true]);
    if (q && (!p.code || p.mine)) { if (q.kind === 'company') lines.push([q.company, true], [`${word('reg')}: ${q.reg}`, false], [`${q.name}, ${q.position}`, false]); else lines.push([q.name, true]); lines.push([[q.address, q.country].filter(Boolean).join(', '), false]) }
    if (p.operator && !q) lines.push([cols.map(l => SAMPLE[l]).join(' / '), false]);
    const left = [...cell('en', lab(p), true, 10, 14, teal, HALF), ...lines.flatMap(([t, b]) => cell('en', t, b, 9.6, 13.4, ink, HALF))], h = Math.max(left.reduce((s, c) => s + c.lh, 0), 78) + 16; room(h); const top = K.y; let yy = top; for (const c of left) { yy -= c.lh; put(K.page, c.t, M, yy + 3, c.z, c.bold, c.color, false, HALF) }
    if (p.signature) { const im = await pdf.embedPng(p.signature), k = Math.min(150 / im.width, 48 / im.height); K.page.drawImage(im, { x: X(1), y: top - 50, width: im.width * k, height: im.height * k }) }
    else if (!p.operator || q) put(K.page, p.at ? `${p.code ? p.code + ' - ' : ''}${word('signed')}` : word('awaiting'), X(1), top - 34, 9.6, true, p.at ? ink : soft, false, HALF);
    K.page.drawLine({ start: { x: X(1), y: top - 54 }, end: { x: W - M, y: top - 54 }, thickness: .6, color: rule }); if (p.at) K.page.drawText(utc(p.at), { x: X(1), y: top - 66, size: 8.6, font: F.r.f, color: soft }); K.y = Math.min(yy, top - 70); hr();
  }
  const recs = people.filter(p => p.evidence); K.y -= 6; room(60 + recs.length * 26); each(l => cell(l, WORDS[l].log, true, 11, 16)); const mono = s => { for (const t of wrap(s, false, 8, W - 2 * M)) { room(12); K.y -= 12; put(K.page, t, M, K.y + 2, 8, false, soft, false, W - 2 * M) } };
  mono(`${word('hash')} (SHA-256): ${v.hash}`); for (const p of recs) mono(`${p.code || p.label.en || lab(p)} · ${utc(p.at)} · ${p.evidence}`);
  return K.save(`${v.number} · ${v.text.en.title}`);
}
// Обычная страница текста для ZIP: переписка, участники, журнал. Блок: [текст, вид], вид - h, b, p или s.
export async function makeBook({ number, title, sub, sample, lang, blocks }, load) {
  const K = await press({ everything: JSON.stringify([title, sub, blocks]), sample, number, cols: [lang], load }), S = { h: [true, 12, 17, ink], b: [true, 9.6, 14, teal], p: [false, 10, 14.2, ink], s: [false, 8.6, 12.4, soft] }, rtl = t => /[\u0590-\u08ff\ufb1d-\ufefc]/.test((/\p{L}/u.exec(t) || [''])[0]) ? 'ar' : /[\u2e80-\u9fff]/.test(t) ? 'zh' : 'en';
  K.top(number); K.row([K.cell(lang, title, true, 14.5, 19)]); if (sub) K.row([K.cell(rtl(sub), sub, false, 10.5, 15, teal)]); K.y -= 8;
  for (const [t, k] of blocks) { if (k === '-') { K.hr(); continue } const [bold, z, lh, color] = S[k]; if (k === 'h') K.y -= 10; if (k === 'b') { K.y -= 6; K.room(44) } for (const l of String(t).split('\n')) if (l.trim()) { const d = rtl(l); K.row([K.cell(d, l, bold, z, K.lhOf(d, lh), color)]) } }
  return K.save(`${number} · ${title}`);
}
