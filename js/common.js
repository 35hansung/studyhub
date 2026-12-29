import { h, api, icon, toast } from './app.js';
import { urlOf } from './image.js';

// 화면에 가까워지면 그때 저장소에서 꺼내 보여 주는 사진
const near = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { near.unobserve(e.target); show(e.target); } }, { rootMargin: '700px' });
const show = (im) => urlOf(im.dataset.id, im.dataset.small).then((u) => { im.src = u; }, () => { im.alt = '사진을 불러오지 못했습니다'; });
export function photo(p, props = {}, small = false) { const im = h('img', { alt: '', draggable: false, ...props, style: { aspectRatio: `${p.width}/${p.height}`, ...props.style } }); im.dataset.id = p.asset_id; if (small) im.dataset.small = 1; near.observe(im); return im; }
/** 파일 내보내기. 아이패드에서는 공유 시트(파일에 저장, 인쇄, 에어드롭), 컴퓨터에서는 내려받기. 취소하면 false */
export async function saveFile(file) {
  if (navigator.maxTouchPoints > 1 && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; if (e.name === 'NotAllowedError') { toast('버튼을 한 번 더 눌러 주세요'); return false; } } }
  const u = URL.createObjectURL(file), a = h('a', { href: u, download: file.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 6e4); return true;
}
export const RESULT = { correct: '맞음', partial: '부분', wrong: '틀림' };
export const DIFF = ['', '하', '중하', '중', '중상', '상'];
export const fmtDur = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const fmtDay = (iso) => new Date(iso + 'T00:00').toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
export const patch = (id, body) => api(`items/${id}`, { method: 'PATCH', json: body });
export const solveUrl = (ids) => `/solve/${ids[0]}` + (ids.length > 1 ? `?queue=${ids.join(',')}` : '');

// 색연필 채점 표시: 맞음 ○, 부분 △, 틀림 /
const MARKS = { correct: 'M38 6C20 4 6 13 6 24s14 18 28 17 25-9 24-20S44 5 30 8', partial: 'M33 6L8 40l50-2L31 5', wrong: 'M52 4C40 18 26 30 11 43' };
export function mark(result) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 64 48'); s.setAttribute('class', 'mk'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', RESULT[result]);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', MARKS[result]); s.append(p); return s;
}
export const number = (it) => h('span', { class: 'no', title: it.attempts.last_result ? `최근 결과: ${RESULT[it.attempts.last_result]}` : '아직 풀지 않음' }, (it.number_label || '?') + '.', it.attempts.last_result ? mark(it.attempts.last_result) : null);

function overlay(cls, build) {
  const back = document.activeElement;
  const el = h('div', { class: cls, role: 'dialog', 'aria-modal': 'true', tabIndex: -1, onpointerdown: (e) => { if (e.target === el) close(); } });
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  function close() { el.remove(); document.removeEventListener('keydown', onKey); window.removeEventListener('hashchange', close); if (back) back.focus(); }
  el.append(...[build(close)].flat().filter(Boolean));
  document.addEventListener('keydown', onKey); window.addEventListener('hashchange', close); document.body.append(el); el.focus();
  return close;
}
export const lightbox = (srcs) => overlay('lightbox', (close) => [h('button', { onclick: close }, '닫기'), ...[srcs].flat().map((s) => (typeof s === 'string' ? h('img', { src: s, alt: '' }) : photo(s)))]);
export const modal = (title, build) => overlay('modal-bg', (close) => h('div', { class: 'modal' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, title), h('button', { 'aria-label': '닫기', onclick: close }, icon('close'))), build(close)));

// 버튼 옆에 뜨는 메뉴. entries: [라벨, 동작] | Node | null
export function menu(anchor, entries) {
  document.querySelector('.menu')?.remove();
  const m = h('div', { class: 'menu' }, entries.filter(Boolean).map((e) => (Array.isArray(e) ? h('button', { class: e[2] || '', onclick: () => { close(); e[1](); } }, e[0]) : e)));
  const out = (e) => { if (!m.contains(e.target)) close(); };
  const onKey = (e) => e.key === 'Escape' && close();
  function close() { m.remove(); document.removeEventListener('pointerdown', out, true); document.removeEventListener('keydown', onKey); window.removeEventListener('hashchange', close); }
  document.body.append(m);
  const r = anchor.getBoundingClientRect(), fixed = document.body.classList.contains('fullscreen');
  m.style.position = 'fixed';
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 8)) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', out, true)); document.addEventListener('keydown', onKey); window.addEventListener('hashchange', close);
  if (!fixed) window.addEventListener('scroll', close, { once: true });
  return close;
}
export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export const datalist = (id, values) => h('datalist', { id }, values.map((v) => h('option', { value: v })));
