// 只给测试用的静态服务器：node serve.mjs [根目录] [端口]。不加任何特殊响应头，等同最普通的静态托管。
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const TYPES = { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.json':'application/json', '.wasm':'application/wasm', '.svg':'image/svg+xml', '.webmanifest':'application/manifest+json' };
export function serve(root, port = 0) {
  root = path.resolve(root);
  const s = http.createServer((q, r) => {
    let p = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname));
    if (!p.startsWith(root)) { r.writeHead(403).end(); return; }
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
    if (!fs.existsSync(p)) { r.writeHead(404).end('404'); return; }
    r.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream', 'content-length': fs.statSync(p).size });
    fs.createReadStream(p).pipe(r);
  });
  return new Promise(ok => s.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() })));
}
if (process.argv[1] === new URL(import.meta.url).pathname) serve(process.argv[2] || 'site', +process.argv[3] || 8080).then(s => console.log(s.url));
