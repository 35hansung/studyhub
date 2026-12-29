// 필기 풀이 화면.
// - 필기는 벡터로 저장한다. 좌표는 문제 사진 폭을 1로 둔 비율이라 화면 크기와 무관하다.
// - 캔버스는 '화면 크기'이고 이동·확대할 때마다 보이는 획만 다시 그린다. 그래서 확대해도 선이 또렷하고,
//   문제가 아무리 길어도 iPadOS 의 캔버스 메모리 한도에 걸리지 않는다.
// - 획이 바뀔 때마다 이 기기에 저장한다. 앱이 갑자기 닫혀도 마지막 획까지 되살린다.
import { photo, fmtDur, fmtDay, menu, mark, number, RESULT, solveUrl } from './common.js';
import * as ink from './ink.js';

const WIDTHS = [0.0024, 0.004, 0.007];
const PENS = ['#1a1a1a', '#1d4ed8', '#d32f2f', '#15803d'], HLS = ['#fde047', '#86efac', '#f9a8d4', '#93c5fd'];
const { HL_ALPHA, HL_MULT, hl } = ink;
const PALM_MS = 900, MIN_S = 0.4, MAX_S = 8;

export default async function solvePage(shell, el, { params, query }) {
  const { h, icon, api, toast, go } = shell;
  const id = Number(params.id), queue = (query.queue || '').split(',').map(Number).filter(Boolean), pos = queue.indexOf(id);
  const [item, attempt, hist, { causes }] = await Promise.all([api(`items/${id}`), api(`items/${id}/attempt`), api(`items/${id}/attempts`), api('causes')]);
  if (!item.problems.length) { el.append(h('p', {}, '문제 사진이 없어 풀 수 없습니다.'), h('a', { class: 'btn', href: '#/library' }, '문제집으로')); return; }
  document.body.classList.add('fullscreen');
  const past = hist.attempts.filter((a) => a.stroke_count);

  // ---- 상태 ----
  const ratio = item.problems.reduce((s, p) => s + p.height / p.width, 0);
  const LS = 'wn.draft.' + attempt.id; let recovered = null;
  try { recovered = JSON.parse(localStorage.getItem(LS)); } catch { /* 저장소를 못 쓰는 환경 */ }
  let strokes = recovered?.strokes || attempt.strokes, pad = recovered?.pad ?? (attempt.pad_height || 0.8);
  let elapsed = Math.max(recovered?.elapsed || 0, attempt.duration_sec || 0), paused = false, grading = false, ended = false, gone = false;
  const undos = [], redos = [];
  let tool = 'pen', colors = { pen: PENS[0], hl: HLS[0] }, wi = 1, finger = false, ghost = [], ghostId = '';
  let view = { s: 1, x: 0, y: 0 }, W0 = 800, dpr = 1, cur = null, frame = 0;

  // ---- 화면 ----
  const pageEl = h('div', { class: 'page' }, item.problems.map((p) => photo(p, { alt: '문제' })), h('div', { class: 'pad' }));
  const base = h('canvas'), live = h('canvas', { style: { opacity: HL_ALPHA } }), tmp = document.createElement('canvas');
  const c = base.getContext('2d'), lc = live.getContext('2d'), tc = tmp.getContext('2d');
  const vp = h('div', { class: 'view' }, pageEl, base, live);
  const timer = h('span', { class: 'timer' }), saved = h('span', { class: 'small muted' }), panel = h('div', { class: 'panel', hidden: true });
  const tb = (content, label, fn, cls = '') => h('button', { class: cls, title: label, 'aria-label': label, onclick: fn }, content);
  const toolBtn = Object.fromEntries([['pen', 'pen', '펜'], ['hl', 'marker', '형광펜'], ['eraser', 'eraser', '지우개 (닿은 획을 지움)'], ['hand', 'hand', '화면 옮기기']].map(([t, ic, l]) => [t, tb(icon(ic), l, () => { tool = t; paintTools(); })]));
  const colorBtn = [0, 1, 2, 3].map((i) => tb(h('i'), '색 ' + (i + 1), () => { const k = tool === 'hl' ? 'hl' : 'pen'; if (tool !== 'hl') tool = 'pen'; colors[k] = (k === 'hl' ? HLS : PENS)[i]; paintTools(); }, 'sw'));
  const widthBtn = WIDTHS.map((_, i) => tb(h('i', { class: 'dot', style: { width: 5 + i * 5 + 'px', height: 5 + i * 5 + 'px' } }), ['가늘게', '보통', '굵게'][i], () => { wi = i; paintTools(); }));
  const undoB = tb(icon('undo'), '되돌리기', undo), redoB = tb(icon('redo'), '다시 하기', redo), pauseB = tb(icon('pause'), '시간 멈추기', () => { paused = !paused; paintTools(); });
  const peekB = item.answers.length ? tb('정답', '정답 보기', () => (panel.hidden || grading ? showPanel(false) : hidePanel())) : null;
  const moreB = tb(icon('more'), '더 보기', () => menu(moreB, [
    ['폭에 맞추기', fit], ['연습장 늘리기', () => setPad(pad + 0.6)], pad > 0 ? ['연습장 줄이기', () => setPad(Math.max(0, pad - 0.6))] : null,
    [finger ? '손가락으로 쓰기 끄기' : '손가락으로 쓰기 켜기', () => { finger = !finger; toast(finger ? '한 손가락으로 쓰고 두 손가락으로 옮깁니다' : '손가락은 화면을 옮기고 펜만 씁니다'); }],
    ...(ghostId ? [['이전 필기 숨기기', () => { ghost = []; ghostId = ''; draw(); }]] : past.slice(0, 4).map((a) => [`${shell.fmtDate(a.finished_at)} 필기 겹쳐 보기 (${RESULT[a.result]})`, async () => { ghost = (await api(`attempts/${a.id}`)).strokes; ghostId = a.id; draw(); }])),
    strokes.length ? ['필기 모두 지우기', () => { push({ del: strokes.map((st) => ({ i: 0, st })) }); strokes = []; changed(); draw(); }, 'danger'] : null]));
  const root = h('div', { class: 'solve' }, h('div', { class: 'tools' },
    h('div', { class: 'row' }, tb(icon('back'), '나가기', leave), number(item), queue.length > 1 ? h('span', { class: 'small muted' }, `${pos + 1}/${queue.length}`) : null, h('span', { class: 'title grow' }, item.title || item.unit), saved, timer, pauseB, h('button', { class: 'primary', onclick: () => showPanel(true) }, '채점하기')),
    h('div', { class: 'row scroll' }, Object.values(toolBtn), h('span', { class: 'sep' }), colorBtn, h('span', { class: 'sep' }), widthBtn, h('span', { class: 'sep' }), undoB, redoB, h('span', { class: 'grow' }), peekB, moreB)), vp, panel);
  el.append(root);
  function paintTools() {
    for (const [t, b] of Object.entries(toolBtn)) { b.classList.toggle('on', t === tool); b.setAttribute('aria-pressed', t === tool); }
    const pal = tool === 'hl' ? HLS : PENS, now = tool === 'hl' ? colors.hl : colors.pen;
    colorBtn.forEach((b, i) => { b.firstChild.style.background = pal[i]; b.classList.toggle('on', pal[i] === now); });
    widthBtn.forEach((b, i) => b.classList.toggle('on', i === wi));
    undoB.disabled = !undos.length; redoB.disabled = !redos.length; pauseB.replaceChildren(icon(paused ? 'play' : 'pause')); pauseB.setAttribute('aria-label', paused ? '시간 다시 재기' : '시간 멈추기');
    vp.style.cursor = tool === 'hand' ? 'grab' : 'crosshair'; timer.textContent = fmtDur(elapsed);
  }

  // ---- 배치와 그리기 ----
  const total = () => ratio + pad;
  function resize() {
    const w = vp.clientWidth, ht = vp.clientHeight; if (!w || !ht) return;
    const nw = Math.min(1100, w - 16), k = nw / W0; W0 = nw; view.x *= k; view.y *= k;
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    for (const x of [base, live, tmp]) { x.width = Math.round(w * dpr); x.height = Math.round(ht * dpr); }
    pageEl.style.width = W0 + 'px'; pageEl.lastChild.style.height = pad * W0 + 'px'; pageEl.lastChild.hidden = !pad;
    clamp(); draw();
  }
  function clamp() {
    const w = vp.clientWidth, ht = vp.clientHeight, pw = W0 * view.s, ph = total() * W0 * view.s, m = 60;
    view.x = pw <= w ? (w - pw) / 2 : Math.min(m, Math.max(w - pw - m, view.x));
    view.y = ph <= ht ? 0 : Math.min(m, Math.max(ht - ph - m, view.y));
  }
  const boxes = new WeakMap();
  function bbox(st) {
    let b = boxes.get(st); if (b && b.n === st.p.length) return b;
    b = { n: st.p.length, x0: 9, x1: -9, y0: 99, y1: -99 }; for (const [x, y] of st.p) { if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y; }
    boxes.set(st, b); return b;
  }
  const S = () => W0 * view.s * dpr;
  const place = (x) => x.setTransform(S(), 0, 0, S(), view.x * dpr, view.y * dpr); // 이후 좌표는 사진 폭=1
  const thin = () => 0.9 / S(), seg = (x, st, a, b) => ink.seg(x, st, a, b, thin()), pen = (x, st) => ink.pen(x, st, thin());
  const wipe = (x) => { x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, base.width, base.height); };
  function layer(list, alpha) {
    const y0 = -view.y / view.s / W0, y1 = y0 + vp.clientHeight / view.s / W0, x0 = -view.x / view.s / W0, x1 = x0 + vp.clientWidth / view.s / W0;
    const vis = list.filter((st) => { const b = bbox(st), m = st.w * 4; return b.y1 + m > y0 && b.y0 - m < y1 && b.x1 + m > x0 && b.x0 - m < x1; });
    const stamp = (a, sub, fn) => { if (!sub.length) return; wipe(tc); place(tc); sub.forEach((st) => fn(tc, st)); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = a; c.drawImage(tmp, 0, 0); c.globalAlpha = 1; };
    stamp(HL_ALPHA * alpha, vis.filter((s) => s.t === 'hl'), hl);
    const pens = vis.filter((s) => s.t !== 'hl'); if (alpha < 1) stamp(alpha, pens, pen); else { place(c); pens.forEach((st) => pen(c, st)); }
  }
  function drawNow() {
    frame = 0; pageEl.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.s})`; wipe(c); layer(ghost, 0.3); layer(strokes, 1);
    if (cur?.st) { if (cur.st.t === 'hl') { wipe(lc); place(lc); hl(lc, cur.st); } else { place(c); pen(c, cur.st); } }
  }
  function draw() { if (!frame) frame = requestAnimationFrame(drawNow); }
  function zoom(cx, cy, f) { const s = Math.min(MAX_S, Math.max(MIN_S, view.s * f)), k = s / view.s; view = { s, x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k }; clamp(); draw(); }
  function fit() { view.y /= view.s; view.s = 1; clamp(); draw(); }
  function setPad(v) { pad = v; pageEl.lastChild.style.height = pad * W0 + 'px'; pageEl.lastChild.hidden = !pad; clamp(); draw(); changed(); }

  // ---- 입력 ----
  const touches = new Map(); let grip = null, penAt = -1e9;
  const norm = (e) => { const r = vp.getBoundingClientRect(); return [(e.clientX - r.left - view.x) / view.s / W0, (e.clientY - r.top - view.y) / view.s / W0]; };
  const begin = (e) => {
    const erasing = tool === 'eraser' || (e.pointerType === 'pen' && (e.buttons & 32)); // 펜 뒤쪽 지우개
    cur = erasing ? { id: e.pointerId, erase: [] } : { id: e.pointerId, st: { t: tool === 'hl' ? 'hl' : 'pen', c: tool === 'hl' ? colors.hl : colors.pen, w: WIDTHS[wi], p: [] } };
    add(e);
  };
  const center = () => { const p = [...touches.values()], r = vp.getBoundingClientRect(), n = p.length; return { n, x: p.reduce((s, q) => s + q.x, 0) / n - r.left, y: p.reduce((s, q) => s + q.y, 0) / n - r.top, d: n > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 }; };
  function down(e) {
    if (ended || grading) return;
    if (e.pointerType === 'pen') { penAt = performance.now(); touches.clear(); grip = null; if (cur) drop(); } // 손바닥이 먼저 닿아 있었어도 펜이 우선
    else if (e.pointerType === 'touch' && (performance.now() - penAt < PALM_MS || (cur && cur.pen))) return;
    try { vp.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ }
    e.preventDefault();
    const pan = tool === 'hand' || (e.pointerType === 'touch' && !finger) || (e.pointerType === 'mouse' && e.button === 1);
    if (e.pointerType === 'mouse' && e.button > 1) return;
    if (e.pointerType === 'touch' || pan) { touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pan || touches.size > 1) { if (cur) drop(); grip = center(); return; } }
    begin(e); cur.pen = e.pointerType === 'pen';
  }
  function moveP(e) {
    if (e.pointerType === 'pen') penAt = performance.now();
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (grip && touches.has(e.pointerId)) { const g = center(); view.x += g.x - grip.x; view.y += g.y - grip.y; if (g.d && grip.d) zoom(g.x, g.y, g.d / grip.d); else { clamp(); draw(); } grip = g; return; }
    if (!cur || cur.id !== e.pointerId) return;
    const ev = e.getCoalescedEvents?.() || []; for (const q of ev.length ? ev : [e]) add(q);
  }
  function up(e) {
    if (e.pointerType === 'pen') penAt = performance.now();
    touches.delete(e.pointerId); if (grip) grip = touches.size ? center() : null;
    if (cur?.id === e.pointerId) finish();
  }
  function add(e) {
    const [x, y] = norm(e);
    if (cur.erase) { rub(x, y); return; }
    const st = cur.st, P = st.p, last = P[P.length - 1], raw = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
    if (last && Math.hypot(x - last[0], y - last[1]) * W0 * view.s < 0.6) return;
    const q = [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5, Math.round((last ? last[2] * 0.6 + raw * 0.4 : raw) * 100) / 100]; P.push(q); // 필압은 살짝 평균 내어 굵기가 튀지 않게
    if (st.t === 'hl') { wipe(lc); place(lc); hl(lc, st); } else if (!frame) { place(c); seg(c, st, last || q, q); }
  }
  function rub(x, y) {
    const r = 12 / view.s / W0; let hit = false;
    for (let i = strokes.length - 1; i >= 0; i--) if (near(strokes[i], x, y, r + strokes[i].w * (strokes[i].t === 'hl' ? HL_MULT : 1) / 2)) { cur.erase.push({ i, st: strokes[i] }); strokes.splice(i, 1); hit = true; }
    if (hit) draw();
  }
  function near(st, x, y, r) {
    const b = bbox(st); if (x < b.x0 - r || x > b.x1 + r || y < b.y0 - r || y > b.y1 + r) return false;
    let a = st.p[0]; for (const q of st.p) { const dx = q[0] - a[0], dy = q[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0; if (Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) <= r) return true; a = q; }
    return false;
  }
  const push = (a) => { undos.push(a); redos.length = 0; };
  function finish() { const a = cur; cur = null; if (a.st) { wipe(lc); strokes.push(a.st); push({ add: a.st }); if (a.st.t === 'hl') draw(); } else if (a.erase.length) push({ del: a.erase }); else return; changed(); paintTools(); }
  function drop() { if (cur.erase) finish(); else { cur = null; wipe(lc); draw(); } }
  const restore = (del) => { for (const d of [...del].reverse()) strokes.splice(d.i, 0, d.st); };
  function undo() { const a = undos.pop(); if (!a || cur) return; if (a.add) strokes.splice(strokes.lastIndexOf(a.add), 1); else restore(a.del); redos.push(a); draw(); changed(); paintTools(); }
  function redo() { const a = redos.pop(); if (!a || cur) return; if (a.add) strokes.push(a.add); else { const cut = new Set(a.del.map((d) => d.st)); strokes = strokes.filter((s) => !cut.has(s)); } undos.push(a); draw(); changed(); paintTools(); }
  vp.addEventListener('pointerdown', down); vp.addEventListener('pointermove', moveP); vp.addEventListener('pointerup', up); vp.addEventListener('pointercancel', up);
  vp.addEventListener('contextmenu', (e) => e.preventDefault());
  // iPadOS 는 터치 기본 동작을 막지 않으면 빠르게 쓴 짧은 획이 빠지거나 글자 선택이 시작될 수 있다.
  for (const t of ['touchstart', 'touchmove']) vp.addEventListener(t, (e) => e.preventDefault(), { passive: false });
  vp.addEventListener('wheel', (e) => { e.preventDefault(); const r = vp.getBoundingClientRect(); if (e.ctrlKey || e.metaKey) zoom(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.004)); else { view.x -= e.deltaX; view.y -= e.deltaY; clamp(); draw(); } }, { passive: false });
  const onKey = (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); } else if (mod && k === 'y') { e.preventDefault(); redo(); }
    else if (!mod && { p: 1, h: 1, e: 1 }[k]) { tool = { p: 'pen', h: 'hl', e: 'eraser' }[k]; paintTools(); }
  };
  document.addEventListener('keydown', onKey);

  // ---- 저장: 즉시 남는 임시 보관(localStorage) → 저장소(IndexedDB) ----
  let dirty = false, flight = null, saveT, localT;
  const body = () => ({ strokes, canvas_ratio: ratio, pad_height: pad, duration_sec: Math.round(elapsed) });
  const keep = () => { try { localStorage.setItem(LS, JSON.stringify({ strokes, pad, elapsed })); } catch { /* 용량 초과면 서버 저장만 */ } };
  function changed() { if (ended) return; dirty = true; clearTimeout(localT); localT = setTimeout(keep, 200); clearTimeout(saveT); saveT = setTimeout(flush, 700); }
  async function flush() {
    while (flight) await flight; if (!dirty || ended) return;
    dirty = false; clearTimeout(localT); keep(); let ok = false;
    flight = api(`attempts/${attempt.id}`, { method: 'PUT', json: body(), quiet: true }).then(() => { ok = true; }, () => { dirty = true; }); await flight; flight = null;
    if (ok) { if (!dirty) try { localStorage.removeItem(LS); } catch { /* 무시 */ } saved.textContent = '저장됨'; }
    else { saved.textContent = '저장 공간을 확인해 주세요'; clearTimeout(saveT); if (!ended && !gone) saveT = setTimeout(flush, 5000); }
  }
  let lastTick = performance.now();
  const tick = setInterval(() => { const now = performance.now(), dt = (now - lastTick) / 1000; lastTick = now; if (!paused && !grading && !document.hidden && dt < 5) { const m = Math.floor(elapsed / 15); elapsed += dt; timer.textContent = fmtDur(elapsed); if (Math.floor(elapsed / 15) !== m) changed(); } }, 1000);
  const hide = () => { if (document.hidden) { if (dirty) keep(); flush(); } }; const bye = () => dirty && keep();
  document.addEventListener('visibilitychange', hide); window.addEventListener('pagehide', bye);
  const ro = new ResizeObserver(resize); ro.observe(vp);
  async function leave() { dirty = true; await flush(); go('/library'); }

  // ---- 정답 보기와 채점 ----
  function hidePanel() { panel.hidden = true; grading = false; }
  function showPanel(grade) {
    grading = grade; if (cur) drop(); flush(); let result = null; const why = new Set();
    const answers = item.answers.length ? h('div', { class: 'ans' }, item.answers.map((a) => photo(a, { alt: '정답과 해설' }))) : grade ? h('p', { class: 'muted small' }, '답지 사진이 없는 문항입니다. 가지고 있는 답과 맞춰 보세요.') : null;
    const note = h('textarea', { placeholder: '다음에 볼 나에게 한마디', 'aria-label': '메모' }), extra = h('div', { hidden: true }, h('p', { class: 'small', style: { margin: '0 0 8px' } }, '왜 막혔나요?'), h('div', { class: 'chips' }, causes.map((x) => h('button', { onclick: (e) => { why.has(x) ? why.delete(x) : why.add(x); e.target.classList.toggle('on'); } }, x))));
    const ok = h('button', { class: 'primary', disabled: true, onclick: async () => {
      ok.disabled = true; clearTimeout(saveT); while (flight) await flight;
      try {
        const r = await api(`attempts/${attempt.id}/finish`, { method: 'POST', json: { ...body(), result, checklist: result === 'correct' ? [] : [...why], note: note.value } });
        ended = true; dirty = false; clearTimeout(localT); try { localStorage.removeItem(LS); } catch { /* 무시 */ }
        toast(`다음 복습은 ${fmtDay(r.due_on)}입니다`, 'ok'); const rest = queue.slice(pos + 1); go(pos >= 0 && rest.length ? solveUrl2(rest[0]) : '/today');
      } catch { ok.disabled = false; keep(); }
    } }, pos >= 0 && pos < queue.length - 1 ? '기록하고 다음 문제' : '기록하기');
    const marks = h('div', { class: 'marks' }, Object.entries(RESULT).map(([k, t]) => h('button', { onclick: (e) => { result = k; ok.disabled = false; extra.hidden = k === 'correct'; for (const b of marks.children) b.classList.toggle('on', b === e.currentTarget); } }, mark(k), t)));
    panel.replaceChildren(h('div', { class: 'row' }, h('h2', { class: 'grow', style: { margin: 0 } }, grade ? '답을 맞춰 보고 채점하세요' : '정답과 해설'), h('button', { onclick: hidePanel }, grade ? '더 풀기' : '닫기')), answers || '', ...(grade ? [marks, extra, h('div', { style: { margin: '10px 0' } }, note), h('div', { class: 'row end' }, ok)] : []));
    panel.hidden = false; panel.scrollTop = 0;
  }
  const solveUrl2 = (n) => `/solve/${n}?queue=${queue.join(',')}`;

  paintTools(); resize();
  if (recovered) { dirty = true; saved.textContent = '보관해 둔 필기를 되살렸습니다'; saveT = setTimeout(flush, 1500); }
  return () => {
    gone = true; clearInterval(tick); clearTimeout(saveT); clearTimeout(localT); cancelAnimationFrame(frame); ro.disconnect();
    document.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', bye);
    if (dirty && !ended) { keep(); flush(); }
    for (const x of [base, live, tmp]) x.width = x.height = 0; // iPadOS 가 캔버스 메모리를 바로 돌려받게
  };
}
