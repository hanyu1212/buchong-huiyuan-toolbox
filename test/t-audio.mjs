import fs from 'node:fs'; import { open, probe, audioHash, FX } from './lib.mjs';
const t = await open('audio'), { p, ok } = t; await t.go('audio');
const take = async (btn, as) => { const n = await p.locator('#audio .result').count(); await p.getByRole('button', { name: btn }).click(); await p.waitForFunction(k => document.querySelectorAll('#audio .result').length > k, n, { timeout: 40000 }); const r = await t.save(() => p.locator('#audio .result a.btn').first().click(), as); return { ...r, ...probe(r.f) }; };
const load = async f => { await t.pick('audio', f); await p.waitForSelector('#audio .filebar b:text-is("' + f + '")'); };
const D = 27.0207;
for (const f of ['视频-中文.mp4', '视频-中文.mov']) {
  await load(f); const src = probe(FX(f));
  let r = await take(/取出原声（M4A）/, f + '.m4a'); ok(r.codec === 'aac' && !r.video && Math.abs(r.dur - D) < 0.1, `${f} 取出 m4a，时长`, `${r.dur}s，应为 ${D}s`);
  ok(Buffer.compare(audioHash(FX(f)), audioHash(r.f)) === 0, `${f} 的 m4a 没有重新编码，音频数据逐字节相同`); ok(r.name === f.replace(/\.\w+$/, '.m4a'), `${f} 文件名`, r.name);
  r = await take('存成 WAV', f + '.wav'); ok(r.codec === 'pcm_s16le' && Math.abs(r.dur - D) < 0.1 && r.rate === src.rate, `${f} 存成 wav，时长`, `${r.dur}s ${r.rate}Hz`);
  r = await take('存成 MP3', f + '.mp3'); ok(r.codec === 'mp3' && Math.abs(r.dur - D) < 0.15, `${f} 存成 mp3，时长`, `${r.dur}s ${r.rate}Hz`);
}
ok(await p.locator('#audio audio').first().evaluate(a => new Promise(r => { if (a.readyState) r(a.duration); a.onloadedmetadata = () => r(a.duration); })) > 26, '结果能在页面里播放');
await load('视频-无压缩声音.mov'); let r = await take(/取出原声（WAV）/, 'pcm.wav'); ok(r.codec.startsWith('pcm') && Math.abs(r.dur - 8.7458) < 0.1, '无压缩声音的 mov 取出 wav', r.dur + 's');
await load('录音-英文.mp3'); r = await take(/取出原声（MP3）/, 'en.mp3'); ok(r.codec === 'mp3' && Math.abs(r.dur - 8.7458) < 0.15, 'mp3 录音', r.dur + 's');
await load('视频-声音晚两秒.mp4'); r = await take(/取出原声（M4A）/, 'late.m4a'); ok(Math.abs(r.dur - 8.7458) < 0.15 && Buffer.compare(audioHash(FX('视频-声音晚两秒.mp4')), audioHash(r.f)) === 0, '声音晚开始的视频，取出的音频完整', r.dur + 's');
for (const [f, re] of [['视频-没有声音.mp4', /没有声音/], ['视频-坏文件.mp4', /损坏|认不出/], ['录音-不支持的格式.wav', /^(?![\s\S]*损坏)[\s\S]*格式不支持/], ['原文-中文.txt', /认不出/]]) { await t.pick('audio', f); await p.waitForSelector('#audio .notice.bad'); const s = await p.locator('#audio .notice.bad').innerText(); ok(re.test(s), `${f} 的提示`, s.replace(/\n+/g, ' ')); }
await load('录音-长.m4a'); await p.getByRole('button', { name: '存成 MP3' }).click(); await p.getByRole('button', { name: '停止' }).click(); await p.waitForSelector('#audio .notice.warn'); ok(/已经停止/.test(await p.locator('#audio .notice.warn').innerText()), '处理中可以停止');
await p.waitForTimeout(400); r = await take('存成 MP3', 'long.mp3'); ok(Math.abs(r.dur - 360.25) < 0.3, '停止后还能重做，6 分钟录音存 mp3', r.dur + 's');
ok(t.reqs.length === 0, '没有任何外部请求', t.reqs.join(' ')); ok(t.errs.length === 0, '控制台没有报错', t.errs.join(' ; ')); await t.end();
