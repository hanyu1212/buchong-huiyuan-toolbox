import { chromium } from 'playwright'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { execFileSync } from 'node:child_process'; import { serve } from './serve.mjs';
export const HERE = path.dirname(fileURLToPath(import.meta.url)), FX = n => path.join(HERE, 'fixtures', n), OUT = path.join(HERE, '../_tmp/out'); fs.mkdirSync(OUT, { recursive: true });
export async function open(name, { width = 1280, height = 860, headless = true, args = [], browser, ctx = {}, init } = {}) {
  const s = await serve(path.join(HERE, '../site'));
  const b = await (browser || chromium).launch(browser ? { headless } : { channel: 'chrome', headless, args });
  const c = await b.newContext({ viewport: { width, height }, acceptDownloads: true, locale: 'zh-CN', ...ctx }); const reqs = [], errs = [];
  c.on('request', r => { if (!r.url().startsWith(s.url) && !/^(blob|data):/.test(r.url())) reqs.push(r.url()); });
  if (init) await c.addInitScript(init);
  const p = await c.newPage(); p.on('pageerror', e => errs.push('pageerror ' + e)); p.on('console', m => m.type() === 'error' && errs.push(m.text().slice(0, 300)));
  let bad = 0; const log = [];
  const ok = (cond, what, extra = '') => { if (!cond) bad++; const l = `${cond ? '通过' : '失败'} | ${what}${extra !== '' ? ' | ' + extra : ''}`; log.push(l); console.log(l); };
  const save = async (act, as) => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), act()]); const f = path.join(OUT, as || d.suggestedFilename()); await d.saveAs(f); return { f, name: d.suggestedFilename() }; };
  const go = async h => { await p.goto(s.url + '/#' + h); await p.waitForSelector(`#${h} h1`); };
  const pick = (h, ...f) => p.setInputFiles(`#${h} input[type=file]`, f.map(x => path.isAbsolute(x) ? x : FX(x)));
  const end = async () => { fs.mkdirSync(path.join(HERE, 'results'), { recursive: true }); fs.writeFileSync(path.join(HERE, 'results', name + '.txt'), `${new Date().toISOString()} ${b.browserType().name()} ${b.version()}\n${log.join('\n')}\n`); await b.close(); s.close(); console.log(bad ? `== ${name}：${bad} 项失败` : `== ${name}：全部通过`); process.exit(bad ? 1 : 0); };
  return { s, b, c, p, ok, save, go, pick, end, reqs, errs };
}
export const probe = f => { const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', f])); const a = j.streams.find(x => x.codec_type === 'audio'); return { dur: +j.format.duration, codec: a?.codec_name, rate: +a?.sample_rate, ch: a?.channels, video: j.streams.some(x => x.codec_type === 'video') }; };
export const audioHash = f => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:a:0', '-c', 'copy', '-f', 'data', '-map_metadata', '-1', '-'], { maxBuffer: 1e9 });
// 用 macOS 自带的 PDFKit 复核，和页面用的库无关
export const pdfInfo = f => JSON.parse(execFileSync('osascript', ['-l', 'JavaScript', '-e', `ObjC.import('PDFKit');function run(a){const d=$.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0]));const r=[];for(let i=0;i<d.pageCount;i++){const p=d.pageAtIndex(i),b=p.boundsForBox(0);r.push({text:ObjC.unwrap(p.string)||'',rot:Number(p.rotation),w:Math.round(b.size.width),h:Math.round(b.size.height)})}return JSON.stringify(r)}`, f]).toString());
