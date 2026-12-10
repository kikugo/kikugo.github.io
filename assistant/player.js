import { base64ToFloat32 } from './audio.js';
import { OUTPUT_SAMPLE_RATE } from './config.js';

// Speech peaks around 0.2 RMS; scale that up so a loud word reads near 1.
const LEVEL_GAIN = 4;

/** Schedules base64 PCM16 chunks for gapless playback; flush() enables barge-in. */
export class AudioPlayer {
  constructor() {
    this.ctx = null;
    this.analyser = null;
    this.nextStartTime = 0;
    this.sources = new Set();
    this.onStateChange = () => {};
  }

  ensureContext() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)({
        sampleRate: OUTPUT_SAMPLE_RATE,
      });
      // Playback runs through an analyser so the guide's figure can follow the
      // voice. An analyser passes its input through untouched.
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.connect(this.ctx.destination);
      this.samples = new Float32Array(this.analyser.fftSize);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  enqueue(base64Pcm) {
    this.ensureContext();
    const float = base64ToFloat32(base64Pcm);
    if (!float.length) return;

    const buffer = this.ctx.createBuffer(1, float.length, OUTPUT_SAMPLE_RATE);
    buffer.getChannelData(0).set(float);

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.analyser);

    const now = this.ctx.currentTime;
    const startAt = Math.max(now, this.nextStartTime);
    src.start(startAt);
    this.nextStartTime = startAt + buffer.duration;

    this.sources.add(src);
    this.onStateChange('speaking');
    src.onended = () => {
      this.sources.delete(src);
      if (this.sources.size === 0) this.onStateChange('idle');
    };
  }

  /** How loud the playing audio is right now, roughly 0..1 (0 before any audio). */
  level() {
    if (!this.analyser) return 0;
    const buf = this.samples;
    if (this.analyser.getFloatTimeDomainData) {
      this.analyser.getFloatTimeDomainData(buf);
    } else {
      // Older Safari only has the byte version: 128 is silence.
      if (!this.bytes) this.bytes = new Uint8Array(buf.length);
      const bytes = this.bytes;
      this.analyser.getByteTimeDomainData(bytes);
      for (let i = 0; i < buf.length; i++) buf[i] = (bytes[i] - 128) / 128;
    }
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    return Math.min(1, Math.sqrt(sum / buf.length) * LEVEL_GAIN);
  }

  /** Stop all queued audio immediately (called on interruption / end). */
  flush() {
    for (const src of this.sources) {
      try { src.stop(); } catch { /* already stopped */ }
    }
    this.sources.clear();
    this.nextStartTime = this.ctx ? this.ctx.currentTime : 0;
    this.onStateChange('idle');
  }

  close() {
    this.flush();
    if (this.ctx) { this.ctx.close(); this.ctx = null; }
    this.analyser = null;
  }
}
