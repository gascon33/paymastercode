// Файлы распознавания речи TinyASR (github.com/dkaraush/tinyasr, Apache 2.0): закреплены по версии и по контрольной сумме.
// Нет GitHub - берём копию с живого сайта. Сумма не сошлась - сборка останавливается, живой сайт остаётся прежним.
import fs from 'fs'; import { createHash } from 'crypto'; import { gzipSync } from 'zlib';
const AT = 'https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/', LIVE = 'https://nda.craft4sense.co', KEEP = 'node_modules/.voice/';
const LIST = {
  wasm: ['web/tinyasr.wasm', 'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7'],
  fast: ['web/tinyasr-relaxed.wasm', '02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d'],
  vad: ['models/silero_vad.onnx.gz', '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13'],
  en: ['models/en-ru-uk.tzf.gz', '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53'],
  fr: ['models/fr-de.tzf.gz', 'bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226'],
  es: ['models/en-es-it-pt.tzf.gz', '7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20'],
  zh: ['models/zh.tzf.gz', '5c381dab6ed388ac485c957835e3fe0d67edaebf00c98163b0666dabab478eea'],
  ar: ['models/ar.tzf.gz', '5fe1ead077de58c3ad899b9ca8f25bf64797872ca8f8a380d41a8ed927e8cbb4'],
};
const sum = b => createHash('sha256').update(b).digest('hex');
export async function voiceFiles() {
  fs.mkdirSync('dist/v', { recursive: true }); fs.mkdirSync(KEEP, { recursive: true }); const files = {}, mb = {};
  for (const [k, [path, want]] of Object.entries(LIST)) {
    const url = `/v/${k}-${want.slice(0, 10)}.bin`, wasm = path.endsWith('.wasm'), kept = KEEP + want; let b = fs.existsSync(kept) ? fs.readFileSync(kept) : null;
    for (const src of [AT + path, AT + path, LIVE + url]) { if (b && sum(b) === want) break; b = null; try { const r = await fetch(src); if (r.ok) { b = Buffer.from(await r.arrayBuffer()); if (wasm && src.startsWith(LIVE)) b = (await import('zlib')).gunzipSync(b); if (sum(b) !== want) b = null } } catch (e) { console.warn('voice', src, e.message) } }
    if (!b) throw Error('voice file: ' + path); fs.writeFileSync(kept, b); const o = wasm ? gzipSync(b, { level: 9 }) : b; fs.writeFileSync('dist' + url, o); files[k] = { url, size: o.length }; mb[k] = o.length / 1e6;
  }
  fs.writeFileSync('dist/v/NOTICE.txt', 'Speech recognition: TinyASR, https://github.com/dkaraush/tinyasr, Apache License 2.0, https://www.apache.org/licenses/LICENSE-2.0\nVoice detection: Silero VAD, https://github.com/snakers4/silero-vad, MIT License\n'); return { files, mb };
}
