import { api, h, toast, standalone, isApple } from './app.js';
import * as backup from './backup.js';
import { modal, saveFile } from './common.js';
const mb = (n) => (n > 1e9 ? (n / 1e9).toFixed(1) + 'GB' : Math.max(n ? 1 : 0, Math.round(n / 1e6)) + 'MB');
const days = (iso) => Math.floor((Date.now() - new Date(iso)) / 864e5);

/** 오늘 화면에 띄우는 백업 알림: 일주일 넘게 백업하지 않은 변경이 있을 때 */
export async function backupNudge(H) {
  const s = await backup.status(); if (!s.dirty || s.items < 5 || (s.saved && days(s.saved) < 7)) return null;
  return H('div', { class: 'note row' }, H('p', { class: 'grow' }, s.saved ? `백업한 지 ${days(s.saved)}일 지났습니다.` : '아직 한 번도 백업하지 않았습니다. 앱을 지우거나 아이패드가 고장 나면 문제와 필기가 사라집니다.'), H('a', { class: 'btn', href: '#/settings' }, '백업하기'));
}
async function backupDialog(all, onDone) {
  const at = new Date().toISOString(), files = await backup.plan(all); let left = files.length;
  modal('백업 파일 저장', (close) => h('div', {}, h('p', {}, isApple ? '버튼을 누르고 공유 메뉴에서 "파일에 저장"을 골라 iCloud Drive 안의 폴더에 넣으세요.' : '버튼을 누르면 내려받기 폴더에 저장됩니다.'), files.length > 1 ? h('p', {}, `사진이 많아 파일 ${files.length}개로 나눴습니다. 모두 저장해야 합니다.`) : null,
    files.map((f, i) => { let file = null; const b = h('button', { class: 'primary', onclick: async () => {
      try {
        if (!file) { b.disabled = true; b.textContent = '만드는 중'; file = await f.make(); b.disabled = false; b.textContent = `저장하기 (${mb(file.size)})`; if (navigator.maxTouchPoints > 1) { toast('준비됐습니다. 저장하기를 눌러 주세요'); return; } }
        if (!(await saveFile(file)) || !confirm('백업 파일이 저장됐나요?\n저장하지 않았다면 취소를 눌러 주세요.')) return;
        left--; await backup.markSaved(f.ids, left ? null : at); b.textContent = '저장함'; b.disabled = true; file = null; if (!left) { toast('백업했습니다', 'ok'); close(); onDone(); }
      } catch (e) { console.error(e); b.disabled = false; b.textContent = '다시 만들기'; file = null; toast('백업 파일을 만들지 못했습니다. ' + e.message, 'error', 6000); }
    } }, files.length > 1 ? `${i + 1}번 파일 만들기 (약 ${mb(f.bytes)})` : `백업 파일 만들기 (약 ${mb(f.bytes)})`); return h('div', { class: 'row', style: { margin: '10px 0' } }, b); })));
}
export default async function settingsPage(shell, el, { query }) {
  const s = await backup.status(), again = () => { el.replaceChildren(); settingsPage(shell, el, { query: {} }); };
  const file = h('input', { type: 'file', multiple: true, hidden: true, accept: '.zip,application/zip', onchange: async () => {
    const files = [...file.files]; file.value = ''; if (!files.length) return; const p = h('p', {}, '읽는 중'); const close = modal('백업 되살리기', () => p);
    try { const r = await backup.restore(files, (n, t) => { p.textContent = `사진 ${n}/${t}`; }); p.textContent = `새 문항 ${r.added}개, 고쳐진 문항 ${r.updated}개, 풀이 기록 ${r.attempts}개를 가져왔습니다.` + (r.missing ? ` 사진 ${r.missing}장은 이 파일들에 없습니다. 이전에 저장한 백업 파일도 함께 골라 다시 해 주세요.` : ''); }
    catch (e) { console.error(e); close(); toast('되살리지 못했습니다. ' + e.message, 'error', 7000); }
  } });
  const home = h('section', {}, h('h2', {}, '홈 화면에 추가하기'), standalone ? h('p', {}, '홈 화면 앱으로 쓰고 있습니다.') : [h('ol', { class: 'steps' }, h('li', {}, 'Safari에서 공유 버튼(네모에서 화살표가 올라가는 모양)을 누릅니다.'), h('li', {}, h('b', {}, '홈 화면에 추가'), '를 누릅니다.'), h('li', {}, '이제부터 홈 화면의 StudyHub 아이콘으로 엽니다.')),
    h('p', { class: 'small muted' }, 'Safari 탭과 홈 화면 앱은 자료를 따로 보관합니다. 문제를 넣기 전에 먼저 추가하세요. 탭에 이미 넣었다면 탭에서 백업하고 앱에서 되살리면 옮겨집니다.')]);
  const bk = h('section', {}, h('h2', {}, '백업'), h('p', {}, s.saved ? `마지막 백업: ${new Date(s.saved).toLocaleString('ko-KR', { dateStyle: 'long', timeStyle: 'short' })}. ${s.dirty ? `그 뒤에 바뀐 내용이 있습니다${s.fresh.length ? ` (새 사진 ${s.fresh.length}장)` : ''}.` : '그 뒤로 바뀐 내용이 없습니다.'}` : '아직 백업하지 않았습니다. 앱을 지우거나 Safari 데이터를 지우면 자료가 사라지니 가끔 백업해 주세요.'),
    h('div', { class: 'row' }, h('button', { class: 'primary', disabled: !s.items, onclick: () => backupDialog(false, again) }, '백업하기'), h('button', { onclick: () => file.click() }, '백업 되살리기'), s.saved ? h('button', { class: 'link', onclick: () => backupDialog(true, again) }, '사진까지 전부 다시 백업') : null, file),
    h('p', { class: 'small muted', style: { marginTop: '10px' } }, '문제 기록과 필기는 매번 전부, 사진은 지난 백업 뒤에 넣은 것만 담습니다. 그래서 백업 파일은 지우지 말고 모두 보관하세요. 되살릴 때는 가진 파일을 한꺼번에 고르면 됩니다. 컴퓨터용 StudyHub의 백업 파일도 넣을 수 있습니다.'));
  el.append(h('h1', {}, '백업과 설정'), ...(query.home ? [home, bk] : [bk, home]), h('section', {}, h('h2', {}, '저장 공간'), h('p', {}, `문항 ${s.items}개, 사진 ${s.photos}장이 ${mb(s.bytes)}를 쓰고 있습니다.${s.free ? ` 앞으로 약 ${mb(s.free)}를 더 쓸 수 있습니다.` : ''}`), h('p', { class: 'small muted' }, '모든 자료는 이 기기에만 있고 인터넷으로 보내지 않습니다. 선생님이 주신 자료와 기출은 개인 공부용으로만 쓰세요.')));
}
