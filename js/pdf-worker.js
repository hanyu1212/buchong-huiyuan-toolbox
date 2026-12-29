// 合并、拆分都在后台线程做，页面不会卡住
import { PDFDocument, degrees } from '../vendor/pdf-lib/pdf-lib.esm.min.js';
const docs = new Map();
const A4 = [595.28, 841.89];

async function build(items, paper) {
  const out = await PDFDocument.create(); out.setProducer('不充会员工具箱'); out.setCreator('不充会员工具箱');
  const need = new Map(); // 同一个文件的页面一次拷完，字体和图片只存一份
  for (const it of items) if (it.doc) (need.get(it.doc) || need.set(it.doc, []).get(it.doc)).push(it.page);
  const copied = new Map();
  for (const [d, pages] of need) { const uniq = [...new Set(pages)], got = await out.copyPages(docs.get(d), uniq); uniq.forEach((p, i) => copied.set(d + ':' + p, got[i])); }
  const pics = new Map();
  for (const it of items) {
    if (it.doc) { const p = copied.get(it.doc + ':' + it.page); p.setRotation(degrees((p.getRotation().angle + it.rotate + 360) % 360)); out.addPage(p); continue; }
    let img = pics.get(it.img); if (!img) { img = it.type === 'image/png' ? await out.embedPng(it.bytes) : await out.embedJpg(it.bytes); pics.set(it.img, img); }
    let w = img.width * 0.75, h = img.height * 0.75, page;
    if (paper === 'a4') {
      const turned = it.rotate % 180 !== 0, land = turned ? h > w : w > h; let [pw, ph] = land ? [A4[1], A4[0]] : A4; if (turned) [pw, ph] = [ph, pw];
      const k = Math.min((pw - 40) / w, (ph - 40) / h); w *= k; h *= k; page = out.addPage([pw, ph]); page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
    } else { const k = Math.min(1, 14000 / Math.max(w, h)); w *= k; h *= k; page = out.addPage([w, h]); page.drawImage(img, { x: 0, y: 0, width: w, height: h }); }
    page.setRotation(degrees(it.rotate));
  }
  return out.save({ objectsPerTick: 200 });
}
onmessage = async ({ data }) => {
  const { n, cmd } = data;
  try {
    if (cmd === 'add') {
      const d = await PDFDocument.load(data.bytes, { updateMetadata: false });
      docs.set(data.id, d); postMessage({ n, count: d.getPageCount() });
    } else if (cmd === 'drop') { docs.delete(data.id); postMessage({ n }); }
    else if (cmd === 'build') { const files = []; for (const g of data.groups) { files.push(await build(g, data.paper)); postMessage({ n, step: files.length }); } postMessage({ n, files }, files.map(f => f.buffer)); }
  } catch (e) { postMessage({ n, error: String(e?.message || e), name: e?.constructor?.name || '' }); }
};
