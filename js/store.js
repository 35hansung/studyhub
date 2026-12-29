// 자료를 다루는 유일한 창구. 화면은 api('경로', {method, json}) 로만 부른다.
// 항목과 풀이 기록(필기 제외)은 메모리에 올려 두고, 바꿀 때마다 IndexedDB 에 함께 쓴다.
import * as db from './db.js';
import { addImage, cut } from './image.js';
import { pair, natural } from './pairing.js';
import { schedule, todayView, dayOf } from './study.js';

export const CAUSES = ['개념 부족', '계산 실수', '조건 놓침', '풀이 방향을 못 잡음', '시간 부족', '문제 오독', '공식 기억 안 남'];
const now = () => new Date().toISOString(), TEXT = ['title', 'number_label', 'source', 'exam_scope', 'unit', 'notes'];
let last = 0; const newId = () => (last = Math.max(last + 1, Date.now()));
export const newUid = () => crypto.randomUUID?.() || [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
const fail = (m, status = 400) => { throw Object.assign(new Error(m), { status }); };

// ---- 메모리 사본. 다른 탭에서 바꾸면 다시 읽는다 ----
let mem = null; const chan = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('studyhub'); if (chan) chan.onmessage = () => { mem = null; };
async function load() {
  if (mem) return mem; const [items, attempts, exams] = await Promise.all([db.all('items'), db.all('attempts'), db.all('exams')]);
  return (mem = { items: new Map(items.map((i) => [i.id, i])), attempts: new Map(attempts.map((a) => [a.id, a])), exams });
}
export const reload = () => { mem = null; chan?.postMessage(1); };
async function save(ops) { try { await db.write([...ops, ['kv', 'put', now(), 'changed']]); chan?.postMessage(1); } catch (e) { mem = null; throw e; } }
const putItem = (it) => { it.updated_at = now(); return ['items', 'put', it]; };

const attemptsOf = (m, id) => [...m.attempts.values()].filter((a) => a.item_id === id);
function view(m, it, byItem) {
  const done = (byItem ? byItem.get(it.id) || [] : attemptsOf(m, it.id)).filter((a) => a.status === 'done').sort((a, b) => (a.finished_at < b.finished_at ? 1 : -1));
  return { ...it, attempts: { count: done.length, last_at: done[0]?.finished_at || null, last_result: done[0]?.result || null } };
}
function views(m, items) { const by = new Map(); for (const a of m.attempts.values()) by.has(a.item_id) ? by.get(a.item_id).push(a) : by.set(a.item_id, [a]); return items.map((i) => view(m, i, by)); }
const ORDER = { new: (a, b) => b.id - a.id, old: (a, b) => a.id - b.id, number: (a, b) => natural(a.source, b.source) || natural(a.number_label, b.number_label) || a.id - b.id, difficulty: (a, b) => (b.difficulty || 0) - (a.difficulty || 0) || b.id - a.id };
const need = (m, id) => m.items.get(Number(id)) || fail('문항을 찾을 수 없습니다.', 404);
function findImage(m, id) { id = Number(id); for (const it of m.items.values()) for (const role of ['problems', 'answers']) { const i = it[role].findIndex((x) => x.id === id); if (i >= 0) return { it, role, i, im: it[role][i] }; } fail('사진을 찾을 수 없습니다.', 404); }
const roleKey = (r) => (r === 'answer' ? 'answers' : 'problems');
const imageRef = (a) => ({ id: newId(), asset_id: a.id, width: a.width, height: a.height });
export const blank = (f = {}) => ({ id: newId(), uid: newUid(), title: '', number_label: '', source: '', exam_scope: '', unit: '', notes: '', difficulty: null, status: 'draft', starred: false, tags: [], job: 0, check: '', boxes: {}, from: [], problems: [], answers: [], streak: 0, due_on: null, last_review_on: null, created_at: now(), updated_at: now(), ...f });
const cleanTags = (t) => [...new Set((t || []).map((x) => String(x).trim().replace(/^#/, '').slice(0, 30)).filter(Boolean))].slice(0, 20);
/** 사진이 하나도 안 남은 항목은 지운다 */
const dropEmpty = (m, it, ops) => { if (!it.problems.length && !it.answers.length) { m.items.delete(it.id); ops.push(['items', 'del', it.id]); } else ops.push(putItem(it)); };

/** 어떤 문항에서도 쓰지 않는 사진을 지워 공간을 돌려받는다. 넣는 도중인 사진은 건드리지 않는다. */
export async function cleanup() {
  const m = await load(), used = new Set(); for (const it of m.items.values()) for (const p of [...it.problems, ...it.answers]) used.add(p.asset_id);
  const old = new Date(Date.now() - 36e5).toISOString(), ops = [];
  for (const a of await db.all('assets')) if (!used.has(a.id) && a.created_at < old) for (const s of ['assets', 'blobs', 'thumbs']) ops.push([s, 'del', a.id]);
  for (const a of m.attempts.values()) if (!m.items.has(a.item_id)) { m.attempts.delete(a.id); ops.push(['attempts', 'del', a.id], ['strokes', 'del', a.id]); }
  if (ops.length) await db.write(ops);
}

/** 사진 넣기. entries: [{blob, name, kind, boxes?}] (이미 순서대로), 결과 요약을 돌려준다. */
export async function importPhotos(entries, opts, tick = () => {}) {
  const m = await load(), known = new Set(); for (const it of m.items.values()) { for (const p of [...it.problems, ...it.answers]) known.add(p.asset_id); for (const s of it.from || []) known.add(s); }
  const files = [], errors = [], total = entries.length ?? 0; let dup = 0, n = 0;
  for await (const e of entries) {
    tick(++n, total);
    try { const a = await addImage(e.blob, e.name); if (known.has(a.id) || known.has(a.src)) { dup++; continue; } known.add(a.id); files.push({ idx: files.length, name: e.name, kind: e.kind, asset: a, boxes: e.boxes || [] }); }
    catch (x) { if (/공간/.test(x.message)) throw x; errors.push({ name: e.name, error: x.message }); }
  }
  const job = newId(), made = [];
  for (const g of pair(files)) {
    const P = g.problems.map((i) => files[i]), A = g.answers.map((i) => files[i]), boxes = {}; for (const f of [...P, ...A]) if (f.boxes.length > 1) boxes[f.asset.id] = f.boxes;
    made.push(blank({ job, number_label: Object.keys(boxes).length ? '' : g.number || '', check: g.check || '', boxes, source: opts.source || '', exam_scope: opts.exam_scope || '', unit: opts.unit || '', from: [...P, ...A].map((f) => f.asset.src).filter((s, i) => s !== [...P, ...A][i].asset.id), problems: P.map((f) => imageRef(f.asset)), answers: A.map((f) => imageRef(f.asset)) }));
  }
  if (made.length) { (await load()); await save(made.map((i) => ['items', 'put', i])); for (const i of made) (await load()).items.set(i.id, i); }
  return { job, items: made.length, duplicates: dup, errors };
}

async function splitImage(m, id, parts) {
  const { it: src, role, i, im } = findImage(m, id); await notInked(m, src);
  const asset = await db.get('assets', im.asset_id), cuts = await cut(asset, parts), ops = [], out = [], touched = new Set();
  src[role].splice(i, 1);
  if (parts.length === 1) { const p = parts[0]; src[roleKey(p.role)].splice(roleKey(p.role) === role ? i : 1e9, 0, imageRef(cuts[0])); if (p.number) src.number_label = p.number; src.from = [...(src.from || []), im.asset_id]; delete src.boxes[im.asset_id]; out.push(src); touched.add(src); }
  else {
    src.number_label = ''; // 원래 항목에는 여러 문항이 섞인 쪽만 남으므로 그 번호는 짝짓기에 쓸 수 없다
    parts.forEach((p, k) => {
      const key = roleKey(p.role), fits = p.number ? [...m.items.values()].filter((t) => t !== src && t.status === 'draft' && t.number_label === p.number && t.source === src.source && !t[key].length) : [];
      let t = fits.find((x) => x.job === src.job) || (fits.length === 1 ? fits[0] : null); // 따로 넣은 답지도 후보가 하나뿐이면 붙인다
      if (!t) { t = blank({ job: src.job, number_label: p.number, source: src.source, exam_scope: src.exam_scope, unit: src.unit }); m.items.set(t.id, t); }
      t[key].push(imageRef(cuts[k])); t.from = [...new Set([...(t.from || []), im.asset_id])]; if (!out.includes(t)) out.push(t); touched.add(t);
    });
  }
  for (const t of touched) ops.push(putItem(t)); if (!touched.has(src)) dropEmpty(m, src, ops);
  await save(ops); return { items: views(m, out) };
}
async function notInked(m, it) { for (const a of attemptsOf(m, it.id)) if ((await db.get('strokes', a.id))?.length) fail('이미 필기한 문제라 사진을 바꾸면 필기 위치가 어긋납니다.', 409); }
async function removeItems(m, ids) { const ops = []; for (const id of ids.map(Number)) if (m.items.delete(id)) { ops.push(['items', 'del', id]); for (const a of attemptsOf(m, id)) { m.attempts.delete(a.id); ops.push(['attempts', 'del', a.id], ['strokes', 'del', a.id]); } } await save(ops); return { affected: ids.length }; }
function apply(it, b) {
  for (const k of TEXT) if (k in b) it[k] = String(b[k] ?? '').slice(0, k === 'notes' ? 2000 : 200);
  if ('difficulty' in b) { const d = Number(b.difficulty); it.difficulty = d >= 1 && d <= 5 ? Math.round(d) : null; } if ('starred' in b) it.starred = !!b.starred; if ('tags' in b) it.tags = cleanTags(b.tags); if (['draft', 'confirmed', 'archived'].includes(b.status)) it.status = b.status;
  return it;
}
export async function reschedule(m, itemId) { const it = m.items.get(itemId); if (!it) return []; Object.assign(it, schedule(attemptsOf(m, itemId))); return [putItem(it)]; }

function saveAttempt(a, b) {
  if ('canvas_ratio' in b) a.canvas_ratio = b.canvas_ratio; if ('pad_height' in b) a.pad_height = Math.min(8, Math.max(0, b.pad_height)); if ('duration_sec' in b) a.duration_sec = Math.min(86400, Math.max(0, Math.round(b.duration_sec)));
  if ('note' in b) a.note = String(b.note || '').slice(0, 2000); if ('checklist' in b) a.checklist = (b.checklist || []).slice(0, 10); if ('result' in b) a.result = ['correct', 'partial', 'wrong'].includes(b.result) ? b.result : null;
  a.updated_at = now(); const ops = [['attempts', 'put', a]]; if (Array.isArray(b.strokes)) { a.stroke_count = b.strokes.length; ops.push(['strokes', 'put', b.strokes, a.id]); } return ops;
}

const R = [];
const on = (method, path, fn) => R.push([method, new RegExp('^' + path.replace(/:id/g, '(\\d+)') + '$'), fn]);
on('GET', 'today', (m) => ({ ...todayView(views(m, [...m.items.values()].filter((i) => i.status === 'confirmed').sort(ORDER.number)), m.exams, [...m.attempts.values()], dayOf(new Date())), drafts: [...m.items.values()].filter((i) => i.status === 'draft').length }));
on('GET', 'facets', (m) => {
  const live = [...m.items.values()].filter((i) => i.status !== 'archived'), set = (k) => [...new Set(live.map((i) => i[k]).filter(Boolean))].sort(natural), tags = {}; for (const i of live) for (const t of i.tags) tags[t] = (tags[t] || 0) + 1;
  return { units: set('unit'), sources: set('source'), scopes: set('exam_scope'), tags: Object.entries(tags).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count })) };
});
on('GET', 'causes', () => ({ causes: CAUSES }));
on('GET', 'items', (m, _, q) => {
  const s = (q.q || '').toLowerCase(); let list = [...m.items.values()].filter((i) => (q.status ? i.status === q.status : i.status !== 'archived') && (!q.job_id || i.job === Number(q.job_id)) && (!q.unit || i.unit === q.unit) && (!q.source || i.source === q.source) && (!q.tag || i.tags.includes(q.tag)) && (!q.difficulty || i.difficulty === Number(q.difficulty)) && (!q.starred || i.starred) && (!s || TEXT.some((k) => i[k].toLowerCase().includes(s))));
  list = views(m, list.sort(ORDER[q.order] || ORDER.new)); if (q.result) list = list.filter((i) => (q.result === 'never' ? !i.attempts.count : i.attempts.last_result === q.result)); return { items: list, total: list.length };
});
on('GET', 'items/:id', (m, [id]) => view(m, need(m, id)));
on('PATCH', 'items/:id', async (m, [id], _, b) => { const it = apply(need(m, id), b); await save([putItem(it)]); return view(m, it); });
on('DELETE', 'items/:id', (m, [id]) => removeItems(m, [id]));
on('POST', 'items/bulk', async (m, _, __, { ids, action, fields, tags }) => {
  if (action === 'delete') return removeItems(m, ids); const b = { confirm: { status: 'confirmed' }, archive: { status: 'archived' }, unarchive: { status: 'confirmed' }, set: fields }[action], ops = [];
  for (const id of ids) { const it = m.items.get(Number(id)); if (it) ops.push(putItem(apply(it, action === 'add_tags' ? { tags: [...it.tags, ...tags] } : b))); } await save(ops); return { affected: ops.length };
});
on('POST', 'items/merge', async (m, _, __, { target, sources }) => { const t = need(m, target), ops = []; for (const id of sources) { const s = need(m, id); if (s === t) continue; t.problems.push(...s.problems); t.answers.push(...s.answers); t.from = [...(t.from || []), ...(s.from || [])]; Object.assign(t.boxes, s.boxes); m.items.delete(s.id); ops.push(['items', 'del', s.id]); } await save([...ops, putItem(t)]); return view(m, t); });
on('POST', 'images/:id/move', async (m, [id], _, { to_item, role }) => {
  const f = findImage(m, id); let t = to_item ? need(m, to_item) : null; if (!t) { t = blank({ job: f.it.job, source: f.it.source, exam_scope: f.it.exam_scope, unit: f.it.unit, status: f.it.status }); m.items.set(t.id, t); }
  f.it[f.role].splice(f.i, 1); t[role ? roleKey(role) : f.role].push(f.im); if (f.it.boxes[f.im.asset_id]) t.boxes[f.im.asset_id] = f.it.boxes[f.im.asset_id]; t.check = f.it.check = ''; const ops = [putItem(t)]; if (t !== f.it) dropEmpty(m, f.it, ops); await save(ops); return view(m, t);
});
on('DELETE', 'images/:id', async (m, [id]) => { const f = findImage(m, id), ops = []; f.it[f.role].splice(f.i, 1); dropEmpty(m, f.it, ops); await save(ops); return {}; });
on('POST', 'images/:id/split', (m, [id], _, { parts }) => splitImage(m, id, parts));
on('POST', 'images/:id/rotate', async (m, [id], _, { degrees }) => { const f = findImage(m, id); await notInked(m, f.it); const [a] = await cut(await db.get('assets', f.im.asset_id), [{ x: 0, y: 0, w: 1, h: 1 }], degrees / 90); f.it.from = [...(f.it.from || []), f.im.asset_id]; delete f.it.boxes[f.im.asset_id]; f.it[f.role][f.i] = { ...imageRef(a), id: f.im.id }; await save([putItem(f.it)]); return view(m, f.it); });
on('GET', 'items/:id/attempts', (m, [id]) => ({ attempts: attemptsOf(m, Number(id)).filter((a) => a.status === 'done').sort((a, b) => (a.finished_at < b.finished_at ? 1 : -1)) }));
on('GET', 'items/:id/attempt', async (m, [id]) => { need(m, id); let a = attemptsOf(m, Number(id)).find((x) => x.status === 'draft'); if (!a) { a = { id: newId(), uid: newUid(), item_id: Number(id), status: 'draft', started_at: now(), finished_at: null, duration_sec: 0, result: null, checklist: [], note: '', canvas_ratio: null, pad_height: 0, stroke_count: 0, updated_at: now() }; m.attempts.set(a.id, a); await db.write([['attempts', 'put', a]]); } return { ...a, strokes: (await db.get('strokes', a.id)) || [] }; });
const attempt = (m, id) => m.attempts.get(Number(id)) || fail('풀이 기록을 찾을 수 없습니다.', 404);
on('GET', 'attempts/:id', async (m, [id]) => ({ ...attempt(m, id), strokes: (await db.get('strokes', Number(id))) || [] }));
on('PUT', 'attempts/:id', async (m, [id], _, b) => { const a = attempt(m, id); if (a.status === 'draft') await save(saveAttempt(a, { ...b, result: null })); return a; });
on('POST', 'attempts/:id/finish', async (m, [id], _, b) => { const a = attempt(m, id); if (!['correct', 'partial', 'wrong'].includes(b.result)) fail('채점 결과를 골라 주세요.'); if (a.status === 'draft') { const ops = saveAttempt(a, b); a.status = 'done'; a.finished_at = now(); await save([...ops, ...(await reschedule(m, a.item_id))]); } return { ...a, due_on: m.items.get(a.item_id).due_on }; });
on('DELETE', 'attempts/:id', async (m, [id]) => { const a = attempt(m, id); m.attempts.delete(a.id); await save([['attempts', 'del', a.id], ['strokes', 'del', a.id], ...(await reschedule(m, a.item_id))]); return {}; });
const examOf = (b) => { const name = String(b.name || '').trim().slice(0, 60); if (!name) fail('시험 이름을 적어 주세요.'); if (!/^\d{4}-\d\d-\d\d$/.test(b.date || '')) fail('시험 날짜를 골라 주세요.'); return { name, date: b.date, scope: b.scope || '' }; };
on('POST', 'exams', async (m, _, __, b) => { const e = { id: newId(), uid: newUid(), ...examOf(b) }; await save([['exams', 'put', e]]); m.exams.push(e); return e; });
on('PUT', 'exams/:id', async (m, [id], _, b) => { const e = m.exams.find((x) => x.id === Number(id)) || fail('시험을 찾을 수 없습니다.', 404); Object.assign(e, examOf(b)); await save([['exams', 'put', e]]); return e; });
on('DELETE', 'exams/:id', async (m, [id]) => { m.exams = m.exams.filter((e) => e.id !== Number(id)); await save([['exams', 'del', Number(id)]]); return {}; });

// 한 번에 하나씩 처리한다: 겹친 저장이 서로를 덮어쓰지 않도록
let queue = Promise.resolve();
export function call(path, { method = 'GET', json } = {}) {
  const [p, qs] = path.split('?'), q = Object.fromEntries(new URLSearchParams(qs || ''));
  const run = async () => { for (const [mt, re, fn] of R) { const x = mt === method && p.match(re); if (x) return structuredClone(await fn(await load(), x.slice(1), q, json || {})); } fail('알 수 없는 요청: ' + path, 404); };
  const r = queue.then(run, run); queue = r.catch(() => {}); return r;
}
/** 백업에서 쓰는 전체 자료 */
export const everything = load;
export const commit = save;
