// 셸: 라우터, 메뉴, DOM 도우미. 자료는 모두 이 기기에 있고, 이 앱은 어디로도 자료를 보내지 않는다.
import { call, cleanup } from './store.js';
import { write } from './db.js';
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && k !== 'list' && k !== 'form') { try { el[k] = v; } catch { el.setAttribute(k, v); } }
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(add);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  children.forEach(add);
  return el;
}
export function toast(msg, kind = 'info', ms = 3500) {
  const t = h('div', { class: `toast ${kind}` }, msg);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), ms);
}
const NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  pen: 'M4 20l1-4.5L16.5 4 20 7.5 8.5 19 4 20zM14 6.5L17.5 10',
  marker: 'M9 14l7.5-9.5 3.5 3L12.5 17M9 14l3.5 3-2 2H6zM4 21h9',
  eraser: 'M8 20l-4-4a1.5 1.5 0 010-2L14 4l6 6-10 10zM9 9l6 6M8 20h12',
  hand: 'M8 13V6a1.5 1.5 0 013 0v5V4.5a1.5 1.5 0 013 0V11V6a1.5 1.5 0 013 0v8c0 4-2 7-6 7-3 0-4.500-1.500-6-4l-2-3.500a1.500 1.500 0 012.500-1.500z',
  undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 010 12h-3', redo: 'M16 5l4 4-4 4M20 9H10a6 6 0 000 12h3',
  back: 'M15 5l-7 7 7 7', more: 'M5 12h.01M12 12h.01M19 12h.01', pause: 'M8 5v14M16 5v14', play: 'M7 5l12 7-12 7z',
  star: 'M12 4l2.500 5.200 5.700.800-4.100 4 1 5.700L12 17l-5.100 2.700 1-5.700-4.100-4 5.700-.800z', close: 'M6 6l12 12M18 6L6 18',
};

export function icon(name) {
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'ic'); svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', ICONS[name]); svg.append(p); return svg;
}

export async function api(path, opts = {}) { try { return await call(path, opts); } catch (e) { if (!opts.quiet) toast(e.message, 'error', 5000); throw e; } }

export const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isApple = /iPad|iPhone/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

const routes = [], nav = []; let cleanupPage = null, seq = 0;
export const shell = {
  h, icon, api, toast, go(path) { location.hash = '#' + path; },
  badge(path, n) { const i = nav.find((x) => x.path === path); if (i && i.count !== n) { i.count = n; drawNav(); } },
  fmtDate(iso) { return iso ? new Date(iso).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' }) : ''; },
};
function drawNav() { const cur = location.hash.slice(1).split('?')[0]; document.getElementById('nav').replaceChildren(...nav.map((n) => h('a', { href: '#' + n.path, 'aria-current': cur.startsWith(n.path) ? 'page' : null }, n.label, n.count ? h('span', { class: 'count' }, n.count) : null))); }
async function render() {
  drawNav(); const [path, qs] = (location.hash.slice(1) || '/').split('?'), query = Object.fromEntries(new URLSearchParams(qs || '')), main = document.getElementById('main'), mine = ++seq;
  if (cleanupPage) { try { cleanupPage(); } catch (e) { console.error(e); } cleanupPage = null; } document.body.classList.remove('fullscreen'); window.scrollTo(0, 0);
  const r = routes.map(([re, fn]) => [path.match(re), fn]).find(([m]) => m); if (!r) return location.replace('#/today');
  main.replaceChildren();
  try { const done = (await r[1](shell, main, { params: { id: r[0][1] }, query })) || null; if (mine === seq) cleanupPage = done; else if (done) done(); }
  catch (e) { console.error(e); if (mine === seq) main.replaceChildren(h('h1', {}, '화면을 열지 못했습니다'), h('p', {}, e.message), h('button', { onclick: () => location.reload() }, '다시 열기')); }
}
async function boot() {
  await write([['kv', 'put', new Blob(['ok']), 'probe']]); // 사진을 저장할 수 있는 환경인지 먼저 확인
  const pages = await Promise.all(['today', 'import', 'review', 'library', 'solve', 'settings'].map((n) => import(`./${n}.js`)));
  [['today', '오늘'], ['import', '사진 넣기'], ['review', '정리하기'], ['library', '문제집'], [null], ['settings', '백업과 설정']].forEach(([p, label], i) => { if (p) nav.push({ path: '/' + p, label }); routes.push([p ? new RegExp(`^/${p}/?$`) : /^\/solve\/(\d+)$/, pages[i].default]); });
  if (isApple && !standalone) document.getElementById('topbar').after(h('div', { class: 'home' }, h('a', { href: '#/settings?home=1' }, '홈 화면에 추가한 아이콘으로 열어야 자료가 안전하게 보관됩니다. 추가하는 방법 보기')));
  window.addEventListener('hashchange', render); await render();
  navigator.storage?.persist?.().catch(() => {}); // 공간이 모자라도 브라우저가 함부로 지우지 않게 부탁한다
  setTimeout(() => cleanup().catch(console.warn), 4000);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const reg = await navigator.serviceWorker.register('sw.js'); let asked = false;
    const offer = (w) => { if (!w || asked || !navigator.serviceWorker.controller) return; asked = true; document.getElementById('topbar').after(h('div', { class: 'home' }, '새 버전이 준비됐습니다. ', h('button', { class: 'link', onclick: () => w.postMessage('update') }, '지금 바꾸기'))); };
    offer(reg.waiting); reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => w.state === 'installed' && offer(w)); });
    let had = !!navigator.serviceWorker.controller; navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); had = true; });
  }
}
boot().catch((e) => { console.error(e); document.getElementById('main').replaceChildren(h('h1', {}, '앱을 시작하지 못했습니다'), h('p', {}, e.message), h('p', { class: 'muted' }, '개인정보 보호 브라우징에서는 저장할 수 없습니다. iPadOS가 오래되었다면 업데이트해 주세요.')); });
