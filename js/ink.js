// 필기 그리기. 화면(solve.js)과 PDF·필기 보기가 같은 코드를 써서 모양이 항상 같다.
// 좌표와 굵기는 문제 사진 폭을 1로 둔 비율이다.
import { blobOf, loadImage, canvas, free } from './image.js';
export const HL_ALPHA = 0.38, HL_MULT = 3.2;
/** min: 화면에서 최소 0.9픽셀로 보이게 하는 굵기 */
export function seg(x, st, a, b, min) { x.strokeStyle = st.c; x.lineCap = 'round'; x.lineWidth = Math.max(st.w * (0.55 + 0.45 * (a[2] + b[2])), min); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0] + (a === b ? 1e-6 : 0), b[1]); x.stroke(); }
export function pen(x, st, min) { const P = st.p; if (P.length === 1) seg(x, st, P[0], P[0], min); for (let i = 1; i < P.length; i++) seg(x, st, P[i - 1], P[i], min); }
export function hl(x, st) { x.strokeStyle = st.c; x.lineCap = x.lineJoin = 'round'; x.lineWidth = st.w * HL_MULT; x.beginPath(); x.moveTo(st.p[0][0], st.p[0][1]); for (const p of st.p) x.lineTo(p[0] + 1e-6, p[1]); x.stroke(); }

/** 문제 사진 + 연습장 + 필기를 한 장으로 그린 캔버스 */
export async function renderSolution(item, strokes, pad, maxW = 2000) {
  const ratio = item.problems.reduce((s, p) => s + p.height / p.width, 0); let last = 0; for (const s of strokes) for (const p of s.p) if (p[1] > last) last = p[1];
  pad = Math.max(0, Math.min(pad || 0, last + 0.04 - ratio)); // 안 쓴 연습장은 뺀다
  const W = Math.floor(Math.min(maxW, Math.max(...item.problems.map((p) => p.width)), Math.sqrt(15e6 / (ratio + pad)))), [c, x] = canvas(W, W * (ratio + pad)); let y = 0;
  for (const p of item.problems) { const im = await loadImage(await blobOf(p.asset_id)), h = (W * p.height) / p.width; x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, y, W, h); im.done(); y += h; }
  const marks = strokes.filter((s) => s.t === 'hl');
  if (marks.length) { const [t, tx] = canvas(c.width, c.height, false); tx.scale(W, W); marks.forEach((s) => hl(tx, s)); x.globalAlpha = HL_ALPHA; x.drawImage(t, 0, 0); x.globalAlpha = 1; free(t); }
  x.save(); x.scale(W, W); strokes.forEach((s) => s.t !== 'hl' && pen(x, s, 0.9 / W)); x.restore();
  return c;
}
