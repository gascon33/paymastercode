import http from 'http'; import fs from 'fs'; import path from 'path'; import postgres from 'postgres'; import { makeApi, UserError } from '../server/core.js'; import { render } from '../server/mail.js';
const sql = postgres('postgres://nda@127.0.0.1:5499/nda', { onnotice() { } }); export const mails = [];
const api = makeApi({ sql, secret: Buffer.alloc(32, 7).toString('base64'), site: 'http://localhost:8099', mail: async (type, m) => { render(type, m); mails.push([type, m.to, m.link]); fs.writeFileSync('/tmp/mails.json', JSON.stringify(mails)); if (type === 'invite') fs.writeFileSync('/tmp/mail.html', render(type, m).html); return true } });
const body = r => new Promise(ok => { let s = ''; r.on('data', c => s += c); r.on('end', () => ok(s)) });
http.createServer(async (q, r) => {
  const u = q.url.split('?')[0]; const j = (s, o) => { r.writeHead(s, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) };
  if (u === '/api/nda') { try { j(200, await api(JSON.parse(await body(q)), { ip: '127.0.0.1', ua: 't', auth: q.headers['x-session'] })) } catch (e) { if (!(e instanceof UserError)) console.error(e); j(e.status || 500, { error: e instanceof UserError ? e.message : 'server' }) } return }
  if (u === '/api/translate') { const { texts } = JSON.parse(await body(q)); return j(200, { texts: texts.map(t => 'Supply of EN590 diesel fuel, trial lot 100,000 tonnes [' + t.length + ']') }) }
  let f = path.join('dist', u === '/' ? 'index.html' : u); if (!fs.existsSync(f)) { r.writeHead(404); return r.end() } r.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
}).listen(8099, () => console.log('up'));
