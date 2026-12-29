import { photo, lightbox, menu, datalist, patch, DIFF } from './common.js';
import { cropDialog } from './crop.js';

export default async function reviewPage(shell, el, { query }) {
  const { h, api, toast } = shell;
  const jobId = Number(query.job) || 0;
  let items = [], selected = new Set(), moving = null, only = false;
  const head = h('div', { class: 'row', style: { marginBottom: '14px' } }), list = h('div'), bar = h('div', { class: 'stick', hidden: true });
  const facets = await api('facets');

  async function load() {
    const q = new URLSearchParams({ status: 'draft', order: 'old', limit: '5000' }); if (jobId) q.set('job_id', jobId);
    items = (await api('items?' + q)).items;
    selected = new Set([...selected].filter((id) => items.some((i) => i.id === id)));
    if (!jobId) shell.badge('/review', items.length); else api('today').then((t) => shell.badge('/review', t.drafts));
    paint();
  }
  const found = (it) => [...it.problems.map((im) => [im, 'problem']), ...it.answers.map((im) => [im, 'answer'])].filter(([im]) => it.boxes[im.asset_id]).map(([im, role]) => ({ im, role, boxes: it.boxes[im.asset_id] }));
  async function splitAll() {
    const jobs = items.flatMap(found).sort((a, b) => (a.role < b.role ? 1 : a.role > b.role ? -1 : 0)); let n = 0; // 문제부터 나눠야 답지가 붙을 자리가 생긴다
    try { for (const j of jobs) { toast(`나누는 중 ${++n}/${jobs.length}`, 'info', 900); await api(`images/${j.im.id}/split`, { method: 'POST', json: { parts: j.boxes.map((b) => ({ ...b, role: j.role })) }, quiet: true }); } toast(`${jobs.length}쪽을 문항별로 나눴습니다`, 'ok'); } catch (e) { toast(e.message, 'error'); }
    load();
  }
  // 사람이 봐야 하는 이유. 없으면 빈 문자열
  function issue(it) {
    if (!it.problems.length) return '문제 사진이 없어요';
    if (found(it).length) return '여러 문항이 한 장에 있어요';
    if (it.check) return '짝이 맞는지 봐 주세요';
    return '';
  }
  async function bulk(action, ids, extra = {}) {
    await api('items/bulk', { method: 'POST', json: { ids, action, ...extra } });
    if (action === 'confirm') toast(`${ids.length}문항을 문제집에 넣었습니다`, 'ok'); if (action === 'delete') toast(`${ids.length}문항을 삭제했습니다`);
    load();
  }
  const move = async (imageId, to, role) => { await api(`images/${imageId}/move`, { method: 'POST', json: { to_item: to, role } }); moving = null; load(); };
  const set = (it, key, v) => { it[key] = v; patch(it.id, { [key]: v }).catch(() => {}); };

  function paint() {
    const pages = items.flatMap(found);
    const flagged = items.filter(issue), shown = only ? flagged : items, ok = items.filter((i) => i.problems.length);
    head.replaceChildren(h('h1', { class: 'grow', style: { margin: 0 } }, moving ? '사진을 옮길 문항을 고르세요' : items.length ? `${items.length}문항을 확인해 주세요` : '정리할 문항이 없습니다'),
      ...(moving ? [h('button', { onclick: () => { moving = null; paint(); } }, '옮기기 취소')] : items.length ? [
        flagged.length ? h('label', { class: 'c' }, h('input', { type: 'checkbox', checked: only, onchange: (e) => { only = e.target.checked; paint(); } }), `볼 필요가 있는 ${flagged.length}개만`) : '',
        h('button', { class: 'primary', disabled: !ok.length, onclick: () => (!flagged.length || confirm(`아직 확인이 필요한 ${flagged.length}문항도 함께 넣을까요?`)) && bulk('confirm', ok.map((i) => i.id)) }, `${ok.length}문항 모두 문제집에 넣기`)] : []));
    list.replaceChildren(...(items.length ? [pages.length ? h('div', { class: 'note row' }, h('p', { class: 'grow', style: { margin: 0 } }, `PDF에서 문항 번호를 찾았습니다. ${pages.length}쪽을 ${pages.reduce((s, f) => s + f.boxes.length, 0)}개로 나눌 수 있습니다.`), h('button', { class: 'primary', onclick: splitAll }, '찾은 대로 모두 나누기')) : '', h('p', { class: 'muted' }, '한 장에 문항이 여러 개 있으면 [사진 고치기]에서 문항별로 나눌 수 있습니다.'), ...shown.map(row)] : [h('div', { class: 'empty' }, h('p', {}, '사진을 넣으면 여기서 짝과 번호를 확인한 뒤 문제집에 넣습니다.'), h('a', { class: 'btn primary', href: '#/import' }, '사진 넣기'))]));
    const n = selected.size, ids = [...selected]; bar.hidden = !n;
    bar.replaceChildren(h('b', {}, `${n}문항 선택`), h('button', { class: 'link', onclick: () => { selected.clear(); paint(); } }, '선택 해제'), h('span', { class: 'grow' }),
      h('button', { onclick: () => { const v = prompt('선택한 문항의 단원'); if (v) bulk('set', ids, { fields: { unit: v } }); } }, '단원 적기'),
      h('button', { onclick: () => { const v = prompt('선택한 문항의 시험 범위'); if (v) bulk('set', ids, { fields: { exam_scope: v } }); } }, '시험 범위 적기'),
      n > 1 ? h('button', { onclick: async () => { await api('items/merge', { method: 'POST', json: { target: ids[0], sources: ids.slice(1) } }); selected.clear(); load(); } }, '한 문항으로 합치기') : '',
      h('button', { class: 'danger', onclick: () => confirm(`${n}문항을 삭제할까요? 되돌릴 수 없습니다.`) && bulk('delete', ids) }, '삭제'),
      h('button', { onclick: () => bulk('confirm', ids) }, '문제집에 넣기'));
  }

  function pic(it, im, role) {
    const boxes = it.boxes[im.asset_id] || [];
    const split = () => cropDialog(im, { role, boxes, onDone: load });
    return h('figure', { class: role === 'answer' ? 'a' : '', draggable: true, ondragstart: (e) => e.dataTransfer.setData('text/x-image', JSON.stringify({ id: im.id, role })) },
      h('figcaption', {}, role === 'answer' ? '답지' : '문제', h('button', { class: 'link small', onclick: (e) => menu(e.currentTarget, [['문항별로 나누기, 돌리기', split], [role === 'answer' ? '문제 사진으로 바꾸기' : '답지 사진으로 바꾸기', () => move(im.id, it.id, role === 'answer' ? 'problem' : 'answer')],
        ['다른 문항으로 옮기기', () => { moving = { id: im.id, role }; paint(); }], ['새 문항으로 떼어 내기', () => move(im.id, null, role)], ['사진 삭제', async () => { if (confirm('이 사진을 삭제할까요?')) { await api(`images/${im.id}`, { method: 'DELETE' }); load(); } }, 'danger']]) }, '사진 고치기')),
      photo(im, { style: { width: `min(100%, ${Math.round((230 * im.width) / im.height)}px)` }, alt: role === 'answer' ? '답지 사진' : '문제 사진', onclick: () => lightbox(im) }, true));
  }

  function row(it) {
    const why = issue(it), many = why.startsWith('여러');
    const txt = (key, label, ph, dl) => h('label', { class: 'f' }, label, h('input', { type: 'text', value: it[key] || '', placeholder: ph || '', list: dl, onchange: (e) => set(it, key, e.target.value.trim()) }));
    const isX = (e) => e.dataTransfer.types.includes('text/x-image');
    const n = h('div', { class: 'rv' + (selected.has(it.id) ? ' sel' : ''), ondragover: (e) => { if (isX(e)) { e.preventDefault(); n.classList.add('dropzone-item'); } }, ondragleave: () => n.classList.remove('dropzone-item'),
      ondrop: (e) => { n.classList.remove('dropzone-item'); if (!isX(e)) return; e.preventDefault(); const x = JSON.parse(e.dataTransfer.getData('text/x-image')); if (![...it.problems, ...it.answers].some((p) => p.id === x.id)) move(x.id, it.id, x.role); } },
      h('div', { class: 'pics' }, it.problems.map((i) => pic(it, i, 'problem')), it.answers.map((i) => pic(it, i, 'answer'))),
      h('div', { class: 'meta' },
        h('div', { class: 'row' }, h('input', { type: 'checkbox', checked: selected.has(it.id), 'aria-label': '이 문항 선택', onchange: (e) => { e.target.checked ? selected.add(it.id) : selected.delete(it.id); n.classList.toggle('sel', e.target.checked); paint(); } }), why ? h('span', { class: 'warn', }, why) : null),
        moving ? h('button', { class: 'primary', onclick: () => move(moving.id, it.id, moving.role) }, '여기로 옮기기') : null,
        many ? h('button', { class: 'primary', onclick: () => { const f = found(it)[0]; cropDialog(f.im, { role: f.role, boxes: f.boxes, onDone: load }); } }, '문항별로 나누기') : null,
        h('div', { style: { display: 'grid', gridTemplateColumns: '90px minmax(0,1fr)', gap: '8px' } }, txt('number_label', '번호'), txt('unit', '단원', '', 'dl-unit')), txt('title', '메모할 제목', '등비수열의 합 활용'),
        h('details', {}, h('summary', { class: 'small' }, '태그, 난이도, 출처'), h('div', { class: 'meta' },
          h('label', { class: 'f' }, '태그', h('input', { type: 'text', value: it.tags.join(', '), placeholder: '쉼표로 구분', onchange: (e) => set(it, 'tags', e.target.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean)) })),
          h('label', { class: 'f' }, '난이도', h('select', { onchange: (e) => set(it, 'difficulty', Number(e.target.value) || null) }, h('option', { value: '' }, '정하지 않음'), [1, 2, 3, 4, 5].map((d) => h('option', { value: d, selected: it.difficulty === d }, DIFF[d])))),
          txt('source', '출처', '', 'dl-src'), txt('exam_scope', '시험 범위', '', 'dl-scope'))),
        h('div', { class: 'row' }, h('button', { disabled: !it.problems.length, onclick: () => bulk('confirm', [it.id]) }, '문제집에 넣기'), h('button', { class: 'link danger', onclick: () => confirm('이 문항을 삭제할까요? 되돌릴 수 없습니다.') && bulk('delete', [it.id]) }, '삭제'))));
    return n;
  }
  el.append(head, list, bar, datalist('dl-unit', facets.units), datalist('dl-src', facets.sources), datalist('dl-scope', facets.scopes));
  await load();
}
