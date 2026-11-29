/**
 * Game sounds, synthesised with WebAudio (no audio files). Every sound is a few oscillators or a noise burst with a
 * short envelope, throttled so a busy battle stays readable.
 */

export type SfxName =
  | 'shoot'
  | 'cannon'
  | 'zap'
  | 'hit'
  | 'kill'
  | 'block'
  | 'breach'
  | 'build'
  | 'coin'
  | 'click'
  | 'spawn'
  | 'revive'
  | 'ripple'
  | 'night'
  | 'win'
  | 'lose'
  | 'star'
  | 'deploy'
  | 'error'
  | 'hotfix';

const KEY = 'gitadel.sound.v1';
const MIN_GAP: Partial<Record<SfxName, number>> = { shoot: 0.045, hit: 0.035, kill: 0.03, spawn: 0.12, cannon: 0.08, zap: 0.06, deploy: 0.05 };

class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private last = new Map<SfxName, number>();
  enabled: boolean;

  constructor() {
    let on = true;
    try {
      on = localStorage.getItem(KEY) !== 'off';
    } catch {
      /* storage unavailable */
    }
    this.enabled = on;
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    try {
      localStorage.setItem(KEY, on ? 'on' : 'off');
    } catch {
      /* storage unavailable */
    }
    if (this.master) this.master.gain.value = on ? 0.6 : 0;
  }

  private ensure(): AudioContext | null {
    if (typeof window === 'undefined' || !('AudioContext' in window)) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return null;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 0.6 : 0;
      this.master.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 0.5);
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      let seed = 1234567;
      for (let i = 0; i < len; i++) {
        seed = (seed * 16807) % 2147483647;
        d[i] = (seed / 2147483647) * 2 - 1;
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private tone(type: OscillatorType, f0: number, f1: number, start: number, dur: number, gain: number, filter?: { type: BiquadFilterType; freq: number }) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), start + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gain, start + Math.min(0.012, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    let node: AudioNode = osc;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = filter.type;
      f.frequency.value = filter.freq;
      osc.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(this.master!);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  private hiss(start: number, dur: number, gain: number, type: BiquadFilterType, freq: number, sweepTo?: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, start);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, start + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master!);
    src.start(start);
    src.stop(start + dur + 0.02);
  }

  play(name: SfxName, opts: { pitch?: number; gain?: number } = {}) {
    if (!this.enabled) return;
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    const gap = MIN_GAP[name];
    if (gap && now - (this.last.get(name) ?? -1) < gap) return;
    this.last.set(name, now);
    const p = opts.pitch ?? 1;
    const v = opts.gain ?? 1;
    switch (name) {
      case 'shoot':
        this.hiss(now, 0.05, 0.05 * v, 'highpass', 3000);
        this.tone('square', 900 * p, 320 * p, now, 0.06, 0.03 * v, { type: 'lowpass', freq: 2400 });
        break;
      case 'cannon':
        this.tone('sine', 130 * p, 45, now, 0.25, 0.3 * v);
        this.hiss(now, 0.18, 0.12 * v, 'lowpass', 900);
        break;
      case 'zap':
        this.tone('sawtooth', 1500 * p, 220, now, 0.14, 0.05 * v, { type: 'bandpass', freq: 1800 });
        break;
      case 'hit':
        this.tone('triangle', 320 * p, 170 * p, now, 0.05, 0.08 * v);
        break;
      case 'kill':
        this.tone('triangle', 660 * p, 640 * p, now, 0.06, 0.09 * v);
        this.tone('triangle', 990 * p, 980 * p, now + 0.055, 0.09, 0.08 * v);
        break;
      case 'block':
        this.tone('square', 220, 200, now, 0.09, 0.05 * v, { type: 'bandpass', freq: 900 });
        this.tone('square', 330, 320, now + 0.02, 0.12, 0.04 * v, { type: 'bandpass', freq: 1400 });
        break;
      case 'breach':
        this.tone('sine', 90, 28, now, 0.55, 0.45 * v);
        this.hiss(now, 0.4, 0.22 * v, 'lowpass', 600, 120);
        this.tone('square', 440, 430, now + 0.05, 0.12, 0.03 * v, { type: 'lowpass', freq: 1200 });
        this.tone('square', 370, 360, now + 0.19, 0.12, 0.03 * v, { type: 'lowpass', freq: 1200 });
        break;
      case 'build':
        this.tone('triangle', 200, 120, now, 0.09, 0.18 * v);
        this.hiss(now, 0.04, 0.08 * v, 'bandpass', 2000);
        this.tone('triangle', 260, 180, now + 0.1, 0.08, 0.12 * v);
        break;
      case 'coin':
        this.tone('square', 988, 988, now, 0.07, 0.04 * v, { type: 'lowpass', freq: 4000 });
        this.tone('square', 1319, 1319, now + 0.07, 0.16, 0.04 * v, { type: 'lowpass', freq: 4000 });
        break;
      case 'click':
        this.tone('sine', 1100 * p, 900 * p, now, 0.03, 0.04 * v);
        break;
      case 'spawn':
        this.tone('sine', 200 * p, 320 * p, now, 0.22, 0.035 * v);
        break;
      case 'revive':
        this.tone('sawtooth', 90, 260, now, 0.35, 0.06 * v, { type: 'lowpass', freq: 700 });
        break;
      case 'ripple':
        this.tone('sine', 160, 90, now, 0.3, 0.12 * v);
        this.tone('triangle', 520, 260, now + 0.05, 0.2, 0.04 * v);
        break;
      case 'night':
        for (const [i, f] of [220, 277.2, 329.6, 440].entries()) this.tone('sine', f, f * 0.995, now + i * 0.06, 1.4, 0.035 * v);
        break;
      case 'win':
        [523.3, 659.3, 784, 1046.5].forEach((f, i) => this.tone('triangle', f, f, now + i * 0.11, 0.22, 0.12 * v));
        break;
      case 'lose':
        [392, 330, 262, 196].forEach((f, i) => this.tone('square', f, f * 0.98, now + i * 0.17, 0.22, 0.05 * v, { type: 'lowpass', freq: 1400 }));
        break;
      case 'star':
        this.tone('sine', 1319 * p, 1310 * p, now, 0.5, 0.1 * v);
        this.tone('sine', 1760 * p, 1750 * p, now + 0.03, 0.45, 0.06 * v);
        break;
      case 'deploy':
        this.hiss(now, 0.2, 0.08 * v, 'bandpass', 400, 2400);
        this.tone('triangle', 300 * p, 520 * p, now, 0.12, 0.05 * v);
        break;
      case 'error':
        this.tone('square', 160, 150, now, 0.08, 0.05 * v, { type: 'lowpass', freq: 900 });
        this.tone('square', 130, 120, now + 0.1, 0.1, 0.05 * v, { type: 'lowpass', freq: 900 });
        break;
      case 'hotfix':
        this.hiss(now, 0.25, 0.14 * v, 'highpass', 1500);
        this.tone('sawtooth', 2200, 90, now, 0.3, 0.08 * v, { type: 'lowpass', freq: 3000 });
        break;
    }
  }
}

export const sfx = new Sound();
