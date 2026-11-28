// Turns any-rate float audio into 100 ms frames of 16 kHz signed 16-bit PCM.
class PcmFramer extends AudioWorkletProcessor {
  constructor() { super(); this.buf = []; this.ratio = sampleRate / 16000; this.pos = 0; }
  process([input]) {
    const ch = input[0];
    if (!ch) return true;
    // ponytail: nearest-sample resampling, fine for speech; use a proper low-pass resampler for music.
    for (; this.pos < ch.length; this.pos += this.ratio) this.buf.push(ch[Math.floor(this.pos)]);
    this.pos -= ch.length;
    if (this.buf.length >= 1600) {
      const out = new Int16Array(this.buf.length);
      for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, this.buf[i])) * 0x7fff;
      this.port.postMessage(out.buffer, [out.buffer]);
      this.buf = [];
    }
    return true;
  }
}
registerProcessor("pcm-framer", PcmFramer);
