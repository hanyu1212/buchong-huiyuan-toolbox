import { h, dropZone, fmtSize, showError, notice, progressBar, download, copyText, safeName, UserError } from './common.js';
import { statusOf, toMarkdown, toContinue, plain, whoOf } from './chat-parse.js';
const FAIL = {
  html: ['这个文件其实是一个网页，不是备份。', '多半是下载链接过期，或下载时没有登录。请回到 DeepSeek 重新导出，用电脑浏览器下载。'],
  user: ['user.json 是账号资料，这个工具不会读取它。', '聊天内容在 conversations.json 或 chat_sessions 文件夹里。最省事的办法是放入整个 ZIP。'],
  rar: ['这是 RAR 或 7z 压缩包，打不开。', '请放入官方导出的原始 ZIP；或解压后，在电脑上重新压缩成 ZIP。'],
  notzip: ['这不是 ZIP，也不是 JSON。', '请放入 DeepSeek 导出的那个 ZIP 文件，不用解压。'],
  big: ['备份里有一个文件超过 480 MB，浏览器装不下。', '目前没有办法在网页里打开这么大的备份。原文件请保留好。'],
  broken: ['压缩包打不开，可能没下载完整，或设了密码。', '请重新下载一份原始的 ZIP，不要改动，再放进来。'],
};
const day = t => t ? new Date(t).toLocaleDateString('zh-CN') : '没有日期';
const full = t => t ? new Date(t).toLocaleString('zh-CN', { hour12: false }) : '';

export function mount(root) {
  let convs = [], texts = [], shown = [], cur = null, limit = 100;
  const status = h('div'), out = h('div');
  root.append(h('h1', { text: '聊天备份查看' }), h('p', { class: 'lead', text: '放入 DeepSeek 导出的 ZIP，就能翻看、搜索和保存。本工具和 DeepSeek 官方没有关系。' }),
    dropZone({ title: '放入备份 ZIP', hint: '不用解压。在 DeepSeek 的设置里可以找到“导出数据”。', accept: '.zip,.json,application/zip,application/json', onFiles: ([f]) => open(f) }), status, out);

  async function open(f) {
    out.replaceChildren(); const bar = progressBar(f.size > 100e6 ? `文件有 ${fmtSize(f.size)}，请多等一会儿…` : '正在打开备份…'); bar.set(null); status.replaceChildren(bar.el);
    try {
      if (!f.size) throw new UserError('这个文件是空的。', '请重新下载一份备份。');
      if (f.size > 1.5e9) throw new UserError('备份超过 1.5 GB，浏览器装不下。', '请在电脑上解压，只放入里面的 conversations.json。');
      const bytes = await f.arrayBuffer(), w = new Worker(new URL('./chat-worker.js', import.meta.url), { type: 'module' });
      const r = await new Promise((ok, bad) => { w.onmessage = ({ data }) => { if (data.step) bar.set(null, `找到 ${data.step} 个文件，正在整理…`); else ok(data); }; w.onerror = e => bad(new Error(e.message || '后台程序没有启动')); w.postMessage({ bytes, name: f.name }, [bytes]); }).finally(() => w.terminate());
      if (r.fail) { if (r.message) console.warn(r.message); throw new UserError(...FAIL[r.fail]); }
      show(r.ok);
    } catch (e) { showError(status, e); }
  }

  function show(r) {
    root.querySelector('.drop').classList.toggle('compact', !!r.convs.length); convs = r.convs; texts = convs.map(c => plain(c).toLowerCase()); cur = null; limit = 100;
    if (!convs.length) { const seen = r.report.notes.concat(r.skipped.length ? [`没认出来的文件：${r.skipped.slice(0, 10).join('、')}`] : []); notice(status, 'bad', '这个文件里没有找到聊天记录。', '请确认放入的是 DeepSeek 官方导出的 ZIP。如果确实是，可能是它换了新格式，这个工具还不认识，原文件请保留好。', seen.length && h('ul', {}, seen.map(t => h('li', { text: t })))); return; }
    const msgs = convs.reduce((a, c) => a + (c.total || 0), 0), broken = convs.filter(c => c.broken).length, items = [];
    if (broken) items.push(`${broken} 段内容认不出结构，已放进清单，可以查看和保存原始数据。`);
    if (r.report.types.length) items.push(`没见过的内容类型：${r.report.types.map(([t, n]) => `${t}（${n} 处）`).join('、')}。已原样显示在对应的消息里。`);
    if (r.report.fields.length) items.push(`没见过的字段：${r.report.fields.map(([t, n]) => `${t}（${n} 处）`).join('、')}。已原样保留。`);
    items.push(...r.report.notes); if (r.skipped.length) items.push(`没有读取的文件：${r.skipped.slice(0, 10).join('、')}${r.skipped.length > 10 ? ` 等 ${r.skipped.length} 个` : ''}`);
    status.replaceChildren(h('p', { class: 'muted', role: 'status', text: `读到 ${convs.length} 段对话，共 ${msgs} 条消息。${r.media ? `附件有 ${r.media} 个，这里只显示名字。` : ''}${r.priv ? '账号资料文件已跳过，没有读取。' : ''}` }));
    if (items.length) { const b = h('div'); notice(b, 'warn', `有 ${items.length} 件事要告诉你`, '', h('ul', {}, items.slice(0, 40).map(t => h('li', { text: t })), items.length > 40 && h('li', { text: `还有 ${items.length - 40} 条类似的提示。` }))); status.append(b); }

    const search = h('input', { type: 'search', id: 'chat-search', placeholder: '搜标题和内容' }), found = h('p', { class: 'muted', role: 'status' }), list = h('ul', { class: 'conv-list' }), reader = h('div', { class: 'reader' }, h('p', { class: 'muted', text: '从清单里选一段对话。' })), chat = h('div', { class: 'chat' }, list, reader);
    const think = h('input', { type: 'checkbox', checked: true }), others = h('input', { type: 'checkbox', checked: true }), opt = () => ({ think: think.checked, others: others.checked });
    const all = h('button', { type: 'button', class: 'btn', text: '全部导出 Markdown', onclick: async () => {
      all.disabled = true; try { const { zipSync, strToU8 } = await import('../vendor/fflate/browser.js'), z = {}, used = new Set(); for (const [i, c] of convs.entries()) { const base = `${c.updated || c.created ? new Date(c.updated || c.created).toLocaleDateString('sv') + ' ' : ''}${safeName(c.title, 50)}`; let n = base, k = 2; while (used.has(n.toLowerCase())) n = `${base} (${k++})`; used.add(n.toLowerCase()); z[n + '.md'] = strToU8(toMarkdown(c, opt())); if (i % 50 === 49) await new Promise(r => setTimeout(r)); } download(new Blob([zipSync(z, { level: 4 })], { type: 'application/zip' }), '聊天备份-Markdown.zip'); } catch (e) { showError(status, e); } finally { all.disabled = false; } } });
    out.replaceChildren(h('div', { class: 'row fields' }, h('label', { class: 'field grow' }, '搜索', search), all), h('div', { class: 'row' }, h('label', { class: 'check' }, think, '导出时带思考过程'), h('label', { class: 'check' }, others, '导出时带其他版本')), found, chat);

    let q = '', timer = 0;
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { q = search.value.trim().toLowerCase(); limit = 100; chat.classList.remove('reading'); paint(); }, 150); });
    const count = (t, w) => { let n = 0, i = -1; while ((i = t.indexOf(w, i + 1)) >= 0) n++; return n; };
    function paint() {
      const words = q.split(/\s+/).filter(Boolean); shown = convs.map((_, i) => i).filter(i => words.every(w => texts[i].includes(w)));
      found.textContent = words.length ? (shown.length ? `${shown.length} 段对话里有“${words.join(' ')}”` : `没有找到“${words.join(' ')}”。换个短一点的词试试。`) : '';
      list.replaceChildren(...shown.slice(0, limit).map(i => { const c = convs[i]; let sub = c.broken ? '认不出结构，点开看原始数据' : `${day(c.updated || c.created)}，${c.count} 条${c.others.length ? `，另有 ${c.total - c.count} 条其他版本` : ''}`; if (words.length) { const t = plain(c).replace(/\s+/g, ' '), low = t.toLowerCase(), p = low.indexOf(words[0]); sub = `${count(low, words[0])} 处：…${t.slice(Math.max(0, p - 12), p + 26)}…`; } const b = h('button', { type: 'button', class: 'conv', onclick: () => read(i, words) }, h('b', { text: c.title }), h('span', { text: sub })); if (cur === i) b.setAttribute('aria-current', 'true'); return h('li', { 'data-i': String(i) }, b); }),
        shown.length > limit && h('li', {}, h('button', { type: 'button', class: 'conv', text: `再显示 100 段（还有 ${shown.length - limit} 段）`, onclick: () => { limit += 100; paint(); } })) || '');
    }
    const mark = (t, words) => { if (!words.length) return [t]; const low = t.toLowerCase(), o = []; if (low.length !== t.length) return [t]; let p = 0; while (p < t.length) { let at = -1, len = 0; for (const w of words) { const x = low.indexOf(w, p); if (x >= 0 && (at < 0 || x < at)) { at = x; len = w.length; } } if (at < 0) break; o.push(t.slice(p, at), h('mark', { text: t.slice(at, at + len) })); p = at + len; } o.push(t.slice(p)); return o; };
    function bubble(m, words) {
      const has = t => words.some(w => t.toLowerCase().includes(w)), fold = (title, t) => h('details', { open: has(t) }, h('summary', { text: title }), h('div', { class: 'msg-text' }, mark(t, words)));
      return h('article', { class: 'msg' + (m.role === 'me' ? ' me' : '') }, h('p', { class: 'msg-who' }, whoOf(m), h('span', { text: [full(m.time), m.model, m.status && statusOf(m.status)].filter(Boolean).join('　') })),
        m.parts.map(p => p.kind === 'text' ? h('div', { class: 'msg-text' }, mark(p.text, words)) : p.kind === 'think' ? fold('思考过程', p.text) : p.kind === 'search' ? fold('搜索到的网页', p.text) : p.kind === 'file' ? h('p', { class: 'muted', text: `附件：${p.text}` }) : h('details', { open: true }, h('summary', { text: `没见过的内容（${p.label}），原样显示` }), h('pre', { text: p.text.length > 20000 ? p.text.slice(0, 20000) + '\n…太长，导出 Markdown 可以看到全部' : p.text }))));
    }
    function read(i, words) {
      cur = i; const c = convs[i]; for (const li of list.children) li.dataset.i === String(i) ? li.firstChild.setAttribute('aria-current', 'true') : li.firstChild.removeAttribute('aria-current');
      chat.classList.add('reading');
      const back = h('button', { type: 'button', class: 'btn back', text: '返回清单', onclick: () => { chat.classList.remove('reading'); list.querySelector('[aria-current]')?.focus(); } });
      const md = h('button', { type: 'button', class: 'btn', text: '导出 Markdown', onclick: () => download(new Blob([toMarkdown(c, opt())], { type: 'text/markdown;charset=utf-8' }), safeName(c.title) + '.md') });
      if (c.broken) { reader.replaceChildren(h('div', { class: 'row' }, back, h('button', { type: 'button', class: 'btn', text: '保存原始数据', onclick: () => download(new Blob([c.raw], { type: 'application/json' }), safeName(c.title) + '.json') })), h('h2', { text: c.title }), h('div', { class: 'notice warn' }, h('p', { class: 'notice-main', text: `认不出这段内容的结构：${c.reason}。` }), h('p', { text: '下面是原始数据，一个字都没有改。' })), h('pre', { class: 'raw', text: c.raw.slice(0, 20000) + (c.raw.length > 20000 ? '\n…后面还有，请保存原始数据查看' : '') })); return; }
      const text = toContinue(c), said = h('p', { class: 'muted', role: 'status' }), LONG = 20000;
      const cp = (label, cls, lim) => h('button', { type: 'button', class: 'btn ' + cls, text: label, onclick: async () => { const t = lim ? toContinue(c, lim) : text; said.textContent = await copyText(t) ? `已复制 ${t.length} 字。打开别的 AI，粘贴，发送。思考过程和其他版本不在里面。` : '没有复制成功。请改用“导出 Markdown”，再把文件发给别的 AI。'; } });
      const body = h('div'), acts = h('div', { class: 'row' }, back, c.main.length > 0 && cp('复制，拿去接着聊', 'go'), text.length > LONG && cp('只复制最近约 2 万字', '', LONG), md);
      reader.replaceChildren(acts, said, h('h2', { text: c.title }), h('p', { class: 'muted', text: [c.created && `创建于 ${full(c.created)}`, `${c.count} 条消息`].filter(Boolean).join('，') }), body);
      if (text.length > LONG) said.textContent = `这段对话有 ${text.length} 字，有的 AI 一次收不下，可以只复制最近的部分。`;
      const more = (box, items, n0 = 100) => { let n = 0; const btn = h('button', { type: 'button', class: 'btn', onclick: () => grow(200) }), grow = k => { btn.remove(); box.append(...items.slice(n, n + k).map(m => bubble(m, words))); n += k; if (n < items.length) { btn.textContent = `继续显示（还有 ${items.length - n} 条）`; box.append(btn); } }; const hit = words.length ? items.findIndex(m => m.parts.some(p => words.some(w => p.text.toLowerCase().includes(w)))) : -1; grow(Math.max(n0, hit + 20)); };
      if (c.blank) body.append(h('p', { class: 'muted', text: '这段对话里没有文字。' })); else more(body, c.main);
      c.others.forEach((g, k) => { const box = h('div'), d = h('details', {}, h('summary', { text: `其他版本 ${k + 1}（${g.length} 条，重新提问或重新生成时留下的）` }), box); let done = false; const fill = () => { if (!done) { done = true; more(box, g); } }; d.addEventListener('toggle', fill); if (words.length && g.some(m => m.parts.some(p => words.some(w => p.text.toLowerCase().includes(w))))) { d.open = true; fill(); } body.append(d); });
      if (c.extra.length) body.append(h('details', { open: true }, h('summary', { text: '这段对话里没见过的字段，原样显示' }), c.extra.map(p => h('pre', { text: `${p.label}：${p.text.slice(0, 20000)}` }))));
      const hit = body.querySelector('mark'); if (hit) hit.scrollIntoView({ block: 'center' }); else if (getComputedStyle(back).display !== 'none') chat.scrollIntoView({ block: 'start' });
    }
    paint();
  }
}
