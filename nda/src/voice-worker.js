// Распознавание речи на устройстве: TinyASR (Apache 2.0). Звук отсюда никуда не уходит, наружу отдаётся только текст.
const F = VOICE_FILES; let x = null, S = 0, M = 0, file = '', box = null, cur = 0, seen = 0, work = 0;
const mem = () => new Uint8Array(x.memory.buffer), str = p => { const m = mem(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)) };
const put = b => { const p = x.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length] }, free = ([p, n]) => x.tinyasr_dealloc(p, n), cstr = s => put(new TextEncoder().encode(s + '\0'));
const pcm = (a, f) => { const n = a.length * 4, p = x.tinyasr_alloc(n); new Float32Array(x.memory.buffer, p, a.length).set(a); try { return f(p) } finally { x.tinyasr_dealloc(p, n) } };
const failing = (n, f) => { const e = x.tinyasr_alloc(n); mem()[e] = 0; const r = f(e), t = str(e); x.tinyasr_dealloc(e, n); if (!r) throw Error(t || 'voice'); return r };
// Файл проверяется по размеру, хранится в памяти браузера и второй раз не скачивается.
async function get(k, on) {
  const { url, size } = F[k]; let c = null; try { c = await caches.open('pmc-voice'); const h = await c.match(url); if (h) { const b = await h.arrayBuffer(); if (b.byteLength === size) return b; await c.delete(url) } } catch { }
  const r = await fetch(url); if (!r.ok || !r.body) throw Error('net'); const all = new Uint8Array(size), g = r.body.getReader(); let n = 0;
  for (; ;) { const { done, value } = await g.read(); if (done) break; if (n + value.length > size) throw Error('net'); all.set(value, n); n += value.length; on?.(n / size) } if (n !== size) throw Error('net');
  try { if (c) { await c.put(url, new Response(all)); const live = new Set(Object.values(F).map(f => new URL(f.url, location.origin).href)); for (const q of await c.keys()) if (!live.has(q.url)) await c.delete(q) } } catch { } return all.buffer;
}
const open = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
// Быстрая сборка там, где браузер её понимает, иначе обычная. Результат одинаковый.
const engine = async () => { const b = await open(await get('fast')); return WebAssembly.validate(b) ? b : open(await get('wasm')) };
async function load(f) {
  if (f === file) return; drop(); const p = n => postMessage({ t: 'load', n });
  if (!x) { p(0); x = (await WebAssembly.instantiate(await engine(), { env: { now: () => performance.now() / 1000 } })).instance.exports; box = await open(await get('vad')) }
  if (M) { x.tinyasr_free(M); M = 0; file = '' } const a = put(await open(await get(f, p))), v = put(box); try { M = failing(256, e => x.tinyasr_load(a[0], a[1], v[0], v[1], e, 256)) } finally { free(a); free(v) } file = f; p(1);
}
const make = (lang, f) => { const l = cstr(lang); try { return failing(512, e => f(l[0], e, 512)) } finally { free(l) } }, drop = () => { if (S) x.tinyasr_session_free(S); S = 0 };
const push = a => { const t = performance.now(), ev = JSON.parse(str(pcm(a, p => x.tinyasr_session_push(S, p, a.length)))); work += performance.now() - t; seen += a.length / 16000; return ev };
const J = {
  async start({ file: f, lang, past }) { await load(f); drop(); seen = work = 0; S = make(lang, (l, e, n) => x.tinyasr_session_new(M, l, x.tinyasr_clock(), 1, 1, e, n)); const ev = []; for (const a of past || []) ev.push(...push(a)); return { ev } },
  // Готовый текст: вся запись ещё раз целиком, так точнее, чем на лету.
  finish({ a, lang }) {
    drop(); const h = make(lang, (l, e, n) => x.tinyasr_file_new(M, l, 0, e, n)), w = [], take = () => { for (let r; (r = x.tinyasr_file_next(h));) w.push(...JSON.parse(str(r))) };
    for (let i = 0; i < a.length; i += 80000) { const q = a.subarray(i, i + 80000); pcm(q, p => x.tinyasr_file_push(h, p, q.length)); take() } x.tinyasr_file_finish(h); take(); x.tinyasr_file_free(h); return { words: w };
  },
};
// Звук копится и обрабатывается пачкой: медленный телефон не отстаёт на каждом кусочке, а «Готово» не ждёт хвост очереди.
let line = Promise.resolve(), q = [], timer = 0;
const one = a => { const r = new Float32Array(a.reduce((s, c) => s + c.length, 0)); let i = 0; for (const c of a) { r.set(c, i); i += c.length } return r };
const task = (d, f) => line = line.then(async () => { if (d.id !== cur) return; try { const r = await f(); if (r) postMessage({ t: d.k, id: d.id, ...r }) } catch (e) { postMessage({ t: 'error', id: d.id, m: String(e?.message || e) }) } });
const pump = async id => { await task({ k: 'audio', id }, () => { if (!S || !q.length) return; const a = one(q); q = []; return { ev: push(a), seen, work } }); timer = 0; if (q.length) later(cur) }, later = id => timer ||= setTimeout(pump, 0, id);
onmessage = ({ data: d }) => {
  if (d.k === 'stop') { cur = -1; q = []; return } if (d.k === 'audio') { if (d.id === cur) { q.push(d.a); later(d.id) } return }
  if (d.k === 'start') cur = d.id; q = []; task(d, () => J[d.k](d));
};
