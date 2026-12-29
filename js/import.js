import { datalist } from './common.js';
import { importPhotos } from './store.js';
import { readPdf } from './pdfread.js';
import { natural } from './pairing.js';

const OK = /\.(jpe?g|png|webp|heic|heif|gif|bmp|tiff?|pdf)$/i, isPdf = (f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
async function dropped(dt) { // 컴퓨터에서 폴더째 끌어다 놓는 경우
  const out = [], walk = async (e) => { if (e.isFile) out.push(await new Promise((a, b) => e.file(a, b))); else { const r = e.createReader(); for (;;) { const l = await new Promise((a, b) => r.readEntries(a, b)); if (!l.length) break; for (const x of l) await walk(x); } } };
  const es = [...(dt.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean); if (es.length) for (const e of es) await walk(e); else out.push(...dt.files); return out;
}
export default async function importPage(shell, el) {
  const { h, api, toast } = shell, facets = await api('facets'), picked = { problem: [], answer: [] }; let busy = false, lock = null;
  const order = h('select', { onchange: paint }, h('option', { value: 'auto' }, '알아서'), h('option', { value: 'pick' }, '고른 순서'), h('option', { value: 'name' }, '이름 순서'));
  const inp = (ph, dl) => h('input', { type: 'text', placeholder: ph, list: dl }), src = inp('김OO 선생님 프린트 3', 'dl-src'), scope = inp('2학기 기말', 'dl-scope'), unit = inp('수열의 극한', 'dl-unit');
  const go = h('button', { class: 'primary', onclick: start }), bar = h('div', { class: 'progress', hidden: true }, h('i')), status = h('p', { class: 'muted', 'aria-live': 'polite' }), result = h('div');
  function pile(kind, title, hint) {
    const file = h('input', { type: 'file', multiple: true, hidden: true, accept: 'image/*,application/pdf,.pdf', onchange: () => { add(kind, [...file.files]); file.value = ''; } }), info = h('p', { class: 'muted' }), th = h('div', { class: 'thumbs' });
    const box = h('div', { class: 'drop' + (kind === 'answer' ? ' a' : '') }, h('h2', {}, title), info, h('div', { class: 'row', style: { justifyContent: 'center' } }, h('button', { class: kind === 'problem' ? 'primary' : '', onclick: () => file.click() }, '고르기'), h('button', { class: 'link clear', onclick: () => { picked[kind] = []; paint(); } }, '비우기')), file, th);
    for (const t of ['dragenter', 'dragover']) box.addEventListener(t, (e) => { e.preventDefault(); box.classList.add('over'); }); for (const t of ['dragleave', 'drop']) box.addEventListener(t, (e) => { e.preventDefault(); box.classList.remove('over'); }); box.addEventListener('drop', async (e) => add(kind, await dropped(e.dataTransfer)));
    box.paint = () => { const L = picked[kind]; info.textContent = L.length ? `${L.length}개, ${(L.reduce((s, f) => s + f.size, 0) / 1048576).toFixed(1)}MB` : hint; box.querySelector('.clear').hidden = !L.length || busy; th.replaceChildren(...L.slice(0, 8).map((f) => (isPdf(f) ? h('span', { class: 'tag' }, f.name) : h('img', { src: URL.createObjectURL(f), alt: '', onload: (e) => URL.revokeObjectURL(e.target.src) }))), L.length > 8 ? h('span', { class: 'small muted' }, `외 ${L.length - 8}개`) : ''); };
    return box;
  }
  const piles = [pile('problem', '문제', '사진 여러 장이나 PDF를 고르세요'), pile('answer', '답지와 해설', '없으면 비워 두세요')];
  function add(kind, files) { if (busy) return; const ok = files.filter((f) => f.type.startsWith('image/') || isPdf(f) || OK.test(f.name)); if (ok.length < files.length) toast(`사진이나 PDF가 아닌 파일 ${files.length - ok.length}개는 뺐습니다`); picked[kind].push(...ok); result.replaceChildren(); paint(); }
  function sorted(L) { const names = new Set(L.map((f) => f.name)), by = order.value === 'auto' ? (names.size === L.length ? 'name' : 'pick') : order.value; return by === 'name' ? [...L].sort((a, b) => natural(a.name, b.name)) : L; }
  function paint() { const n = picked.problem.length + picked.answer.length; piles.forEach((p) => p.paint()); go.disabled = busy || !n; go.textContent = busy ? '넣는 중' : '넣기'; }
  async function* entries(report) {
    const jobs = [...sorted(picked.problem).map((f) => [f, 'problem']), ...sorted(picked.answer).map((f) => [f, 'answer'])]; let k = 0;
    for (const [f, kind] of jobs) {
      bar.firstChild.style.width = (k++ / jobs.length) * 100 + '%'; status.textContent = `${k}/${jobs.length} ${f.name}`;
      if (!isPdf(f)) { yield { blob: f, name: f.name, kind }; continue; }
      try { for await (const p of readPdf(f, (i, t) => { status.textContent = `${f.name} ${i}/${t}쪽`; bar.firstChild.style.width = ((k - 1 + i / t) / jobs.length) * 100 + '%'; })) yield { ...p, kind, page: true }; } catch (e) { report.push({ name: f.name, error: e.message }); }
    }
  }
  async function start() {
    busy = true; paint(); bar.hidden = false; const extra = []; try { lock = await navigator.wakeLock?.request('screen'); } catch { /* 없어도 된다 */ }
    try {
      const r = await importPhotos(entries(extra), { source: src.value.trim(), exam_scope: scope.value.trim(), unit: unit.value.trim() }), errors = [...extra, ...r.errors]; picked.problem = []; picked.answer = [];
      shell.badge('/review', (await api('today')).drafts); status.textContent = '';
      result.replaceChildren(h('section', { style: { marginTop: '26px' } }, h('h2', {}, r.items ? `${r.items}개를 넣었습니다` : '새로 넣은 문제가 없습니다'), r.duplicates ? h('p', {}, `이미 있는 사진 ${r.duplicates}장은 건너뛰었습니다.`) : null, errors.length ? h('details', { open: !r.items }, h('summary', {}, `넣지 못한 파일 ${errors.length}개`), h('ul', {}, errors.map((e) => h('li', {}, `${e.name}: ${e.error}`)))) : null, r.items ? h('a', { class: 'btn primary', href: '#/review?job=' + r.job }, '짝과 번호 확인하기') : null));
    } catch (e) { console.error(e); status.textContent = ''; toast('넣지 못했습니다. ' + e.message, 'error', 7000); }
    busy = false; bar.hidden = true; lock?.release?.(); paint();
  }
  el.append(h('h1', {}, '사진 넣기'), h('div', { class: 'piles' }, piles), h('div', { class: 'fields' }, h('label', { class: 'f' }, '출처', src), h('label', { class: 'f' }, '시험 범위', scope), h('label', { class: 'f' }, '단원', unit), h('label', { class: 'f' }, '순서', order)),
    h('p', { class: 'small muted' }, '문제와 답지의 장수가 같으면 순서대로 짝짓습니다. 다르면 다음 화면에서 문항별로 나눌 때 번호가 같은 것끼리 붙습니다.'), h('div', { class: 'row' }, go), status, bar, result, datalist('dl-src', facets.sources), datalist('dl-scope', facets.scopes), datalist('dl-unit', facets.units));
  paint();
  return () => lock?.release?.();
}
