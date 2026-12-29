// 真人录音实测：node t-real.mjs <whisper-base|whisper-small|whisper-large-v3-turbo> 文件...。文字存到 _tmp/real/，人工对照。
import fs from 'node:fs'; import path from 'node:path'; import { open, HERE, probe } from './lib.mjs';
const [model, ...files] = process.argv.slice(2), dir = path.join(HERE, '../_tmp/real'); fs.mkdirSync(dir, { recursive: true });
const t = await open(`real-${model}`, { args: ['--enable-unsafe-webgpu', '--use-angle=metal'] }), { p, ok } = t;
await t.go('transcribe'); await p.waitForSelector('#transcribe > .muted:not(:empty)');
await p.locator('#transcribe').getByLabel('下载哪一个').selectOption(model);
for (const f of files) {
  const name = path.basename(f), t0 = Date.now();
  await t.pick('transcribe', f); await p.waitForSelector(`#transcribe .filebar b:text-is("${name}")`);
  await p.locator('#transcribe').getByRole('button', { name: '开始转文字', exact: true }).click();
  await p.waitForFunction(() => !document.querySelector('#transcribe progress'), null, { timeout: 600000 });
  const lines = await p.locator('#transcribe .line-text').allInnerTexts();
  fs.writeFileSync(path.join(dir, `${name}.${model}.txt`), lines.join('\n'));
  ok(lines.length > 0, `转写 ${name}`, `${lines.length} 行，原长 ${probe(f).dur.toFixed(0)} 秒，用时 ${((Date.now() - t0) / 1000).toFixed(0)} 秒（第一个含下载）`);
}
ok(!t.errs.length, '控制台没有报错', t.errs.join(' ; ')); await t.end();
