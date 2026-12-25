// Voice control 3: live words while the owner speaks (owner's answer 10) and "act while I'm still talking"
// (Phase 2). The audio goes in small pieces to the streaming recognizer on this computer (Nemotron streaming
// in sherpa-onnx, src-tauri/src/voice3/stream.rs); its partial text shows under the microphone. When the
// partial text is already a complete built-in command, the controller ends the utterance after a shorter pause.
import { Channel, invoke } from "@tauri-apps/api/core";

export function f32ToBase64(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export class LiveWords {
  private id: number | null = null;
  private queue: Float32Array[] = [];
  private chain: Promise<unknown> = Promise.resolve();
  private dead = false;
  text = "";
  private onPartial: (text: string) => void;
  constructor(onPartial: (text: string) => void) {
    this.onPartial = onPartial;
  }

  async start(): Promise<boolean> {
    const ch = new Channel<{ text: string; final: boolean }>();
    ch.onmessage = (ev) => {
      if (this.dead) return;
      this.text = ev.text;
      this.onPartial(ev.text);
    };
    try {
      this.id = await invoke<number>("hearing_stream_start", { onEvent: ch });
    } catch {
      this.dead = true;
      return false;
    }
    if (this.dead) {
      void invoke("hearing_stream_end", { id: this.id, wait: false }).catch(() => {});
      return false;
    }
    for (const q of this.queue.splice(0)) this.send(q);
    return true;
  }

  /** 16 kHz mono samples. */
  push(samples: Float32Array) {
    if (this.dead) return;
    if (this.id === null) this.queue.push(samples);
    else this.send(samples);
  }

  private send(samples: Float32Array) {
    const id = this.id;
    const b64 = f32ToBase64(samples);
    this.chain = this.chain.then(() => invoke("hearing_stream_push", { id, b64 })).catch(() => {
      this.dead = true;
    });
  }

  /** The final text (or "" when the stream wasn't running). */
  async finish(): Promise<string> {
    if (this.dead || this.id === null) {
      this.dead = true;
      return this.text;
    }
    const id = this.id;
    this.dead = true;
    await this.chain;
    return invoke<string>("hearing_stream_end", { id, wait: true }).catch(() => this.text);
  }

  cancel() {
    if (this.dead) return;
    this.dead = true;
    if (this.id !== null) void invoke("hearing_stream_end", { id: this.id, wait: false }).catch(() => {});
  }
}
