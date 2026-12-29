// 语音模型清单与下载。文件大小写死在这里，下载后逐个核对。
export const HOSTS = {
  ms: { name: '国内镜像（魔搭 ModelScope）', url: (m, f) => `https://www.modelscope.cn/models/onnx-community/${m}/resolve/master/${f}` },
  hf: { name: '国外原站（Hugging Face）', url: (m, f) => `https://huggingface.co/onnx-community/${m}/resolve/main/${f}` },
};
const JSONS = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json'];
export const TURBO = 'whisper-large-v3-turbo';
export const MODELS = {
  [TURBO]: { json: 2.77e6, webgpu: { dtype: 'q4', files: { 'onnx/encoder_model_q4.onnx': 424942775, 'onnx/decoder_model_merged_q4.onnx': 334147222 } } },
  'whisper-base': { json: 2.77e6, webgpu: { dtype: 'q4', files: { 'onnx/encoder_model_q4.onnx': 18772451, 'onnx/decoder_model_merged_q4.onnx': 123602419 } }, wasm: { dtype: 'q8', files: { 'onnx/encoder_model_quantized.onnx': 23201314, 'onnx/decoder_model_merged_quantized.onnx': 53693315 } } },
  'whisper-small': { json: 2.77e6, webgpu: { dtype: 'q4', files: { 'onnx/encoder_model_q4.onnx': 66182104, 'onnx/decoder_model_merged_q4.onnx': 233149327 } }, wasm: { dtype: 'q8', files: { 'onnx/encoder_model_quantized.onnx': 92326160, 'onnx/decoder_model_merged_quantized.onnx': 156750845 } } },
};
export const CACHE = 'toolbox-models-v1';
export const keyOf = (m, f) => `https://model.invalid/${m}/${f}`;
export const filesOf = (m, dev) => [...JSONS, ...Object.keys(MODELS[m][dev].files)];
export const totalOf = (m, dev) => MODELS[m].json + Object.values(MODELS[m][dev].files).reduce((a, b) => a + b, 0);

// Chrome 无痕窗口整份缓存 Turbo 的两个大文件会报 UnknownError。
function cacheKeys(m, f) {
  const key = keyOf(m, f);
  return m === TURBO && f.endsWith('.onnx') ? [key + '?part=0', key + '?part=1'] : [key];
}

async function cached(cache, m, f) {
  for (const key of cacheKeys(m, f)) if (!await cache?.match(key)) return false;
  return true;
}

export async function readModel(m, f) {
  const cache = await caches.open(CACHE), keys = cacheKeys(m, f);
  if (keys.length === 1) return cache.match(keys[0]);
  const parts = [];
  for (const key of keys) {
    const r = await cache.match(key);
    if (!r) return undefined;
    parts.push(await r.blob());
  }
  const blob = new Blob(parts);
  return new Response(blob, { headers: { 'content-length': String(blob.size) } });
}

export async function isReady(m, dev) {
  try { const c = await caches.open(CACHE); for (const f of filesOf(m, dev)) if (!await cached(c, m, f)) return false; return true; } catch { return false; }
}

// mem：浏览器不给足空间时（比如无痕窗口），先放内存里，只管这一次
export async function fetchModel(m, dev, host, onBytes, mem) {
  const cache = await caches.open(CACHE).catch(() => null), sizes = MODELS[m][dev].files; let done = 0;
  for (const f of filesOf(m, dev)) {
    if (mem.has(keyOf(m, f)) || await cached(cache, m, f)) { done += sizes[f] || 0; onBytes(done); continue; }
    const data = await fetchFile(HOSTS[host].url(m, f), sizes[f], n => onBytes(done + n));
    if (!sizes[f]) { try { JSON.parse(new TextDecoder().decode(data)); } catch { throw Object.assign(new Error('不是模型文件'), { code: 'BAD_FILE' }); } }
    done += data.length;
    try {
      const keys = cacheKeys(m, f), size = Math.ceil(data.length / keys.length);
      for (const [i, key] of keys.entries()) {
        const part = data.subarray(i * size, (i + 1) * size);
        await cache.put(key, new Response(part, { headers: { 'content-length': String(part.length) } }));
      }
    }
    catch (e) { console.warn('存不下，先放内存', e); mem.set(keyOf(m, f), data); }
  }
}

async function fetchFile(url, size, onBytes) {
  let parts = [], got = 0, fails = 0;
  for (;;) {
    try {
      const r = await fetch(url, got ? { headers: { Range: `bytes=${got}-` } } : {});
      if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
      if (got && r.status !== 206) { parts = []; got = 0; }
      const rd = r.body.getReader();
      for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; fails = 0; onBytes(got); if (size && got > size) break; }
      if (size && got < size) throw new Error('没下载完');
      if (size && got !== size) throw Object.assign(new Error('大小不对'), { code: 'BAD_FILE' });
      // 逐块复制，避免 WebKit 读取大模型 Blob 时出现 NotReadableError
      const all = new Uint8Array(got); let at = 0; for (const x of parts) { all.set(x, at); at += x.length; }
      return all;
    } catch (e) {
      if (e.code || (e.status && e.status < 500)) throw Object.assign(e, { code: e.code || 'BAD_FILE' });
      if (++fails > 3) throw Object.assign(new Error(String(e)), { code: 'NETWORK' });
      await new Promise(r => setTimeout(r, 1000 * fails)); // 从断开的地方接着下
    }
  }
}
