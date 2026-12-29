// 사진 한 장을 문항별로 나누는 화면. 드래그로 영역을 그리고, 번호가 같은 문제와 답지는 서버가 짝짓는다.
import { h, api, icon, toast } from './app.js';
import { urlOf } from './image.js';

export function cropDialog(im, { role, boxes = [], onDone }) {
  let list = boxes.map((b) => ({ ...b })), asset = im.asset_id, busy = false;
  const img = h('img', { alt: '나눌 사진', draggable: false });
  const area = h('div', { class: 'img' }, img), stage = h('div', { class: 'stage' }, area);
  const done = h('button', { class: 'primary', onclick: submit });
  const roleSel = h('div', { class: 'seg' }, [['problem', '문제'], ['answer', '답지']].map(([v, t]) => h('button', { class: v === role ? 'on' : '', onclick: (e) => { role = v; for (const b of e.target.parentNode.children) b.classList.toggle('on', b === e.target); } }, t)));
  const root = h('div', { class: 'crop', role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'top row' }, h('div', { class: 'grow' }, h('b', {}, boxes.length ? '찾은 문항이 맞는지 확인하세요' : '문항마다 네모를 그리세요'), h('div', { class: 'small' }, '번호를 맞춰 두면 같은 번호의 문제와 답지가 자동으로 짝지어집니다.')),
      roleSel, h('button', { onclick: () => rotate(270) }, '왼쪽으로 돌리기'), h('button', { onclick: () => rotate(90) }, '오른쪽으로 돌리기'), h('button', { onclick: close }, '취소'), done), stage);

  const next = () => { const last = [...list].reverse().find((b) => /^\d+$/.test(b.number || '')); return last ? String(Number(last.number) + 1) : list.length ? '' : '1'; };
  const place = (n, b) => Object.assign(n.style, { left: b.x * 100 + '%', top: b.y * 100 + '%', width: b.w * 100 + '%', height: b.h * 100 + '%' });
  function paint() {
    area.replaceChildren(img, ...list.map((b) => {
      const n = h('div', { class: 'cb' }, h('input', { type: 'text', value: b.number || '', inputMode: 'numeric', 'aria-label': '문항 번호', oninput: (e) => (b.number = e.target.value.trim()) }), h('button', { class: 'x', 'aria-label': '이 네모 지우기', onclick: () => { list = list.filter((x) => x !== b); paint(); } }, icon('close')), h('div', { class: 'r' }));
      n.box = b; place(n, b); return n;
    }));
    done.textContent = list.length ? `${list.length}문항으로 나누기` : '나누기'; done.disabled = !list.length || busy;
  }
  function fit() { const w = stage.clientWidth - 28, ht = stage.clientHeight - 28, r = Math.min(w / img.naturalWidth, ht / img.naturalHeight); if (r > 0 && isFinite(r)) { img.style.width = img.naturalWidth * r + 'px'; img.style.height = img.naturalHeight * r + 'px'; } }
  const at = (e) => { const r = area.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
  area.addEventListener('pointerdown', (e) => {
    if (e.target.closest('input,button') || busy) return;
    e.preventDefault(); document.activeElement?.blur();
    const node = e.target.closest('.cb'), [sx, sy] = at(e), resize = e.target.classList.contains('r');
    let b = node?.box, start = b && { ...b }, el = node, moved = !!node;
    try { area.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ }
    const move = (ev) => {
      const [x, y] = at(ev);
      if (!b) { if (Math.abs(x - sx) < 0.012 && Math.abs(y - sy) < 0.012) return; b = { number: next(), x: sx, y: sy, w: 0, h: 0 }; list.push(b); paint(); el = area.lastChild; moved = true; }
      if (!start) Object.assign(b, { x: Math.min(x, sx), y: Math.min(y, sy), w: Math.abs(x - sx), h: Math.abs(y - sy) });
      else if (resize) Object.assign(b, { w: Math.max(0.03, x - start.x), h: Math.max(0.02, y - start.y) });
      else Object.assign(b, { x: Math.min(1 - b.w, Math.max(0, start.x + x - sx)), y: Math.min(1 - b.h, Math.max(0, start.y + y - sy)) });
      place(el, b);
    };
    const up = () => { area.removeEventListener('pointermove', move); area.removeEventListener('pointerup', up); area.removeEventListener('pointercancel', up); if (moved && b && (b.w < 0.03 || b.h < 0.02)) list = list.filter((v) => v !== b); paint(); };
    area.addEventListener('pointermove', move); area.addEventListener('pointerup', up); area.addEventListener('pointercancel', up);
  });
  async function rotate(degrees) {
    if (list.length && !confirm('돌리면 그려 둔 네모가 지워집니다. 돌릴까요?')) return;
    const it = await api(`images/${im.id}/rotate`, { method: 'POST', json: { degrees } });
    asset = [...it.problems, ...it.answers].find((x) => x.id === im.id).asset_id; list = []; img.src = await urlOf(asset); changed = true; paint();
  }
  let changed = false;
  async function submit() {
    busy = true; paint();
    try { await api(`images/${im.id}/split`, { method: 'POST', json: { parts: list.map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h, number: b.number || '', role })) } }); toast(`${list.length}문항으로 나눴습니다`, 'ok'); changed = true; close(); }
    catch { busy = false; paint(); }
  }
  const onKey = (e) => e.key === 'Escape' && close();
  function close() { root.remove(); window.removeEventListener('resize', fit); document.removeEventListener('keydown', onKey); if (changed) onDone(); }
  img.onload = fit; window.addEventListener('resize', fit); document.addEventListener('keydown', onKey); document.body.append(root); urlOf(asset).then((u) => (img.src = u)); paint();
}
