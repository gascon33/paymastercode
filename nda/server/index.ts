import postgres from 'npm:postgres@3.4.7';
import { makeApi, UserError } from './core.js';
import { mailer } from './mail.js';
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 3, idle_timeout: 20, prepare: false });
// Ссылки в письмах ведут на тот из своих адресов, с которого пришёл запрос.
const MAIN = 'https://nda.craft4sense.co', SITES = [MAIN, 'https://project-nem3r.vercel.app'];
const apis = new Map<string, any>();
async function ready(site: string) {
  if (apis.has(site)) return apis.get(site);
  const [s] = await sql`select decrypted_secret v from vault.decrypted_secrets where name='nda_file_key'`;
  if (!s) throw Error('no file key');
  const api = makeApi({ sql, secret: s.v, site, mail: mailer(Deno.env.get('RESEND_API_KEY'), Deno.env.get('NDA_FROM') || 'PayMasterCode <nda@craft4sense.co>') });
  apis.set(site, api); return api;
}
const out = (s: number, o: unknown) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
Deno.serve(async (r: Request) => {
  if (r.method !== 'POST') return out(405, { error: 'not_found' });
  try {
    const t = await r.text(); if (t.length > 6_800_000) return out(413, { error: 'passport_size' });
    const ip = (r.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown', o = r.headers.get('origin') || '';
    return out(200, await (await ready(SITES.includes(o) ? o : MAIN))(JSON.parse(t), { ip, ua: (r.headers.get('user-agent') || '').slice(0, 300), auth: r.headers.get('x-session') || '' }));
  } catch (e) {
    if (e instanceof UserError) return out(e.status, { error: e.message });
    console.error('nda', (e as Error).message); return out(500, { error: 'server' });
  }
});
