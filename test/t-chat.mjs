import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { open, OUT, HERE } from './lib.mjs';
const t = await open('chat', { ctx: { permissions: ['clipboard-read', 'clipboard-write'] } }), { p, ok } = t; await t.go('chat');
const load = async f => { await t.pick('chat', f); await p.waitForFunction(() => !document.querySelector('#chat progress') && document.querySelector('#chat .conv-list, #chat .notice')); }, all = () => p.locator('#chat').innerText(), openConv = async n => { await p.locator('#chat .conv', { hasText: n }).first().click(); return p.locator('#chat .reader').innerText(); };
const btn = n => p.locator('#chat').getByRole('button', { name: n, exact: true }), search = async q => { await p.fill('#chat-search', q); await p.waitForTimeout(300); return p.locator('#chat .conv').allInnerTexts(); }, md = async as => fs.readFileSync((await t.save(() => btn('导出 Markdown').click(), as)).f, 'utf8');
// 结构一
await load('deepseek-单文件结构.zip'); let s = await all(); ok(/读到 4 段对话/.test(s), '单文件结构：4 段对话都列出来', (await p.locator('#chat .conv b').allInnerTexts()).join('、'));
ok(/CANVAS_V9/.test(s) && /secret_sauce/.test(s) && /brand_new_field/.test(s) && /1 段内容认不出结构/.test(s), '没见过的类型、字段、结构都在提示里点名'); ok(/账号资料文件已跳过/.test(s), '说明跳过了 user.json（该文件被设成一解压就报错，能打开备份说明没有碰它）');
s = await openConv('周末去哪儿玩'); ok(/新回答/.test(s) && /几点关门/.test(s) && /附件：地图.pdf/.test(s) && /其他版本 1/.test(s), '显示当前这条线，另一个回答折叠在“其他版本”');
let m = await md('c1.md'); ok(/# 周末去哪儿玩/.test(m) && m.includes('新回答：可以去**植物园**看菊花。') && m.includes('旧回答：可以去动物园。') && /要考虑天气/.test(m) && /example\.com\/w/.test(m) && /地图\.pdf/.test(m), 'Markdown 里正文、旧版本、思考、搜索来源、附件名都在');
await btn('复制，拿去接着聊').click(); await p.waitForTimeout(200); let c = await p.evaluate(() => navigator.clipboard.readText()); ok(/接着和我聊/.test(c) && c.indexOf('周末带孩子') < c.indexOf('新回答') && c.indexOf('新回答') < c.indexOf('几点关门') && !/旧回答|要考虑天气/.test(c), '一键复制：有开场说明，顺序对，不混入旧版本和思考'); fs.writeFileSync(path.join(OUT, '接着聊.txt'), c);
s = await openConv('旧式正文结构'); ok(/用字符串数组写的提问/.test(s) && /直接写成字符串的回答/.test(s), 'content 是字符串或 parts 数组也能读');
s = await openConv('带新花样的对话'); ok(/神秘画布内容/.test(s) && /消息上的新字段内容/.test(s) && /对话上的新字段内容/.test(s), '没见过的内容原样显示，没有丢'); m = await md('c3.md'); ok(/神秘画布内容/.test(m) && /消息上的新字段内容/.test(m) && /对话上的新字段内容/.test(m), '没见过的内容也进了 Markdown');
s = await openConv('完全认不出的对话'); ok(/认不出这段内容的结构/.test(s) && /藏在陌生结构里的话/.test(s), '认不出的对话给出原始数据');
let hits = await search('植物园'); ok(hits.length === 1 && /周末去哪儿玩/.test(hits[0]), '搜索正文', hits.join()); await openConv('周末去哪儿玩'); ok(await p.locator('#chat .reader mark').count() >= 2, '搜索词高亮'); hits = await search('动物园'); ok(hits.length === 1, '旧版本里的内容也搜得到'); hits = await search('不存在的词xyz'); ok(hits.length === 0 && /没有找到/.test(await all()), '搜不到时有说明'); await search('');
let r = await t.save(() => btn('全部导出 Markdown').click(), '全部.zip'), names = execFileSync('python3', ['-c', 'import zipfile,sys;print("|".join(zipfile.ZipFile(sys.argv[1]).namelist()))', r.f]).toString().trim().split('|'); ok(names.length === 4, '全部导出 4 个 Markdown', names.join('、'));
// 结构二
for (const f of ['deepseek-分文件结构.zip', 'deepseek-重新压缩过.zip']) {
  await load(f); s = await all(); ok(/读到 2 段对话，共 7 条消息/.test(s), `${f}：对话和消息数`); ok(/丢了正文的对话/.test(s) && /1 段对话，但备份里没有/.test(s), `${f}：目录里有、正文缺失的对话点名提示`); ok(/HOLOGRAM/.test(s) && /《从目录补上的标题》标记的“当前位置”/.test(s), `${f}：陌生类型和失效的当前位置有提示`);
  s = await openConv('学做红烧肉'); ok(s.indexOf('怎么做') < s.indexOf('第二版') && s.indexOf('第二版') < s.indexOf('冰糖放多少') && s.indexOf('冰糖放多少') < s.indexOf('二十克') && /没有说完/.test(s), `${f}：按父子关系还原顺序，没说完的回答也标出来`); m = await md('s1.md'); ok(m.includes('第一版：先焯水。') && m.includes('用户想要简单的做法。'), `${f}：Markdown 含旧版本和思考`);
  s = await openConv('从目录补上的标题'); ok(s.includes('<b>标签要当文字显示</b>') && s.includes('全息内容') && !await p.evaluate(() => window.__xss), `${f}：标题从目录补，网页代码只当文字显示`);
}
ok(!/secret-user-7788|13800007788/.test(await p.content()), '页面里没有出现 user.json 的任何内容');
for (const [f, re] of [['deepseek-其实是网页.zip', /其实是一个网页/], ['deepseek-没有聊天.zip', /没有找到聊天记录/], ['甲.pdf', /不是 ZIP/]]) { await load(f); s = await p.locator('#chat .notice.bad').innerText(); ok(re.test(s), `${f} 的提示`, s.replace(/\n+/g, ' ')); }
fs.writeFileSync(path.join(OUT, 'user.json'), '{"email":"x"}'); await load(path.join(OUT, 'user.json')); ok(/不会读取它/.test(await all()), '单独放入 user.json 会被拒绝');
// 大备份
const big = path.join(HERE, '../_tmp/fx/deepseek-大备份.zip'); if (fs.existsSync(big)) { await p.evaluate(() => { window.__gap = 0; let l = performance.now(); setInterval(() => { const n = performance.now(); window.__gap = Math.max(window.__gap, n - l); l = n; }, 20); }); const t0 = Date.now(); await load(big); ok(/读到 3000 段对话，共 54000 条/.test(await all()), '3000 段对话的大备份', `打开用了 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`); ok(await p.evaluate(() => window.__gap) < 1500, '打开时页面没有长时间卡住', `最长停顿 ${await p.evaluate(() => Math.round(window.__gap))} 毫秒`); hits = await search('独一无二的暗号'); ok(hits.length === 1 && /对话 2718/.test(hits[0]), '大备份里搜索', hits[0]); }
ok(t.reqs.length === 0, '没有任何外部请求', t.reqs.join(' ')); ok(t.errs.length === 0, '控制台没有报错', t.errs.join(' ; ')); await t.end();
