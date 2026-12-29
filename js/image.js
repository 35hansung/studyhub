// 사진 처리: 원본은 그대로 보관하고, 화면·PDF 에 필요한 것만 그때그때 만든다.
import * as db from './db.js';
const MAX_PX = 16e6; // iPadOS Safari 의 캔버스 한도(약 1,670만 화소) 아래

export const loadImage = (blob) => new Promise((res, rej) => {
  const url = URL.createObjectURL(blob), im = new Image();
  im.onload = () => res(Object.assign(im, { done: () => URL.revokeObjectURL(url) })); im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('사진으로 읽을 수 없는 파일입니다.')); };
  im.src = url;
});
export function canvas(w, h, paper = true) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); const x = c.getContext('2d', { willReadFrequently: false }); if (paper) { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); } return [c, x]; }
export const free = (c) => { c.width = c.height = 0; };
export const toJpeg = (c, q = 0.95) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('사진을 변환하지 못했습니다.'))), 'image/jpeg', q));

/** JPEG 머리글에서 크기·색 채널·EXIF 방향을 읽는다. JPEG 가 아니면 null */
export async function jpegInfo(blob) {
  const u = new Uint8Array(await blob.slice(0, 1 << 20).arrayBuffer()), v = new DataView(u.buffer);
  if (u[0] !== 0xff || u[1] !== 0xd8) return null;
  let orientation = 1, i = 2;
  while (i + 9 < u.length) {
    if (u[i] !== 0xff) { i++; continue; }
    const m = u[i + 1]; if (m === 0xff) { i++; continue; } if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { i += 2; continue; }
    const len = v.getUint16(i + 2);
    if (m === 0xe1 && String.fromCharCode(...u.slice(i + 4, i + 8)) === 'Exif' && i + 18 < u.length) {
      const t = i + 10, le = u[t] === 0x49, d = t + v.getUint32(t + 4, le);
      if (d + 2 <= u.length) for (let k = 0, n = v.getUint16(d, le); k < n && d + 14 + k * 12 <= u.length; k++) if (v.getUint16(d + 2 + k * 12, le) === 0x0112) { const o = v.getUint16(d + 10 + k * 12, le); if (o >= 1 && o <= 8) orientation = o; }
    }
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { width: v.getUint16(i + 7), height: v.getUint16(i + 5), channels: u[i + 9], orientation, progressive: m === 0xc2 };
    i += 2 + len;
  }
  return null;
}
export async function sha256(blob) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join(''); }

/** 사진 1장 저장. 같은 사진이면 기존 것을 돌려준다. */
export async function addImage(input, name = '') {
  let blob = new Blob([await input.arrayBuffer()], { type: input.type }); // 사진 앱이 준 임시 파일과의 연결을 끊는다
  const id = await sha256(blob), old = await db.get('assets', id); if (old) return old;
  const im = await loadImage(blob); let info = await jpegInfo(blob), w = im.naturalWidth, h = im.naturalHeight, original = true;
  const png = blob.type === 'image/png', keep = (info && info.channels !== 4) || png || blob.type === 'image/webp';
  try {
    if (!w || !h) throw new Error('사진으로 읽을 수 없는 파일입니다.');
    if (!keep) { const s = Math.min(1, Math.sqrt(MAX_PX / (w * h))), [c, x] = canvas(w * s, h * s); x.drawImage(im, 0, 0, c.width, c.height); blob = await toJpeg(c); w = c.width; h = c.height; free(c); original = false; info = await jpegInfo(blob); } // HEIC 등
    const fid = original ? id : await sha256(blob), same = original ? null : await db.get('assets', fid); if (same) return same;
    const s = Math.min(1, 600 / w), [t, x] = canvas(w * s, h * s); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, t.width, t.height); const thumb = await toJpeg(t, 0.82); free(t);
    const type = info ? 'image/jpeg' : blob.type, a = { id: fid, src: id, mime: type, ext: info ? 'jpg' : png ? 'png' : 'webp', width: w, height: h, bytes: blob.size, name: String(name).slice(0, 200), orientation: info?.orientation || 1, backed: false, created_at: new Date().toISOString() };
    await db.write([['blobs', 'put', new Blob([blob], { type }), a.id], ['thumbs', 'put', thumb, a.id], ['assets', 'put', a]]);
    return a;
  } finally { im.done(); }
}
export const blobOf = (id) => db.get('blobs', id);

const urls = new Map(); // 화면에 쓰는 임시 주소. 너무 쌓이면 오래된 것부터 버린다
export async function urlOf(id, small) {
  const k = (small ? 't' : 'f') + id; if (urls.has(k)) { const u = urls.get(k); urls.delete(k); urls.set(k, u); return u; }
  const b = (small && (await db.get('thumbs', id))) || (await blobOf(id)); if (!b) throw new Error('사진을 찾을 수 없습니다.');
  const u = URL.createObjectURL(b); urls.set(k, u);
  if (urls.size > 400) { const [o, v] = urls.entries().next().value; urls.delete(o); URL.revokeObjectURL(v); }
  return u;
}
/** 잘라 내기. box 는 비율 {x,y,w,h}, quarter 는 시계 방향 90도 횟수 */
export async function cut(asset, boxes, quarter = 0) {
  const im = await loadImage(await blobOf(asset.id)), out = [];
  try {
    for (const b of boxes) {
      const sx = b.x * im.naturalWidth, sy = b.y * im.naturalHeight, sw = Math.min(b.w, 1 - b.x) * im.naturalWidth, sh = Math.min(b.h, 1 - b.y) * im.naturalHeight;
      if (sw < 20 || sh < 20) throw new Error('네모가 너무 작습니다.');
      const s = Math.min(1, Math.sqrt(MAX_PX / (sw * sh))), dw = Math.round(sw * s), dh = Math.round(sh * s), turn = quarter % 2, [c, x] = canvas(turn ? dh : dw, turn ? dw : dh);
      x.translate(c.width / 2, c.height / 2); x.rotate((quarter * Math.PI) / 2); x.imageSmoothingQuality = 'high'; x.drawImage(im, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
      out.push(await addImage(await toJpeg(c), asset.name)); free(c);
    }
  } finally { im.done(); }
  return out;
}

// ---- 흰 바탕 만들기 -------------------------------------------------
// 종이 밝기를 사진 전체에 걸친 매끄러운 곡면(2변수 4차 다항식)으로 추정해 나눈다. 주변만 보고 추정하면
// 넓이 문제의 색칠된 영역처럼 의미 있는 음영까지 지워지므로 일부러 전역 모형을 쓴다.
const TERMS = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 5 - i; j++) TERMS.push([i, j]);
const K = TERMS.length;
function solve(M, b) { // 대칭 양의 정부호 → 부분 피벗 가우스 소거
  const n = b.length, A = M.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; const d = A[c][c] || 1e-12; for (let r = c + 1; r < n; r++) { const f = A[r][c] / d; if (f) for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; } }
  const x = Array(n).fill(0); for (let r = n - 1; r >= 0; r--) { let s = A[r][n]; for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k]; x[r] = s / (A[r][r] || 1e-12); } return x;
}
/** c(캔버스)를 제자리에서 흰 바탕으로 바꾼다. */
export function whiten(c) {
  const W = c.width, H = c.height, s = Math.min(1, 160 / Math.max(W, H)), [sc, sx] = canvas(W * s, H * s), w = sc.width, h = sc.height;
  sx.imageSmoothingQuality = 'high'; sx.drawImage(c, 0, 0, w, h); const d = sx.getImageData(0, 0, w, h).data; free(sc);
  const mx = new Float64Array(w * h * 3); // 5x5 최댓값: 글씨 획 제거
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) { let m = 0; for (let yy = Math.max(0, y - 2); yy <= Math.min(h - 1, y + 2); yy++) for (let xx = Math.max(0, x - 2); xx <= Math.min(w - 1, x + 2); xx++) { const v = d[(yy * w + xx) * 4 + k]; if (v > m) m = v; } mx[(y * w + x) * 3 + k] = m; }
  const n = w * h, B = new Float64Array(n * K), lum = new Float64Array(n), wt = new Float64Array(n).fill(1);
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) { const u = w > 1 ? (2 * x) / (w - 1) - 1 : 0, v = h > 1 ? (2 * y) / (h - 1) - 1 : 0; TERMS.forEach(([i, j], k) => { B[p * K + k] = u ** i * v ** j; }); lum[p] = (mx[p * 3] + mx[p * 3 + 1] + mx[p * 3 + 2]) / 3; }
  const fit = (f) => { const M = Array.from({ length: K }, () => Array(K).fill(0)), r = Array(K).fill(0); for (let p = 0; p < n; p++) { const q = wt[p] * wt[p], o = p * K, y = f(p); for (let a = 0; a < K; a++) { const t = q * B[o + a]; r[a] += t * y; for (let b = a; b < K; b++) M[a][b] += t * B[o + b]; } } for (let a = 0; a < K; a++) for (let b = 0; b < a; b++) M[a][b] = M[b][a]; return solve(M, r); };
  for (let it = 0; it < 12; it++) { const co = fit((p) => lum[p]); for (let p = 0; p < n; p++) { let v = 0; for (let k = 0; k < K; k++) v += co[k] * B[p * K + k]; wt[p] = lum[p] < v * 0.97 ? 0.03 : 1; } } // 어두운 곳의 영향력을 줄여 가며 종이에 맞춘다
  const co = [0, 1, 2].map((k) => fit((p) => mx[p * 3 + k])), x2 = c.getContext('2d'), U = Array.from({ length: 5 }, (_, i) => Float32Array.from({ length: W }, (_, x) => (W > 1 ? (2 * x) / (W - 1) - 1 : 0) ** i)), row = [0, 1, 2].map(() => new Float32Array(5));
  for (let y0 = 0; y0 < H; y0 += 256) { // 큰 사진도 메모리를 적게 쓰도록 띠 단위로
    const hh = Math.min(256, H - y0), img = x2.getImageData(0, y0, W, hh), a = img.data;
    for (let y = 0, o = 0; y < hh; y++) {
      const v = H > 1 ? (2 * (y + y0)) / (H - 1) - 1 : 0; for (let k = 0; k < 3; k++) { row[k].fill(0); TERMS.forEach(([i, j], t) => { row[k][i] += co[k][t] * v ** j; }); }
      for (let x = 0; x < W; x++, o += 4) for (let k = 0; k < 3; k++) { const r = row[k]; let bg = r[0] + r[1] * U[1][x] + r[2] * U[2][x] + r[3] * U[3][x] + r[4] * U[4][x]; bg = bg < 40 ? 40 : bg > 255 ? 255 : bg; a[o + k] = ((a[o + k] / bg - 0.18) / 0.74) * 255; }
    }
    x2.putImageData(img, 0, y0);
  }
}
/** 글씨가 있는 영역의 비율 [왼쪽, 위, 오른쪽, 아래]. 그늘을 글씨로 착각하지 않게 흰 바탕으로 만든 축소본에서 잰다. */
export function contentBox(im) {
  const W = im.naturalWidth || im.width, H = im.naturalHeight || im.height, s = Math.min(1, 900 / Math.max(W, H)), [c, x] = canvas(W * s, H * s); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, c.width, c.height); whiten(c);
  const w = c.width, h = c.height, d = x.getImageData(0, 0, w, h).data; free(c); let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let q = 0; q < w; q++) { const o = (y * w + q) * 4; if (d[o] * 0.299 + d[o + 1] * 0.587 + d[o + 2] * 0.114 < 200) { if (q < x0) x0 = q; if (q > x1) x1 = q; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  if (x1 < 0) return [0, 0, 1, 1];
  const b = [Math.max(0, x0 / w - 0.02), Math.max(0, y0 / h - 0.012), Math.min(1, (x1 + 1) / w + 0.02), Math.min(1, (y1 + 1) / h + 0.012)];
  return (b[2] - b[0]) * (b[3] - b[1]) > 0.97 ? [0, 0, 1, 1] : b;
}
