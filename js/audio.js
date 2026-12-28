// Wreck Rush — Web Audio synth: engine, drift, scrape, effects and a driving
// synth music loop. Everything is generated with oscillators and noise (no
// audio files). Music and effects volumes are 0..1 (0 = off). The context is
// only created after the first tap / key press.

import { CONFIG } from './config.js';

const A = CONFIG.audio;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Eight-bar-free loop: 4 bars of 16 steps each (Am, F, C, G).
const CHORDS = [
  { root: 110.0,  notes: [220.0,  261.63, 329.63] }, // Am
  { root: 87.31,  notes: [174.61, 220.0,  261.63] }, // F
  { root: 130.81, notes: [261.63, 329.63, 392.0]  }, // C
  { root: 98.0,   notes: [196.0,  246.94, 293.66] }, // G
];
const ARP_PATTERN = [0, 1, 2, 1, 3, 2, 1, 2, 0, 1, 2, 1, 3, 2, 1, 0];
const STEPS = 64;

export class AudioEngine {
  constructor(opts = {}) {
    const vol = (v) => (typeof v === 'number' ? clamp(v, 0, 1) : v === false ? 0 : 1);
    this.musicVolume = vol(opts.music != null ? opts.music : 1);
    this.soundVolume = vol(opts.sound != null ? opts.sound : 1);
    this.musicOn = this.musicVolume > 0;
    this.soundOn = this.soundVolume > 0;
    this.ctx = null;
    this.unlocked = false;
    this.failed = false;
    this._uacc = 0;
    this._timer = 0;
    this._step = 0;
    this._nextTime = 0;
    this._visBound = false;
  }

  // Must be called from a user gesture (tap / click / key press).
  unlock() {
    if (this.unlocked || this.failed) return;
    let ctx;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { this.failed = true; return; }
      ctx = new AC();
    } catch (err) {
      this.failed = true;
      return;
    }
    try {
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = A.master;
      this.master.connect(ctx.destination);

      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = this.musicVolume * A.musicLevel;
      this.musicBus.connect(this.master);

      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = this.soundVolume * A.sfxLevel;
      this.sfxBus.connect(this.master);

      // Shared white-noise buffer for drift, scrape, hats and bursts.
      const len = Math.floor(ctx.sampleRate * 1.5);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;

      // Engine: two detuned oscillators through a low-pass filter.
      this.engFilter = ctx.createBiquadFilter();
      this.engFilter.type = 'lowpass';
      this.engFilter.frequency.value = 380;
      this.engFilter.Q.value = 0.8;
      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engFilter.connect(this.engineGain);
      this.engineGain.connect(this.sfxBus);
      this.engOsc1 = ctx.createOscillator();
      this.engOsc1.type = 'sawtooth';
      this.engOsc1.frequency.value = A.engineMinHz;
      this.engOsc2 = ctx.createOscillator();
      this.engOsc2.type = 'square';
      this.engOsc2.frequency.value = A.engineMinHz * 0.5;
      const eng2Gain = ctx.createGain();
      eng2Gain.gain.value = 0.55;
      this.engOsc1.connect(this.engFilter);
      this.engOsc2.connect(eng2Gain);
      eng2Gain.connect(this.engFilter);
      this.engOsc1.start();
      this.engOsc2.start();

      // Tyre/drift hiss.
      this.driftFilter = ctx.createBiquadFilter();
      this.driftFilter.type = 'bandpass';
      this.driftFilter.frequency.value = 1350;
      this.driftFilter.Q.value = 0.9;
      this.driftGain = ctx.createGain();
      this.driftGain.gain.value = 0;
      this.driftFilter.connect(this.driftGain);
      this.driftGain.connect(this.sfxBus);
      this.driftSrc = ctx.createBufferSource();
      this.driftSrc.buffer = buf;
      this.driftSrc.loop = true;
      this.driftSrc.connect(this.driftFilter);
      this.driftSrc.start();

      // Wall scrape grind.
      this.scrapeFilter = ctx.createBiquadFilter();
      this.scrapeFilter.type = 'highpass';
      this.scrapeFilter.frequency.value = 1700;
      this.scrapeGain = ctx.createGain();
      this.scrapeGain.gain.value = 0;
      this.scrapeFilter.connect(this.scrapeGain);
      this.scrapeGain.connect(this.sfxBus);
      this.scrapeSrc = ctx.createBufferSource();
      this.scrapeSrc.buffer = buf;
      this.scrapeSrc.loop = true;
      this.scrapeSrc.playbackRate.value = 1.23;
      this.scrapeSrc.connect(this.scrapeFilter);
      this.scrapeSrc.start();

      this.unlocked = true;
      this._step = 0;
      this._nextTime = ctx.currentTime + 0.12;

      if (ctx.state === 'suspended') {
        const p = ctx.resume();
        if (p && p.catch) p.catch(() => {});
      }
      this._timer = setInterval(() => this._pump(), 55);
      if (!this._visBound) {
        this._visBound = true;
        document.addEventListener('visibilitychange', () => {
          if (!this.ctx) return;
          try {
            if (document.hidden) {
              const p = this.ctx.suspend();
              if (p && p.catch) p.catch(() => {});
            } else if (this.unlocked) {
              const p = this.ctx.resume();
              if (p && p.catch) p.catch(() => {});
            }
          } catch (err) { /* ignore */ }
        });
      }
    } catch (err) {
      this.failed = true;
      this.ctx = null;
    }
  }

  setMusicVolume(v) {
    const n = Number(v);
    this.musicVolume = clamp(isFinite(n) ? n : 0, 0, 1);
    this.musicOn = this.musicVolume > 0;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.musicBus.gain.setTargetAtTime(this.musicVolume * A.musicLevel, now, 0.04);
    if (this.musicOn) this._nextTime = Math.max(this._nextTime, now + 0.06);
  }

  setSoundVolume(v) {
    const n = Number(v);
    this.soundVolume = clamp(isFinite(n) ? n : 0, 0, 1);
    this.soundOn = this.soundVolume > 0;
    if (!this.ctx) return;
    this.sfxBus.gain.setTargetAtTime(this.soundVolume * A.sfxLevel, this.ctx.currentTime, 0.03);
  }

  // Kept for any older caller that still passes a boolean.
  setMusic(on) {
    this.setMusicVolume(on ? 1 : 0);
  }

  setSound(on) {
    this.setSoundVolume(on ? 1 : 0);
  }

  // Tiny synth helpers -----------------------------------------------------

  _tone(type, f0, f1, t, dur, gain, opts = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = ctx.createGain();
    const atk = opts.attack != null ? opts.attack : 0.006;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + atk);
    if (opts.sustain) {
      g.gain.setValueAtTime(gain, t + dur - (opts.release || 0.05));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    } else {
      g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(atk + 0.01, dur));
    }
    let node = osc;
    if (opts.filter) {
      const flt = ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(opts.filter, t);
      flt.Q.value = opts.q != null ? opts.q : 0.7;
      node.connect(flt);
      node = flt;
    }
    node.connect(g);
    g.connect(opts.dest || this.musicBus);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  _noise(t, dur, gain, opts = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = opts.type || 'bandpass';
    flt.frequency.setValueAtTime(opts.freq || 2000, t);
    if (opts.freqEnd) flt.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), t + dur);
    flt.Q.value = opts.q != null ? opts.q : 0.8;
    const g = ctx.createGain();
    const atk = opts.attack != null ? opts.attack : 0.004;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(opts.dest || this.sfxBus);
    const off = Math.random() * 0.5;
    src.start(t, off, dur + 0.05);
  }

  // Per-frame vehicle state. Throttled to ~30 Hz to keep node automation light.
  update(dt, state) {
    const ctx = this.ctx;
    if (!ctx || !this.unlocked) return;
    this._uacc += dt;
    if (this._uacc < 0.033) return;
    this._uacc = 0;
    const now = ctx.currentTime;
    const active = !!state.active;
    const speed = Math.abs(state.speed || 0);
    const norm = clamp(speed / CONFIG.car.topSpeed, 0, 1.35);
    const boosting = !!state.boosting;

    const f = A.engineMinHz + (A.engineMaxHz - A.engineMinHz) * clamp(norm, 0, 1.2) + (boosting ? 12 : 0);
    const g = active
      ? A.engineGainIdle + (A.engineGainMax - A.engineGainIdle) * clamp(norm, 0, 1.15) + (boosting ? 0.02 : 0)
      : 0;
    this.engOsc1.frequency.setTargetAtTime(f, now, 0.04);
    this.engOsc2.frequency.setTargetAtTime(f * 0.5, now, 0.04);
    this.engFilter.frequency.setTargetAtTime(300 + 820 * clamp(norm, 0, 1.15) + (boosting ? 400 : 0), now, 0.05);
    this.engineGain.gain.setTargetAtTime(g, now, 0.05);

    const drift = active && state.drifting ? A.driftGain * (0.45 + 0.55 * clamp((state.slip || 0) / 0.5, 0, 1)) : 0;
    this.driftGain.gain.setTargetAtTime(drift, now, 0.04);
    this.driftFilter.frequency.setTargetAtTime(1200 + 700 * clamp(norm, 0, 1), now, 0.08);

    const scrape = active && state.scrape ? A.scrapeGain * (0.4 + 0.6 * clamp(norm, 0, 1)) : 0;
    this.scrapeGain.gain.setTargetAtTime(scrape, now, 0.03);
  }

  // One-shot effects -------------------------------------------------------

  onDriftBoost() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const dest = this.sfxBus;
    this._tone('sawtooth', 190, 460, t, 0.34, A.boostGain, { dest, filter: 1800 });
    this._tone('triangle', 95, 230, t, 0.3, A.boostGain * 0.55, { dest });
    this._noise(t, 0.42, A.boostGain * 0.75, { dest, type: 'bandpass', freq: 500, freqEnd: 2600, q: 1.1, attack: 0.02 });
  }

  onWallHit(impact) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const k = clamp((impact || 4) / 26, 0.25, 1);
    this._tone('sine', 110, 42, t, 0.22, A.hitGain * k, { dest: this.sfxBus });
    this._noise(t, 0.16, A.hitGain * 0.9 * k, { dest: this.sfxBus, type: 'highpass', freq: 900 });
  }

  // Car-to-car hits (v0.5 online). closing = closing speed in m/s.
  onBump(closing) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const k = clamp((closing || 4) / 18, 0.25, 1);
    const dest = this.sfxBus;
    this._tone('triangle', 150, 60, t, 0.16, A.bumpGain * k * 0.8, { dest });
    this._noise(t, 0.14, A.bumpGain * k, { dest, type: 'bandpass', freq: 1400, freqEnd: 500, q: 0.9 });
  }

  onCombat(kind) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, dest = this.sfxBus, g = CONFIG.combat.effectGain;
    if (kind === 'missile') {
      this._noise(t, 0.43, g, { dest, type: 'bandpass', freq: 600, freqEnd: 4200 });
      this._tone('triangle', 160, 920, t, 0.29, g, { dest });
    } else if (kind === 'mine') {
      this._tone('square', 210, 55, t, 0.18, g * 0.6, { dest, filter: 800 });
      this._tone('sine', 850, 740, t + 0.12, 0.1, g, { dest });
    } else if (kind === 'warning') {
      for (let i = 0; i < 2; i++) this._tone('square', 930, 640, t + i * 0.14, 0.1, g * 0.6, { dest, filter: 1600 });
    } else if (kind === 'impact') {
      this._tone('triangle', 140, 36, t, 0.35, g * 2, { dest });
      this._noise(t, 0.32, g * 2, { dest, type: 'lowpass', freq: 2600, freqEnd: 160 });
    } else if (kind === 'block') {
      this._tone('triangle', 1500, 700, t, 0.13, g * 1.2, { dest, filter: 3200 });
      this._tone('sine', 2400, 1800, t + 0.02, 0.09, g * 0.5, { dest });
    } else if (kind === 'shield') {
      this._tone('sine', 420, 980, t, 0.22, g, { dest });
      this._tone('triangle', 640, 1280, t + 0.05, 0.2, g * 0.6, { dest });
    } else if (kind === 'nitro') {
      this._noise(t, 0.5, g * 0.8, { dest, type: 'bandpass', freq: 420, freqEnd: 3200, q: 1.1 });
      this._tone('sawtooth', 130, 760, t, 0.42, g * 0.7, { dest, filter: 1800 });
    } else if (kind === 'repair') {
      this._tone('sine', 620, 920, t, 0.12, g, { dest });
      this._tone('sine', 920, 1380, t + 0.08, 0.18, g * 0.85, { dest });
    } else if (kind === 'bolts') {
      this._tone('square', 1600, 240, t, 0.09, g * 0.75, { dest, filter: 2600 });
      this._noise(t, 0.07, g * 0.6, { dest, type: 'highpass', freq: 1800 });
    } else if (kind === 'shockwave') {
      this._tone('sine', 140, 38, t, 0.36, g * 1.7, { dest });
      this._noise(t, 0.34, g * 1.2, { dest, type: 'bandpass', freq: 520, freqEnd: 120, q: 0.8 });
    } else if (kind === 'storm') {
      this._noise(t, 0.12, g * 1.1, { dest, type: 'highpass', freq: 2400 });
      this._tone('sawtooth', 2600, 120, t, 0.16, g * 0.65, { dest, filter: 2200 });
      this._noise(t + 0.08, 0.55, g * 1.6, { dest, type: 'lowpass', freq: 1600, freqEnd: 110 });
    } else if (kind === 'pickup') {
      this._tone('sine', 580, 1450, t, 0.13, g, { dest });
    } else {
      this._tone('sine', 240, 1080, t, 0.4, g, { dest });
      this._tone('triangle', 720, 1440, t + 0.03, 0.34, g * 0.6, { dest });
    }
  }

  onWreck() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const dest = this.sfxBus;
    this._tone('sawtooth', 180, 38, t, 0.55, A.wreckGain, { dest, filter: 900 });
    this._noise(t, 0.6, A.wreckGain, { dest, type: 'lowpass', freq: 1500, freqEnd: 180 });
    this._noise(t, 0.28, A.wreckGain * 0.5, { dest, type: 'highpass', freq: 2600 });
  }

  // Synced countdown beep; final = the GO tone.
  onCountdown(final) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const dest = this.sfxBus;
    const g = A.countdownGain;
    if (final) {
      this._tone('square', 880, 880, t, 0.32, g, { dest, filter: 3000 });
      this._tone('triangle', 1320, 1320, t, 0.36, g * 0.8, { dest });
    } else {
      this._tone('square', 440, 440, t, 0.16, g, { dest, filter: 2200 });
    }
  }

  onLap(newOverall) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const dest = this.sfxBus;
    const g = A.chimeGain;
    this._tone('triangle', 659.25, 659.25, t, 0.16, g * 0.8, { dest });
    this._tone('triangle', 880.0, 880.0, t + 0.11, 0.24, g, { dest });
    if (newOverall) {
      this._tone('triangle', 1108.7, 1108.7, t + 0.22, 0.32, g * 0.9, { dest });
      this._noise(t + 0.22, 0.35, g * 0.25, { dest, type: 'highpass', freq: 5200 });
    }
  }

  onFinish() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const dest = this.sfxBus;
    const g = A.chimeGain;
    const notes = [440, 523.25, 659.25, 880, 1108.7];
    for (let i = 0; i < notes.length; i++) {
      const s = t + i * 0.1;
      this._tone('triangle', notes[i], notes[i], s, 0.3, g, { dest });
      this._tone('square', notes[i], notes[i], s, 0.22, g * 0.22, { dest, filter: 2400 });
    }
  }

  // Music loop -------------------------------------------------------------

  _pump() {
    const ctx = this.ctx;
    if (!ctx || !this.unlocked || !this.musicOn) return;
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const stepDur = 60 / A.bpm / 4;
    if (this._nextTime < now - 0.25) this._nextTime = now + 0.06;
    let guard = 0;
    while (this._nextTime < now + 0.2 && guard++ < 8) {
      this._scheduleStep(this._step, this._nextTime, stepDur);
      this._step = (this._step + 1) % STEPS;
      this._nextTime += stepDur;
    }
  }

  _scheduleStep(step, t, stepDur) {
    const bar = Math.floor(step / 16) % 4;
    const inBar = step % 16;
    const chord = CHORDS[bar];
    const barDur = stepDur * 16;

    // Pad: one soft chord per bar.
    if (inBar === 0) {
      for (let i = 0; i < 3; i++) {
        const f = chord.notes[i];
        this._tone('triangle', f, f, t, barDur * 0.98, 0.026, {
          dest: this.musicBus, filter: 1000, attack: 0.28, sustain: true, release: 0.4,
        });
      }
    }

    // Bass: 8th-note pulse with an octave kick every fourth 8th.
    if (inBar % 2 === 0) {
      const oct = inBar % 8 === 6 ? 2 : 1;
      this._tone('sawtooth', chord.root * oct, chord.root * oct, t, 0.21, 0.055, {
        dest: this.musicBus, filter: 420, attack: 0.008, q: 1.1,
      });
    }

    // Arpeggio: 16th-note plucks.
    const arp = [chord.notes[0], chord.notes[1], chord.notes[2], chord.notes[0] * 2];
    const af = arp[ARP_PATTERN[inBar]];
    this._tone('square', af, af, t, 0.13, 0.02, {
      dest: this.musicBus, filter: 2100, attack: 0.005, q: 0.6,
    });

    // Drums: soft four-on-the-floor kick, off-beat hat, clap on 2 and 4.
    if (inBar % 4 === 0) {
      this._tone('sine', 135, 46, t, 0.19, 0.085, { dest: this.musicBus, attack: 0.004 });
    }
    if (inBar === 4 || inBar === 12) {
      this._noise(t, 0.1, 0.022, { dest: this.musicBus, type: 'bandpass', freq: 1500, q: 0.9 });
    }
    if (inBar % 4 === 2) {
      this._noise(t, 0.035, 0.014, { dest: this.musicBus, type: 'highpass', freq: 6500 });
    }
  }
}

export default AudioEngine;
