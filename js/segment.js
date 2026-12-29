// 纯计算：把长录音切成每段不超过 28 秒，再把识别结果按句子分行、对上时间。
const HOP = 480; // 30 毫秒（16000Hz）
const HOP_S = HOP / 16000;

export function loudness(pcm) {
  const n = Math.floor(pcm.length / HOP), db = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0; for (let j = i * HOP, e = j + HOP; j < e; j++) s += pcm[j] * pcm[j];
    db[i] = 10 * Math.log10(s / HOP / 1073741824 + 1e-10);
  }
  return db;
}
const pct = (arr, p) => { const a = Float32Array.from(arr).sort(); return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : -100; };

// 只跳过“几乎完全没声音”的部分；轻声说话宁可多识别，也不丢
export function splitSpeech(pcm, db = loudness(pcm), maxS = 28, minS = 14) {
  const quiet = Math.max(-68, Math.min(-45, pct(db, 0.95) - 40));
  const max = Math.floor(maxS / HOP_S), min = Math.floor(minS / HOP_S), n = db.length, out = [];
  const loud = i => db[i] > quiet;
  let i = 0;
  while (i < n) {
    while (i < n && !loud(i)) i++;
    if (i >= n) break;
    const from = Math.max(0, i - 7);
    let end = Math.min(n, from + max);
    // 靠近结尾时给最后一段留 6 秒上下文，避免把一两秒底噪单独送去识别。
    if (end < n) end = Math.min(end, n - Math.floor(6 / HOP_S));
    // 2 秒以上的静音直接断开，避免模型在空白处瞎编
    let run = 0, cut = -1;
    for (let k = i; k < end; k++) { run = loud(k) ? 0 : run + 1; if (run >= 67 && k - from > 100) { cut = k - run + 8; break; } }
    if (cut < 0 && end < n) { // 在允许范围里找最安静的 0.3 秒下刀
      let best = Infinity;
      for (let k = from + min; k < end - 10; k++) { let s = 0; for (let j = 0; j < 10; j++) s += db[k + j]; s -= (k - from) * 0.05; if (s < best) { best = s; cut = k + 5; } }
    }
    if (cut < 0) cut = end;
    let voiced = 0; for (let k = from; k < cut; k++) if (loud(k)) voiced++;
    if (voiced >= 8) out.push([from * HOP, Math.min(pcm.length, cut * HOP)]);
    i = cut;
  }
  return out;
}

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
const weight = t => { let w = 0; for (const c of t) w += CJK.test(c) ? 1 : /[0-9]/.test(c) ? 1 : /[\p{L}]/u.test(c) ? 0.32 : 0; return w; };

export function tidyChinese(t) {
  const m = { ',': '，', '?': '？', '!': '！', ':': '：', ';': '；' };
  return t.replace(/([\u3400-\u9fff0-9A-Za-z])\s*([,?!;:])\s*(?=[\u3400-\u9fff]|$)/g, (_, a, b) => a + m[b]).replace(/([\u3400-\u9fff])\.(?=\s|$|[\u3400-\u9fff])/g, '$1。').replace(/([\u3400-\u9fff，。？！]) +(?=[\u3400-\u9fff])/g, '$1');
}

// 同一小段话连着重复 6 次以上，多半是模型卡住了：留一遍并明说
export function markLoops(t) {
  return t.replace(/(.{2,30}?)\1{5,}/gu, (all, one) => /^[哈啊嗯呵\s]+$/.test(one) ? all : `${one}（此处疑似重复识别，请回听）`);
}

export function splitSentences(text, maxW = 22) {
  const bits = text.match(/[^。！？!?；;，,、\n]*[。！？!?；;，,、\n]+["”』」）)]*|[^。！？!?；;，,、\n]+$/g) || [text];
  // 英文句号单独处理，避免切开小数
  const parts = bits.flatMap(b => b.split(/(?<=[a-zA-Z]{2}\.)\s+/));
  const out = []; let cur = '';
  for (const p of parts) {
    if (cur && weight(cur) + weight(p) > maxW) { out.push(cur); cur = ''; }
    cur += (cur && /[a-zA-Z.,]$/.test(cur) && /^[a-zA-Z]/.test(p) ? ' ' : '') + p;
    if (/[。！？!?\n]["”』」）)]*$/.test(p) || /[a-zA-Z]{2}\.\s*$/.test(p)) { out.push(cur); cur = ''; }
  }
  if (cur) out.push(cur);
  return out.map(s => s.trim()).filter(Boolean);
}

// t0、t1 单位秒。返回 [{start,end,text}]：先按字数估位置，再吸附到附近真实的停顿
export function placeSentences(text, t0, t1, db) {
  const parts = splitSentences(text);
  if (!parts.length) return [];
  let a = Math.max(0, Math.floor(t0 / HOP_S)), b = Math.min(db.length, Math.ceil(t1 / HOP_S));
  if (b - a < 4) return [{ start: t0, end: Math.max(t1, t0 + 0.5), text: parts.join('') }];
  const win = db.subarray(a, b), lo = pct(win, 0.08), hi = pct(win, 0.92), thr = hi - lo < 12 ? lo - 1 : lo + (hi - lo) * 0.38;
  const on = i => db[i] > thr;
  while (a < b - 2 && !on(a)) a++;
  while (b > a + 2 && !on(b - 1)) b--;
  const gaps = []; // 停顿 [起, 止)
  for (let i = a, s = -1; i <= b; i++) { if (i < b && !on(i)) { if (s < 0) s = i; } else if (s >= 0) { if (i - s >= 4) gaps.push([s, i]); s = -1; } }
  const acc = new Float32Array(b - a + 1); for (let i = a; i < b; i++) acc[i - a + 1] = acc[i - a] + (on(i) ? 1 : 0);
  const total = acc[b - a], ws = parts.map(p => Math.max(0.5, weight(p))), sum = ws.reduce((x, y) => x + y, 0);
  const cuts = []; let done = 0, k = 0, last = a;
  for (let i = 0; i < parts.length - 1; i++) {
    done += ws[i]; const want = total * done / sum; while (k < b - a && acc[k] < want) k++;
    const at = a + k; let best = null, score = -Infinity;
    for (const g of gaps) { const mid = (g[0] + g[1]) / 2, d = Math.abs(mid - at) * HOP_S; if (d > 1.5 || g[0] <= last + 3) continue; const s = Math.min(1, (g[1] - g[0]) * HOP_S) * 2 - d; if (s > score) { score = s; best = g; } }
    const c = best || [Math.max(at, last + 4), Math.max(at, last + 4)]; cuts.push(c); last = c[1];
  }
  const res = []; let from = a;
  for (let i = 0; i < parts.length; i++) { const to = i < cuts.length ? cuts[i][0] : b; res.push({ start: from * HOP_S, end: Math.max(to, from + 4) * HOP_S, text: parts[i] }); from = i < cuts.length ? cuts[i][1] : b; }
  return res;
}

const stamp = s => { const ms = Math.max(0, Math.round(s * 1000)), p = (x, n = 2) => String(x).padStart(n, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
export const toSrt = lines => lines.map((l, i) => `${i + 1}\n${stamp(l.start)} --> ${stamp(l.end)}\n${l.text}\n`).join('\n');
