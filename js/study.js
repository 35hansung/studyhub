// 복습 일정과 시험 직전 세트.
//   틀림 → 1일 뒤, 부분 → 3일 뒤 (연속 정답 0으로)
//   맞음 → 연속 정답 1,2,3,4,5회째에 3, 7, 16, 35, 60일 뒤
//   시험이 있으면, 두 번 연속 맞히지 못한 문제는 늦어도 시험 전날 한 번 더 나온다.
// 복습 횟수가 적은 수학 문제에 맞춘 단순한 고정 규칙이며 개인별로 최적화한 값이 아니다.
export const CORRECT_DAYS = [3, 7, 16, 35, 60], MASTERED = 2;

export function step(streak, result) {
  if (result === 'wrong') return [0, 1];
  if (result === 'partial') return [0, 3];
  return [streak + 1, CORRECT_DAYS[Math.min(streak + 1, CORRECT_DAYS.length) - 1]];
}
// 날짜는 'YYYY-MM-DD' 문자열(기기의 현지 날짜). 문자열 비교가 곧 날짜 비교다.
export const dayOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (day, n) => { const [y, m, d] = day.split('-').map(Number); return dayOf(new Date(y, m - 1, d + n, 12)); };
export const diffDays = (a, b) => { const t = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((t(b) - t(a)) / 864e5); };

/** 끝난 풀이 기록 전체를 순서대로 다시 적용한다. */
export function schedule(attempts) {
  let streak = 0, due_on = null, last_review_on = null;
  for (const a of attempts.filter((x) => x.status === 'done' && x.result && x.finished_at).sort((x, y) => (x.finished_at < y.finished_at ? -1 : x.finished_at > y.finished_at ? 1 : x.id - y.id))) {
    let days; [streak, days] = step(streak, a.result);
    last_review_on = dayOf(new Date(a.finished_at)); due_on = addDays(last_review_on, days);
  }
  return { streak, due_on, last_review_on };
}
export const inScope = (it, e) => !e.scope || it.exam_scope === e.scope;
export function effectiveDue(it, exams, today) {
  let due = it.due_on; if (!due) return null;
  if (it.streak < MASTERED) for (const e of exams) { const eve = addDays(e.date, -1); if (inScope(it, e) && today <= eve && it.last_review_on < eve && eve < due) due = eve; }
  return due;
}
/** items: 화면용(hydrate 된) 확정 항목, attempts: 전체 풀이 기록 */
export function todayView(items, exams, attempts, today) {
  exams = exams.filter((e) => e.date >= today).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id));
  const due = [], up = {}, week = addDays(today, 7);
  for (const it of items) { const d = effectiveDue(it, exams, today); if (!d) continue; if (d <= today) due.push([d, it]); else if (d <= week) up[d] = (up[d] || 0) + 1; }
  due.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1].streak - b[1].streak));
  const rank = { wrong: 0, partial: 1, correct: 3 }, ids = new Set(items.map((i) => i.id)), causes = {};
  for (const a of attempts) if (a.status === 'done' && a.result !== 'correct' && ids.has(a.item_id)) for (const c of a.checklist || []) causes[c] = (causes[c] || 0) + 1;
  return {
    today, total: items.length, due: due.map((d) => d[1]), new_ids: items.filter((i) => !i.due_on).map((i) => i.id),
    upcoming: [1, 2, 3, 4, 5, 6, 7].map((n) => { const date = addDays(today, n); return { date, count: up[date] || 0 }; }),
    exams: exams.map((e) => {
      const scope = items.filter((i) => inScope(i, e));
      return { ...e, dday: diffDays(today, e.date), total: scope.length, mastered: scope.filter((i) => i.streak >= MASTERED).length,
        final_ids: scope.filter((i) => i.streak < MASTERED || i.starred).sort((a, b) => (rank[a.attempts.last_result] ?? 2) - (rank[b.attempts.last_result] ?? 2)).map((i) => i.id) };
    }),
    causes: Object.entries(causes).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count })),
  };
}
