import { api, h, toast } from './app.js';
import { modal, saveFile } from './common.js';
import { makePdf } from './pdfmake.js';

// 가장 최근에 필기한 풀이
async function lastInk(it) { const a = (await api(`items/${it.id}/attempts`)).attempts.find((x) => x.stroke_count); if (!a) return null; const s = await api(`attempts/${a.id}`); return { strokes: s.strokes, pad: s.pad_height }; }

export function pdfDialog(shell, { ids, title = '' }) {
  let saved = {}; try { saved = JSON.parse(localStorage.getItem('wn.pdf3') || '{}'); } catch { /* 저장소를 못 쓰는 환경 */ }
  const o = { page: 'A4', landscape: false, columns: 2, quality: 'original', answers: 'appendix', include_solution: false, numbering: 'auto', trim: true, whiten: true, labels: true, ...saved, title };
  modal('PDF 만들기', () => {
    const out = h('div');
    const seg = (key, opts) => h('div', { class: 'seg' }, opts.map(([v, t]) => h('button', { class: o[key] === v ? 'on' : '', 'aria-pressed': o[key] === v, onclick: (e) => { o[key] = v; for (const b of e.target.parentNode.children) { b.classList.toggle('on', b === e.target); b.setAttribute('aria-pressed', b === e.target); } } }, t)));
    const chk = (key, t) => h('label', { class: 'c' }, h('input', { type: 'checkbox', checked: o[key], onchange: (e) => (o[key] = e.target.checked) }), t);
    const run = async () => {
      make.disabled = true; make.textContent = '만드는 중'; out.replaceChildren();
      try { localStorage.setItem('wn.pdf3', JSON.stringify({ ...o, title: '' })); } catch { /* 무시 */ }
      try {
        const [live, away] = await Promise.all([api('items?order=number'), api('items?status=archived')]), by = new Map([...live.items, ...away.items].map((i) => [i.id, i]));
        const { blob, report: rep } = await makePdf(ids.map((i) => by.get(i)).filter(Boolean), o, lastInk, (d, t) => { make.textContent = `만드는 중 ${d}/${t}`; });
        const file = new File([blob], (o.title || '문제집').replace(/[\\/:*?"<>|]/g, ' ').trim() + '.pdf', { type: 'application/pdf' });
        out.replaceChildren(h('h2', {}, `${rep.pages}쪽짜리 PDF를 만들었습니다`), h('p', {}, `${rep.items}문항, ${(rep.bytes / 1048576).toFixed(1)}MB. ${rep.min_dpi ? `가장 흐린 사진이 ${rep.min_dpi}dpi입니다${rep.min_dpi < 150 ? ' (인쇄하면 흐릴 수 있습니다).' : '.'}` : ''}`),
          rep.warnings.map((w) => h('p', { class: 'small muted' }, w)), h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => saveFile(file) }, '저장하거나 공유하기')));
        out.scrollIntoView({ block: 'nearest' });
      } catch (e) { console.error(e); toast('PDF를 만들지 못했습니다. ' + e.message, 'error', 6000); }
      make.disabled = false; make.textContent = 'PDF 만들기';
    };
    const make = h('button', { class: 'primary', onclick: run }, 'PDF 만들기');
    return h('div', {}, h('p', { class: 'muted' }, `${ids.length}문항을 넣습니다.`),
      h('div', { class: 'opts' },
        '배치', h('div', { class: 'row' }, seg('columns', [[1, '1단'], [2, '2단']]), seg('page', [['A4', 'A4'], ['B4', 'B4'], ['A3', 'A3']]), chk('landscape', '가로로')),
        '사진', h('div', {}, chk('whiten', '그림자와 종이색을 지워 흰 바탕으로'), chk('trim', '바깥 여백 잘라내기')),
        '저장 방식', h('div', {}, seg('quality', [['original', '원본 해상도'], ['optimized', '용량 줄이기(300dpi)']])),
        '정답', h('div', { class: 'row' }, seg('answers', [['none', '빼기'], ['inline', '문제 바로 아래'], ['appendix', '맨 뒤에 모아서']]), chk('include_solution', '내 필기도 넣기')),
        '번호', h('div', {}, seg('numbering', [['auto', '원래 번호'], ['sequential', '1번부터 새로']])),
        '아래쪽 글', h('input', { type: 'text', value: o.title, placeholder: '수열 단권화', 'aria-label': '쪽 아래에 넣을 글', oninput: (e) => (o.title = e.target.value) })),
      h('div', { class: 'row end' }, make), out);
  });
}
