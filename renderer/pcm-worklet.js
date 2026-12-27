// 把 1~2 路音频重采样到 16kHz Int16 PCM，每路单独打包，每 ~100ms 发一次
class PcmWorklet extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.channels = options.processorOptions.channels || 1;
    this.ratio = sampleRate / 16000;
    this.pos = 0;
    this.tail = new Array(this.channels).fill(0);
    this.out = Array.from({ length: this.channels }, () => []);
    this.level = new Array(this.channels).fill(0);
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const n = input[0].length;
    const ch = [];
    for (let c = 0; c < this.channels; c++) ch.push(input[c] || input[0]);
    while (this.pos < n) {
      const i = Math.floor(this.pos), f = this.pos - i;
      for (let c = 0; c < this.channels; c++) {
        const a = i - 1 < 0 ? this.tail[c] : ch[c][i - 1];
        let s = a + (ch[c][i] - a) * f;
        s = Math.max(-1, Math.min(1, s));
        this.out[c].push(s < 0 ? s * 0x8000 : s * 0x7fff);
        if (Math.abs(s) > this.level[c]) this.level[c] = Math.abs(s);
      }
      this.pos += this.ratio;
    }
    this.pos -= n;
    for (let c = 0; c < this.channels; c++) this.tail[c] = ch[c][n - 1];
    if (this.out[0].length >= 1600) {
      const bufs = this.out.map((a) => Int16Array.from(a).buffer);
      this.out = Array.from({ length: this.channels }, () => []);
      this.port.postMessage({ pcm: bufs, level: this.level.slice() }, bufs);
      this.level.fill(0);
    }
    return true;
  }
}
registerProcessor('pcm-worklet', PcmWorklet);
