// Streaming speech: WAV (or raw PCM) bytes arriving in pieces become playable samples at once.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { WavStream } from "../../src/lib/voice/wavStream.ts";

function wav(samples, { rate = 24000, channels = 1, streaming = true, extra = false } = {}) {
  const data = new Uint8Array(samples.length * 2);
  const dv = new DataView(data.buffer);
  samples.forEach((s, i) => dv.setInt16(i * 2, s, true));
  const list = extra ? new Uint8Array([0x4c, 0x49, 0x53, 0x54, 4, 0, 0, 0, 1, 2, 3, 4]) : new Uint8Array(0);
  const h = new Uint8Array(44 + list.length);
  const hv = new DataView(h.buffer);
  const ascii = (o, t) => [...t].forEach((c, i) => (h[o + i] = c.charCodeAt(0)));
  ascii(0, "RIFF");
  hv.setUint32(4, streaming ? 0xffffffff : 36 + data.length, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  hv.setUint32(16, 16, true);
  hv.setUint16(20, 1, true);
  hv.setUint16(22, channels, true);
  hv.setUint32(24, rate, true);
  hv.setUint32(28, rate * channels * 2, true);
  hv.setUint16(32, channels * 2, true);
  hv.setUint16(34, 16, true);
  h.set(list, 36);
  ascii(36 + list.length, "data");
  hv.setUint32(40 + list.length, streaming ? 0xffffffff : data.length, true);
  const out = new Uint8Array(h.length + data.length);
  out.set(h);
  out.set(data, h.length);
  return out;
}

const feed = (ws, bytes, sizes) => {
  const got = [];
  let i = 0, k = 0;
  while (i < bytes.length) {
    const n = sizes[k++ % sizes.length];
    got.push(...ws.push(bytes.subarray(i, i + n)));
    i += n;
  }
  return got;
};

test("a streamed WAV split at awkward places gives every sample, in order", () => {
  const samples = [0, 16384, -16384, 32767, -32768, 100, -100, 8192, 1, 2, 3];
  for (const sizes of [[1], [3], [7, 2], [43, 1, 5], [1000]]) {
    const ws = new WavStream();
    const got = feed(ws, wav(samples), sizes);
    assert.equal(ws.state, "data", String(sizes));
    assert.equal(ws.sampleRate, 24000);
    assert.equal(got.length, samples.length, String(sizes));
    got.forEach((g, i) => assert.ok(Math.abs(g - samples[i] / 32768) < 1e-6, `${sizes} #${i}`));
  }
});

test("extra chunks before the data are skipped; stereo is mixed to mono; the rate is read", () => {
  const ws = new WavStream();
  const got = feed(ws, wav([1000, 3000, -2000, -4000], { rate: 22050, channels: 2, extra: true }), [5]);
  assert.equal(ws.sampleRate, 22050);
  assert.equal(got.length, 2);
  assert.ok(Math.abs(got[0] - 2000 / 32768) < 1e-6);
  assert.ok(Math.abs(got[1] + 3000 / 32768) < 1e-6);
});

test("raw 16-bit PCM (audio/pcm) streams too; anything else is kept whole to play at the end", () => {
  const pcm = new Uint8Array([0x00, 0x40, 0x00, 0xc0, 0xff]);
  const ws = new WavStream({ rawPcm: true, sampleRate: 24000 });
  assert.deepEqual(Array.from(ws.push(pcm.subarray(0, 3))), [0.5]);
  assert.deepEqual(Array.from(ws.push(pcm.subarray(3))), [-0.5]);
  const mp3 = new WavStream();
  assert.equal(mp3.push(new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0, 0, 9])).length, 0);
  assert.equal(mp3.state, "whole");
  mp3.push(new Uint8Array([1, 2]));
  assert.equal(mp3.whole().length, 15);
});
