// 生成 PDF、图片和 DeepSeek 假备份。内容全部虚构。先跑 make-fixtures.sh。
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { chromium } from 'playwright';
import { zipSync, strToU8 } from '../site/vendor/fflate/browser.js';
import { PDFDocument } from '../site/vendor/pdf-lib/pdf-lib.esm.min.js';
const F = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures'), out = (n, d) => fs.writeFileSync(path.join(F, n), d);
// PDF：用 Chrome 打印真实的中文网页
const b = await chromium.launch({ channel: 'chrome' }), p = await b.newPage();
for (const [n, k] of [['甲', 3], ['乙', 2]]) {
  await p.setContent(`<style>body{font:28px "PingFang SC"}section{page-break-after:always;height:90vh}section:last-child{page-break-after:auto}</style>` + Array.from({ length: k }, (_, i) => `<section><h1>${n}文件 第${i + 1}页</h1><p>编号 ${n === '甲' ? 'A' : 'B'}${i + 1}，这是测试内容。</p></section>`).join(''));
  await p.pdf({ path: path.join(F, `${n}.pdf`), format: 'A4' });
}
out('方图.webp', Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 500; const g = c.getContext('2d'); g.fillStyle = '#0a7'; g.fillRect(0, 0, 500, 500); g.fillStyle = '#fc3'; g.fillRect(100, 100, 200, 300); return c.toDataURL('image/webp').split(',')[1]; }), 'base64'));
await b.close();
const enc = await PDFDocument.create(); enc.addPage(); await enc.encrypt({ userPassword: 'abc123', ownerPassword: 'zzz' }); out('有密码.pdf', await enc.save());
out('假的.pdf', '<!doctype html><html><body>请先登录</body></html>'); out('损坏.pdf', fs.readFileSync(path.join(F, '甲.pdf')).subarray(0, 900));
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
ff('-f', 'lavfi', '-i', 'testsrc2=s=800x600', '-frames:v', '1', path.join(F, '横图.jpg')); ff('-f', 'lavfi', '-i', 'testsrc2=s=600x900', '-frames:v', '1', path.join(F, '竖图.png'));
// 手机照片常见情况：像素是横的，靠 EXIF 方向 6 告诉软件要竖着显示
{ const j = fs.readFileSync(path.join(F, '横图.jpg')), ex = Buffer.from([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]); out('手机照片-带方向.jpg', Buffer.concat([j.subarray(0, 2), ex, j.subarray(2)])); }

// DeepSeek
const T = '2026-11-02T09:00:00+08:00', msg = (id, parent, type, text, more = {}) => ({ id, parent_id: parent, role: type === 'REQUEST' ? 'USER' : 'ASSISTANT', status: 'FINISHED', inserted_at: T, fragments: [{ type, content: text }], ...more });
const node = (id, parent, children, message) => [id, { id, parent, children, message }], frag = (...f) => ({ model: 'deepseek-chat', inserted_at: T, fragments: f });
const classic = [
  { id: 'c1', title: '周末去哪儿玩', inserted_at: T, updated_at: '2026-11-02T10:00:00+08:00', mapping: Object.fromEntries([node('root', null, ['1'], null), node('1', 'root', ['2', '3'], frag({ type: 'REQUEST', content: '周末带孩子去哪儿玩好？' })), node('2', '1', [], frag({ type: 'RESPONSE', content: '旧回答：可以去动物园。' })), node('3', '1', ['4'], frag({ type: 'THINK', content: '要考虑天气。' }, { type: 'SEARCH', results: [{ title: '天气预报', url: 'https://example.com/w' }] }, { type: 'RESPONSE', content: '新回答：可以去**植物园**看菊花。' })), node('4', '3', [], frag({ type: 'FILE', files: [{ file_name: '地图.pdf' }] }, { type: 'REQUEST', content: '植物园几点关门？' }))]) },
  { id: 'c2', title: '旧式正文结构', create_time: 1761958800, update_time: 1761958900, current_node: 'b', mapping: Object.fromEntries([node('a', null, ['b'], { author: { role: 'user' }, create_time: 1761958800, content: { parts: ['用字符串数组写的提问'] } }), node('b', 'a', [], { author: { role: 'assistant' }, create_time: 1761958850, reasoning_content: '想一想', content: '直接写成字符串的回答' })]) },
  { id: 'c3', title: '带新花样的对话', inserted_at: T, updated_at: T, brand_new_field: '对话上的新字段内容', mapping: Object.fromEntries([node('x', null, ['y'], frag({ type: 'REQUEST', content: '画一张图' })), node('y', 'x', [], { ...frag({ type: 'CANVAS_V9', content: '神秘画布内容' }, { type: 'RESPONSE', content: '画好了' }), secret_sauce: '消息上的新字段内容' })]) },
  { id: 'c4', title: '完全认不出的对话', blocks: [{ says: '藏在陌生结构里的话' }] },
];
const sess = {
  s1: { id: 's1', title: '学做红烧肉', pinned: false, inserted_at: T, updated_at: '2026-11-05T10:00:00+08:00', current_message_id: 4, messages: [msg(1, null, 'REQUEST', '红烧肉怎么做？'), msg(2, 1, 'RESPONSE', '第一版：先焯水。'), { ...msg(3, 1, 'RESPONSE', '第二版：先煸炒出油，再放冰糖。'), fragments: [{ type: 'THINK', content: '用户想要简单的做法。', elapsed_secs: 3 }, { type: 'RESPONSE', content: '第二版：先煸炒出油，再放冰糖。' }] }, msg(4, 3, 'REQUEST', '冰糖放多少？'), { ...msg(5, 4, 'RESPONSE', '二十克左右。'), status: 'INCOMPLETE' }] },
  s2: { id: 's2', title: '', inserted_at: T, updated_at: T, current_message_id: 99, messages: [msg(1, null, 'REQUEST', '<img src=x onerror="window.__xss=1"><b>标签要当文字显示</b>'), msg(2, 1, 'HOLOGRAM', '全息内容')] },
};
const index = [{ id: 's1', title: '学做红烧肉', inserted_at: T, updated_at: T, message_count: 5 }, { id: 's2', title: '从目录补上的标题', message_count: 2 }, { id: 's3', title: '丢了正文的对话', message_count: 8 }];
const J = x => strToU8(JSON.stringify(x)), secret = J({ email: 'secret-user-7788@example.com', mobile: '13800007788' });
// 把 user.json 的压缩方式改成不存在的 99：谁去解压它，谁就会报错
function booby(zip) { const z = Buffer.from(zip); for (let i = 0; i < z.length - 46; i++) { const s = z.readUInt32LE(i); if (s === 0x04034b50 && z.subarray(i + 30, i + 30 + z.readUInt16LE(i + 26)).toString().endsWith('user.json')) z.writeUInt16LE(99, i + 8); if (s === 0x02014b50 && z.subarray(i + 46, i + 46 + z.readUInt16LE(i + 28)).toString().endsWith('user.json')) z.writeUInt16LE(99, i + 10); } return z; }
out('deepseek-单文件结构.zip', booby(zipSync({ 'conversations.json': J(classic), 'user.json': secret })));
const v3 = { 'manifest.json': J({ export_format_version: 3 }), 'chat_session_index.json': J(index), 'chat_sessions/s1.json': J(sess.s1), 'chat_sessions/s2.json': J(sess.s2), 'chat_sessions/s1_files/f1_锅.png': new Uint8Array(70), 'user.json': secret };
out('deepseek-分文件结构.zip', booby(zipSync(v3)));
out('deepseek-重新压缩过.zip', booby(zipSync(Object.fromEntries([...Object.entries(v3).map(([k, v]) => ['deepseek_data/' + k, v]), ['__MACOSX/deepseek_data/._user.json', new Uint8Array(9)]]))));
out('deepseek-没有聊天.zip', zipSync({ 'readme.txt': strToU8('hi') })); out('deepseek-其实是网页.zip', '<!DOCTYPE html><html>login</html>');
// 大备份：3000 段对话，约 60MB 文字
if (process.argv.includes('--big')) { const para = '这是一段用来凑长度的文字，内容没有意义，只是为了测试大文件。'.repeat(12); fs.mkdirSync(path.join(F, '../../_tmp/fx'), { recursive: true }); fs.writeFileSync(path.join(F, '../../_tmp/fx/deepseek-大备份.zip'), zipSync({ 'conversations.json': J(Array.from({ length: 3000 }, (_, i) => ({ id: 'b' + i, title: `对话 ${i}`, inserted_at: T, updated_at: T, mapping: Object.fromEntries(Array.from({ length: 18 }, (_, k) => node('n' + k, k ? 'n' + (k - 1) : null, k < 17 ? ['n' + (k + 1)] : [], frag({ type: k % 2 ? 'RESPONSE' : 'REQUEST', content: `${i}-${k} ${para}${i === 2718 && k === 9 ? '独一无二的暗号' : ''}` })))) }))) }, { level: 1 })); }
console.log(fs.readdirSync(F).join('\n'));
