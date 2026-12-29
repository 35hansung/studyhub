// 작은 ZIP 읽기/쓰기. 사진은 압축하지 않고(이미 압축된 형식) Blob 째로 이어 붙여 메모리를 아낀다.
const T = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
export function crc32(u) { let c = -1; for (let i = 0; i < u.length; i++) c = T[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
const pipe = (blob, S, kind) => new Response(blob.stream().pipeThrough(new S(kind))).blob();

export class ZipWriter {
  parts = []; dir = []; size = 0;
  async add(name, blob, compress = false) {
    const raw = new Uint8Array(await blob.arrayBuffer()), crc = crc32(raw), n = new TextEncoder().encode(name); let data = blob, method = 0;
    if (compress && typeof CompressionStream !== 'undefined') try { data = await pipe(blob, CompressionStream, 'deflate-raw'); method = 8; } catch { data = blob; }
    const h = new DataView(new ArrayBuffer(30)), put = (v, o) => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 4, method, true); v.setUint32(o + 6, 0x00210000, true); v.setUint32(o + 10, crc, true); v.setUint32(o + 14, data.size, true); v.setUint32(o + 18, blob.size, true); v.setUint16(o + 22, n.length, true); };
    h.setUint32(0, 0x04034b50, true); put(h, 4); const d = new DataView(new ArrayBuffer(46)); d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); put(d, 6); d.setUint32(42, this.size, true);
    this.dir.push(d.buffer, n); this.count = (this.count || 0) + 1; this.parts.push(h.buffer, n, data); this.size += 30 + n.length + data.size;
  }
  finish() { const size = this.dir.reduce((s, p) => s + p.byteLength, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, this.count, true); e.setUint16(10, this.count, true); e.setUint32(12, size, true); e.setUint32(16, this.size, true); return new Blob([...this.parts, ...this.dir, e.buffer], { type: 'application/zip' }); }
}
/** Map(이름 → () => Promise<Blob>) */
export async function readZip(file) {
  const bad = new Error('StudyHub 백업 파일이 아니거나 손상된 파일입니다.'), tail = new DataView(await file.slice(Math.max(0, file.size - 65557)).arrayBuffer()); let e = tail.byteLength - 22; while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw bad;
  const n = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), at = tail.getUint32(e + 16, true); if (at + size > file.size) throw bad;
  const v = new DataView(await file.slice(at, at + size).arrayBuffer()), out = new Map();
  for (let i = 0, o = 0; i < n; i++) {
    if (v.getUint32(o, true) !== 0x02014b50) throw bad; const method = v.getUint16(o + 10, true), crc = v.getUint32(o + 16, true), cs = v.getUint32(o + 20, true), nl = v.getUint16(o + 28, true), pos = v.getUint32(o + 42, true), name = new TextDecoder().decode(new Uint8Array(v.buffer, o + 46, nl));
    out.set(name, async () => { const h = new DataView(await file.slice(pos, pos + 30).arrayBuffer()), s = pos + 30 + h.getUint16(26, true) + h.getUint16(28, true); let b = file.slice(s, s + cs); if (method === 8) b = await pipe(b, DecompressionStream, 'deflate-raw'); else if (method) throw bad; if (crc32(new Uint8Array(await b.arrayBuffer())) !== crc) throw new Error('백업 파일이 손상되었습니다: ' + name); return b; });
    o += 46 + nl + v.getUint16(o + 30, true) + v.getUint16(o + 32, true);
  }
  return out;
}
