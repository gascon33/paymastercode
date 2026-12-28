// Общая обвязка Edge Function: одна и та же для живого сайта и тестовой копии, отличаются только настройки.
import { makeApi, UserError } from './core.js';
import { daily } from './chat.js';
export function serve({ postgres, webauthn, env, name, schema, key, main, sites, test = false }) {
  const sql = postgres(env('SUPABASE_DB_URL'), { max: 3, idle_timeout: 20, prepare: false, connection: { search_path: schema } });
  // Письма отправляет отдельная функция <name>-mail по внутреннему ключу.
  async function letter(k, type, m) {
    const r = await fetch(`${env('SUPABASE_URL')}/functions/v1/${name}-mail`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-internal': k }, body: JSON.stringify({ type, m: test ? { ...m, test } : m }) });
    if (!r.ok) throw Error('mail ' + r.status); return (await r.json()).sent;
  }
  // Сообщения чата переводит та же функция сайта, что и тексты NDA. Работа в фоне не задерживает ответ.
  const translate = async (texts, ticket, langs) => { const r = await fetch(main + '/api/translate', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Session': ticket }, body: JSON.stringify({ texts, langs, chat: true }) }); if (!r.ok) throw Error('translate ' + r.status); return r.json() };
  const later = p => { p = p.catch(e => console.error('later', e.message)); globalThis.EdgeRuntime?.waitUntil?.(p) }, video = daily(env('DAILY_API_KEY'));
  // Проверка видеосвязи по внутреннему ключу: пробная комната, пропуск, удаление.
  const probe = async () => { if (!video) return { video: 'off' }; const exp = new Date(Date.now() + 3e5); let url; try { url = await video.open('pmc-probe-' + Date.now(), exp); const t = await video.pass(url, 'Seller', false, exp); return { video: t ? 'ok' : 'no pass', host: new URL(url).host } } catch (e) { return { video: e.message } } finally { if (url) await video.close(url).catch(() => { }) } };
  const apis = new Map; let inner = '';
  async function ready(site) {
    if (apis.has(site)) return apis.get(site);
    const [s] = await sql`select decrypted_secret v, encode(sha256(convert_to(${name + '-mail|'} || decrypted_secret, 'UTF8')), 'hex') m from vault.decrypted_secrets where name=${key}`; if (!s) throw Error('no file key');
    inner = s.m; const api = makeApi({ sql, secret: s.v, site, translate, video, webauthn, later, mail: (type, m) => letter(s.m, type, m) }); apis.set(site, api); return api;
  }
  const out = (s, o) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  return async r => {
    if (r.method !== 'POST') return out(405, { error: 'not_found' });
    try {
      const o = r.headers.get('origin') || '', api = await ready(sites.includes(o) ? o : main), k = r.headers.get('x-tick'); if (k) { if (k !== inner) return out(404, { error: 'not_found' }); return out(200, (await r.text()).includes('"probe"') ? { ...await probe(), translate: await (await ready(main)).probe() } : await (await ready(main)).tick()) }
      const t = await r.text(); if (t.length > 6_800_000) return out(413, { error: 'passport_size' });
      return out(200, await api(JSON.parse(t), { ip: (r.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown', ua: (r.headers.get('user-agent') || '').slice(0, 300), auth: r.headers.get('x-session') || '' }));
    } catch (e) { if (e instanceof UserError) return out(e.status, { error: e.message }); console.error(name, e.message); return out(500, { error: 'server' }) }
  };
}
