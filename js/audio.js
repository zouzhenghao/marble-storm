/** audio.js — WebAudio 程序化音效，无外部资源依赖 */
import { clamp, rand } from './utils.js';

export class AudioManager {
  constructor(save) {
    this.save = save;
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.enabled = true;
    this.musicOn = true;
    this.musicTimer = null;
    this.step = 0;
  }

  init() {
    if (this.ctx) { this.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.16;
    this.musicGain.connect(this.master);
    this.syncSettings();
  }

  syncSettings() {
    this.enabled = this.save.data.settings.sound;
    this.musicOn = this.save.data.settings.music;
    if (this.musicGain) this.musicGain.gain.value = this.musicOn ? 0.16 : 0;
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }

  /** 基础发声器：type 波形，freq 频率，dur 时长 */
  tone({ type = 'sine', freq = 440, to = null, dur = 0.12, vol = 0.25, attack = 0.005, dest = null, when = 0 }) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, vol), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(dest || this.master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  noise({ dur = 0.15, vol = 0.3, filterFreq = 1200, when = 0 }) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime + when;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const filt = this.ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = filterFreq;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(filt); filt.connect(g); g.connect(this.master);
    src.start(t);
  }

  play(name, extra = {}) {
    if (!this.ctx || !this.enabled) return;
    switch (name) {
      case 'launch':
        this.tone({ type: 'triangle', freq: 220, to: 680, dur: 0.18, vol: 0.3 });
        this.noise({ dur: 0.1, vol: 0.12, filterFreq: 900 });
        break;
      case 'peg':
        this.tone({ type: 'sine', freq: 620 + rand(-40, 40), to: 900, dur: 0.07, vol: 0.14 });
        break;
      case 'goal': {
        const combo = clamp(extra.combo || 1, 1, 12);
        const base = 520 * Math.pow(1.0595, Math.min(combo, 10) * 2);
        this.tone({ type: 'triangle', freq: base, to: base * 1.5, dur: 0.16, vol: 0.22 });
        this.tone({ type: 'sine', freq: base * 2, dur: 0.1, vol: 0.08, when: 0.02 });
        break;
      }
      case 'bumper':
        this.tone({ type: 'square', freq: 260, to: 520, dur: 0.12, vol: 0.12 });
        break;
      case 'block':
        this.tone({ type: 'square', freq: 180, to: 120, dur: 0.09, vol: 0.14 });
        this.noise({ dur: 0.08, vol: 0.1, filterFreq: 600 });
        break;
      case 'explode':
        this.noise({ dur: 0.4, vol: 0.5, filterFreq: 1600 });
        this.tone({ type: 'sawtooth', freq: 140, to: 40, dur: 0.4, vol: 0.3 });
        break;
      case 'powerup':
        [0, 0.07, 0.14].forEach((w, i) => this.tone({ type: 'sine', freq: 660 * Math.pow(1.26, i), dur: 0.14, vol: 0.2, when: w }));
        break;
      case 'combo':
        this.tone({ type: 'triangle', freq: 880, to: 1320, dur: 0.2, vol: 0.18 });
        break;
      case 'achievement':
        [523, 659, 784, 1047].forEach((f, i) => this.tone({ type: 'triangle', freq: f, dur: 0.3, vol: 0.18, when: i * 0.1 }));
        break;
      case 'win':
        [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone({ type: 'triangle', freq: f, dur: 0.5, vol: 0.2, when: i * 0.13 }));
        break;
      case 'lose':
        [400, 330, 260, 180].forEach((f, i) => this.tone({ type: 'sawtooth', freq: f, dur: 0.3, vol: 0.14, when: i * 0.15 }));
        break;
      case 'ui':
        this.tone({ type: 'sine', freq: 480, to: 620, dur: 0.07, vol: 0.12 });
        break;
      case 'drain':
        this.tone({ type: 'sine', freq: 300, to: 90, dur: 0.45, vol: 0.16 });
        break;
      case 'portal':
        this.tone({ type: 'sine', freq: 900, to: 240, dur: 0.25, vol: 0.16 });
        break;
      case 'laser':
        this.tone({ type: 'square', freq: 920, to: 300, dur: 0.09, vol: 0.1 });
        break;
      case 'relic':
        [523, 784, 1047].forEach((f, i) => this.tone({ type: 'triangle', freq: f, dur: 0.26, vol: 0.18, when: i * 0.08 }));
        break;
      case 'bossHit':
        this.tone({ type: 'sawtooth', freq: 130, to: 70, dur: 0.12, vol: 0.2 });
        this.noise({ dur: 0.1, vol: 0.14, filterFreq: 900 });
        break;
      case 'shield':
        this.tone({ type: 'sine', freq: 520, to: 980, dur: 0.2, vol: 0.18 });
        break;
      default: break;
    }
  }

  /** 轻量循环背景音乐（琶音），避免外部资源 */
  startMusic() {
    if (!this.ctx || this.musicTimer) return;
    const scale = [220, 261.6, 329.6, 392, 523.3, 392, 329.6, 261.6];
    this.musicTimer = setInterval(() => {
      if (!this.musicOn || !this.enabled) return;
      const f = scale[this.step % scale.length];
      this.tone({ type: 'sine', freq: f, dur: 0.34, vol: 0.1, dest: this.musicGain });
      if (this.step % 4 === 0) this.tone({ type: 'triangle', freq: f / 2, dur: 0.5, vol: 0.08, dest: this.musicGain });
      this.step++;
    }, 280);
  }

  stopMusic() { if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; } }
}
