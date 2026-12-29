import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitSpeech } from '../site/js/segment.js';

test('28 秒附近的停顿不会把末尾底噪单独切出来，也不会丢掉轻声收尾', () => {
  const pcm = new Int16Array(29 * 16000);
  pcm.fill(6000, 0, 26 * 16000);
  pcm.fill(250, 27 * 16000); // 低于前文，但高于静音阈值
  const parts = splitSpeech(pcm);
  assert.equal(parts.length, 2);
  assert.ok(parts.at(-1)[0] < 26 * 16000);
  assert.ok(parts.at(-1)[1] >= 28.95 * 16000);
  assert.deepEqual(splitSpeech(new Int16Array(pcm.length)), []);
});
