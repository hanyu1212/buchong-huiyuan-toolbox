import { unzipSync, strFromU8 } from '../vendor/fflate/browser.js';
import { readBackup } from './chat-parse.js';
onmessage = ({ data }) => {
  try {
    const b = new Uint8Array(data.bytes), head = String.fromCharCode(...b.subarray(0, 300)), lower = data.name.toLowerCase();
    if (/^\s*(\ufeff|ï»¿)?\s*<(!doctype|html)/i.test(head)) return postMessage({ fail: 'html' });
    if (lower.split('/').pop() === 'user.json') return postMessage({ fail: 'user' });
    if (/^\s*(ï»¿)?\s*[[{]/.test(head)) return postMessage({ ok: readBackup([{ name: /^conversations\b.*\.json$/.test(lower) ? 'conversations.json' : data.name, size: b.length }], () => strFromU8(b)) });
    if (head.startsWith('Rar!') || head.startsWith('7z')) return postMessage({ fail: 'rar' });
    if (!(b[0] === 0x50 && b[1] === 0x4b)) return postMessage({ fail: 'notzip' });
    const files = []; let big = 0;
    // 第一遍只看文件名，一个都不解开
    unzipSync(b, { filter: f => { files.push({ name: f.name, size: f.originalSize }); return false; } });
    const isUser = n => n.split('/').pop().toLowerCase() === 'user.json';
    for (const f of files) if (/\.json$/i.test(f.name) && !isUser(f.name)) big = Math.max(big, f.size);
    if (big > 480e6) return postMessage({ fail: 'big' });
    postMessage({ step: files.length });
    // 第二遍只解开 JSON；user.json 被挡在外面，附件也不解
    const got = unzipSync(b, { filter: f => /\.json$/i.test(f.name) && !isUser(f.name) && !/_files\//.test(f.name) && !/(^|\/)(__MACOSX\/|\._)/.test(f.name) });
    postMessage({ ok: readBackup(files, n => { if (!got[n]) throw new Error('没有解开 ' + n); const t = strFromU8(got[n]); delete got[n]; return t; }) });
  } catch (e) { postMessage({ fail: 'broken', message: String(e?.message || e) }); }
};
