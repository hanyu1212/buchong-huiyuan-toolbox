export class UserError extends Error {
  // message：出了什么事；next：下一步怎么办
  constructor(message, next = '') { super(message); this.next = next; }
}

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(x => x != null && x !== false));
  return el;
}

export const fmtSize = n => n < 1024 ? `${n} 字节` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB` : `${(n / 1073741824).toFixed(1)} GB`;

export function fmtTime(s) {
  s = Math.max(0, Math.floor(s));
  const hh = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = s % 60, p = x => String(x).padStart(2, '0');
  return hh ? `${hh}:${p(m)}:${p(ss)}` : `${p(m)}:${p(ss)}`;
}

export function fmtSpan(s) {
  if (s < 60) return `${Math.max(1, Math.round(s))} 秒`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} 分钟` : `${Math.floor(m / 60)} 小时 ${m % 60} 分钟`;
}

export const baseName = n => n.replace(/\.[^.]+$/, '') || n;
export const safeName = (n, max = 60) => ([...String(n).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, max).join('').replace(/^\.+|[. ]+$/g, '')) || '未命名';

export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// 选文件区域：整块可点、可拖放，键盘用 Tab + 空格
export function dropZone({ title, hint, accept, multiple = false, onFiles, compact = false }) {
  const input = h('input', { type: 'file', accept, multiple, class: 'file-input' });
  const zone = h('label', { class: compact ? 'drop compact' : 'drop' }, input,
    h('span', { class: 'drop-title', text: title }), hint && h('span', { class: 'drop-hint', text: hint }));
  const give = list => { const files = [...list]; if (files.length) onFiles(multiple ? files : files.slice(0, 1), files.length); };
  input.addEventListener('change', () => { give(input.files); input.value = ''; });
  zone.takeFiles = give;
  return zone;
}

export function clear(el) { el.replaceChildren(); return el; }

export function notice(box, kind, message, next, ...extra) {
  box.replaceChildren(h('div', { class: `notice ${kind}`, role: kind === 'bad' ? 'alert' : 'status' },
    h('p', { class: 'notice-main', text: message }), next && h('p', { text: next }), ...extra));
}

export function showError(box, err) {
  if (err instanceof UserError) return notice(box, 'bad', err.message, err.next);
  console.error(err);
  const text = String(err?.message || err);
  if (/memory|allocation|Array buffer|Invalid typed array length/i.test(text) || err instanceof RangeError)
    return notice(box, 'bad', '这台设备的内存不够处理这个文件。', '关掉其他网页和软件再试；还不行就把文件剪短，或换一台电脑。');
  notice(box, 'bad', '处理时出了意外，这次没有做成。你的原文件没有被改动。', '请刷新页面再试一次。如果同一个文件总是这样，它可能已经损坏，先确认能不能正常打开。',
    h('details', {}, h('summary', { text: '给懂技术的人看' }), h('code', { text: text.slice(0, 400) })));
}

export function progressBar(label, onCancel) {
  const bar = h('progress', { max: '1', 'aria-label': label });
  const text = h('p', { class: 'prog-text', text: label });
  const el = h('div', { class: 'prog', role: 'status' }, text, bar, onCancel && h('button', { type: 'button', class: 'btn', onclick: onCancel, text: '停止' }));
  return { el, set(v, t) { if (v == null) bar.removeAttribute('value'); else bar.value = Math.min(1, Math.max(0, v)); if (t) text.textContent = t; } };
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 权限不够时走旧办法 */ }
  const t = h('textarea', { class: 'offscreen' }); t.value = text; document.body.append(t); t.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
  t.remove(); return ok;
}
export const isPhone = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
