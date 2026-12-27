import postgres from 'npm:postgres@3.4.7';
import { mailer } from './mail.js';
// Internal function: letters only. Called by the nda function with a key derived from the vault.
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 1, idle_timeout: 20, prepare: false });
let expected: Promise<string> | null = null;
const key = () => expected ??= (async () => {
  const [s] = await sql`select encode(sha256(convert_to('nda-mail|' || decrypted_secret, 'UTF8')), 'hex') v from vault.decrypted_secrets where name='nda_file_key'`;
  if (!s) throw Error('no key'); return s.v;
})().catch(e => { expected = null; throw e });
const send = mailer(Deno.env.get('RESEND_API_KEY'), Deno.env.get('NDA_FROM') || 'PayMasterCode <nda@craft4sense.co>');
const out = (s: number, o: unknown) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });
Deno.serve(async (r: Request) => {
  try {
    if (r.method !== 'POST' || r.headers.get('x-internal') !== await key()) return out(404, { error: 'not_found' });
    const { type, m } = await r.json(); return out(200, { sent: await send(type, m) });
  } catch (e) { console.error('nda-mail', (e as Error).message); return out(502, { error: 'mail' }) }
});
