// hum-rec.js — AudioWorklet: reicht das Mikrofon in Blöcken (2048 Samples) samt Zeitstempel an den Tab „Summen“ weiter.
class HumRec extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; this.f0 = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && ch.length) {
      if (this.n === 0) this.f0 = currentFrame;
      this.buf.set(ch, this.n); this.n += ch.length;
      if (this.n >= this.buf.length) {
        this.port.postMessage({ buf: this.buf, frame: this.f0 }, [this.buf.buffer]);
        this.buf = new Float32Array(2048); this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('msm-hum-rec', HumRec);
