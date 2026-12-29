import { h, dropZone, fmtSize, showError, notice, progressBar, baseName, safeName, download, UserError } from './common.js';
import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';
const V = new URL('../vendor/pdfjs/', import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = V + 'pdf.worker.min.mjs';

// “1-3, 5, 8-” 变成 [[0,1,2],[4],[7,8,9]]
export function parseRanges(s, total) {
  const bits = s.replace(/[，、；;\s]+/g, ',').replace(/[－—–~～至到]/g, '-').split(',').filter(Boolean);
  if (!bits.length) throw new UserError('还没有写页码。', '例如写 1-3, 5 会得到两个文件：第 1 到 3 页，和第 5 页。');
  return bits.map(b => {
    const m = b.match(/^(\d+)(?:(-)(\d*))?$/); if (!m) throw new UserError(`看不懂“${b}”。`, '请写成 1-3, 5 这样，用逗号分开。');
    const a = +m[1], z = m[2] ? (m[3] ? +m[3] : total) : a;
    if (a < 1 || z > total || a > z) throw new UserError(`“${b}”超出了范围。`, `现在一共 ${total} 页，请写 1 到 ${total} 之间的页码，小的在前。`);
    return Array.from({ length: z - a + 1 }, (_, i) => a - 1 + i);
  });
}

export function mount(root) {
  let pages = [], seq = 0, worker = null, calls = new Map(), busy = false; const sel = new Set(), docs = new Map();
  const status = h('div'), grid = h('ol', { class: 'pages', 'aria-label': '页面清单' }), count = h('p', { class: 'muted', role: 'status' }), work = h('div', { hidden: true });
  root.append(h('h1', { text: 'PDF 小工具' }), h('p', { class: 'lead', text: '把 PDF 和图片都放进来，每一页会排成一张清单。调好顺序和方向，再存成一个或几个 PDF。' }),
    dropZone({ title: '放入 PDF 或图片', hint: '可以一次选多个，也可以分几次加。原文件不会被改动。', accept: '.pdf,application/pdf,image/*', multiple: true, onFiles: add }), status, work);

  const act = (text, fn, cls = '') => h('button', { type: 'button', class: 'btn ' + cls, text, onclick: fn });
  const onSel = [act('转向', () => turn()), act('往前移', () => shift(-1)), act('往后移', () => shift(1)), act('移到第几页', () => moveTo()), act('去掉', () => remove())];
  const paper = h('select', {}, h('option', { value: 'a4', text: 'A4 纸（适合打印）' }), h('option', { value: 'fit', text: '和图片一样大' }));
  const how = h('select', {}, h('option', { value: 'each', text: '每页存一个' }), h('option', { value: 'n', text: '每几页存一个' }), h('option', { value: 'range', text: '按页码分' }), h('option', { value: 'sel', text: '只存选中的页' }));
  const nIn = h('input', { type: 'number', min: '1', max: '9999' }), rIn = h('input', { type: 'text', placeholder: '例如 1-3, 5' }); nIn.value = '2';
  const nF = h('label', { class: 'field', hidden: true }, '几页一个', nIn), rF = h('label', { class: 'field', hidden: true }, '页码', rIn), paperF = h('label', { class: 'field' }, '图片页的大小', paper);
  how.addEventListener('change', () => { nF.hidden = how.value !== 'n'; rF.hidden = how.value !== 'range'; });
  const saveAll = act('存成一个 PDF', () => save([pages], 'one'), 'go'), saveSplit = act('拆分并下载', split);
  const allBtn = act('全选', () => { const full = sel.size === pages.length; sel.clear(); if (!full) pages.forEach(p => sel.add(p.id)); paint(); });
  work.append(h('div', { class: 'toolbar' }, count, h('div', { class: 'row' }, allBtn, ...onSel)), grid,
    h('h2', { text: '合并保存' }), h('div', { class: 'row fields' }, paperF, saveAll), h('h2', { text: '拆分' }), h('div', { class: 'row fields' }, h('label', { class: 'field' }, '怎么拆', how), nF, rF, saveSplit),
    h('p', { class: 'muted', text: '目录书签、可填写的表格和电子签名，存成新文件后可能会失效。' }), h('div', { class: 'row' }, act('清空重来', reset)));

  function call(msg, transfer = [], onStep) {
    if (!worker) {
      worker = new Worker(new URL('./pdf-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => { const c = calls.get(data.n); if (!c) return; if (data.step) return c.onStep?.(data.step); calls.delete(data.n); data.error ? c.bad(Object.assign(new Error(data.error), { kind: data.name })) : c.ok(data); };
      worker.onerror = e => { for (const c of calls.values()) c.bad(new Error(e.message || 'PDF 后台没有启动')); calls.clear(); worker = null; };
    }
    return new Promise((ok, bad) => { const n = ++seq; calls.set(n, { ok, bad, onStep }); worker.postMessage({ ...msg, n }, transfer); });
  }

  async function add(files) {
    if (busy) return; busy = true;
    const total = files.reduce((a, f) => a + f.size, 0), problems = [], bar = progressBar('正在打开…'); status.replaceChildren(bar.el);
    if (total > 150e6) bar.set(null, `文件一共 ${fmtSize(total)}，比较大，请多等一会儿…`);
    for (const [i, f] of files.entries()) {
      bar.set(i / files.length, `正在打开 ${f.name}`);
      try { if (f.size > 800e6) throw new UserError('文件超过 800 MB，浏览器装不下。', '请在电脑上先用其他软件压缩一下。');
        /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name) ? await addPdf(f) : await addImage(f); }
      catch (e) { if (!(e instanceof UserError)) console.warn(f.name, e); problems.push(`${f.name}：${e instanceof UserError ? e.message + e.next : '打不开，文件可能损坏了。请先确认它能正常打开。'}`); }
    }
    busy = false; status.replaceChildren(); render();
    if (problems.length) notice(status, 'bad', problems.length === files.length ? '没有加进来。' : `有 ${problems.length} 个文件没加进来，其他的已经加好。`, '', h('ul', {}, problems.map(p => h('li', { text: p }))));
  }
  async function addPdf(f) {
    const buf = await f.arrayBuffer(), head = new TextDecoder('latin1').decode(buf.slice(0, 1024));
    if (!f.size) throw new UserError('文件是空的。', '请重新下载一份。');
    if (!head.includes('%PDF')) throw new UserError('这不是真正的 PDF。', /<html|<!doctype/i.test(head) ? '它其实是一个网页，多半是下载时没有登录。请重新下载。' : '可能是改过后缀名的其他文件。');
    const id = 'd' + ++seq, copy = buf.slice(0); let r;
    try { r = await call({ cmd: 'add', id, bytes: buf }, [buf]); }
    catch (e) { if (/encrypt|password/i.test(e.message + e.kind)) throw new UserError('这个 PDF 加了密码保护。', '请先用能打开它的软件输入密码，再选“打印”并另存为 PDF，然后把新文件放进来。'); throw new UserError('打不开，文件可能损坏了。', '请先确认它能正常打开，或重新下载一份。'); }
    docs.set(id, pdfjs.getDocument({ data: copy, cMapUrl: V + 'cmaps/', cMapPacked: true, standardFontDataUrl: V + 'standard_fonts/', wasmUrl: V + 'wasm/', isEvalSupported: false }));
    for (let i = 0; i < r.count; i++) pages.push({ id: 'p' + ++seq, doc: id, page: i, rotate: 0, name: f.name });
  }
  async function addImage(f) {
    let bmp; try { bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }); }
    catch { throw new UserError('这个文件不是 PDF，也不是能识别的图片。', /\.hei[cf]$/i.test(f.name) ? 'HEIC 照片请用苹果设备的 Safari 打开本页，或先存成 JPG。' : '图片请用 JPG、PNG 或 WebP。'); }
    let bytes = new Uint8Array(await f.arrayBuffer()), type = f.type;
    const sideways = type === 'image/jpeg' && jpegTurn(bytes) > 1, huge = Math.max(bmp.width, bmp.height) > 6000;
    if (!['image/jpeg', 'image/png'].includes(type) || sideways || huge) { // 其他格式、带旋转标记或特别大的照片，重新画一遍
      const k = Math.min(1, 6000 / Math.max(bmp.width, bmp.height)), c = h('canvas', {}); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      const g = c.getContext('2d'); type = type === 'image/jpeg' || c.width * c.height > 4e6 ? 'image/jpeg' : 'image/png';
      if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); } g.drawImage(bmp, 0, 0, c.width, c.height);
      const b = await new Promise(r => c.toBlob(r, type, 0.92)); if (!b) throw new UserError('图片太大，处理不了。', '请先把图片缩小一些。'); bytes = new Uint8Array(await b.arrayBuffer());
    }
    bmp.close(); pages.push({ id: 'p' + ++seq, img: 'i' + seq, type, bytes, rotate: 0, name: f.name, url: URL.createObjectURL(new Blob([bytes], { type })) });
  }
  function jpegTurn(b) { // 读照片里的方向标记
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let p = 2;
    try { while (p < v.byteLength - 4) { const mk = v.getUint16(p), len = v.getUint16(p + 2); if (mk === 0xffe1 && v.getUint32(p + 4) === 0x45786966) { const t = p + 10, le = v.getUint16(t) === 0x4949, d = t + v.getUint32(t + 4, le), n = v.getUint16(d, le); for (let i = 0; i < n; i++) if (v.getUint16(d + 2 + i * 12, le) === 0x0112) return v.getUint16(d + 10 + i * 12, le); return 1; } if ((mk & 0xff00) !== 0xff00 || mk === 0xffda) return 1; p += 2 + len; } } catch { /* 标记不完整 */ } return 1;
  }

  const seen = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { seen.unobserve(e.target); thumb(e.target.closest('li').dataset.id); } }), { rootMargin: '300px' }) : null;
  const cards = new Map(); let chain = Promise.resolve();
  function thumb(id) {
    chain = chain.then(async () => {
      const p = pages.find(x => x.id === id), card = cards.get(id); if (!p || !card || p.drawn) return; p.drawn = true;
      const sheet = card.querySelector('.sheet');
      if (p.url) { const im = h('img', { src: p.url, alt: '' }); sheet.replaceChildren(im); spin(p); return; }
      const task = docs.get(p.doc); if (!task) return; const pg = await (await task.promise).getPage(p.page + 1), v0 = pg.getViewport({ scale: 1 }), k = Math.min(124 / v0.width, 160 / v0.height) * Math.min(2, devicePixelRatio || 1), v = pg.getViewport({ scale: k });
      const c = h('canvas'); c.width = Math.ceil(v.width); c.height = Math.ceil(v.height); c.style.width = Math.ceil(v.width / Math.min(2, devicePixelRatio || 1)) + 'px';
      await pg.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: v }).promise; pg.cleanup(); sheet.replaceChildren(c); spin(p);
    }).catch(e => { console.warn('缩略图', e); const s = cards.get(id)?.querySelector('.sheet'); if (s) s.textContent = '预览不了，不影响保存'; });
  }
  function spin(p) { const x = cards.get(p.id)?.querySelector('canvas,img'); if (x) { const side = p.rotate % 180 !== 0, w = x.width || x.naturalWidth, t = x.height || x.naturalHeight; x.style.transform = `rotate(${p.rotate}deg)` + (side && Math.max(w, t) ? ' scale(.75)' : ''); } }

  let dragId = null;
  function card(p) {
    const b = h('button', { type: 'button', class: 'page', onclick: () => { sel.has(p.id) ? sel.delete(p.id) : sel.add(p.id); paint(); } }, h('span', { class: 'sheet', text: '…' }), h('b', { class: 'no' }), h('span', { class: 'src', text: p.doc ? `${baseName(p.name)} 第 ${p.page + 1} 页` : p.name, title: p.name }));
    const li = h('li', { draggable: true, 'data-id': p.id }, b);
    li.addEventListener('dragstart', e => { dragId = p.id; li.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.id); });
    li.addEventListener('dragend', () => { dragId = null; grid.querySelectorAll('.drag,.before').forEach(x => x.classList.remove('drag', 'before')); });
    li.addEventListener('dragover', e => { if (dragId) { e.preventDefault(); li.classList.add('before'); } });
    li.addEventListener('dragleave', () => li.classList.remove('before'));
    li.addEventListener('drop', e => { if (!dragId || dragId === p.id) return; e.preventDefault(); const from = pages.findIndex(x => x.id === dragId), [m] = pages.splice(from, 1); pages.splice(pages.findIndex(x => x.id === p.id), 0, m); render(); });
    cards.set(p.id, li); if (seen) seen.observe(b.firstChild); else thumb(p.id); return li;
  }
  function render() { grid.replaceChildren(...pages.map(p => cards.get(p.id) || card(p))); work.hidden = !pages.length; root.querySelector('.drop').classList.toggle('compact', !!pages.length); paint(); }
  function paint() {
    pages.forEach((p, i) => { const b = cards.get(p.id).firstChild, on = sel.has(p.id); b.setAttribute('aria-pressed', on); b.querySelector('.no').textContent = `${i + 1}`; b.setAttribute('aria-label', `第 ${i + 1} 页，来自 ${p.name}${p.doc ? ` 第 ${p.page + 1} 页` : ''}${p.rotate ? `，已转 ${p.rotate} 度` : ''}`); });
    count.textContent = sel.size ? `一共 ${pages.length} 页，选中了 ${sel.size} 页` : `一共 ${pages.length} 页。点一下页面就能选中，电脑上也可以直接拖动换位置。`;
    onSel.forEach(b => b.disabled = !sel.size); allBtn.textContent = sel.size === pages.length ? '全不选' : '全选'; paperF.hidden = !pages.some(p => p.img);
  }
  const chosen = () => pages.filter(p => sel.has(p.id));
  function turn() { for (const p of chosen()) { p.rotate = (p.rotate + 90) % 360; spin(p); } paint(); }
  function shift(d) {
    const idx = pages.map((p, i) => sel.has(p.id) ? i : -1).filter(i => i >= 0); if (d > 0) idx.reverse();
    let edge = d < 0 ? 0 : pages.length - 1;
    for (const i of idx) { if (i === edge) { edge -= d; continue; } [pages[i], pages[i + d]] = [pages[i + d], pages[i]]; } render();
  }
  function moveTo() { const v = prompt(`把选中的 ${sel.size} 页移到第几页？（1 到 ${pages.length}）`); if (v == null) return; const n = parseInt(v, 10); if (!(n >= 1 && n <= pages.length)) { notice(status, 'warn', '没有移动。', `请填 1 到 ${pages.length} 之间的数字。`); return; } const mv = chosen(), rest = pages.filter(p => !sel.has(p.id)); rest.splice(Math.min(n - 1, rest.length), 0, ...mv); pages = rest; status.replaceChildren(); render(); }
  function forget(list) { for (const p of list) { cards.delete(p.id); sel.delete(p.id); if (p.url) URL.revokeObjectURL(p.url); } for (const id of [...docs.keys()]) if (!pages.some(p => p.doc === id)) { docs.get(id).destroy(); docs.delete(id); call({ cmd: 'drop', id }).catch(() => {}); } }
  function remove() { const gone = chosen(); pages = pages.filter(p => !sel.has(p.id)); forget(gone); render(); }
  function reset() { const gone = pages; pages = []; forget(gone); status.replaceChildren(); render(); }

  function split() {
    try {
      const t = pages.length; let g;
      if (how.value === 'each') g = pages.map(p => [p]);
      else if (how.value === 'n') { const n = parseInt(nIn.value, 10); if (!(n >= 1)) throw new UserError('“几页一个”要填 1 以上的数字。'); g = []; for (let i = 0; i < t; i += n) g.push(pages.slice(i, i + n)); }
      else if (how.value === 'range') g = parseRanges(rIn.value, t).map(r => r.map(i => pages[i]));
      else { if (!sel.size) throw new UserError('还没有选中任何一页。', '先在上面的清单里点选要存的页。'); g = [chosen()]; }
      save(g, 'split');
    } catch (e) { showError(status, e); }
  }
  async function save(groups, kind) {
    if (busy) return; busy = true; saveAll.disabled = saveSplit.disabled = true;
    const bar = progressBar('正在保存…'); status.replaceChildren(bar.el); status.scrollIntoView({ block: 'nearest' });
    try {
      const out = await call({ cmd: 'build', paper: paper.value, groups: groups.map(g => g.map(({ doc, page, img, type, bytes, rotate }) => ({ doc, page, img, type, bytes, rotate }))) }, [], n => bar.set(n / groups.length, `正在保存 ${n} / ${groups.length}`));
      const name = safeName(baseName(pages[0].name)), label = g => { const a = pages.indexOf(g[0]) + 1, z = pages.indexOf(g.at(-1)) + 1; return a === z ? `第${a}页` : `第${a}-${z}页`; };
      let blob, file;
      if (out.files.length === 1) { blob = new Blob([out.files[0]], { type: 'application/pdf' }); file = kind === 'one' ? `${name}-整理后.pdf` : how.value === 'sel' ? `${name}-选中的页.pdf` : `${name}-${label(groups[0])}.pdf`; }
      else { const { zipSync } = await import('../vendor/fflate/browser.js'), w = String(out.files.length).length, z = {}; out.files.forEach((f, i) => { z[`${String(i + 1).padStart(w, '0')}-${name}-${label(groups[i])}.pdf`] = f; }); blob = new Blob([zipSync(z, { level: 0 })], { type: 'application/zip' }); file = `${name}-拆分.zip`; }
      download(blob, file);
      notice(status, 'ok', `存好了：${file}（${fmtSize(blob.size)}）`, out.files.length > 1 ? `里面有 ${out.files.length} 个 PDF，双击 ZIP 就能解开。` : `一共 ${groups[0].length} 页。`, h('div', { class: 'row' }, act('没看到下载？再存一次', () => download(blob, file))));
    } catch (e) { showError(status, e); } finally { busy = false; saveAll.disabled = saveSplit.disabled = false; }
  }
}
