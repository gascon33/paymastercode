import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { HEADING, WORDS, clauses } from './text.js';
const W = 595.28, H = 841.89, M = 44, GAP = 22, CW = (W - 2 * M - GAP) / 2;
const ink = rgb(.09, .12, .13), soft = rgb(.38, .44, .46), teal = rgb(.04, .46, .43), rule = rgb(.82, .86, .87);
export const utc = t => new Date(t).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
export async function makePdf(v, fonts) {
  const pdf = await PDFDocument.create(); pdf.registerFontkit(fontkit);
  const R = await pdf.embedFont(fonts[0], { subset: false }), B = await pdf.embedFont(fonts[1], { subset: false });
  const d = v.data, [a, b] = d.langs; let page, y;
  const has = f => { const s = new Set(f.getCharacterSet()); return s }, set = has(R);
  const clean = s => [...String(s ?? '')].map(c => set.has(c.codePointAt(0)) ? c : '?').join('');
  const add = () => { page = pdf.addPage([W, H]); y = H - M; };
  const wrap = (s, f, z, w) => { const out = []; let cur = ''; for (let word of clean(s).split(' ')) { while (f.widthOfTextAtSize(word, z) > w) { let k = word.length - 1; while (k > 1 && f.widthOfTextAtSize(word.slice(0, k), z) > w) k--; if (cur) { out.push(cur); cur = '' } out.push(word.slice(0, k)); word = word.slice(k) } const t = cur ? cur + ' ' + word : word; if (f.widthOfTextAtSize(t, z) > w) { out.push(cur); cur = word } else cur = t } if (cur) out.push(cur); return out };
  const cell = (s, f, z, lh, color = ink) => wrap(s, f, z, CW).map(t => ({ t, f, z, lh, color }));
  const x = i => M + i * (CW + GAP);
  const room = h => { if (y - h < M + 22) add() };
  // Две колонки идут строка к строке и вместе переходят на следующую страницу.
  const row = (l, r, keep = 3) => { const n = Math.max(l.length, r.length); const h0 = Math.max(...[l, r].map(c => c.slice(0, keep).reduce((s, q) => s + q.lh, 0))); room(h0); for (let i = 0; i < n; i++) { const lh = Math.max(l[i]?.lh || 0, r[i]?.lh || 0); room(lh); y -= lh; [l[i], r[i]].forEach((q, k) => q && page.drawText(q.t, { x: x(k), y: y + 3, size: q.z, font: q.f, color: q.color })) } };
  const two = (fn) => row(fn(a), fn(b));
  const hr = () => { y -= 8; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: .6, color: rule }); y -= 6 };
  add();
  page.drawText('PayMasterCode', { x: M, y: y - 10, size: 12, font: B, color: teal }); page.drawText(v.number, { x: W - M - R.widthOfTextAtSize(v.number, 10), y: y - 10, size: 10, font: R, color: soft }); y -= 20; hr(); y -= 4;
  two(l => cell(HEADING[l], B, 14.5, 18)); y -= 4; two(l => cell(d.title[l], R, 11, 15, teal)); y -= 10;
  const N = { ru: 0, en: 0, fr: 0 };
  clauses(d, a).forEach((_, i) => two(l => { const [h, t] = clauses(d, l)[i]; return [...cell(`${i + 1}. ${h}`, B, 10, 17), ...cell(t, R, 9.6, 13.2)] }));
  room(230); y -= 18; two(l => cell(WORDS[l].sheet, B, 14.5, 18)); hr();
  const people = [...v.parties.map(p => ({ ...p, at: p.signed })), { label: Object.fromEntries(d.langs.map(l => [l, 'PayMaster · ' + WORDS[l].operator])), details: v.operator, signature: v.operator.signature, at: v.operator.signedAt, evidence: v.operator.evidence }];
  for (const p of people) {
    const q = p.details, lines = [];
    if (p.code) lines.push([p.code, B]);
    if (q && (!p.code || p.mine)) { if (q.kind === 'company') lines.push([q.company, B], [`${WORDS[b].reg} / ${WORDS[a].reg}: ${q.reg}`, R], [`${q.name}, ${q.position}`, R]); else lines.push([q.name, B]); lines.push([`${q.address}, ${q.country}`, R]) }
    const lab = cell(d.langs.map(l => p.label[l]).join(' / '), B, 10, 14, teal), body = lines.flatMap(([t, f]) => cell(t, f, 9.6, 13.2)); const left = [...lab, ...body], h = Math.max(left.reduce((s, c) => s + c.lh, 0), 78) + 16; room(h); const top = y;
    let yy = top; for (const c of left) { yy -= c.lh; page.drawText(c.t, { x: M, y: yy + 3, size: c.z, font: c.f, color: c.color }) }
    if (p.signature) { const im = await pdf.embedPng(p.signature), k = Math.min(150 / im.width, 48 / im.height); page.drawImage(im, { x: x(1), y: top - 50, width: im.width * k, height: im.height * k }) }
    else page.drawText(p.at ? `${p.code || ''} - ${d.langs.map(l => WORDS[l].signed).join(' / ')}` : d.langs.map(l => WORDS[l].awaiting).join(' / '), { x: x(1), y: top - 34, size: 9.6, font: B, color: p.at ? ink : soft });
    page.drawLine({ start: { x: x(1), y: top - 54 }, end: { x: W - M, y: top - 54 }, thickness: .6, color: rule });
    if (p.at) page.drawText(utc(p.at), { x: x(1), y: top - 66, size: 8.6, font: R, color: soft });
    y = Math.min(yy, top - 70); hr();
  }
  y -= 6; const recs = people.filter(p => p.evidence);
  room(60 + recs.length * 26); two(l => cell(WORDS[l].log, B, 11, 16)); const mono = (s) => { for (const t of wrap(s, R, 8, W - 2 * M)) { room(12); y -= 12; page.drawText(t, { x: M, y: y + 2, size: 8, font: R, color: soft }) } };
  mono(`${WORDS[b].hash} / ${WORDS[a].hash} (SHA-256): ${v.hash}`);
  for (const p of recs) mono(`${p.code || p.label[b]} · ${utc(p.at)} · ${p.evidence}`);
  const ps = pdf.getPages(); ps.forEach((g, i) => { const t = `${v.number}  ·  ${i + 1} / ${ps.length}`; g.drawText(t, { x: (W - R.widthOfTextAtSize(t, 8)) / 2, y: 24, size: 8, font: R, color: soft }) });
  pdf.setTitle(`${v.number} · ${d.title[b]}`); pdf.setCreator('PayMasterCode'); pdf.setProducer('PayMasterCode');
  return pdf.save();
}
