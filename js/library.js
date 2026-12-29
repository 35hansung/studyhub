import { photo, lightbox, modal, menu, number, patch, solveUrl, fmtDur, fmtDay, debounce, RESULT, DIFF } from './common.js';
import { pdfDialog } from './pdf.js';
import { renderSolution } from './ink.js';
import { toJpeg } from './image.js';

const PAGE = 60;
export default async function libraryPage(shell, el) {
  const { h, icon, api, toast, go } = shell;
  let F = {}; try { F = JSON.parse(sessionStorage.getItem('wn.filter') || '{}'); } catch { /* 무시 */ }
  let items = [], total = 0, shownN = PAGE, seq = 0, facets = await api('facets');
  const selected = new Set();
  const sheet = h('div', { class: 'sheet' }), more = h('div', { style: { padding: '18px 0' } }), bar = h('div', { class: 'stick', hidden: true }), title = h('h1', { class: 'grow', style: { margin: 0 } }), filters = h('div', { class: 'row', style: { margin: '14px 0', alignItems: 'flex-end' } });
  const status = () => (F.archived ? 'archived' : 'confirmed');
  const apply = (k, v) => { F[k] = v; try { sessionStorage.setItem('wn.filter', JSON.stringify(F)); } catch { /* 무시 */ } load(); };
  const keys = ['q', 'tag', 'unit', 'source', 'difficulty', 'result', 'order'];

  async function load() {
    const my = ++seq, q = new URLSearchParams({ status: status(), limit: '5000', order: 'number' }); for (const k of keys) if (F[k]) q.set(k, F[k]); if (F.starred) q.set('starred', 'true');
    const r = await api('items?' + q); if (my !== seq) return; // 늦게 온 이전 검색 결과는 버린다
    items = r.items; total = r.total; shownN = PAGE;
    for (const id of [...selected]) if (!items.some((i) => i.id === id)) selected.delete(id);
    paint();
  }
  const sel = (key, label, opts, all = '전체') => h('label', { class: 'f' }, label, h('select', { onchange: (e) => apply(key, e.target.value) }, all ? h('option', { value: '' }, all) : null, opts.map(([v, t]) => h('option', { value: v, selected: String(F[key] || '') === String(v) }, t))));
  function paintFilters() {
    filters.replaceChildren(h('label', { class: 'f grow', style: { minWidth: '180px' } }, '찾기', h('input', { type: 'search', value: F.q || '', placeholder: '제목, 메모, 출처, 번호', oninput: debounce((e) => apply('q', e.target.value.trim()), 250) })),
      sel('unit', '단원', facets.units.map((u) => [u, u])), sel('result', '최근 결과', [['never', '안 푼 문제'], ['wrong', '틀림'], ['partial', '부분'], ['correct', '맞음']]), sel('source', '출처', facets.sources.map((u) => [u, u])),
      facets.tags.length ? sel('tag', '태그', facets.tags.map((t) => [t.name, `${t.name} (${t.count})`])) : '', sel('difficulty', '난이도', [1, 2, 3, 4, 5].map((d) => [d, DIFF[d]])),
      sel('order', '순서', [['', '출처와 번호 순'], ['new', '최근 넣은 순'], ['old', '먼저 넣은 순'], ['difficulty', '어려운 순']], null),
      h('label', { class: 'c' }, h('input', { type: 'checkbox', checked: !!F.starred, onchange: (e) => apply('starred', e.target.checked) }), '별표'), h('label', { class: 'c' }, h('input', { type: 'checkbox', checked: !!F.archived, onchange: (e) => apply('archived', e.target.checked) }), '빼 둔 문제'));
  }
  function q(it) {
    const n = h('div', { class: 'q' + (selected.has(it.id) ? ' sel' : '') }, h('div', { class: 'row' }, number(it), h('span', { class: 'grow small muted' }, it.unit || it.source),
      h('button', { class: 'link', 'aria-label': it.starred ? '별표 떼기' : '별표 붙이기', style: { color: it.starred ? 'var(--ink)' : 'var(--line)' }, onclick: async () => { await patch(it.id, { starred: !it.starred }); load(); } }, (() => { const i = icon('star'); if (it.starred) i.style.fill = 'var(--hl)'; return i; })()),
      h('input', { type: 'checkbox', checked: selected.has(it.id), 'aria-label': '이 문항 선택', onchange: (e) => { e.target.checked ? selected.add(it.id) : selected.delete(it.id); n.classList.toggle('sel', e.target.checked); paintBar(); } })),
      h('button', { class: 'pic', 'aria-label': '자세히 보기', onclick: () => open(it.id) }, it.problems[0] ? photo(it.problems[0], { class: 'pic' }, true) : '사진 없음'),
      it.title ? h('div', {}, it.title) : null, it.tags.length ? h('div', { class: 'row', style: { gap: '5px' } }, it.tags.map((t) => h('button', { class: 'tag', onclick: () => { apply('tag', t); paintFilters(); } }, '#' + t))) : null,
      h('div', { class: 'row' }, h('button', { class: 'sm', onclick: () => go(solveUrl([it.id])) }, it.attempts.count ? '다시 풀기' : '풀기'), h('span', { class: 'small muted' }, it.due_on ? `다음 복습 ${fmtDay(it.due_on)}` : '')));
    return n;
  }
  function paint() {
    title.textContent = F.archived ? `빼 둔 문제 ${total}문항` : `문제집 ${total}문항`;
    const filtered = keys.some((k) => k !== 'order' && F[k]) || F.starred;
    sheet.hidden = !items.length; sheet.replaceChildren(...items.slice(0, shownN).map(q));
    more.replaceChildren(!items.length ? h('div', { class: 'empty' }, filtered ? [h('p', {}, '조건에 맞는 문제가 없습니다.'), h('button', { onclick: () => { F = { archived: F.archived }; paintFilters(); apply('q', ''); } }, '조건 지우기')] : F.archived ? h('p', {}, '빼 둔 문제가 없습니다.') : [h('p', {}, '정리하기에서 확인을 마친 문항이 여기에 쌓입니다.'), h('a', { class: 'btn primary', href: '#/import' }, '사진 넣기')])
      : items.length > shownN ? h('button', { onclick: () => { shownN += PAGE; paint(); } }, `${items.length - shownN}문항 더 보기`) : '');
    paintBar();
  }
  function paintBar() {
    const n = selected.size, ids = items.filter((i) => selected.has(i.id)).map((i) => i.id); bar.hidden = !n;
    const bulk = async (action, extra) => { await api('items/bulk', { method: 'POST', json: { ids, action, ...extra } }); selected.clear(); facets = await api('facets'); paintFilters(); load(); };
    bar.replaceChildren(h('b', {}, `${n}문항 선택`), h('button', { class: 'link', onclick: () => { items.forEach((i) => selected.add(i.id)); paint(); } }, '전체 선택'), h('button', { class: 'link', onclick: () => { selected.clear(); paint(); } }, '선택 해제'), h('span', { class: 'grow' }),
      h('button', { onclick: () => { const t = prompt('붙일 태그 (쉼표로 여러 개)'); if (t) bulk('add_tags', { tags: t.split(/[,，]/).map((s) => s.trim()).filter(Boolean) }); } }, '태그 붙이기'), h('button', { onclick: () => { const v = prompt('시험 범위'); if (v) bulk('set', { fields: { exam_scope: v } }); } }, '시험 범위 적기'),
      h('button', { onclick: () => bulk(F.archived ? 'unarchive' : 'archive') }, F.archived ? '문제집에 되돌리기' : '문제집에서 빼 두기'), h('button', { onclick: () => pdfDialog(shell, { ids }) }, 'PDF 만들기'), h('button', { onclick: () => go(solveUrl(ids)) }, '이어서 풀기'));
  }

  async function open(id) {
    const [it, hist] = await Promise.all([api(`items/${id}`), api(`items/${id}/attempts`)]);
    let edited = false; const save = (k) => async (e) => { await patch(id, { [k]: k === 'tags' ? e.target.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean) : e.target.value }); edited = true; load(); };
    const f = (k, label, v = it[k]) => h('label', { class: 'f' }, label, h('input', { type: 'text', value: v || '', onchange: save(k) }));
    const close = modal(`${it.number_label ? it.number_label + '번 ' : ''}${it.title}` || '문제', (shut) => h('div', {},
      it.problems.map((p) => photo(p, { class: 'big', alt: '문제 사진' })),
      it.answers.length ? h('details', {}, h('summary', {}, '정답과 해설 보기'), it.answers.map((p) => photo(p, { class: 'big', alt: '답지 사진' }))) : null,
      h('div', { class: 'row', style: { margin: '12px 0 20px' } }, h('button', { class: 'primary', onclick: () => go(solveUrl([id])) }, hist.attempts.length ? '다시 풀기' : '풀기'), it.due_on ? h('span', { class: 'muted' }, `다음 복습은 ${fmtDay(it.due_on)}입니다.`) : null),
      hist.attempts.length ? [h('h2', {}, `풀이 기록 ${hist.attempts.length}번`), h('table', {}, hist.attempts.map((a) => h('tr', {}, h('td', {}, shell.fmtDate(a.finished_at)), h('td', {}, h('b', {}, RESULT[a.result])), h('td', {}, fmtDur(a.duration_sec)), h('td', { class: 'small' }, [...a.checklist, a.note].filter(Boolean).join(', ')),
        h('td', {}, a.stroke_count ? h('button', { class: 'link', onclick: async () => { const s = await api(`attempts/${a.id}`), c = await renderSolution(it, s.strokes, s.pad_height), b = await toJpeg(c, 0.92); c.width = 0; lightbox(URL.createObjectURL(b)); } }, '필기 보기') : null), h('td', {}, h('button', { class: 'link danger', onclick: async () => { if (confirm('이 풀이 기록을 삭제할까요? 복습 날짜도 다시 계산됩니다.')) { await api(`attempts/${a.id}`, { method: 'DELETE' }); shut(); load(); open(id); } } }, '삭제')))))] : null,
      h('details', { style: { marginTop: '14px' } }, h('summary', {}, '정보 고치기'), h('div', { class: 'fields' }, f('number_label', '번호'), f('title', '제목'), f('unit', '단원'), f('source', '출처'), f('exam_scope', '시험 범위'), f('tags', '태그', it.tags.join(', ')),
        h('label', { class: 'f' }, '난이도', h('select', { onchange: save('difficulty') }, h('option', { value: '' }, '정하지 않음'), [1, 2, 3, 4, 5].map((d) => h('option', { value: d, selected: it.difficulty === d }, DIFF[d]))))), h('label', { class: 'f' }, '메모', h('textarea', { value: it.notes, onchange: save('notes') })),
        h('button', { class: 'link danger', onclick: async () => { if (confirm('이 문항과 풀이 기록을 모두 삭제할까요? 되돌릴 수 없습니다.')) { await api(`items/${id}`, { method: 'DELETE' }); shut(); load(); } } }, '문항 삭제')))); return close;
  }
  el.append(h('div', { class: 'row' }, title, h('button', { onclick: () => items.length ? pdfDialog(shell, { ids: items.map((i) => i.id) }) : toast('넣을 문제가 없습니다') }, '보이는 문제로 PDF 만들기')), filters, sheet, more, bar);
  paintFilters(); await load();
}
