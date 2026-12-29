// 백업과 되살리기. 형식은 컴퓨터용 StudyHub 의 번들과 같다(manifest.json, data/wrongnote.json, assets/<sha256>.<ext>).
//  - 기록(문항, 필기, 시험)은 작아서 매번 전부 넣고, 사진은 아직 백업하지 않은 것만 넣는다.
//  - 사진이 많으면 파일을 여러 개로 나눈다. 되살릴 때는 가진 파일을 한꺼번에 고르면 된다.
import * as db from './db.js';
import { ZipWriter, readZip } from './zip.js';
import { everything, commit, blank, newUid, reload, reschedule } from './store.js';
import { addImage, sha256 } from './image.js';
export const PART = 300e6;

export async function status() {
  const [assets, saved, changed, est] = await Promise.all([db.all('assets'), db.get('kv', 'backup_at'), db.get('kv', 'changed'), navigator.storage?.estimate?.().catch(() => null)]), m = await everything(), used = usedIds(m), mine = assets.filter((a) => used.has(a.id));
  return { photos: mine.length, bytes: mine.reduce((s, a) => s + a.bytes, 0), fresh: mine.filter((a) => !a.backed), saved, dirty: !!changed && (!saved || changed > saved), free: est?.quota ? est.quota - est.usage : null, items: m.items.size };
}
const usedIds = (m) => { const s = new Set(); for (const it of m.items.values()) for (const p of [...it.problems, ...it.answers]) s.add(p.asset_id); return s; };

/** 백업 파일 목록을 만든다. 반환: [{name, make(): Promise<File>, ids}] — 하나씩 만들어 메모리를 아낀다 */
export async function plan(everythingAgain, size = PART) {
  const m = await everything(), used = usedIds(m), assets = (await db.all('assets')).filter((a) => used.has(a.id) && (everythingAgain || !a.backed)), groups = [[]]; let sum = 0;
  for (const a of assets) { if (sum + a.bytes > size && groups.at(-1).length) { groups.push([]); sum = 0; } groups.at(-1).push(a); sum += a.bytes; }
  const d = new Date(), stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  return groups.map((g, i) => ({ ids: g.map((a) => a.id), bytes: g.reduce((s, a) => s + a.bytes, 0), name: `studyhub-${stamp}${groups.length > 1 ? `-${i + 1}of${groups.length}` : ''}.zip`, async make() {
    const z = new ZipWriter(), js = (o) => new Blob([JSON.stringify(o)], { type: 'application/json' }); if (i === 0) await z.add('data/wrongnote.json', await records(m), true);
    for (const a of g) { const b = await db.get('blobs', a.id); if (b) await z.add(`assets/${a.id}.${a.ext}`, b); }
    await z.add('manifest.json', js({ format: 1, app: 'studyhub-ipad', created_at: d.toISOString(), modules: i === 0 ? { wrongnote: { version: '1.0.0' } } : {}, assets: g.map((a) => ({ id: a.id, ext: a.ext, name: a.name, bytes: a.bytes })) }));
    return new File([z.finish()], this.name, { type: 'application/zip' });
  } }));
}
export async function markSaved(ids, at) { const ops = []; for (const id of ids) { const a = await db.get('assets', id); if (a) ops.push(['assets', 'put', { ...a, backed: true }]); } if (at) ops.push(['kv', 'put', at, 'backup_at']); await db.write(ops); }

async function records(m) {
  const parts = ['{"items":['], by = new Map(); for (const a of m.attempts.values()) if (a.status === 'done' || a.stroke_count) by.has(a.item_id) ? by.get(a.item_id).push(a) : by.set(a.item_id, [a]); let first = true;
  for (const it of m.items.values()) {
    const attempts = []; for (const a of by.get(it.id) || []) { const { id, item_id, stroke_count, ...r } = a; attempts.push({ ...r, strokes: (await db.get('strokes', id)) || [] }); }
    const { id, job, ...r } = it; parts.push((first ? '' : ',') + JSON.stringify({ ...r, problems: it.problems.map((p) => p.asset_id), answers: it.answers.map((p) => p.asset_id), attempts })); first = false;
  }
  parts.push('],"exams":' + JSON.stringify(m.exams.map(({ id, ...e }) => e)) + '}'); return new Blob(parts);
}

/** 되살리기: 지금 있는 자료와 합친다. 같은 문항은 나중에 고친 쪽을 남기고 풀이 기록은 모두 모은다. */
export async function restore(files, tick) { try { return await merge(files, tick || (() => {})); } catch (e) { reload(); throw e; } } // 실패하면 메모리에 반쯤 합쳐진 것을 버린다
async function merge(files, tick) {
  const zips = []; let total = 0, n = 0; for (const f of files) { const z = await readZip(f), mf = z.get('manifest.json'); if (!mf) throw new Error('StudyHub 백업 파일이 아닙니다: ' + f.name); const man = JSON.parse(await (await mf()).text()); if (man.format !== 1) throw new Error('이 앱에서 읽을 수 없는 백업 형식입니다.'); zips.push([z, man]); total += man.assets.length; }
  for (const [z, man] of zips) for (const a of man.assets) {
    tick(++n, total); if (await db.get('assets', a.id)) continue; const get = z.get(`assets/${a.id}.${a.ext}`); if (!get) continue;
    const b = new Blob([await get()], { type: { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[a.ext] || '' }); if ((await sha256(b)) !== a.id) throw new Error('백업 파일 속 사진이 손상되었습니다.');
    const s = await addImage(b, a.name); await db.write([['assets', 'put', { ...s, backed: true }]]);
  }
  const m = await everything(), wasEmpty = !m.items.size, assets = new Map((await db.all('assets')).flatMap((a) => [[a.id, a], [a.src, a]])), byUid = new Map([...m.items.values()].map((i) => [i.uid, i])), sig = (P, A) => P.join() + '|' + A.join(), bySig = new Map([...m.items.values()].map((i) => [sig(i.problems.map((p) => p.asset_id), i.answers.map((p) => p.asset_id)), i]));
  const done = new Set([...m.attempts.values()].map((a) => a.uid)), rep = { added: 0, updated: 0, same: 0, missing: 0, attempts: 0 }, ops = []; let k = Date.now() * 1000; // 이 기기에서 만든 id 와 겹치지 않는 범위
  // 최신 백업부터 처리해야 옛 기록이 새 기록을 덮지 않는다
  for (const [z] of zips.sort((a, b) => (a[1].created_at < b[1].created_at ? 1 : -1))) {
    const get = z.get('data/wrongnote.json'); if (!get) continue; const data = JSON.parse(await (await get()).text());
    for (const r of data.items || []) {
      const refs = (ids) => ids.map((id) => { const a = assets.get(id); if (!a) { rep.missing++; return null; } return { id: k++, asset_id: a.id, width: a.width, height: a.height }; }).filter(Boolean), { attempts = [], problems, answers, ...f } = r;
      let it = (f.uid && byUid.get(f.uid)) || (!f.uid && bySig.get(sig(problems, answers)));
      if (!it) { const P = refs(problems), A = refs(answers); if (!P.length && !A.length) continue; it = blank({ ...f, uid: f.uid || newUid(), id: k++, problems: P, answers: A, tags: f.tags || [], boxes: f.boxes || {} }); m.items.set(it.id, it); byUid.set(it.uid, it); bySig.set(sig(problems, answers), it); rep.added++; }
      else if (f.uid && f.updated_at > it.updated_at) { Object.assign(it, f, { problems: refs(problems), answers: refs(answers) }); rep.updated++; } else rep.same++;
      for (const a of attempts) {
        const key = a.uid || `${it.uid}:${a.finished_at}`; if (done.has(key)) continue; const status = a.status || 'done'; if (status === 'draft' && [...m.attempts.values()].some((x) => x.item_id === it.id && x.status === 'draft')) continue;
        done.add(key); const { strokes = [], ...rest } = a, na = { checklist: [], note: '', result: null, ...rest, status, uid: key, id: k++, item_id: it.id, stroke_count: strokes.length, updated_at: a.updated_at || a.finished_at || a.started_at }; m.attempts.set(na.id, na); ops.push(['attempts', 'put', na], ['strokes', 'put', strokes, na.id]); rep.attempts++;
      }
      const stamp = it.updated_at; await reschedule(m, it.id); it.updated_at = stamp; ops.push(['items', 'put', it]);
    }
    for (const e of data.exams || []) if (!m.exams.some((x) => (e.uid && x.uid === e.uid) || (x.name === e.name && x.date === e.date))) { const x = { uid: newUid(), scope: '', ...e, id: k++ }; m.exams.push(x); ops.push(['exams', 'put', x]); }
  }
  await commit(ops); if (wasEmpty && !rep.missing) await db.write([['kv', 'put', new Date(Date.now() + 1).toISOString(), 'backup_at']]); // 방금 백업에서 가져온 그대로이므로 백업된 상태다
  reload(); return rep;
}
