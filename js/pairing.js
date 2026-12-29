// 문제와 답지를 짝짓는 순수 로직. files: [{idx, name, kind}] (kind: problem|answer), 이미 순서가 정해져 있다.
const PROB = ['문제', 'problem', 'prob', 'question', 'quest', 'q', 'p'];
const ANS = ['답지', '답안', '정답', '해설', '풀이', 'answer', 'ans', 'solution', 'sol', '답', 'a', 's'];
const KW = [...PROB, ...ANS].sort((a, b) => b.length - a.length).join('|');
const PRE = new RegExp(`^(${KW})[\\s_\\-.]*(.*)$`, 'i'), SUF = new RegExp(`^(.*?)[\\s_\\-.]*(${KW})$`, 'i');
export const natural = (a, b) => a.localeCompare(b, 'ko', { numeric: true, sensitivity: 'base' });
export const normNum = (s) => String(s).replace(/[^0-9a-zA-Z가-힣\-_.]/g, '').toLowerCase().replace(/번$/, '').replace(/^0+(?=\d)/, '');
const kindOf = (kw) => (ANS.includes(kw.toLowerCase()) ? 'answer' : 'problem');
// 한 글자 영문(p, a…)은 바로 옆이 숫자일 때만 인정한다. '답'은 한 글자라도 뜻이 분명하다.
const sure = (kw) => kw.length > 1 || kw === '답';

/** 파일 이름에서 [종류, 번호]. 알 수 없으면 null */
export function detectKind(name) {
  const stem = name.split('/').pop().replace(/\.[A-Za-z0-9]+$/, '').normalize('NFC'); // Mac·iPad 는 한글을 풀어서(NFD) 저장하기도 한다
  let m = stem.match(SUF);
  if (m && /\d/.test(m[1]) && (sure(m[2]) || /\d$/.test(m[1]))) { const k = m[1].match(PRE); return [kindOf(m[2]), normNum(k && /\d/.test(k[2]) ? k[2] : m[1])]; }
  m = stem.match(PRE);
  if (m && /\d/.test(m[2]) && (sure(m[1]) || /^\d/.test(m[2]))) return [kindOf(m[1]), normNum(m[2])];
  return null;
}
/** 결과: [{problems:[idx], answers:[idx], number, check}] check 는 사람이 봐야 하는 이유 */
export function pair(files) {
  const P = files.filter((f) => f.kind === 'problem'), A = files.filter((f) => f.kind === 'answer');
  if (!A.length) {
    // 한 더미에 섞어 넣은 경우: 이름을 대부분 알아볼 수 있을 때만 이름으로 짝짓는다
    const found = P.map((f) => detectKind(f.name)), hits = found.filter(Boolean).length;
    if (hits >= P.length * 0.6 && found.some((d) => d?.[0] === 'answer')) {
      const groups = new Map(), rest = [];
      P.forEach((f, i) => { const d = found[i]; if (!d) return rest.push({ problems: [f.idx], answers: [], number: '' }); if (!groups.has(d[1])) groups.set(d[1], { problems: [], answers: [], number: d[1] }); groups.get(d[1])[d[0] === 'answer' ? 'answers' : 'problems'].push(f.idx); });
      return [...groups.values(), ...rest];
    }
    return P.map((f, i) => ({ problems: [f.idx], answers: [], number: found[i]?.[1] || '' }));
  }
  const num = (f) => detectKind(f.name)?.[1] || '';
  const byNum = new Map(A.map((f) => [num(f), f]));
  if (P.every(num) && A.every(num) && byNum.size === A.length && new Set(P.map(num)).size === P.length) {
    const used = new Set(), out = P.map((f) => { const a = byNum.get(num(f)); if (a) used.add(a.idx); return { problems: [f.idx], answers: a ? [a.idx] : [], number: num(f) }; });
    return [...out, ...A.filter((f) => !used.has(f.idx)).map((f) => ({ problems: [], answers: [f.idx], number: num(f) }))];
  }
  if (P.length === A.length) return P.map((f, i) => ({ problems: [f.idx], answers: [A[i].idx], number: num(f), check: 'order' }));
  return [...P.map((f) => ({ problems: [f.idx], answers: [], number: num(f) })), ...A.map((f) => ({ problems: [], answers: [f.idx], number: num(f) }))];
}
