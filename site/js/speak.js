import { h, notice } from './common.js';

// 每句单独念：避免部分浏览器长文念到一半断掉，也方便暂停和跳句
export function cutSentences(text) {
  const raw = text.match(/[^。！？!?；;\n]*[。！？!?；;\n]+["”』」）)]*|[^。！？!?；;\n]+$/g) || [];
  const out = [];
  for (const s of raw.flatMap(x => x.split(/(?<=[a-zA-Z]{2}\.)(?=\s)/))) {
    let rest = s;
    while ([...rest].length > 120) {
      const head = [...rest].slice(0, 120).join(''), at = Math.max(head.lastIndexOf('，'), head.lastIndexOf('、'), head.lastIndexOf(','), head.lastIndexOf(' '));
      const n = at > 30 ? at + 1 : head.length; out.push(rest.slice(0, n)); rest = rest.slice(n);
    }
    if (/[\p{L}\p{N}]/u.test(rest) || !out.length) out.push(rest); else out[out.length - 1] += rest;
  }
  return out.filter(s => s.trim());
}

export function mount(root) {
  const synth = window.speechSynthesis, box = h('div');
  root.append(h('h1', { text: '朗读文字' }), h('p', { class: 'lead', text: '贴一段文字，用这台设备自带的声音念出来。' }));
  if (!synth || !window.SpeechSynthesisUtterance) { notice(box, 'bad', '这个浏览器不会朗读。', '请换用系统自带的浏览器，或最新版的 Chrome、Edge、Safari。微信里打开的话，点右上角选“在浏览器打开”。'); root.append(box); return; }

  let voices = [], sents = [], at = 0, state = 'idle', turn = 0, hang = 0;
  const text = h('textarea', { rows: 9, id: 'speak-text', placeholder: '把要听的文字贴在这里' });
  const voice = h('select'), rate = h('input', { type: 'range', min: '0.5', max: '2', step: '0.1' }), rateText = h('span', { text: '1.0 倍' });
  rate.value = '1';
  const main = h('button', { type: 'button', class: 'btn go', text: '开始朗读', disabled: true, onclick: () => state === 'playing' ? pause() : state === 'paused' ? play(at) : begin() });
  const stop = h('button', { type: 'button', class: 'btn', text: '停止', disabled: true, onclick: halt });
  const prev = h('button', { type: 'button', class: 'btn', text: '上一句', disabled: true, onclick: () => play(Math.max(0, at - 1)) });
  const next = h('button', { type: 'button', class: 'btn', text: '下一句', disabled: true, onclick: () => play(Math.min(sents.length - 1, at + 1)) });
  const list = h('div', { class: 'sentences', role: 'group', 'aria-label': '点任意一句，从那里开始念' }), listWrap = h('div', { hidden: true }, h('h2', { text: '点任意一句，从那里开始念' }), list);
  root.append(h('label', { class: 'field', for: 'speak-text' }, '要念的文字'), text,
    h('div', { class: 'row fields' }, h('label', { class: 'field' }, '声音', voice), h('label', { class: 'field' }, h('span', {}, '语速 ', rateText), rate)),
    h('div', { class: 'row' }, main, stop, prev, next), box, listWrap);

  function loadVoices() {
    // 只用装在本机的声音。联网声音会把文字发到外面的服务器，这里一律不列出来
    const all = synth.getVoices(), local = all.filter(v => v.localService), keep = voice.value;
    const rank = v => /^(zh|cmn)[-_]?(CN|Hans)?/i.test(v.lang) && !/TW|HK|Hant/i.test(v.lang) ? 0 : /^(zh|yue|cmn)/i.test(v.lang) ? 1 : /^en/i.test(v.lang) ? 2 : 3;
    // 系统里有些只为搞怪的英文声音，排到后面
    const odd = v => /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Junior|Ralph|Kathy|Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)/.test(v.name) ? 1 : 0;
    voices = local.sort((a, b) => rank(a) - rank(b) || odd(a) - odd(b) || (b.default - a.default));
    const names = new Intl.DisplayNames(['zh-CN'], { type: 'language' }), lang = l => { try { return names.of(l.replace('_', '-')); } catch { return l; } };
    voice.replaceChildren(...voices.map((v, i) => h('option', { value: String(v.voiceURI + '|' + v.lang), text: `${v.name.replace(/\s*[（(].*$/, '')}，${lang(v.lang)}` })));
    if (keep && [...voice.options].some(o => o.value === keep)) voice.value = keep;
    main.disabled = !voices.length;
    if (voices.length) { if (box.dataset.k === 'novoice') { box.replaceChildren(); box.dataset.k = ''; } if (rank(voices[0]) > 1) { box.dataset.k = 'novoice'; notice(box, 'warn', '这台设备没有装中文声音，中文可能念不出来。', '请到系统设置里搜索“朗读”或“文字转语音”，下载中文声音，再刷新页面。'); } }
    return voices.length;
  }
  loadVoices(); synth.addEventListener?.('voiceschanged', loadVoices);
  setTimeout(() => { if (!loadVoices()) { box.dataset.k = 'novoice'; notice(box, 'bad', '没有找到装在这台设备上的声音。', '请到系统设置里搜索“朗读”或“文字转语音”，下载一个中文声音，再刷新页面。微信里打开的话，点右上角选“在浏览器打开”。'); } }, 2500);

  const current = () => voices.find(v => v.voiceURI + '|' + v.lang === voice.value) || voices[0];
  function begin() {
    sents = cutSentences(text.value);
    if (!sents.length || !/[\p{L}\p{N}]/u.test(text.value)) { notice(box, 'warn', '还没有文字。', '先把要听的内容贴到上面的框里。'); text.focus(); return; }
    list.replaceChildren(...sents.map((s, i) => h('button', { type: 'button', class: 'sent', text: s, onclick: () => play(i) })));
    listWrap.hidden = false; play(0);
  }
  function play(i) {
    const my = ++turn; clearTimeout(hang); synth.cancel(); box.replaceChildren();
    at = i; state = 'playing'; paint();
    const u = new SpeechSynthesisUtterance(sents[i].trim()), v = current(); u.voice = v; u.lang = v.lang; u.rate = +rate.value;
    let started = false;
    u.onstart = () => { started = true; };
    u.onend = () => { if (my !== turn) return; if (at + 1 < sents.length) play(at + 1); else { state = 'idle'; at = 0; paint(); } };
    u.onerror = e => { if (my !== turn || e.error === 'interrupted' || e.error === 'canceled') return; state = 'paused'; paint(); notice(box, 'bad', '这一句没念出来。', '换一个声音，再点“继续朗读”。'); };
    // 刚取消就马上念，部分浏览器会吞掉，稍等一下
    setTimeout(() => { if (my !== turn) return; window.__speaking = u; synth.speak(u); }, 60);
    hang = setTimeout(() => { if (my === turn && !started) { turn++; synth.cancel(); state = 'paused'; paint(); notice(box, 'bad', '声音没有响应。', '换一个声音，再点“继续朗读”。手机请确认没有静音。'); } }, 8000);
  }
  function pause() { turn++; clearTimeout(hang); synth.cancel(); state = 'paused'; paint(); }
  function halt() { turn++; clearTimeout(hang); synth.cancel(); state = 'idle'; at = 0; paint(); }
  function paint() {
    main.textContent = { idle: '开始朗读', playing: '暂停', paused: '继续朗读' }[state];
    stop.disabled = state === 'idle'; prev.disabled = state === 'idle' || at === 0; next.disabled = state === 'idle' || at >= sents.length - 1;
    [...list.children].forEach((b, i) => state !== 'idle' && i === at ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));
    const now = list.children[at]; if (state === 'playing' && now) { const a = list.getBoundingClientRect(), b = now.getBoundingClientRect(); if (b.top < a.top || b.bottom > a.bottom) list.scrollTop += b.top - a.top - 40; }
  }
  const again = () => { if (state === 'playing') play(at); };
  voice.addEventListener('change', again); rate.addEventListener('input', () => { rateText.textContent = `${(+rate.value).toFixed(1)} 倍`; }); rate.addEventListener('change', again);
  text.addEventListener('input', () => { if (state !== 'idle') halt(); listWrap.hidden = true; });
  addEventListener('pagehide', () => synth.cancel());
}
