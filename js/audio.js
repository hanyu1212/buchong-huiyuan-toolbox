import { h, dropZone, fmtSize, fmtTime, showError, progressBar, notice, baseName, UserError } from './common.js';

export function mount(root) {
  const out = h('div'), bar = h('div');
  let abort = null, urls = [];
  const zone = dropZone({ title: '放入视频或录音', hint: '点这里选文件，或直接拖进来。支持 MP4、MOV、M4A、MP3、WAV 等。', accept: 'video/*,audio/*,.mp4,.mov,.m4a,.mp3,.wav,.mkv,.webm,.aac,.flac,.ogg', onFiles: ([f]) => open(f) });
  root.append(h('h1', { text: '取音频' }), h('p', { class: 'lead', text: '把视频里的声音单独存成一个文件。默认原样取出，音质不变，几秒就好。' }), zone, bar, out);

  async function open(file) {
    abort?.abort(); urls.forEach(URL.revokeObjectURL); urls = [];
    bar.replaceChildren(); out.replaceChildren(h('p', { class: 'muted', text: '正在查看文件…' }));
    try {
      const M = await import('./media.js');
      const m = await M.openMedia(file);
      if (!m.input) throw new UserError('认不出这个文件是什么格式。', '请确认它是视频或录音。如果是微信、QQ 里的文件，先保存到手机或电脑再选。');
      const ext = m.native?.[0]?.toUpperCase();
      const results = h('div'), status = h('div');
      const buttons = h('div', { class: 'row' },
        m.native && h('button', { type: 'button', class: 'btn go', text: `取出原声（${ext}）`, onclick: () => go('原声', M.takeOriginal) }),
        ext !== 'WAV' && h('button', { type: 'button', class: 'btn', text: '存成 WAV', onclick: () => goWav() }),
        ext !== 'MP3' && h('button', { type: 'button', class: 'btn', text: '存成 MP3', onclick: () => go('MP3', M.toMp3) }));
      zone.classList.add('compact'); bar.replaceChildren(h('div', { class: 'filebar' }, h('b', { text: file.name }), h('span', { class: 'muted', text: `${fmtSize(file.size)}，声音长 ${fmtTime(m.duration)}` })), buttons,
        h('p', { class: 'muted', text: `不知道选哪个，就用第一个。WAV 适合剪辑软件，体积大（约 ${fmtSize(M.wavSize(m))}）；MP3 适合老设备，会重新压缩一次。` }));
      if (m.count > 1) bar.append(h('p', { class: 'muted', text: `这个文件有 ${m.count} 条音轨，这里处理的是默认播放的那一条。` }));
      if (!m.native) notice(status, 'warn', '原声的格式比较特殊，不能直接取出。', '可以试试存成 WAV 或 MP3。');
      out.replaceChildren(status, results);

      const goWav = () => {
        const size = M.wavSize(m);
        if (size < 500e6 || size > 1.9e9) return go('WAV', M.toWav);
        notice(status, 'warn', `WAV 大约有 ${fmtSize(size)}，手机可能会卡住或闪退。`, '不是必须要 WAV 的话，建议用“取出原声”。', h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', text: '仍然存成 WAV', onclick: () => go('WAV', M.toWav) })));
      };
      const go = async (label, fn) => {
        abort = new AbortController(); const mine = abort;
        const p = progressBar('正在处理…', () => mine.abort());
        status.replaceChildren(p.el); for (const b of buttons.children) b.disabled = true;
        try {
          const r = await fn(m, v => p.set(v, `正在处理 ${Math.floor(v * 100)}%`), mine.signal);
          const url = URL.createObjectURL(r.blob); urls.push(url);
          const name = `${baseName(file.name)}.${r.ext}`;
          status.replaceChildren();
          results.prepend(h('div', { class: 'result' }, h('b', { text: `${label}${/[A-Z0-9]$/.test(label) ? ' ' : ''}好了：${name}` }), h('span', { class: 'muted', text: `　${fmtSize(r.blob.size)}` }),
            h('audio', { controls: true, src: url, preload: 'metadata' }), h('a', { class: 'btn go', href: url, download: name, text: '下载' })));
        } catch (e) {
          if (e.name === 'AbortError') notice(status, 'warn', '已经停止，没有生成文件。'); else showError(status, e);
        } finally { for (const b of buttons.children) b.disabled = false; }
      };
    } catch (e) { showError(out, e); }
  }
}
