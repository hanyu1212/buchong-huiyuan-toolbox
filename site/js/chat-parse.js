// 纯解析，不碰界面。原则：认得的正常显示，不认得的原样留下并计数，绝不悄悄丢。
const CONV_KEYS = new Set(['id', 'title', 'inserted_at', 'updated_at', 'create_time', 'update_time', 'created_at', 'mapping', 'messages', 'current_node', 'current_message_id', 'pinned', 'message_count', 'seq_id', 'agent', 'version', 'title_type', 'model_type', 'conversation_id']);
const MSG_KEYS = new Set(['id', 'message_id', 'parent_id', 'parent', 'children', 'role', 'author', 'content', 'fragments', 'model', 'status', 'inserted_at', 'updated_at', 'create_time', 'update_time', 'created_at', 'files', 'attachments', 'reasoning_content', 'thinking_content', 'thinking_enabled', 'thinking_elapsed_secs', 'search_enabled', 'search_results', 'search_status', 'accumulated_token_usage', 'metadata', 'recipient', 'weight', 'end_turn', 'ban_edit', 'ban_regenerate', 'feedback', 'tips']);
const FRAG_KEYS = new Set(['type', 'content', 'id', 'elapsed_secs', 'results', 'files', 'references', 'stage_id', 'status', 'queries']);
const isObj = x => x && typeof x === 'object' && !Array.isArray(x);
const empty = x => x == null || x === '' || x === false || x === 0 || (Array.isArray(x) && !x.length) || (isObj(x) && !Object.keys(x).length);
const key = x => x == null ? null : String(x);
const json = x => typeof x === 'string' ? x : JSON.stringify(x, null, 2);

export function toTime(v) {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : /^\d+(\.\d+)?$/.test(v) ? +v : null, t = n != null ? (n < 1e12 ? n * 1000 : n) : Date.parse(v);
  return Number.isFinite(t) && t > 0 ? t : null;
}
const ROLE = { user: 'me', human: 'me', assistant: 'ai', ai: 'ai', bot: 'ai', model: 'ai', system: 'system', tool: 'tool' };

export class Report {
  constructor() { this.fields = new Map(); this.types = new Map(); this.notes = []; }
  field(where, k) { const s = `${where}.${k}`; this.fields.set(s, (this.fields.get(s) || 0) + 1); }
  type(t) { this.types.set(t, (this.types.get(t) || 0) + 1); }
  note(t) { this.notes.push(t); }
  out() { return { fields: [...this.fields], types: [...this.types], notes: this.notes }; }
}

const fileNames = list => (Array.isArray(list) ? list : [list]).filter(x => x != null).map(f => typeof f === 'string' ? f : f.file_name || f.name || f.filename || f.id || f.file_id || '没有名字的文件').map(String);
const searchText = r => (Array.isArray(r) ? r : [r]).map(x => isObj(x) ? [x.title || x.name, x.url || x.link].filter(Boolean).join(' ') || json(x) : String(x)).join('\n');

function contentParts(c, rep) {
  if (empty(c)) return [];
  if (typeof c === 'string') return [{ kind: 'text', text: c }];
  if (Array.isArray(c)) return c.flatMap(x => contentParts(x, rep));
  if (isObj(c)) {
    if (Array.isArray(c.parts)) return c.parts.flatMap(x => contentParts(x, rep));
    if (typeof c.text === 'string' && (!c.type || c.type === 'text')) return c.text ? [{ kind: 'text', text: c.text }] : [];
    if (typeof c.content === 'string' && !c.type) return c.content ? [{ kind: 'text', text: c.content }] : [];
  }
  const t = isObj(c) ? String(c.type || c.content_type || '没有类型的内容') : typeof c; rep.type(t);
  return [{ kind: 'unknown', label: t, text: json(c) }];
}

function readMessage(m, rep) {
  const parts = []; let fragRole = null;
  for (const [k, v] of Object.entries(m)) if (!MSG_KEYS.has(k) && !empty(v)) { rep.field('消息', k); parts.push({ kind: 'unknown', label: k, text: json(v) }); }
  if (!empty(m.fragments)) {
    for (const f of Array.isArray(m.fragments) ? m.fragments : [m.fragments]) {
      if (!isObj(f)) { if (!empty(f)) parts.push(...contentParts(f, rep)); continue; }
      const t = String(f.type || '').toUpperCase(), body = contentParts(f.content, rep), as = kind => body.map(b => b.kind === 'text' ? { ...b, kind } : b);
      let known = true;
      if (t === 'REQUEST') { fragRole ||= 'me'; parts.push(...body); }
      else if (t === 'RESPONSE' || t === 'TEMPLATE_RESPONSE') { fragRole = 'ai'; parts.push(...body); }
      else if (t === 'THINK') { fragRole = 'ai'; parts.push(...as('think')); }
      else if (t === 'SEARCH') { fragRole ||= 'ai'; parts.push(...as('search')); }
      else if (t === 'FILE') parts.push(...body);
      else { known = false; rep.type(f.type || '没有类型'); parts.push({ kind: 'unknown', label: String(f.type || '没有类型'), text: json(f) }); }
      if (known) {
        if (!empty(f.results)) parts.push({ kind: 'search', text: searchText(f.results) });
        if (!empty(f.files)) parts.push(...fileNames(f.files).map(text => ({ kind: 'file', text })));
        for (const [k, v] of Object.entries(f)) if (!FRAG_KEYS.has(k) && !empty(v)) { rep.field(`片段 ${t}`, k); parts.push({ kind: 'unknown', label: k, text: json(v) }); }
      }
    }
  }
  for (const k of ['reasoning_content', 'thinking_content']) if (!empty(m[k])) parts.push(...contentParts(m[k], rep).map(p => p.kind === 'text' ? { ...p, kind: 'think' } : p));
  if (!empty(m.search_results)) parts.push({ kind: 'search', text: searchText(m.search_results) });
  if (!empty(m.content)) {
    const got = contentParts(m.content, rep), have = new Set(parts.filter(p => p.kind === 'text').map(p => p.text));
    parts.push(...got.filter(p => p.kind !== 'text' || !have.has(p.text)));
  }
  for (const k of ['files', 'attachments']) if (!empty(m[k])) parts.push(...fileNames(m[k]).map(text => ({ kind: 'file', text })));
  const raw = isObj(m.author) ? m.author.role : m.role ?? m.author;
  let role = raw != null ? ROLE[String(raw).toLowerCase()] : fragRole, who = null;
  if (!role) { role = 'other'; who = raw != null ? String(raw) : null; if (parts.length) rep.type(`发言人：${raw ?? '没有写'}`); }
  return { role, who, parts, model: m.model ? String(m.model) : '', time: toTime(m.inserted_at ?? m.create_time ?? m.created_at), status: m.status && !/^(FINISHED|finished_successfully|SUCCESS)$/i.test(m.status) ? String(m.status) : '' };
}

export function readConversation(c, rep, name = '') {
  if (!isObj(c)) return { broken: true, title: name || '认不出来的内容', raw: json(c), reason: '不是一段对话的结构' };
  const conv = { id: key(c.id ?? c.conversation_id) || name, title: String(c.title || '').trim() || '没有标题的对话', created: toTime(c.inserted_at ?? c.create_time ?? c.created_at), updated: toTime(c.updated_at ?? c.update_time), main: [], others: [], extra: [] };
  for (const [k, v] of Object.entries(c)) if (!CONV_KEYS.has(k) && !empty(v)) { rep.field('对话', k); conv.extra.push({ kind: 'unknown', label: k, text: json(v) }); }
  const nodes = new Map(), order = [];
  const put = (id, parent, m) => { let k = id ?? `#${order.length}`; if (nodes.has(k)) { k = `${k}#${order.length}`; rep.note(`《${conv.title}》里有编号重复的消息，两条都保留了。`); } const n = { id: k, parent, msg: isObj(m) ? readMessage(m, rep) : m == null ? null : { role: 'other', who: null, parts: contentParts(m, rep), time: null, model: '', status: '' } }; nodes.set(k, n); order.push(n); };
  let current = null;
  if (isObj(c.mapping)) {
    for (const [k, n] of Object.entries(c.mapping)) {
      if (!isObj(n)) { if (!empty(n)) { rep.type('mapping 里的异常节点'); conv.extra.push({ kind: 'unknown', label: k, text: json(n) }); } continue; }
      for (const [x, v] of Object.entries(n)) if (!['id', 'parent', 'children', 'message'].includes(x) && !empty(v)) { rep.field('节点', x); conv.extra.push({ kind: 'unknown', label: `${k}.${x}`, text: json(v) }); }
      put(k, key(n.parent), n.message);
    }
    for (const [k, n] of Object.entries(c.mapping)) if (isObj(n) && Array.isArray(n.children)) for (const ch of n.children) { const x = nodes.get(key(ch)); if (x && x.parent == null && x.id !== k) x.parent = k; }
    current = key(c.current_node);
  }
  if (Array.isArray(c.messages)) {
    const linked = c.messages.some(m => isObj(m) && (m.parent_id != null || m.parent != null)); let last = null;
    for (const m of c.messages) { const id = isObj(m) ? key(m.id ?? m.message_id) : null; put(id, linked ? key(m?.parent_id ?? m?.parent) : last, m); last = order.at(-1).id; }
    current = key(c.current_message_id) ?? current;
  }
  if (!isObj(c.mapping) && !Array.isArray(c.messages)) return { ...conv, broken: true, raw: json(c), reason: '里面没有找到消息列表' };

  const visible = n => n.msg && (n.msg.parts.length || n.msg.status);
  const climb = id => { const path = [], seen = new Set(); let n = nodes.get(id); while (n && !seen.has(n.id)) { seen.add(n.id); path.push(n); n = n.parent == null ? null : nodes.get(n.parent); } return path.reverse(); };
  if (current != null && !nodes.has(current)) { rep.note(`《${conv.title}》标记的“当前位置”找不到，改为显示最后一条分支。`); current = null; }
  const parents = new Set(order.map(n => n.parent).filter(x => x != null)), leaves = order.filter(n => !parents.has(n.id));
  if (current == null && order.length) current = [...(leaves.length ? leaves : order)].map((n, i) => ({ n, i, t: n.msg?.time || 0 })).sort((a, b) => b.t - a.t || b.i - a.i)[0].n.id;
  const used = new Set(), take = path => { const got = path.filter(n => !used.has(n.id)); got.forEach(n => used.add(n.id)); return got.filter(visible).map(n => n.msg); };
  if (current != null) { let path = climb(current); // 当前位置下面若还有后续，只在不分叉时接上
    for (let tail = path.at(-1); tail;) { const kids = order.filter(n => n.parent === tail.id && !path.includes(n)); if (kids.length !== 1) break; path.push(tail = kids[0]); }
    conv.main = take(path); }
  for (const l of leaves) if (!used.has(l.id)) { const g = take(climb(l.id)); if (g.length) conv.others.push(g); }
  const rest = take(order); if (rest.length) { conv.others.push(rest); rep.note(`《${conv.title}》有 ${rest.length} 条消息的前后关系对不上，放在“其他版本”里了。`); }
  const lost = order.filter(n => n.parent != null && !nodes.has(n.parent)).length; if (lost) rep.note(`《${conv.title}》有 ${lost} 条消息的上一条不在备份里，内容可能不完整。`);
  conv.count = conv.main.length; conv.total = conv.main.length + conv.others.reduce((a, g) => a + g.length, 0);
  if (!conv.total) { conv.blank = true; if (order.length > 1) rep.note(`《${conv.title}》有 ${order.length} 个节点，但没有读到文字。`); }
  return conv;
}

// files：[{name, size}]；read(name) 返回文字。user.json 只记“有这么个文件”，从不调用 read
export function readBackup(files, read) {
  const rep = new Report(), convs = [], skipped = [], base = n => n.split('/').pop().toLowerCase();
  const real = files.filter(f => !f.name.endsWith('/') && !/(^|\/)(__MACOSX\/|\._|\.DS_Store$)/.test(f.name));
  const priv = real.filter(f => base(f.name) === 'user.json').length, load = n => { try { return JSON.parse(read(n).replace(/^\ufeff/, '')); } catch (e) { rep.note(`${n} 读不出来，可能损坏了，里面的内容没有显示。`); return undefined; } };
  const index = new Map(); let classic = 0, split = 0, media = 0; const later = [];
  for (const f of real) {
    const b = base(f.name);
    if (b === 'user.json') continue;
    if (b === 'manifest.json') { const m = load(f.name), v = m?.export_format_version; if (v != null && +v !== 3) rep.note(`备份的格式版本是 ${v}，这个工具核对过的是 3，请留意有没有缺内容。`); }
    else if (b === 'chat_session_index.json') { const v = load(f.name), list = Array.isArray(v) ? v : Array.isArray(v?.sessions) ? v.sessions : Array.isArray(v?.chat_sessions) ? v.chat_sessions : null; if (list) for (const x of list) { if (isObj(x) && x.id != null) index.set(String(x.id), x); } else if (v !== undefined) rep.note('chat_session_index.json 的结构认不出来，改为直接读取每段对话。'); }
    else if (b === 'conversations.json') { const v = load(f.name); if (v === undefined) continue; const list = Array.isArray(v) ? v : Array.isArray(v?.conversations) ? v.conversations : isObj(v) && (v.mapping || v.messages) ? [v] : null; if (!list) { convs.push({ broken: true, title: f.name, raw: json(v), reason: '最外层结构认不出来' }); continue; } classic += list.length; for (const c of list) convs.push(readConversation(c, rep, f.name)); }
    else if (/(^|\/)chat_sessions\/[^/]+\.json$/i.test(f.name)) later.push(f);
    else if (/_files\//.test(f.name)) media++;
    else if (/\.json$/.test(b)) { const v = load(f.name); if (isObj(v) && (v.mapping || Array.isArray(v.messages))) convs.push(readConversation(v, rep, f.name)); else if (v !== undefined) skipped.push(f.name); }
    else skipped.push(f.name);
  }
  const ids = new Set();
  for (const f of later) {
    const v = load(f.name), sid = base(f.name).replace(/\.json$/, ''); if (v === undefined) { ids.add(sid); continue; }
    const own = f.name.split('/').pop().replace(/\.json$/i, ''), hint = index.get(String(isObj(v) ? v.id ?? own : own));
    const c = readConversation(isObj(v) ? { ...v, id: v.id ?? own, title: v.title || hint?.title } : v, rep, f.name); split++;
    const ix = index.get(c.id); ids.add(String(c.id).toLowerCase()); ids.add(sid);
    if (ix) { if (c.title === '没有标题的对话' && ix.title) c.title = String(ix.title); c.created ||= toTime(ix.inserted_at); c.updated ||= toTime(ix.updated_at); if (!c.broken && Number.isFinite(ix.message_count) && ix.message_count > c.total) rep.note(`《${c.title}》目录里写有 ${ix.message_count} 条，实际读到 ${c.total} 条。`); }
    convs.push(c);
  }
  const missing = [...index].filter(([id]) => !ids.has(id.toLowerCase()) && !convs.some(c => c.id === id)); if (missing.length) rep.note(`目录里有 ${missing.length} 段对话，但备份里没有对应的内容：${missing.slice(0, 8).map(([id, x]) => `《${x.title || id}》`).join('')}${missing.length > 8 ? '等' : ''}`);
  convs.sort((a, b) => (b.updated || b.created || 0) - (a.updated || a.created || 0));
  return { convs, report: rep.out(), skipped, priv, media, classic, split };
}

export const statusOf = s => ({ INCOMPLETE: '没有说完', WIP: '没有说完', GENERATING: '没有说完', STOPPED: '中途停止', CANCELED: '中途停止', ERROR: '出错了', FAILED: '出错了' })[s.toUpperCase()] || `状态：${s}`;
const when = t => t ? new Date(t).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
export const whoOf = m => ({ me: '我', ai: 'AI', system: '系统', tool: '工具' })[m.role] || (m.who ? `其他（${m.who}）` : '没写是谁说的');
const fence = t => { let f = '```'; while (t.includes(f)) f += '`'; return `${f}\n${t}\n${f}`; };
function msgMd(m, o) {
  const s = [`### ${whoOf(m)}${m.time ? `　${when(m.time)}` : ''}${m.model ? `　${m.model}` : ''}`];
  for (const p of m.parts) { if (p.kind === 'text') s.push(p.text); else if (p.kind === 'think') { if (o.think) s.push('> 思考过程：\n' + p.text.split('\n').map(l => '> ' + l).join('\n')); } else if (p.kind === 'search') s.push('> 搜索到的网页：\n' + p.text.split('\n').map(l => '> ' + l).join('\n')); else if (p.kind === 'file') s.push(`（附件：${p.text}）`); else s.push(`未识别的内容（${p.label}），原样保留：\n\n${fence(p.text)}`); }
  if (m.status) s.push(`（${statusOf(m.status)}）`); return s.join('\n\n');
}
export function toMarkdown(c, o = { think: true, others: true }) {
  if (c.broken) return `# ${c.title}\n\n这段内容认不出结构（${c.reason}），下面是原始数据。\n\n${fence(c.raw)}\n`;
  const s = [`# ${c.title}`]; const t = [c.created && `创建：${when(c.created)}`, c.updated && `更新：${when(c.updated)}`].filter(Boolean).join('　'); if (t) s.push(t);
  s.push(...c.main.map(m => msgMd(m, o)));
  if (c.others.length && o.others) c.others.forEach((g, i) => s.push(`## 其他版本 ${i + 1}（重新提问或重新生成时留下的）`, ...g.map(m => msgMd(m, o))));
  else if (c.others.length) s.push(`（另有 ${c.total - c.count} 条其他版本的消息没有导出）`);
  if (c.extra?.length) s.push('## 未识别的字段', ...c.extra.map(p => `${p.label}：\n\n${fence(p.text)}`));
  return s.join('\n\n') + '\n';
}
export function toContinue(c, limit = 0) {
  const line = m => `【${whoOf(m)}】\n${m.parts.map(p => p.kind === 'text' ? p.text : p.kind === 'file' ? `（当时附了文件“${p.text}”，文件内容不在这里）` : p.kind === 'unknown' ? `（${p.label}：${p.text}）` : '').filter(Boolean).join('\n') || '（这一条没有文字）'}`;
  let list = c.main.map(line), cut = 0;
  if (limit) { let n = 0, i = list.length; while (i > 0 && (n + list[i - 1].length <= limit || i === list.length)) n += list[--i].length; cut = i; list = list.slice(i); }
  return `下面是我之前和另一个 AI 的聊天记录，标题是《${c.title}》。请先读完，把它当作我们已经聊过的内容，然后接着和我聊。${cut ? `记录太长，前面 ${cut} 条已省略，这里只有最近的部分。` : ''}记录里的“AI”就是你现在的角色。读完后，先用两三句话说说聊到哪里了，再等我继续。\n\n===== 聊天记录开始 =====\n\n${list.join('\n\n')}\n\n===== 聊天记录结束 =====\n`;
}
export const plain = c => c.broken ? c.title + '\n' + c.raw : [c.title, ...[c.main, ...c.others].flat().flatMap(m => m.parts.map(p => p.text)), ...(c.extra || []).map(p => p.text)].join('\n');
