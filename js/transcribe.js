import { h, dropZone, fmtSize, fmtTime, fmtSpan, showError, progressBar, notice, baseName, download, copyText, UserError, isPhone } from './common.js';
import { HOSTS, MODELS, TURBO, CACHE, totalOf, isReady } from './models.js';
import { loudness, splitSpeech, placeSentences, tidyChinese, markLoops, toSrt } from './segment.js';

const LANGS = [['zh', '普通话'], ['en', '英语'], ['ja', '日语'], ['ko', '韩语'], ['fr', '法语'], ['de', '德语'], ['es', '西班牙语'], ['ru', '俄语']];
const store = { get(k, d) { try { return localStorage.getItem('tb.' + k) || d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('tb.' + k, v); } catch { /* 无痕模式 */ } } };
const pick = (label, list, value, onchange) => { const s = h('select', { onchange: () => onchange(s.value) }, list.map(([v, t]) => h('option', { value: v, text: t }))); s.value = value; return [h('label', { class: 'field' }, label, s), s]; };

export function mount(root) {
  let inMemory = false, gpu = false, worker = null, loaded = '', file = null, media = null, running = null, audioUrl = null;
  const status = h('div'), fileBox = h('div'), out = h('div'), sizeNote = h('p', { class: 'muted' });
  const [langF, lang] = pick('录音里说的是', LANGS, 'zh', () => {});
  const [modelF, model] = pick('下载哪一个', [[TURBO, ''], ['whisper-small', ''], ['whisper-base', '']], 'whisper-small', v => { store.set('model', v); tech.value = v; refresh(); });
  const [techF, tech] = pick('模型文件', [[TURBO, 'whisper-large-v3-turbo'], ['whisper-small', 'whisper-small'], ['whisper-base', 'whisper-base']], 'whisper-small', v => { model.value = v; store.set('model', v); refresh(); });
  const [hostF, host] = pick('模型从哪里下载', Object.entries(HOSTS).map(([k, v]) => [k, v.name]), store.get('host', 'ms'), v => { store.set('host', v); refresh(); });
  const [devF, dev] = pick('用什么来算', [['auto', '自动选择'], ['wasm', '兼容模式（出错时用）']], store.get('dev', 'auto'), v => { store.set('dev', v); chooseModel(); refresh(); });
  if (!HOSTS[host.value]) host.value = 'ms';
  const device = () => gpu && dev.value === 'auto' ? 'webgpu' : 'wasm';
  function chooseModel() {
    const canTurbo = device() === 'webgpu', saved = store.get('model', '');
    model.options[0].disabled = !canTurbo;
    tech.options[0].disabled = !canTurbo;
    // Turbo 峰值约占 6.5 GB 内存，读不到内存大小或不足 16 GB 时默认用 Small
    model.value = MODELS[saved]?.[device()] ? saved : canTurbo && navigator.deviceMemory >= 16 ? TURBO : 'whisper-small';
    tech.value = model.value;
  }
  function labelModels() {
    const devNow = device(), mb = m => fmtSize(totalOf(m, MODELS[m][devNow] ? devNow : 'webgpu'));
    model.options[0].text = `大的，${mb(TURBO)}，更准`;
    model.options[1].text = `小的，${mb('whisper-small')}，错字多些`;
    model.options[2].text = `更省地方的，约 ${mb('whisper-base')}，更容易听错`;
  }
  const start = h('button', { type: 'button', class: 'btn go', text: '开始转文字', disabled: true, onclick: run });
  const wipe = h('button', { type: 'button', class: 'btn', text: '删除已下载的模型', onclick: async () => { stopWorker(); await caches.delete(CACHE); await refresh(); notice(status, 'ok', '已经删除，空间腾出来了。', '下次转文字会重新下载。'); } });

  root.append(h('h1', { text: '录音转文字' }), h('p', { class: 'lead', text: '放入录音或视频，得到带时间的文字。识别在这台设备上进行，录音不会传出去。' }),
    dropZone({ title: '放入录音或视频', hint: '手机录音、语音备忘、会议视频都可以。', accept: 'audio/*,video/*,.m4a,.mp3,.wav,.mp4,.mov,.aac,.ogg,.webm,.flac', onFiles: ([f]) => open(f) }),
    fileBox, h('div', { class: 'row fields' }, langF, hostF), h('div', { class: 'row fields', id: 'dl-choice' }, modelF), sizeNote, h('div', { class: 'row' }, start),
    h('details', {}, h('summary', { text: '遇到问题时再看这里' }), h('p', { class: 'muted', text: '上面说的大的，模型文件名是 whisper-large-v3-turbo；小的是 whisper-small；更省地方的是 whisper-base。有显卡时用 WebGPU 计算，没有或出错时用兼容模式。' }), h('div', { class: 'row fields' }, techF, devF, wipe)), status, out);

  const ready = (async () => { try { // 苹果浏览器（含 iPhone 上所有浏览器）的显卡模式实测跑不动这个模型，直接用兼容模式，免得白下载
    const apple = /apple/i.test(navigator.vendor || ''), a = apple || isPhone() ? null : await navigator.gpu?.requestAdapter(); gpu = !!a; } catch { gpu = false; } chooseModel(); await refresh(); })();

  async function refresh() {
    labelModels();
    const has = await isReady(model.value, device());
    modelF.parentElement.hidden = has;
    sizeNote.textContent = inMemory && worker && loaded === model.value + '/' + device() ? '浏览器没有给够空间，语音模型只是临时放着。关掉页面后，下次要重新下载。用普通窗口（不是无痕窗口）打开，一般就能存下来。' : has ? '语音模型已经在这台设备上，不用再下载，断网也能转。'
      : `第一次使用要下载语音模型，约 ${fmtSize(totalOf(model.value, device()))}，建议连 Wi-Fi。只下载一次，之后断网也能用。下载不动时，换一个下载地址再试。`;
    if (!has && model.value === 'whisper-base') sizeNote.textContent += ' 这一档容易听错真人录音和专有名词，请对照原声检查。';
    if (!has && model.value === TURBO) sizeNote.textContent += ' 大的要 16 GB 以上内存，电脑内存不够或用手机时请选小的。';
    wipe.disabled = !(globalThis.caches && await caches.has(CACHE).catch(() => false));
  }

  async function open(f) {
    if (running) { notice(status, 'warn', '上一个还在转。', '先点“停止”，再换文件。'); return; }
    file = f; media = null; start.disabled = true; out.replaceChildren(); status.replaceChildren();
    fileBox.replaceChildren(h('p', { class: 'muted', text: '正在查看文件…' }));
    try {
      const M = await import('./media.js'); const m = await M.openMedia(f);
      if (file !== f) return;
      if (!m.input && f.size > 300e6) throw new UserError('认不出这个文件是什么格式。', '请先另存成 MP3、M4A 或 MP4。');
      media = m; start.disabled = false;
      fileBox.replaceChildren(h('div', { class: 'filebar' }, h('b', { text: f.name }), h('span', { class: 'muted', text: fmtSize(f.size) + (m.duration ? `，长 ${fmtTime(m.duration)}` : '') })));
      if (m.duration > 5400) notice(status, 'warn', `这段录音有 ${fmtSpan(m.duration)}，会转很久，也比较占内存。`, '电脑上请保持页面打开、插着电源；手机上建议先剪成一小时以内的几段。');
    } catch (e) { fileBox.replaceChildren(); showError(status, e); }
  }

  function stopWorker() { inMemory = false; worker?.terminate(); worker = null; loaded = ''; }

  // 等 Worker 的下一个结果；Worker 崩掉也会报错，不会一直转圈
  const ask = (msg, transfer, onNote, signal) => new Promise((ok, bad) => {
    const w = worker, end = (f, v) => { w.removeEventListener('message', on); w.removeEventListener('error', crash); signal.removeEventListener('abort', stop); f(v); };
    const on = ({ data }) => { if (data.type === 'error') end(bad, Object.assign(new Error(data.message), { code: data.code, engine: true })); else if (data.type === 'ready' || data.type === 'result') end(ok, data); else onNote?.(data); };
    const crash = e => { e.preventDefault?.(); end(bad, Object.assign(new Error(e.message || '识别程序没有启动'), { engine: true })); };
    const stop = () => { end(bad, new DOMException('', 'AbortError')); stopWorker(); };
    w.addEventListener('message', on); w.addEventListener('error', crash); signal.addEventListener('abort', stop, { once: true });
    w.postMessage(msg, transfer || []);
  });

  async function load(device, bar, signal) {
    const tag = model.value + '/' + device; if (worker && loaded === tag) return;
    stopWorker(); worker = new Worker(new URL('./transcribe-worker.js', import.meta.url), { type: 'module' });
    const hello = await new Promise(r => { worker.addEventListener('message', () => r(true), { once: true }); worker.addEventListener('error', e => { e.preventDefault?.(); r(false); }, { once: true }); });
    if (signal.aborted) { stopWorker(); throw new DOMException('', 'AbortError'); }
    if (!hello) { stopWorker(); throw Object.assign(new Error('worker'), { code: 'BOOT', engine: true }); }
    const total = totalOf(model.value, device), had = await isReady(model.value, device);
    const old = /^((?!chrome|android).)*safari/i.test(navigator.userAgent) && !navigator.gpu;
    const once = '只下载这一次，以后断网也能用。识别在你自己的设备上进行，录音不会上传。';
    bar.set(null, had ? '正在启动语音模型…' : '正在连接下载地址…');
    if (!had && bar.el.parentElement && !bar.el.parentElement.querySelector('.dl-once')) bar.el.after(h('p', { class: 'muted dl-once', text: once }));
    await ask({ cmd: 'load', model: model.value, host: host.value, device, plain: old }, null, d => {
      if (d.type === 'bytes' && !had) bar.set(d.n / total, `正在下载语音模型 ${fmtSize(d.n)} / ${fmtSize(total)}`);
      if (d.type === 'memory') inMemory = true;
      if (d.type === 'starting') { bar.set(null, '正在启动语音模型…'); bar.el.parentElement?.querySelector('.dl-once')?.remove(); }
    }, signal);
    loaded = tag; navigator.storage?.persist?.().catch(() => {}); refresh();
  }

  async function run() {
    await ready;
    const ctl = new AbortController(), signal = ctl.signal; running = ctl; start.disabled = true;
    const bar = progressBar('正在读取声音…', () => ctl.abort()); status.replaceChildren(bar.el);
    const f = file, m = media, language = lang.value; let lock = null; const lines = [];
    try {
      lock = await navigator.wakeLock?.request('screen').catch(() => null);
      const M = await import('./media.js');
      const pcm = await M.toSpeechPcm(m, v => bar.set(v, `正在读取声音 ${Math.floor(v * 100)}%`), signal);
      const db = loudness(pcm), parts = splitSpeech(pcm, db), total = pcm.length / 16000;
      if (!parts.length) throw new UserError('没有听到说话声。', '这段录音几乎是静音。请先播放一遍，确认声音正常。');
      try { await load(device(), bar, signal); }
      catch (e) {
        if (!e.engine || e.code || device() === 'wasm') throw e;
        console.warn('显卡模式失败', e); dev.value = 'wasm'; chooseModel(); await refresh(); // 显卡跑不动就换兼容模式，要不要多下载由用户定
        if (!await isReady(model.value, 'wasm')) throw new UserError('这台设备的显卡跑不了语音模型，已经帮你换成兼容模式。', `再点一次“开始转文字”。兼容模式要另外下载约 ${fmtSize(totalOf(model.value, 'wasm'))}。`);
        await load('wasm', bar, signal);
      }
      const view = showResult(f, m, lines, language);
      const t0 = performance.now(); let doneS = 0; const allS = parts.reduce((a, [x, y]) => a + y - x, 0) / 16000;
      bar.set(0, '正在识别…');
      for (const [a, b] of parts) {
        const piece = pcm.slice(a, b), r = await ask({ cmd: 'run', pcm: piece, language }, [piece.buffer], null, signal);
        const from = a / 16000, len = (b - a) / 16000;
        for (const c of r.chunks) {
          let text = markLoops(c.text.trim()); if (!text) continue;
          if (language === 'zh') text = tidyChinese(await simplify(text));
          const s = Math.min(len, c.t?.[0] ?? 0), e = Math.min(len, c.t?.[1] ?? len);
          for (const l of placeSentences(text, from + s, from + Math.max(e, s + 0.2), db)) { l.start += m.offset || 0; l.end += m.offset || 0; const prev = lines.at(-1); if (prev && l.start < prev.end) l.start = prev.end; if (l.end <= l.start) l.end = l.start + 0.3; lines.push(l); view.add(l); }
        }
        doneS += len; const left = (performance.now() - t0) / 1000 / doneS * (allS - doneS);
        bar.set(doneS / allS, `正在识别 ${Math.floor(doneS / allS * 100)}%（${fmtTime(b / 16000)} / ${fmtTime(total)}）` + (left > 3 ? `，大约还要 ${fmtSpan(left)}` : ''));
      }
      if (!lines.length) { out.replaceChildren(); throw new UserError('没有识别出文字。', '确认“录音里说的是”选对了语言，或换一个下载选项再试。'); }
      status.replaceChildren(); view.finish();
    } catch (e) {
      if (e.name === 'AbortError') notice(status, 'warn', '已经停止。', lines.length ? '下面是停止前转出来的部分，可以照常保存。' : '');
      else showError(status, explain(e));
    } finally { lock?.release?.().catch(() => {}); running = null; start.disabled = !media; }
  }

  function explain(e) {
    const other = host.value === 'ms' ? HOSTS.hf.name : HOSTS.ms.name;
    if (e.code === 'NETWORK') return new UserError('语音模型没有下载下来，网络中断或连不上下载地址。', `请检查网络，再点一次“开始转文字”。还是不行，就把“模型从哪里下载”换成“${other}”。`);
    if (e.code === 'BOOT') return new UserError('转文字用的程序没有加载出来，多半是现在没有联网。', '第一次使用要联网下载程序和语音模型。请连上网，刷新页面再试；用过一次之后，断网也能转。');
    if (e.code === 'BAD_FILE') return new UserError('下载到的模型文件不对。', `可能是网络需要登录，或下载地址变了。请换成“${other}”再试。`);
    if (e.engine) { stopWorker(); console.error(e); return new UserError('识别程序中途停了，多半是内存不够。', '关掉其他网页再试；或在“遇到问题时再看这里”里改选更省地方的模型，或选兼容模式。'); }
    return e;
  }

  let conv = null;
  async function simplify(t) { conv ||= (await import('../vendor/opencc/t2cn.js')).Converter({ from: 't', to: 'cn' }); return conv(t); }

  function showResult(f, m, lines, language) {
    if (audioUrl) URL.revokeObjectURL(audioUrl); audioUrl = URL.createObjectURL(f);
    const player = h('audio', { controls: true, src: audioUrl, preload: 'metadata' }), list = h('ol', { class: 'lines' }), acts = h('div', { class: 'row' });
    const name = baseName(f.name), text = stamps => lines.filter(l => l.text.trim()).map(l => stamps ? `[${fmtTime(l.start)}] ${l.text}` : l.text).join('\n');
    const save = (s, ext) => download(new Blob(['\ufeff' + s.replace(/\n/g, '\r\n')], { type: 'text/plain;charset=utf-8' }), `${name}.${ext}`);
    const withTime = h('input', { type: 'checkbox', checked: true });
    const copy = h('button', { type: 'button', class: 'btn', text: '复制全文', onclick: async () => { const ok = await copyText(text(withTime.checked)); copy.textContent = ok ? '已复制' : '没复制成功，请用下载'; setTimeout(() => copy.textContent = '复制全文', 2000); } });
    acts.append(h('button', { type: 'button', class: 'btn go', text: '下载 TXT 文字', onclick: () => save(text(withTime.checked), 'txt') }), h('button', { type: 'button', class: 'btn', text: '下载 SRT 字幕', onclick: () => save(toSrt(lines.filter(l => l.text.trim())), 'srt') }), copy, h('label', { class: 'check' }, withTime, '文字里带时间'));
    const done = h('p', { class: 'muted' });
    out.replaceChildren(h('div', { class: 'result' }, h('h2', { text: '转出来的文字' }), done, player, acts, list));
    return {
      add(l) {
        const box = h('div', { class: 'line-text', role: 'textbox', 'aria-label': `${fmtTime(l.start)} 的文字`, text: l.text, lang: language, oninput: () => { l.text = box.textContent.replace(/\s*\n\s*/g, ' '); } });
        box.contentEditable = 'true';
        box.addEventListener('paste', e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s*\n\s*/g, ' ')); });
        list.append(h('li', {}, h('button', { type: 'button', class: 'stamp', text: fmtTime(l.start), 'aria-label': `从 ${fmtTime(l.start)} 开始播放`, onclick: () => { player.currentTime = l.start; player.play().catch(() => {}); } }), box));
      },
      finish() { done.textContent = '机器会听错人名、数字和专有名词。点时间可以回听，点文字可以直接改，改完再下载。'; },
    };
  }
}
