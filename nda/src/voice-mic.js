// Микрофон в 16 кГц моно кусками по 80 мс. Пересчёт частоты взят из TinyASR (Apache 2.0).
registerProcessor('mic', class extends AudioWorkletProcessor {
  constructor() { super(); this.r = sampleRate / 16000; this.t = this.p = this.q = 0; this.o = [] }
  process([[c]]) {
    if (!c) return true; const r = this.r, n = c.length, x = new Float32Array(n);
    for (let j = 0; j < n; j++) { const a = j ? c[j - 1] : this.p, b = c[j], d = j + 1 < n ? c[j + 1] : b; x[j] = r >= 2 ? (a + b + d) / 3 : b }
    let t = this.t; while (t < n - 1) { const k = Math.floor(t), a = k < 0 ? this.q : x[k]; this.o.push(a + (x[k + 1] - a) * (t - k)); t += r }
    this.t = t - n; this.p = c[n - 1]; this.q = x[n - 1];
    if (this.o.length >= 1280) { const o = Float32Array.from(this.o); this.o = []; this.port.postMessage(o, [o.buffer]) } return true;
  }
});
