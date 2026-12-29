// PDF 넣기: 쪽마다 그림으로 바꾸고, 글자 정보가 있으면 문항 번호를 찾아 나눌 자리를 제안한다(AI 없음).
import { canvas, free, toJpeg } from './image.js';
const V = (p) => new URL('../vendor/' + p, import.meta.url).href;
let lib = null;
async function pdfjs() { if (!lib) { lib = await import('../vendor/pdf.min.js'); lib.GlobalWorkerOptions.workerSrc = V('pdf.worker.min.js'); } return lib; }

/** 쪽마다 {blob, name, boxes} 를 차례로 내놓는다 */
export async function* readPdf(file, tick = () => {}) {
  const L = await pdfjs(); let doc;
  try { doc = await L.getDocument({ data: new Uint8Array(await file.arrayBuffer()), cMapUrl: V('cmaps/'), cMapPacked: true, standardFontDataUrl: V('pdffonts/'), wasmUrl: V('wasm/'), isEvalSupported: false }).promise; }
  catch (e) { throw new Error(e?.name === 'PasswordException' ? '암호가 걸린 PDF입니다. 암호를 푼 뒤 넣어 주세요.' : 'PDF를 열 수 없습니다.'); }
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      tick(i, doc.numPages); const page = await doc.getPage(i), v1 = page.getViewport({ scale: 1 }), scale = Math.min(220 / 72, Math.sqrt(12e6 / (v1.width * v1.height))), v = page.getViewport({ scale }), [c, x] = canvas(v.width, v.height);
      await page.render({ canvas: c, canvasContext: x, viewport: v }).promise;
      let boxes = []; try { boxes = findQuestions(await runs(page, v1), inkRows(c)); } catch (e) { console.warn('문항 찾기 실패', e); }
      const blob = await toJpeg(c, 0.93); free(c); page.cleanup(); yield { blob, boxes, name: `${file.name.replace(/\.pdf$/i, '')} ${i}쪽.jpg` };
    }
  } finally { await doc.loadingTask.destroy(); }
}
async function runs(page, v) {
  const items = (await page.getTextContent()).items.filter((t) => t.str?.trim()).map((t) => { const [x, y] = v.convertToViewportPoint(t.transform[4], t.transform[5]), h = Math.hypot(t.transform[2], t.transform[3]) || t.height || 10; return { s: t.str, x, y: y - h, b: y, r: x + t.width, h }; });
  items.sort((a, b) => (Math.abs(a.b - b.b) > Math.min(a.h, b.h) * 0.5 ? a.b - b.b : a.x - b.x)); const out = [];
  for (const t of items) { const p = out.at(-1); if (p && Math.abs(p.b - t.b) < Math.min(p.h, t.h) * 0.5 && t.x - p.r < p.h * 1.2 && t.x >= p.x) { p.s += (t.x - p.r > p.h * 0.2 ? ' ' : '') + t.s; p.r = Math.max(p.r, t.r); p.y = Math.min(p.y, t.y); } else out.push({ ...t }); }
  return out.map((t) => ({ s: t.s.trim(), x: t.x / v.width, r: t.r / v.width, y: t.y / v.height, b: t.b / v.height }));
}
function inkRows(c) { // 세로 위치·좌우 절반별로 글씨가 있는지
  const w = 200, h = 600, [s, x] = canvas(w, h); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data; free(s);
  return (x0, x1, y0, y1) => { for (let y = Math.min(h, Math.floor(y1 * h)) - 1; y >= y0 * h; y--) for (let q = Math.ceil(x0 * w); q < x1 * w; q++) if (d[(y * w + q) * 4 + 1] < 215) return (y + 1) / h; return y1; };
}
const STYLES = [/^(\d{1,3})\s*[.．](?!\d)/, /^(\d{1,3})\s*번/, /^문제\s*(\d{1,3})/, /^[[【](\d{1,3})[\]】]/, /^(\d{1,3})\s*\)/];
/** 글줄에서 1, 2, 3…처럼 이어지는 문항 번호를 찾아 네모로 만든다. 2개 미만이면 빈 배열 */
export function findQuestions(lines, lastInk = (a, b, c, d) => d) {
  let best = [], split = 1;
  for (const re of STYLES) {
    const cand = lines.map((t) => ({ ...t, n: Number(t.s.match(re)?.[1]) })).filter((t) => t.n); if (cand.length < 2) continue;
    const right = cand.filter((t) => t.x > 0.42 && t.x < 0.7), left = cand.filter((t) => t.x <= 0.3), sp = right.length && left.length ? Math.min(...right.map((t) => t.x)) - 0.012 : 1;
    const seq = cand.map((t) => ({ ...t, c: t.x >= sp ? 1 : 0 })).sort((a, b) => a.c - b.c || a.y - b.y);
    // 번호가 단의 왼쪽 끝에 맞춰 서 있어야 문항이다(본문 속 '3.' 배제)
    const edge = [0, 1].map((c) => Math.min(...seq.filter((t) => t.c === c).map((t) => t.x))), ok = seq.filter((t) => t.x - edge[t.c] < 0.015);
    for (let i = 0; i < ok.length; i++) { const run = [ok[i]]; for (let j = i + 1; j < ok.length; j++) if (ok[j].n === run.at(-1).n + 1) run.push(ok[j]); if (run.length > best.length) { best = run; split = sp; } }
  }
  if (best.length < 2) return [];
  const foot = Math.min(0.975, ...lines.filter((t) => t.y > 0.9 && /^[-–—\s]*\d+\s*(\/\s*\d+)?[-–—\s]*$/.test(t.s)).map((t) => t.y - 0.005));
  const L = Math.max(0, Math.min(...lines.map((t) => t.x)) - 0.015), R = Math.min(1, Math.max(...lines.map((t) => t.r), 1 - L) + 0.015);
  // 두 단의 폭이 같다고 보고 왼쪽 단의 오른쪽 끝을 정한다(가운데 구분선이 딸려 오지 않게)
  const lx = Math.min(...lines.map((t) => t.x)), rx = split + 0.012, text = Math.max(0, ...lines.filter((t) => t.x < split - 0.05 && t.r < split).map((t) => t.r)), mid = Math.min(split - 0.004, Math.max(lx + (1 - lx - rx) + 0.012, text + 0.006));
  return best.map((t, i) => {
    const nx = best.slice(i + 1).find((q) => q.c === t.c), x0 = t.c ? split : L, x1 = split < 1 && !t.c ? mid : R, y0 = Math.max(0, t.y - 0.008), y1 = nx ? nx.y - 0.008 : foot, e = Math.min(y1, lastInk(x0 + 0.01, x1 - 0.01, y0, y1) + 0.008);
    return { number: String(t.n), x: x0, y: y0, w: x1 - x0, h: Math.max(0.03, e - y0) };
  });
}
