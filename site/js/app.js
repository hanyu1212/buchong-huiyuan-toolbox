import { h } from './common.js';
const tools = {
  home: null,
  audio: () => import('./audio.js'), transcribe: () => import('./transcribe.js'), speak: () => import('./speak.js'),
  pdf: () => import('./pdf.js'), chat: () => import('./chat.js'),
};
const names = { home: '不充会员工具箱', audio: '取音频', transcribe: '录音转文字', speak: '朗读文字', pdf: 'PDF 小工具', chat: '聊天备份查看' };
const mounted = new Set();
let current = null;

async function show(moveFocus) {
  let id = location.hash.slice(1);
  if (id === 'main') { document.getElementById('main').focus(); return; }
  if (!(id in tools)) id = 'home';
  if (id === current) return;
  current = id;
  for (const k of Object.keys(tools)) document.getElementById(k).hidden = k !== id;
  for (const a of document.querySelectorAll('.drawers a')) a.getAttribute('href') === '#' + id ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  document.title = id === 'home' ? names.home : `${names[id]} · ${names.home}`;
  const box = document.getElementById(id);
  if (tools[id] && !mounted.has(id)) {
    mounted.add(id);
    box.replaceChildren(h('p', { class: 'muted', text: '正在打开…' }));
    try { const m = await tools[id](); box.replaceChildren(); m.mount(box); }
    catch (e) {
      console.error(e); mounted.delete(id); if (current === id) current = null;
      box.replaceChildren(h('div', { class: 'notice bad', role: 'alert' }, h('p', { class: 'notice-main', text: '这个工具没有加载出来。' }), h('p', { text: '多半是网络断了一下。请检查网络，然后刷新页面。' })));
    }
  }
  if (moveFocus) { scrollTo(0, 0); document.getElementById('main').focus({ preventScroll: true }); }
}
addEventListener('hashchange', () => show(true));

// 拖到页面任何位置都算数，交给当前工具；同时防止浏览器直接打开文件
const zoneNow = () => current && [...document.getElementById(current).querySelectorAll('.drop')].find(z => z.offsetParent);
const hasFiles = e => e.dataTransfer?.types?.includes('Files');
addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); zoneNow()?.classList.add('over'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.querySelectorAll('.drop.over').forEach(z => z.classList.remove('over')); });
addEventListener('drop', e => {
  if (!hasFiles(e)) return; e.preventDefault();
  document.querySelectorAll('.drop.over').forEach(z => z.classList.remove('over'));
  zoneNow()?.takeFiles(e.dataTransfer.files);
});

const state = document.getElementById('offline-state');
if ('serviceWorker' in navigator && isSecureContext) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready)
    .then(() => { state.textContent = '页面已经存到这台设备，断网也能打开。'; document.documentElement.dataset.offline = 'ready'; })
    .catch(() => { state.textContent = '这个浏览器没能保存离线页面，使用时请保持联网。'; });
} else state.textContent = '现在的打开方式不支持离线，使用时请保持联网。';

window.__toolboxReady = true;
document.getElementById('boot-problem').hidden = true;
show(false);
