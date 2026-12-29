// PDF 만들기. 외부 라이브러리 없이 PDF 1.4 구조를 직접 쓴다.
//  - JPEG 는 원본 바이트를 그대로 끼워 넣는다(재압축 없음). EXIF 로 누운 사진은 PDF 좌표계에서 돌린다.
//  - 결과를 Blob 조각으로 쌓으므로 사진 수백 장도 메모리에 한꺼번에 올리지 않는다.
//  - 한글 문구는 고해상도 그림으로 넣어 글꼴 없이도 어디서나 똑같이 보인다.
import { blobOf, loadImage, canvas, free, toJpeg, whiten, contentBox, jpegInfo } from './image.js';
import { renderSolution } from './ink.js';

const MM = 72 / 25.4, PAGES = { A4: [210, 297], B4: [257, 364], A3: [297, 420] }, FULL = [0, 0, 1, 1];
const ORIENT = { 2: [-1, 0, 0, 1, 1, 0], 3: [-1, 0, 0, -1, 1, 1], 4: [1, 0, 0, -1, 0, 1], 5: [0, -1, -1, 0, 1, 1], 6: [0, -1, 1, 0, 0, 1], 7: [0, 1, 1, 0, 0, 0], 8: [0, 1, -1, 0, 1, 0] };
const f = (n) => (Math.round(n * 1e4) / 1e4).toString(), LABEL = 20, GAP = 7, ITEM_GAP = 12;

class Writer {
  constructor() { this.parts = []; this.size = 0; this.at = []; this.put('%PDF-1.4\n'); this.parts.push(new Uint8Array([37, 226, 227, 207, 211, 10])); this.size += 6; }
  put(x) { const b = x instanceof Blob ? x : new TextEncoder().encode(x); this.parts.push(b); this.size += b.size ?? b.length; }
  id() { this.at.push(0); return this.at.length; }
  obj(id, dict, stream) { this.at[id - 1] = this.size; this.put(`${id} 0 obj\n`); if (stream === undefined) this.put(dict + '\n'); else { const len = stream.size ?? new TextEncoder().encode(stream).length; this.put(`<<${dict}/Length ${len}>>\nstream\n`); this.put(stream); this.put('\nendstream\n'); } this.put('endobj\n'); return id; }
  finish(root, info) { const x = this.size; this.put(`xref\n0 ${this.at.length + 1}\n0000000000 65535 f \n` + this.at.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<</Size ${this.at.length + 1}/Root ${root} 0 R/Info ${info} 0 R>>\nstartxref\n${x}\n%%EOF\n`); return new Blob(this.parts, { type: 'application/pdf' }); }
}

/** items: 문제집 항목, opts: 화면의 선택, solutionOf(item) → {strokes, pad}|null, tick(done,total) */
export async function makePdf(items, opts, solutionOf, tick = () => {}) {
  const o = { page: 'A4', landscape: false, columns: 2, quality: 'original', answers: 'none', include_solution: false, numbering: 'auto', trim: true, whiten: true, labels: true, title: '', ...opts };
  const rep = { pages: 0, items: 0, images: 0, min_dpi: null, warnings: [], bytes: 0 }, warn = (m) => { if (!rep.warnings.includes(m)) rep.warnings.push(m); };
  let [pw, ph] = (PAGES[o.page] || PAGES.A4).map((v) => v * MM); if (o.landscape) [pw, ph] = [ph, pw];
  const m = 12 * MM, gut = 8 * MM, n = o.columns === 1 ? 1 : 2, cw = (pw - 2 * m - gut * (n - 1)) / n, top = ph - m, bottom = m + 6 * MM, ch = top - bottom;
  const w = new Writer(), pagesId = w.id(), fontId = w.id(), pages = [], cache = new Map();
  let pg, col = 0, y = top;
  const newPage = () => { pg = { ops: '', res: new Map(), used: false }; pages.push(pg); col = 0; y = top; if (n === 2) pg.ops += `0.85 G 0.5 w ${f(m + cw + gut / 2)} ${f(bottom)} m ${f(m + cw + gut / 2)} ${f(top)} l S\n`; };
  const newCol = () => { if (++col >= n) newPage(); else y = top; };
  const X = () => m + col * (cw + gut);
  const embed = (blob, wd, ht, gray) => w.obj(w.id(), `/Type/XObject/Subtype/Image/Width ${wd}/Height ${ht}/ColorSpace/${gray ? 'DeviceGray' : 'DeviceRGB'}/BitsPerComponent 8/Filter/DCTDecode`, blob);
  const use = (id) => { pg.res.set('I' + id, id); return '/I' + id; };

  // ---- 글자(그림) ----
  async function words(text, size, style) {
    const k = text + size + style; if (cache.has(k)) return cache.get(k);
    const z = 5, font = `${style === 'foot' ? 400 : 600} ${size * z}px Pretendard,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif`; const [q, qx] = canvas(1, 1); qx.font = font; const tw = Math.ceil(qx.measureText(text).width) + (style === 'pill' || style === 'sub' ? 12 * z : 2 * z); free(q);
    const [c, x] = canvas(tw, Math.round(size * 1.5 * z)); x.font = font; x.textBaseline = 'middle';
    if (style === 'pill' || style === 'sub') { x.fillStyle = style === 'sub' ? '#6b6b6b' : '#2b2b2b'; x.beginPath(); const r = 4 * z; x.moveTo(r, 0); x.arcTo(tw, 0, tw, c.height, r); x.arcTo(tw, c.height, 0, c.height, r); x.arcTo(0, c.height, 0, 0, r); x.arcTo(0, 0, tw, 0, r); x.fill(); x.fillStyle = '#fff'; x.fillText(text, 6 * z, c.height * 0.53); } else { x.fillStyle = style === 'foot' ? '#777' : '#222'; x.fillText(text, z, c.height * 0.53); }
    const r = { id: embed(await toJpeg(c, 0.95), c.width, c.height), w: c.width / z, h: c.height / z }; free(c); cache.set(k, r); return r;
  }
  async function draw(text, size, style, x, yTop) { const t = await words(text, size, style); pg.ops += `q ${f(t.w)} 0 0 ${f(t.h)} ${f(x)} ${f(yTop - t.h)} cm ${use(t.id)} Do Q\n`; return t; }
  const label = async (t, sub) => { if (!o.labels || !t) return; await draw(t, sub ? 9 : 10.5, sub ? 'sub' : 'pill', X(), y); y -= LABEL; };

  // ---- 사진 ----
  async function prep(refs, tag) {
    const out = [];
    for (const r of refs) {
      const blob = await blobOf(r.asset_id); if (!blob) { warn(`${tag}: 사진을 찾을 수 없어 뺐습니다.`); continue; }
      let box = FULL; if (o.trim) { const im = await loadImage(blob); box = contentBox(im); im.done(); }
      out.push({ blob, w: r.width, h: r.height, box, tag });
    }
    return out;
  }
  const sizeOf = (im) => { const [l, t, r, b] = im.box, vw = (r - l) * im.w, vh = (b - t) * im.h; let W = cw, H = (cw * vh) / vw; const lim = ch - LABEL - 2; if (H > lim) { W = (W * lim) / H; H = lim; warn(`${im.tag}: 사진이 한 단보다 길어 줄였습니다.`); } return [W, H]; };
  async function put(im, W, H) {
    const [l, t, r, b] = im.box, dpi = ((r - l) * im.w) / (W / 72), x = X(), y0 = y - H; rep.images++; if (rep.min_dpi === null || dpi < rep.min_dpi) rep.min_dpi = dpi;
    const info = im.canvas ? null : await jpegInfo(im.blob), shrink = o.quality === 'optimized' && dpi > 310;
    if (info && !o.whiten && !shrink && info.channels !== 4) {
      const fw = W / (r - l), fh = H / (b - t), id = im.pdf || (im.pdf = embed(im.blob, info.width, info.height, info.channels === 1)), T = ORIENT[info.orientation];
      pg.ops += `q ${f(x)} ${f(y0)} ${f(W)} ${f(H)} re W n ${f(fw)} 0 0 ${f(fh)} ${f(x - l * fw)} ${f(y0 - (1 - b) * fh)} cm ${T ? T.join(' ') + ' cm ' : ''}${use(id)} Do Q\n`;
    } else {
      const src = im.canvas || (await loadImage(im.blob)), sw = (r - l) * im.w, sh = (b - t) * im.h, s = Math.min(1, shrink ? 300 / dpi : 1, Math.sqrt(16e6 / (sw * sh))), [c, cx] = canvas(sw * s, sh * s);
      cx.imageSmoothingQuality = 'high'; cx.drawImage(src, l * im.w, t * im.h, sw, sh, 0, 0, c.width, c.height); if (im.canvas) free(im.canvas); else src.done(); if (o.whiten && !im.canvas) whiten(c);
      const id = embed(await toJpeg(c, 0.92), c.width, c.height); free(c); pg.ops += `q ${f(W)} 0 0 ${f(H)} ${f(x)} ${f(y0)} cm ${use(id)} Do Q\n`;
    }
    y -= H + GAP; pg.used = true; await new Promise((res) => setTimeout(res)); // 화면이 멈추지 않게 숨 돌리기
  }
  async function place(text, imgs, sub) {
    if (!imgs.length) return; const lh = o.labels && text ? LABEL : 0, S = imgs.map(sizeOf), all = lh + S.reduce((s, [, H]) => s + H + GAP, 0);
    if (all > y - bottom && all <= ch && y !== top) newCol();
    for (let i = 0; i < imgs.length; i++) { const [W, H] = S[i]; if (H + GAP + (i ? 0 : lh) > y - bottom + GAP && y !== top) { newCol(); if (i) await label(text + ' (계속)', sub); } if (!i) await label(text, sub); await put(imgs[i], W, H); }
    y -= ITEM_GAP - GAP;
  }

  // ---- 본문 ----
  const list = items.filter((it) => { if (!it.problems.length) warn('문제 사진이 없는 문항은 뺐습니다.'); return it.problems.length; }); if (!list.length) throw new Error('PDF에 넣을 문제가 없습니다.');
  rep.items = list.length; const labels = list.map((i) => i.number_label), own = o.numbering === 'auto' && labels.every(Boolean) && new Set(labels).size === labels.length;
  if (o.numbering === 'auto' && !own) warn('번호가 겹치거나 비어 있어 1번부터 새로 매겼습니다.');
  const nameOf = (i) => { const v = own ? labels[i] : String(i + 1); return /^\d+$/.test(v) ? v + '번' : v; };
  const extras = async (it, tag) => { const out = o.answers === 'none' ? [] : await prep(it.answers, tag + ' 답지'); if (o.include_solution) { const s = await solutionOf(it); if (s) { const c = await renderSolution(it, s.strokes, s.pad); out.push({ canvas: c, w: c.width, h: c.height, box: FULL, tag: tag + ' 내 필기' }); } } return out; };
  const inline = o.answers === 'inline' || (o.answers === 'none' && o.include_solution), appendix = o.answers === 'appendix', total = list.length * (appendix ? 2 : 1); let done = 0;
  newPage();
  for (const [i, it] of list.entries()) { await place(nameOf(i), await prep(it.problems, nameOf(i))); if (inline) await place('정답과 풀이', await extras(it, nameOf(i)), true); tick(++done, total); }
  if (appendix) { let head = false; for (const [i, it] of list.entries()) { const e = await extras(it, nameOf(i)); if (e.length) { if (!head) { newPage(); await draw('정답과 해설', 15, 'head', m, y); y -= 32; head = true; } await place(nameOf(i) + ' 정답', e); } tick(++done, total); } }
  if (!pages.at(-1).used && pages.length > 1) pages.pop();

  // ---- 마무리 ----
  const kids = [];
  for (const [i, p] of pages.entries()) {
    pg = p; const t = `${i + 1} / ${pages.length}`; p.ops += `BT /F1 8 Tf 0.47 g ${f(pw / 2 - t.length * 2)} ${f(7 * MM)} Td (${t}) Tj ET\n`; if (o.title) await draw(o.title.slice(0, 60), 8, 'foot', m, 7 * MM + 9);
    const c = w.obj(w.id(), '', p.ops); kids.push(w.obj(w.id(), `<</Type/Page/Parent ${pagesId} 0 R/MediaBox[0 0 ${f(pw)} ${f(ph)}]/Contents ${c} 0 R/Resources<</Font<</F1 ${fontId} 0 R>>/XObject<<${[...p.res].map(([k, v]) => `/${k} ${v} 0 R`).join('')}>>>>>>`));
  }
  w.obj(fontId, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'); w.obj(pagesId, `<</Type/Pages/Count ${kids.length}/Kids[${kids.map((k) => k + ' 0 R').join(' ')}]>>`);
  const hex = 'FEFF' + [...(o.title || '문제집')].flatMap((c) => c.split('')).map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join(''), root = w.obj(w.id(), `<</Type/Catalog/Pages ${pagesId} 0 R>>`), info = w.obj(w.id(), `<</Title<${hex}>/Producer(StudyHub)>>`);
  const blob = w.finish(root, info); rep.pages = pages.length; rep.bytes = blob.size; if (rep.min_dpi) rep.min_dpi = Math.round(rep.min_dpi); return { blob, report: rep };
}
