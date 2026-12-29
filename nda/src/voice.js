// Голосовой ввод: человек говорит, текст появляется в поле. Звук остаётся на устройстве.
const FILE = { en: 'en', ru: 'en', fr: 'fr', de: 'fr', es: 'es', zh: 'zh', ar: 'ar' }, codeOf = l => l === 'zh' ? 'zh-Hans' : l;
export const canVoice = () => !!(navigator.mediaDevices?.getUserMedia && window.AudioWorkletNode && window.WebAssembly && window.DecompressionStream && window.Worker);
export const sizeOf = l => Math.ceil(VOICE_MB[FILE[l]]);
export const join = w => w.reduce((s, q, i) => s + (i && !q.join && !/^\s/.test(q.text) && !/\s$/.test(s) ? ' ' : '') + q.text, '').trim();
let W = null, id = 0, now = null;
const worker = () => { if (!W) { W = new Worker('/a/voice-worker.js'); W.onerror = e => { e.preventDefault?.(); const n = now; kill(); n?.fail('voice') }; W.onmessage = ({ data: d }) => { if (!now) return; if (d.t === 'load') return now.load?.(d.n); if (d.id === now.id) d.t === 'error' ? now.fail(d.m) : now.got(d) } } return W };
export const kill = () => { W?.terminate(); W = null; now = null };
// raw: без шумоподавления телефона, модель учили на таком звуке. Во время звонка - наоборот, с ним.
export async function listen({ lang, raw = true, onText, onLoad, onEvents, onLost, onFail }) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: !raw, noiseSuppression: !raw, autoGainControl: true } }), ctx = new (window.AudioContext || window.webkitAudioContext)(), all = [];
  let shut = false, words = [], live = '', end = null, src, node; const off = () => { if (shut) return; shut = true; stream.getTracks().forEach(t => t.stop()); try { src?.disconnect(); node?.disconnect() } catch { } ctx.close().catch(() => { }) };
  try { await ctx.audioWorklet.addModule('/a/voice-mic.js'); src = ctx.createMediaStreamSource(stream); node = new AudioWorkletNode(ctx, 'mic'); if (ctx.state !== 'running') await ctx.resume() } catch (e) { off(); throw e }
  const w = worker(), me = now = {
    id: ++id, load: onLoad, fail: m => { off(); if (end) end.no(Error(m)); else onFail?.(m) }, got: d => {
      if (d.t === 'finish') return end?.ok(join(d.words)); for (const e of d.ev) { if (e.type === 'commit') words.push(...e.words); else if (e.type === 'replace') words = e.words; if (e.type === 'commit' || e.type === 'replace') live = ''; if (e.type === 'partial') live = join([...e.open, ...e.tail]) }
      onText?.([join(words), live].filter(Boolean).join(' ')); onEvents?.(d, words);
    }
  }, send = (k, o, move) => w.postMessage({ k, id: me.id, ...o }, move || []);
  const track = stream.getAudioTracks()[0]; track.onended = track.onmute = e => { if (!shut) onLost?.(e.type) }; track.onunmute = () => { if (!shut) onLost?.('unmute') };
  let L = lang, count = 0; send('start', { file: FILE[L], lang: codeOf(L) }); node.port.onmessage = ({ data }) => { if (shut) return; count += data.length; if (onEvents) return send('audio', { a: data }, [data.buffer]); all.push(data); send('audio', { a: data }) }; src.connect(node);
  return {
    get heard() { return count / 16000 }, track,
    setLang(l) { L = l; words = []; live = ''; me.id = ++id; send('start', { file: FILE[l], lang: codeOf(l), past: all.slice() }) },
    cancel() { off(); if (now === me) { now = null; w.postMessage({ k: 'stop' }) } },
    finish() { off(); const a = new Float32Array(all.reduce((s, c) => s + c.length, 0)); let i = 0; for (const c of all) { a.set(c, i); i += c.length } return new Promise((ok, no) => { end = { ok, no }; send('finish', { a, lang: codeOf(L) }, [a.buffer]) }).finally(() => { if (now === me) now = null }) },
  };
}
