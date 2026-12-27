// ZIP без сжатия: внутри PDF, они уже сжаты. Имена файлов в UTF-8.
const T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 });
const crc = u => { let c = ~0; for (const b of u) c = T[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0 };
export function zip(files, at = new Date()) {
  const te = new TextEncoder(), time = at.getHours() << 11 | at.getMinutes() << 5 | at.getSeconds() >> 1, day = at.getFullYear() - 1980 << 9 | at.getMonth() + 1 << 5 | at.getDate(), out = [], dir = []; let pos = 0;
  const head = (len, f) => { const b = new DataView(new ArrayBuffer(len)); f(b); return new Uint8Array(b.buffer) };
  const common = (b, o, name, data, c) => { b.setUint16(o, 0x800, true); b.setUint16(o + 4, time, true); b.setUint16(o + 6, day, true); b.setUint32(o + 8, c, true); b.setUint32(o + 12, data.length, true); b.setUint32(o + 16, data.length, true); b.setUint16(o + 20, name.length, true) };
  for (const [n, data] of files) {
    const name = te.encode(n), c = crc(data), h = head(30, b => { b.setUint32(0, 0x04034b50, true); b.setUint16(4, 20, true); common(b, 6, name, data, c) }); out.push(h, name, data);
    dir.push(head(46, b => { b.setUint32(0, 0x02014b50, true); b.setUint16(4, 20, true); b.setUint16(6, 20, true); common(b, 8, name, data, c); b.setUint32(42, pos, true) }), name); pos += h.length + name.length + data.length;
  }
  const size = dir.reduce((n, u) => n + u.length, 0); return new Blob([...out, ...dir, head(22, b => { b.setUint32(0, 0x06054b50, true); b.setUint16(8, files.length, true); b.setUint16(10, files.length, true); b.setUint32(12, size, true); b.setUint32(16, pos, true) })], { type: 'application/zip' });
}
