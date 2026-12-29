// Streaming speech: turns WAV (or raw 16-bit PCM) bytes that arrive in pieces into mono samples that can
// play at once (tests: tests/ui/voiceStream.test.mjs). Other formats (MP3…) are kept whole and played at
// the end. No browser APIs here.

export class WavStream {
  sampleRate: number;
  channels = 1;
  bits = 16;
  /** 1 = integer PCM, 3 = float. */
  format = 1;
  state: "header" | "data" | "whole";
  private buf = new Uint8Array(0);
  private parts: Uint8Array[] = [];

  constructor(o: { rawPcm?: boolean; sampleRate?: number } = {}) {
    this.sampleRate = o.sampleRate ?? 24000;
    this.state = o.rawPcm ? "data" : "header";
  }

  private add(chunk: Uint8Array) {
    const b = new Uint8Array(this.buf.length + chunk.length);
    b.set(this.buf);
    b.set(chunk, this.buf.length);
    this.buf = b;
  }

  /** Feeds bytes; returns the samples (-1..1, mono) that are complete so far. */
  push(chunk: Uint8Array): Float32Array {
    if (this.state === "whole") {
      this.parts.push(chunk.slice());
      return new Float32Array(0);
    }
    this.add(chunk);
    if (this.state === "header" && !this.header()) return new Float32Array(0);
    return this.samples();
  }

  /** Reads the RIFF header up to the data chunk. False while more bytes are needed. */
  private header(): boolean {
    const b = this.buf;
    if (b.length < 12) return false;
    const tag = (o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
    if (tag(0) !== "RIFF" || tag(8) !== "WAVE") {
      this.state = "whole";
      this.parts.push(b.slice());
      this.buf = new Uint8Array(0);
      return false;
    }
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let off = 12;
    while (off + 8 <= b.length) {
      const id = tag(off);
      const size = dv.getUint32(off + 4, true);
      if (id === "data") {
        this.buf = b.slice(off + 8);
        this.state = "data";
        return true;
      }
      if (off + 8 + size > b.length) return false;
      if (id === "fmt " && size >= 16) {
        this.format = dv.getUint16(off + 8, true);
        this.channels = Math.max(1, dv.getUint16(off + 10, true));
        this.sampleRate = dv.getUint32(off + 12, true) || this.sampleRate;
        this.bits = dv.getUint16(off + 22, true);
      }
      off += 8 + size + (size & 1);
    }
    return false;
  }

  private samples(): Float32Array {
    const bytes = this.bits / 8;
    const frame = bytes * this.channels;
    if (!frame) return new Float32Array(0);
    const n = Math.floor(this.buf.length / frame);
    const out = new Float32Array(n);
    const dv = new DataView(this.buf.buffer, this.buf.byteOffset, n * frame);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let c = 0; c < this.channels; c++) {
        const o = i * frame + c * bytes;
        sum += this.format === 3 && bytes === 4 ? dv.getFloat32(o, true) : bytes === 2 ? dv.getInt16(o, true) / 32768 : bytes === 1 ? (dv.getUint8(o) - 128) / 128 : dv.getInt32(o, true) / 2147483648;
      }
      out[i] = sum / this.channels;
    }
    this.buf = this.buf.slice(n * frame);
    return out;
  }

  /** Everything, for formats that can't be played piece by piece. */
  whole(): Uint8Array {
    const len = this.parts.reduce((a, p) => a + p.length, 0);
    const out = new Uint8Array(len);
    let o = 0;
    for (const p of this.parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
}
