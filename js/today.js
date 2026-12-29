import { photo, number, modal, solveUrl, fmtDay } from './common.js';
import { pdfDialog } from './pdf.js';
import { backupNudge } from './settings.js';

export default async function todayPage(shell, el) {
  const { h, api, go, toast } = shell;
  const [t, facets] = await Promise.all([api('today'), api('facets')]);
  const reload = () => { el.replaceChildren(); todayPage(shell, el); };
  shell.badge('/today', t.due.length); shell.badge('/review', t.drafts); const nudge = await backupNudge(h);

  const hero = !t.total
    ? h('div', { class: 'empty' }, h('h1', {}, t.drafts ? '사진을 정리하면 문제집이 됩니다' : '첫 문제를 넣어 보세요'),
      h('p', {}, t.drafts ? `정리를 기다리는 문항이 ${t.drafts}개 있습니다. 짝이 맞는지 확인하고 문제집에 넣어 주세요.` : '프린트나 기출 사진, PDF를 한꺼번에 넣으면 문항별로 정리됩니다. 풀고 채점하면 언제 다시 풀지 여기에 나타납니다.'),
      h('a', { class: 'btn primary', href: t.drafts ? '#/review' : '#/import' }, t.drafts ? '정리하기' : '사진 넣기'))
    : h('div', {}, h('h1', {}, t.due.length ? `오늘 다시 풀 문제가 ${t.due.length}개 있어요` : '오늘 다시 풀 문제는 없어요'),
      h('div', { class: 'row', style: { marginBottom: '18px' } },
        t.due.length ? h('button', { class: 'primary', onclick: () => go(solveUrl(t.due.map((i) => i.id))) }, '복습 시작') : null,
        t.new_ids.length ? h('button', { class: t.due.length ? '' : 'primary', onclick: () => go(solveUrl(t.new_ids)) }, `안 푼 문제 ${t.new_ids.length}개 풀기`) : null),
      t.due.length ? h('div', { class: 'sheet' }, t.due.slice(0, 12).map((it) => h('div', { class: 'q' }, h('div', { class: 'row' }, number(it), h('span', { class: 'small muted grow' }, it.source || it.unit)),
        h('button', { class: 'pic', onclick: () => go(solveUrl([it.id])) }, it.problems[0] ? photo(it.problems[0], { class: 'pic', alt: it.title || '문제 사진' }, true) : null)))) : null,
      t.due.length > 12 ? h('p', { class: 'muted', style: { marginTop: '10px' } }, `외 ${t.due.length - 12}개`) : null);

  function examDialog(e) {
    modal(e ? '시험 고치기' : '시험 추가', (close) => {
      const name = h('input', { type: 'text', value: e?.name || '', placeholder: '1학기 중간고사' });
      const day = h('input', { type: 'date', value: e?.date || '' });
      const scope = h('select', {}, h('option', { value: '' }, '문제집 전체'), [...new Set([...facets.scopes, e?.scope].filter(Boolean))].map((s) => h('option', { value: s, selected: e?.scope === s }, s)));
      const save = async () => { await api('exams' + (e ? '/' + e.id : ''), { method: e ? 'PUT' : 'POST', json: { name: name.value, date: day.value, scope: scope.value } }); close(); reload(); };
      return h('div', {}, h('div', { class: 'fields' }, h('label', { class: 'f' }, '이름', name), h('label', { class: 'f' }, '날짜', day), h('label', { class: 'f' }, '시험 범위', scope)),
        h('p', { class: 'small muted' }, '사진을 넣을 때 적은 시험 범위로 고릅니다. 시험 전날까지 아직 덜 익힌 문제가 한 번 더 나오도록 복습이 당겨집니다.'),
        h('div', { class: 'row end' }, e ? h('button', { class: 'danger', onclick: async () => { if (confirm(`${e.name} 일정을 삭제할까요? 문제는 그대로 남습니다.`)) { await api('exams/' + e.id, { method: 'DELETE' }); close(); reload(); } } }, '삭제') : null, h('button', { class: 'primary', onclick: save }, '저장')));
    });
  }
  const exam = (e) => h('div', { class: 'exam' },
    h('div', { class: 'row' }, h('span', { class: 'dday' }, e.dday ? `D-${e.dday}` : 'D-Day'), h('div', { class: 'grow' }, h('b', {}, e.name), h('div', { class: 'small muted' }, fmtDay(e.date) + (e.scope ? ` ${e.scope}` : ''))), h('button', { class: 'link small', onclick: () => examDialog(e) }, '고치기')),
    e.total ? [h('div', { class: 'bar' }, h('i', { style: { width: (e.mastered / e.total) * 100 + '%' } })),
      h('p', { class: 'small' }, `${e.total}문항 중 ${e.mastered}문항을 두 번 연속 맞혔습니다.`),
      e.final_ids.length ? h('div', { class: 'row' }, h('button', { class: 'sm', onclick: () => go(solveUrl(e.final_ids)) }, `남은 ${e.final_ids.length}문항 풀기`), h('button', { class: 'sm', onclick: () => pdfDialog(shell, { ids: e.final_ids, title: e.name + ' 직전 정리' }) }, 'PDF로 뽑기')) : null]
      : h('p', { class: 'small muted' }, '이 범위의 문제가 아직 없습니다.'));

  if (nudge) el.append(nudge);
  el.append(h('div', { class: 'today' }, hero, h('aside', {},
    h('section', {}, h('div', { class: 'row' }, h('h2', { class: 'grow', style: { margin: 0 } }, '시험'), h('button', { class: 'link', onclick: () => examDialog() }, '시험 추가')), t.exams.length ? t.exams.map(exam) : h('p', { class: 'muted small', style: { marginTop: '8px' } }, '시험 날짜를 넣으면 그때까지 덜 익힌 문제만 모아 드립니다.')),
    t.total ? h('section', {}, h('h2', {}, '앞으로 7일 복습'), h('div', { class: 'week' }, t.upcoming.map((d) => h('div', { class: d.count ? '' : 'z' }, h('span', { class: 'small' }, new Date(d.date + 'T00:00').toLocaleDateString('ko-KR', { weekday: 'short' })), h('b', {}, d.count))))) : null,
    t.causes.length ? h('section', {}, h('h2', {}, '자주 틀리는 이유'), h('ol', { class: 'causes' }, t.causes.map((c) => h('li', {}, c.name, h('b', {}, `${c.count}번`))))) : null)));
}
