import { pipeline, env } from '../vendor/transformers/transformers.web.min.js';
import { readModel, keyOf, fetchModel, MODELS } from './models.js';

let asr = null; const mem = new Map();
// 模型只从本机缓存读；引擎自己不许联网
env.allowLocalModels = false; env.useBrowserCache = false; env.useCustomCache = true; env.useWasmCache = false;
env.customCache = {
  async match(req) { const m = String(req.url || req).match(/(whisper-[\w-]+)\/resolve\/[^/]+\/(.+?)(\?.*)?$/); if (!m) return undefined; const k = keyOf(m[1], m[2]), b = mem.get(k); return b ? new Response(b, { headers: { 'content-length': String(b.length) } }) : readModel(m[1], m[2]); },
  async put() {},
};
env.fetch = async () => new Response('', { status: 404 });

async function engine(plain) {
  const dir = new URL('../vendor/onnxruntime/', import.meta.url).href, n = plain ? 'ort-wasm-simd-threaded' : 'ort-wasm-simd-threaded.asyncify';
  const w = env.backends.onnx.wasm;
  if (w.wasmBinary) return;
  const r = await fetch(dir + n + '.wasm.gzbin');
  if (!r.ok) throw Object.assign(new Error('引擎文件缺失 ' + r.status), { code: 'NETWORK' });
  let bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) { // 有的托管会自动解压，先看文件头
    if (globalThis.DecompressionStream) bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    else bytes = (await import('../vendor/fflate/browser.js')).gunzipSync(bytes);
  }
  w.wasmPaths = { mjs: dir + n + '.mjs', wasm: dir + n + '.wasm' }; w.wasmBinary = bytes.buffer; w.numThreads = 1; w.proxy = false;
}

onmessage = async ({ data }) => {
  try {
    if (data.cmd === 'load') {
      await fetchModel(data.model, data.device, data.host, n => postMessage({ type: 'bytes', n }), mem);
      if (mem.size) postMessage({ type: 'memory' });
      postMessage({ type: 'starting' });
      await engine(data.plain);
      asr = await pipeline('automatic-speech-recognition', 'onnx-community/' + data.model, { device: data.device, dtype: MODELS[data.model][data.device].dtype });
      mem.clear(); postMessage({ type: 'ready' });
    } else if (data.cmd === 'run') {
      const f = new Float32Array(data.pcm.length); for (let i = 0; i < f.length; i++) f[i] = data.pcm[i] / 32768;
      const r = await asr(f, { language: data.language, task: 'transcribe', return_timestamps: true });
      postMessage({ type: 'result', id: data.id, chunks: (r.chunks?.length ? r.chunks : [{ timestamp: [0, null], text: r.text }]).map(c => ({ t: c.timestamp, text: c.text })) });
    }
  } catch (e) { postMessage({ type: 'error', id: data.id, code: e?.code || '', message: String(e?.message || e) }); }
};
postMessage({ type: 'hello' });
