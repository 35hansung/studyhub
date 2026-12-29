// IndexedDB 를 Promise 로 감싼 얇은 층. 이 앱의 모든 자료는 이 기기의 여기에만 있다.
const NAME = 'studyhub', VERSION = 1;
const STORES = {
  items: { keyPath: 'id' }, attempts: { keyPath: 'id' }, exams: { keyPath: 'id' },
  strokes: {},                    // attemptId → 획 배열 (목록을 읽을 때 무거운 필기를 끌고 오지 않도록 분리)
  assets: { keyPath: 'id' },      // 사진 정보
  blobs: {}, thumbs: {},          // 사진 id → Blob
  kv: {},
};
let opening = null;
function open() {
  return (opening ||= new Promise((res, rej) => {
    const r = indexedDB.open(NAME, VERSION);
    r.onupgradeneeded = () => { for (const [n, o] of Object.entries(STORES)) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, o); };
    r.onsuccess = () => { r.result.onclose = () => { opening = null; }; r.result.onversionchange = () => { r.result.close(); opening = null; }; res(r.result); };
    r.onerror = () => { opening = null; rej(r.error); };
  }));
}
const wait = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export async function get(store, key) { const db = await open(); return wait(db.transaction(store).objectStore(store).get(key)); }
export async function all(store) { const db = await open(); return wait(db.transaction(store).objectStore(store).getAll()); }
export async function keys(store) { const db = await open(); return wait(db.transaction(store).objectStore(store).getAllKeys()); }

/** 여러 변경을 한 번에: 전부 저장되거나 전부 취소된다. ops: [store, 'put'|'del', value|key, key?] */
export async function write(ops) {
  if (!ops.length) return;
  const db = await open(), tx = db.transaction([...new Set(ops.map((o) => o[0]))], 'readwrite');
  const done = new Promise((res, rej) => { tx.oncomplete = res; tx.onabort = tx.onerror = () => rej(tx.error || new Error('저장하지 못했습니다')); });
  for (const [s, op, v, k] of ops) { const st = tx.objectStore(s); if (op === 'del') st.delete(v); else if (k === undefined) st.put(v); else st.put(v, k); }
  try { await done; } catch (e) { throw e?.name === 'QuotaExceededError' ? new Error('이 기기의 저장 공간이 부족합니다. 공간을 비운 뒤 다시 해 주세요.') : e; }
}
