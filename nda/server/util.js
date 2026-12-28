// Общие части сервера: шифрование, пароли, проверка полей.
import { ALL, EMAIL } from '../src/text.js';
const te = new TextEncoder(), td = new TextDecoder();
export const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
export const b64 = b => { let s = ''; const u = new Uint8Array(b); for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s) };
export const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const sha = async s => hex(await crypto.subtle.digest('SHA-256', typeof s === 'string' ? te.encode(s) : s));
export const token = () => b64(crypto.getRandomValues(new Uint8Array(24))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
export class UserError extends Error { constructor(code, status = 400) { super(code); this.status = status } }
export const need = (ok, m, s) => { if (!ok) throw new UserError(m, s) };
export function box(secret) {
  let keyP;
  const key = () => keyP ??= crypto.subtle.importKey('raw', unb64(secret), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const encB = async u => { const iv = crypto.getRandomValues(new Uint8Array(12)); const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), u)); const o = new Uint8Array(12 + c.length); o.set(iv); o.set(c, 12); return o };
  const decB = async u => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, await key(), u.slice(12)));
  const enc = async o => b64(await encB(te.encode(JSON.stringify(o))));
  const dec = async s => s ? JSON.parse(td.decode(await decB(unb64(s)))) : null;
  return { encB, decB, enc, dec };
}
export async function pass(p, salt) {
    const k = await crypto.subtle.importKey('raw', te.encode(p), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(salt), iterations: 210000 }, k, 256));
  }
export const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0 };
export const newPass = async p => { need(typeof p === 'string' && p.length >= 10 && p.length <= 200, 'weak'); const salt = token(); return salt + '.' + await pass(p, salt) };
export const isMail = v => { v = String(v || '').trim().toLowerCase(); need(EMAIL.test(v) && v.length < 200, 'email'); return v };
export const isLang = (v, d = 'en') => ALL.includes(v) ? v : d;
export const line = (v, max, req, code) => { v = String(v ?? '').replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim(); need(!req || v.length >= 2, code); need(v.length <= max, 'too_long'); return v };
export function details(x) {
    need(['person', 'company'].includes(x?.kind), 'kind');
    const o = { kind: x.kind, name: line(x.name, 120, true, 'name'), country: line(x.country, 80, true, 'country'), address: line(x.address, 240, true, 'address') };
    if (x.kind === 'company') { o.company = line(x.company, 160, true, 'company'); o.reg = line(x.reg, 80, true, 'reg'); o.position = line(x.position, 100, true, 'position') }
    return o;
  }
export const companyOf = x => ({ kind: 'company', company: line(x?.company, 160, true, 'company'), country: line(x?.country, 80, true, 'country'), reg: line(x?.reg, 80, true, 'reg'), name: line(x?.name, 120, true, 'name'), position: line(x?.position, 100, true, 'position') });
export const signature = s => { need(typeof s === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s) && s.length > 400 && s.length < 400000, 'signature'); return s };
// Паспорт: фото или PDF. Тип сверяется с первыми байтами файла, а не с тем, что написал браузер.
export function passFile(s) {
  const m = /^data:(image\/jpeg|image\/png|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(s || ''); need(m, 'passport'); const file = unb64(m[2]); need(file.length > 2000 && file.length < 4.5e6, 'passport_size');
  need(hex(file.slice(0, 4)).startsWith({ 'image/jpeg': 'ffd8ff', 'image/png': '89504e47', 'application/pdf': '25504446' }[m[1]]), 'passport'); return { file, type: m[1] };
}
// Название устройства для списка входов, без версии и лишних подробностей.
export const deviceOf = ua => (/iPhone|iPad|Android|Windows|Macintosh|Linux/.exec(ua || '') || ['?'])[0].replace('Macintosh', 'Mac') + ' · ' + (/(Edg|OPR|CriOS|FxiOS|Firefox|Chrome|Safari)/.exec(ua || '') || ['?'])[0].replace('CriOS', 'Chrome').replace('FxiOS', 'Firefox').replace('Edg', 'Edge').replace('OPR', 'Opera');
