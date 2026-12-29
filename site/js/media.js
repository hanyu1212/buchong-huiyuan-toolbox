// 音视频读取与转换。大文件边读边处理，不会整个装进内存。
import * as MB from '../vendor/mediabunny/mediabunny.min.mjs';
import { registerMp3Encoder } from '../vendor/mediabunny/mp3-encoder.min.mjs';
import { UserError } from './common.js';
registerMp3Encoder();

const WAV_MAX = 1.9e9;
const NATIVE = { // 原声直接取出时用什么文件装
  aac: ['m4a', 'audio/mp4', () => new MB.Mp4OutputFormat({ fastStart: 'in-memory' })],
  mp3: ['mp3', 'audio/mpeg', () => new MB.Mp3OutputFormat()],
  opus: ['ogg', 'audio/ogg', () => new MB.OggOutputFormat()],
  vorbis: ['ogg', 'audio/ogg', () => new MB.OggOutputFormat()],
  flac: ['flac', 'audio/flac', () => new MB.FlacOutputFormat()],
};
const nativeOf = codec => NATIVE[codec] || (codec?.startsWith('pcm') ? ['wav', 'audio/wav', () => new MB.WavOutputFormat()] : null);

const unreadable = e => { console.warn(e); return /unsupported/i.test(e?.message || '') ? badFormat() : new UserError('这个文件读不下去，像是损坏了或没有下载完整。', '先用播放器打开看看能不能完整播放。不能的话，请重新导出或重新下载一份。'); };

export async function openMedia(file) {
  if (!file.size) throw new UserError('这个文件是空的。', '可能还没拷贝完整，请重新拷贝或下载一次。');
  const input = new MB.Input({ source: new MB.BlobSource(file), formats: MB.ALL_FORMATS });
  let track, readable = false;
  try { readable = await input.canRead(); if (readable) track = await input.getPrimaryAudioTrack(); }
  catch (e) { throw unreadable(e); }
  if (!readable) return { file, input: null };
  if (!track) throw new UserError('这个文件里没有声音。', '它只有画面，没有音轨。请确认选对了文件，或录制时有没有打开麦克风。');
  const codec = await track.getCodec();
  let duration;
  try { duration = await track.computeDuration() - await track.getFirstTimestamp(); }
  catch (e) { throw unreadable(e); }
  const count = (await input.getAudioTracks()).length;
  return { file, input, track, codec, duration, count, offset: Math.max(0, await track.getFirstTimestamp()),
    rate: await track.getSampleRate(), channels: await track.getNumberOfChannels(), native: nativeOf(codec), decodable: codec ? await track.canDecode() : false };
}

const badFormat = () => new UserError('这种声音格式不支持。', '常见的 MP4、MOV、M4A、MP3、WAV 都可以。请先用手机或电脑自带的软件另存成其中一种，或换最新版的 Chrome、Edge 再试。');
export const wavSize = m => m.duration * m.rate * Math.min(2, m.channels) * 2;

async function convert(m, format, audio, onProgress, signal, copyOnly) {
  const target = new MB.BufferTarget();
  const output = new MB.Output({ format, target });
  const conv = await MB.Conversion.init({ input: m.input, output, tracks: 'primary', video: { discard: true }, audio, showWarnings: false, ...(copyOnly ? { copy: { mode: 'forced', shiftTolerance: Infinity } } : {}) });
  if (!conv.isValid) { console.warn(conv.discardedTracks); throw badFormat(); }
  conv.onProgress = p => onProgress?.(p);
  const stop = () => conv.cancel();
  if (signal?.aborted) throw new DOMException('', 'AbortError');
  signal?.addEventListener('abort', stop, { once: true });
  try { await conv.execute(); }
  catch (e) {
    if (signal?.aborted) throw new DOMException('', 'AbortError');
    if (e instanceof UserError || e instanceof RangeError) throw e;
    console.warn(e);
    throw new UserError('处理到一半读不下去了，文件的后半段可能损坏了。', '先用播放器从头放到尾确认一下，再重新导出或下载一份。');
  } finally { signal?.removeEventListener('abort', stop); }
  return target.buffer;
}

export async function takeOriginal(m, onProgress, signal) {
  if (!m.native) throw badFormat();
  const [ext, type, fmt] = m.native;
  return { ext, blob: new Blob([await convert(m, fmt(), {}, onProgress, signal, !m.codec.startsWith('pcm'))], { type }) };
}

// 浏览器没有 WebCodecs 解码时的退路：先取出小小的原声，再交给系统解码
async function decodeWhole(m, rate) {
  const small = m.input && m.native ? (await takeOriginal(m)).blob : m.file;
  if (small.size > 300e6) throw badFormat();
  const Ctx = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  try { return await new Ctx(1, 1, rate).decodeAudioData(await small.arrayBuffer()); } catch (e) { console.warn(e); throw badFormat(); }
}

export async function toWav(m, onProgress, signal) {
  if (m.input && wavSize(m) > WAV_MAX) throw new UserError('这段声音太长，存成 WAV 会超过 2 GB，浏览器装不下。', '请改用“取出原声”或 MP3，体积小得多。');
  return { ext: 'wav', blob: new Blob([await encode(m, new MB.WavOutputFormat(), { codec: 'pcm-s16' }, onProgress, signal)], { type: 'audio/wav' }) };
}
export async function toMp3(m, onProgress, signal) {
  const rate = [32000, 44100, 48000].includes(m.rate) ? m.rate : 44100;
  return { ext: 'mp3', blob: new Blob([await encode(m, new MB.Mp3OutputFormat(), { codec: 'mp3', bitrate: 192000, numberOfChannels: Math.min(2, m.channels || 2), sampleRate: rate, forceTranscode: true }, onProgress, signal)], { type: 'audio/mpeg' }) };
}

async function encode(m, format, audio, onProgress, signal) {
  if (m.input && m.decodable) return convert(m, format, { numberOfChannels: Math.min(2, m.channels), ...audio }, onProgress, signal);
  if (m.duration > 5400) throw new UserError('这个浏览器处理不了这么长的声音。', '请改用“取出原声”，或换最新版的 Chrome、Edge。');
  const rate = audio.sampleRate || m.rate || 44100;
  const buf = await decodeWhole(m, rate);
  const target = new MB.BufferTarget(), output = new MB.Output({ format, target });
  const src = new MB.AudioBufferSource({ codec: audio.codec, ...(audio.bitrate ? { bitrate: audio.bitrate } : {}) });
  output.addAudioTrack(src); await output.start();
  const step = rate * 5;
  for (let i = 0; i < buf.length; i += step) {
    if (signal?.aborted) { await output.cancel(); throw new DOMException('', 'AbortError'); }
    const n = Math.min(step, buf.length - i), part = new AudioBuffer({ length: n, numberOfChannels: buf.numberOfChannels, sampleRate: rate });
    for (let c = 0; c < buf.numberOfChannels; c++) part.copyToChannel(buf.getChannelData(c).subarray(i, i + n), c);
    await src.add(part); onProgress?.(i / buf.length);
  }
  await output.finalize();
  return target.buffer;
}

// 转写用：16000Hz 单声道 16 位。一小时约 115MB。
export async function toSpeechPcm(m, onProgress, signal) {
  if (m.input && m.decodable) {
    const wav = await convert(m, new MB.WavOutputFormat(), { codec: 'pcm-s16', numberOfChannels: 1, sampleRate: 16000, forceTranscode: true }, onProgress, signal);
    const v = new DataView(wav); let p = 12;
    while (p + 8 <= v.byteLength) {
      const id = String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3)), size = v.getUint32(p + 4, true);
      if (id === 'data') return new Int16Array(wav, p + 8, Math.floor(Math.min(size, wav.byteLength - p - 8) / 2));
      p += 8 + size + (size & 1);
    }
    throw new Error('WAV 里没有 data 段');
  }
  const buf = await decodeWhole(m, 16000), out = new Int16Array(buf.length), ch = buf.numberOfChannels;
  for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) out[i] += Math.max(-1, Math.min(1, d[i])) * 32767 / ch; }
  return out;
}
