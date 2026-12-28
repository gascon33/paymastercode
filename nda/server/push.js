// Пуш на иконку «Домой»: шифрование по стандарту Web Push, без сторонних библиотек. Ключи сайта создаются один раз и лежат в базе зашифрованными.
import { b64, unb64 } from './util.js';
const te = new TextEncoder(), S = crypto.subtle;
export const u64 = b => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), un64 = s => unb64(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length } return o };
const hkdf = async (salt, key, info, n) => new Uint8Array(await S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await S.importKey('raw', key, 'HKDF', false, ['deriveBits']), n * 8));
// Сервер отправляет только на адреса известных пуш-служб: иначе подпиской можно было бы заставить его ходить куда угодно.
const HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|android\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
export const goodSub = s => { try { const u = new URL(s.endpoint); return u.protocol === 'https:' && !u.port && HOSTS.test(u.hostname) && s.endpoint.length < 1000 && un64(s.keys.p256dh).length === 65 && un64(s.keys.auth).length === 16 } catch { return false } };
export const newKeys = async () => { const k = await S.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']); return { pub: u64(await S.exportKey('raw', k.publicKey)), jwk: await S.exportKey('jwk', k.privateKey) } };
export async function seal(sub, text) {
  const ua = un64(sub.keys.p256dh), auth = un64(sub.keys.auth), me = await S.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), pub = new Uint8Array(await S.exportKey('raw', me.publicKey));
  const secret = new Uint8Array(await S.deriveBits({ name: 'ECDH', public: await S.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, me.privateKey, 256)), ikm = await hkdf(auth, secret, cat(te.encode('WebPush: info\0'), ua, pub), 32), salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await S.importKey('raw', await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']), iv = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  return cat(salt, new Uint8Array([0, 0, 16, 0, 65]), pub, new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv }, key, cat(te.encode(text), new Uint8Array([2])))));
}
export async function sendPush(sub, keys, site, data, go = fetch) {
  const head = u64(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))) + '.' + u64(te.encode(JSON.stringify({ aud: new URL(sub.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: site })));
  const sig = await S.sign({ name: 'ECDSA', hash: 'SHA-256' }, await S.importKey('jwk', keys.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']), te.encode(head));
  const r = await go(sub.endpoint, { method: 'POST', redirect: 'error', headers: { Authorization: `vapid t=${head}.${u64(sig)}, k=${keys.pub}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' }, body: await seal(sub, JSON.stringify(data)) });
  await r.body?.cancel?.(); return r.status;
}
