// 改过 site/ 里任何文件后运行：node scripts/gen-sw.mjs。更新离线文件清单和版本号。
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site'), all = [];
(function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.name.startsWith('.')) continue; f.isDirectory() ? walk(p) : all.push(path.relative(site, p).split(path.sep).join('/')); } })(site);
const skip = f => f === 'sw.js' || /LICENSE|ThirdParty|\.md$/i.test(f) || /^vendor\/(onnxruntime|transformers)\//.test(f);
const list = all.filter(f => !skip(f)).sort(), hash = crypto.createHash('sha256');
for (const f of all.filter(f => f !== 'sw.js').sort()) hash.update(f).update(fs.readFileSync(path.join(site, f)));
const ver = hash.digest('hex').slice(0, 12), bytes = list.reduce((a, f) => a + fs.statSync(path.join(site, f)).size, 0);
fs.writeFileSync(path.join(site, 'sw.js'), `// 由 scripts/gen-sw.mjs 生成，不要手改。作用：断网也能打开页面。
const CACHE = 'toolbox-app-${ver}';
const FILES = ${JSON.stringify(['./', ...list])};
self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  for (let i = 0; i < FILES.length; i += 12) await Promise.all(FILES.slice(i, i + 12).map(async f => { const r = await fetch(f, { cache: 'no-cache' }); if (!r.ok) throw new Error(f + ' ' + r.status); await c.put(f, r); }));
  // 用过转写的人：引擎文件从旧版本缓存里带过来，不用重新联网
  for (const k of await caches.keys()) if (k.startsWith('toolbox-app-') && k !== CACHE) { const o = await caches.open(k); for (const q of await o.keys()) if (/\\/vendor\\/(onnxruntime|transformers)\\//.test(q.url)) { const r = await fetch(q.url, { cache: 'no-cache' }).catch(() => null); if (r?.ok) await c.put(q.url, r); } }
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('toolbox-app-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
// 联网时用最新的，断网时用存好的。别的网站的请求（下载模型）不经手。
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), key = u.origin + u.pathname, vendor = u.pathname.includes('/vendor/');
    if (vendor) { const hit = await c.match(key); if (hit) return hit; }
    try { const r = await fetch(e.request); if (r.ok && r.status === 200) await c.put(key, r.clone()).catch(() => {}); return r; }
    catch (err) { const hit = await c.match(key) || (e.request.mode === 'navigate' && await c.match('./')); if (hit) return hit; throw err; }
  })());
});
`);
const big = all.filter(f => fs.statSync(path.join(site, f)).size > 25 * 1024 * 1024);
console.log(`版本 ${ver}，离线文件 ${list.length} 个，${(bytes / 1048576).toFixed(1)} MB`, big.length ? '超过 25MB 的文件：' + big : '');
