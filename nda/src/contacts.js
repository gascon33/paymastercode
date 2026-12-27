// Контакты в чате скрываются: почта, телефоны, ссылки, @ники, счета и кошельки. Суммы, объёмы и даты остаются.
export const HID = '[•••]';
const TLD = 'com|net|org|info|biz|co|io|me|app|dev|online|site|shop|store|group|trade|energy|oil|ru|su|ua|by|kz|uz|fr|de|es|it|uk|eu|ch|be|nl|pt|pl|cz|at|se|no|fi|dk|gr|ro|bg|tr|ae|sa|qa|kw|om|bh|cn|hk|sg|in|jp|kr|us|ca|br|mx|za|ng|cy|lu|li|mc|рф|рус';
const date = s => /\b(\d{1,2}[./-]\d{1,2}[./-](\d{4}|\d{2})|\d{4}-\d{1,2}-\d{1,2})\b/.test(s);
// Числа вида «100 000 000», «250 000 - 300 000», «5000000» - не телефоны.
const money = s => !/^\+/.test(s) && s.split(/\s*[-–—]\s*|\s{2,}/).every(p => /^\d{1,3}([ .,]\d{3})+([.,]\d{1,2})?$/.test(p.trim()) || /^\d*000$/.test(p.trim()) || /^\d{1,7}([.,]\d+)?$/.test(p.trim()));
export function hide(text) {
  let n = 0; const X = () => { n++; return HID }; const west = String(text).replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x6f0).replace(/[０-９]/g, d => d.charCodeAt(0) - 0xff10);
  const s = west
    .replace(/(?:https?:\/\/|www\.)\S+/giu, X)
    .replace(/[^\s@<>",;:()]+\s?@\s?[\p{L}\d-]+(?:\s?\.\s?[\p{L}\d-]+)+/gu, X)
    .replace(/[\p{L}\d._%+-]+\s*(?:\(at\)|\[at\]|\{at\}|\(a\)|\sat\s|собака)\s*[\p{L}\d-]+(?:\s*(?:\.|\(dot\)|\[dot\]|\sdot\s|\sточка\s)\s*[\p{L}\d-]+)+/giu, X)
    .replace(/(^|[\s(,;:])@[\p{L}\d_.]{3,}/gu, (m, a) => a + X())
    .replace(new RegExp(`(?<![\\p{L}\\d])[\\p{L}\\d][\\p{L}\\d-]*(?:\\.[\\p{L}\\d-]+)*\\.(?:${TLD})(?![\\p{L}\\d])(?:/\\S*)?`, 'giu'), X)
    .replace(/\b0x[0-9a-f]{40}\b|\bT[1-9A-HJ-NP-Za-km-z]{33}\b|\b(?:bc1|[13])[a-zA-HJ-NP-Z0-9]{25,60}\b/gi, X)
    .replace(/\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]{4}){2,7}(?:[ -]?[A-Z0-9]{1,4})?\b/g, X)
    .replace(/(?:\+\s?|\b00)?\(?\d(?:[\s().\-–—/]{0,3}\d){7,17}/g, m => { const d = m.replace(/\D/g, '').length; if (date(m) || money(m.trim()) || d > 16 || (d < 9 && !/^(\+|00)/.test(m))) return m; return X() });
  return { text: s, hidden: n };
}
