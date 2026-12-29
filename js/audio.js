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
    this.awake = false;
    this.effects = new Set();
    this._ended = event => this.effects.delete(event.target);
  }

  // Must be called from a user gesture (tap / click / key press).
  unlock() {
    if (this.failed) return;
    if (this.unlocked) {
      if (this.awake && this.ctx.state !== 'running') this._power();
      return;
    }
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
      // Soft knee without a look-ahead delay. The spatial buses are reused
      // for every effect and leave centrally mixed UI sounds centred.
      const limiter = ctx.createWaveShaper();
      const curve = new Float32Array(513);
      for (let i = 0; i < curve.length; i++) {
        const x = (i - 256) / 256;
        curve[i] = x / Math.sqrt(1 + x * x);
      }
      limiter.curve = curve;
      this.sfxBus.connect(limiter);
      limiter.connect(this.master);
      this.panBuses = [this.sfxBus, this.sfxBus, this.sfxBus, this.sfxBus, this.sfxBus];
      if (ctx.createStereoPanner) for (let i = 0; i < this.panBuses.length; i++) {
        if (i === 2) continue;
        const bus = ctx.createStereoPanner();
        bus.pan.value = (i - 2) * .5 * A.pan;
        bus.connect(this.sfxBus);
        this.panBuses[i] = bus;
      }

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
      // A quiet upper harmonic follows load, not just road speed.
      this.harmonic = ctx.createOscillator();
      this.harmonic.type = 'triangle';
      this.harmonicGain = ctx.createGain();
      this.harmonicGain.gain.value = 0;
      this.harmonic.connect(this.harmonicGain);
      this.harmonicGain.connect(this.sfxBus);
      this.harmonic.start();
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

      // A second band of the running noise source, no new nodes on boost.
      this.wind = ctx.createBiquadFilter();
      this.wind.type = 'bandpass';
      this.wind.Q.value = .48;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0;
      this.driftSrc.connect(this.wind);
      this.wind.connect(this.windGain);
      this.windGain.connect(this.sfxBus);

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

      this._power();
      if (!this._visBound) {
        this._visBound = true;
        document.addEventListener('visibilitychange', () => this._power());
      }
    } catch (err) {
      this.failed = true;
      this.ctx = null;
    }
  }

  setAwake(awake) {
    if (this.awake === awake) return;
    this.awake = awake;
    this._power();
  }

  _power() {
    if (!this.ctx) return;
    const run = this.awake && !document.hidden;
    if (run && !this._timer) this._timer = setInterval(() => this._pump(), 55);
    if (!run && this._timer) { clearInterval(this._timer); this._timer = 0; }
    try {
      const result = run ? this.ctx.resume() : this.ctx.suspend();
      result?.catch(() => {}); // a later gesture can resume a suspended device
    } catch { /* autoplay policy */ }
  }

  get voices() { return this.effects.size; }

  _canPlay(dest) {
    return dest === this.musicBus || (this.soundOn && !document.hidden &&
      this.voices < (this.remote ? A.remoteVoices : A.voices));
  }

  _trackEffect(source) {
    this.effects.add(source);
    source.onended = this._ended;
  }

  // Suspension freezes scheduled sounds too. Discard the previous race's
  // tails before resuming the context, keeping the music clock intact.
  resetRace() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const source of this.effects) {
      source.disconnect();
      source.stop(now);
    }
    this.effects.clear();
    for (const node of [this.engineGain, this.harmonicGain, this.driftGain, this.windGain, this.scrapeGain]) {
      node.gain.cancelScheduledValues(now);
      node.gain.setValueAtTime(0, now);
    }
    this._uacc = 0;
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
    if (!ctx || !this._canPlay(opts.dest || this.musicBus)) return;
    const osc = ctx.createOscillator();
    if (opts.dest && opts.dest !== this.musicBus) this._trackEffect(osc);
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
    if (!ctx || !this._canPlay(opts.dest || this.sfxBus)) return;
    const src = ctx.createBufferSource();
    if (opts.dest !== this.musicBus) this._trackEffect(src);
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
    if (!ctx || !this.unlocked || !this.awake || document.hidden) return;
    this._uacc += dt;
    if (this._uacc < 0.033) return;
    this._uacc = 0;
    const now = ctx.currentTime;
    const active = !!state.active;
    const speed = Math.abs(state.speed || 0);
    const norm = clamp(speed / CONFIG.car.topSpeed, 0, 1.35);
    const boosting = !!state.boosting;

    const load = clamp((state.accel || 0) / CONFIG.car.accel, -1, 1);
    const f = A.engineMinHz + (A.engineMaxHz - A.engineMinHz) * clamp(norm, 0, 1.2)
      + load * A.engineLoadHz + (boosting ? 12 : 0);
    this.harmonic.frequency.setTargetAtTime(f * (state.nitro ? 3 : 2), now, .035);
    this.harmonicGain.gain.setTargetAtTime(active ? A.overrunGain * (Math.abs(load) + norm * .4) : 0, now, .045);
    this.wind.frequency.setTargetAtTime(320 + 850 * norm + (state.nitro ? 650 : 0), now, .11);
    this.windGain.gain.setTargetAtTime(active ? A.windGain * norm * norm : 0, now, .09);
    const g = active
      ? A.engineGainIdle + (A.engineGainMax - A.engineGainIdle) * clamp(norm, 0, 1.15) + (boosting ? 0.02 : 0)
      : 0;
    this.engOsc1.frequency.setTargetAtTime(f, now, 0.04);
    this.engOsc2.frequency.setTargetAtTime(f * 0.5, now, 0.04);
    this.engFilter.frequency.setTargetAtTime(300 + 820 * clamp(norm, 0, 1.15) + (boosting ? 400 : 0), now, 0.05);
    this.engineGain.gain.setTargetAtTime(g, now, 0.05);

    const slip = Math.abs(state.slip || 0);
    const drift = !active ? 0 : state.drifting ? A.driftGain * (.45 + .55 * clamp(slip / .5, 0, 1))
      : Math.max(state.braking ? A.brakeGain * Math.min(1, norm) : 0,
        A.skidGain * clamp((state.skid || 0) / 9, 0, 1));
    this.driftGain.gain.setTargetAtTime(drift, now, 0.04);
    this.driftFilter.frequency.setTargetAtTime((state.drifting ? 1450 : 820) + 700 * clamp(norm, 0, 1) + 350 * slip, now, 0.08);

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

  onCombat(kind, weapon, level = 1, pan = 0) {
    if (!this.ctx || !this.soundOn || !this.awake) return;
    this.remote = level < 1;
    const dest = this.panBuses[2 + Math.round(clamp(pan, -1, 1) * 2)];
    const t = this.ctx.currentTime, g = CONFIG.combat.effectGain * level;
    if (kind === 'miss') {
      this._noise(t, .11, g * .35, { dest, freq: 1650, freqEnd: 320 });
    } else if (kind === 'respawn') {
      this._tone('triangle', 180, 780, t, .36, g, { dest, attack: .045 });
      this._noise(t, .28, g * .45, { dest, freq: 360, freqEnd: 2700 });
    } else if (kind === 'missile') {
      this._tone('triangle', 390, 58, t + .018, .19, g, { dest });
      this._tone('sine', 205, 46, t, .32, g * 1.85, { dest, attack: .002 });
      this._noise(t, .16, g * 1.35, { dest, type: 'lowpass', freq: 5500, freqEnd: 440 });
      this._tone('sawtooth', 210, 1120, t + .026, .46, g * .68, { dest, filter: 1350, attack: .045 });
      this._noise(t + .04, .64, g, { dest, freq: 610, freqEnd: 4100, attack: .085 });
    } else if (kind === 'mine') {
      this._noise(t, .12, g, { dest, freq: 3100, freqEnd: 240 });
      this._tone('square', 210, 55, t, 0.18, g * 0.6, { dest, filter: 800 });
      this._tone('sine', 850, 740, t + 0.12, 0.1, g, { dest });
    } else if (kind === 'warning') {
      for (let i = 0; i < 2; i++) this._tone('square', 930, 640, t + i * 0.14, 0.1, g * 0.6, { dest, filter: 1600 });
    } else if (kind === 'confirm' || kind === 'denied' || kind === 'counter') {
      this._tone('triangle', 890, kind === 'denied' ? 380 : 1680, t, .13, g * .8, { dest });
    } else if (kind === 'impact' && weapon === 'bolts') {
      this._noise(t, .105, g * 1.4, { dest, freq: 3900, freqEnd: 630 });
      this._tone('square', 470, 125, t, .115, g * .72, { dest, filter: 1350 });
    } else if (kind === 'impact' && weapon === 'storm') {
      for (let i = 0; i < 3; i++) {
        this._noise(t + i * .065, .09, g, { dest, type: 'highpass', freq: 1800 });
        this._tone('sawtooth', 850, 92, t + i * .065, .1, g * .6, { dest, filter: 1700 });
      }
      this._tone('sine', 133, 38, t + .1, .58, g, { dest });
    } else if (kind === 'impact' && weapon === 'shockwave') {
      this._tone('sine', 185, 42, t, .48, g * 1.7, { dest });
      this._noise(t, .46, g * 1.25, { dest, freq: 1600, freqEnd: 100, q: 1.4 });
    } else if (kind === 'impact') {
      const mine = weapon === 'mine';
      this._tone('triangle', mine ? 90 : 172, 38, t, .51, g * 1.55, { dest });
      this._noise(t, mine ? .62 : .32, g * 1.6, { dest, type: 'lowpass', freq: 3600, freqEnd: 160 });
      this._tone('sine', mine ? 180 : 107, 40, t + (mine ? .14 : .048), .45, g * 1.25, { dest });
      this._noise(t + .06, .41, g * .72, { dest, freq: mine ? 820 : 3100, freqEnd: 460 });
    } else if (kind === 'block') {
      this._noise(t, .23, g, { dest, freq: 5000, freqEnd: 1100, q: 4 });
      this._tone('triangle', 1500, 700, t, 0.13, g * 1.2, { dest, filter: 3200 });
      this._tone('sine', 2400, 1800, t + 0.02, 0.09, g * 0.5, { dest });
    } else if (kind === 'shield') {
      this._noise(t, .35, g * .6, { dest, freq: 4300, freqEnd: 750, q: 5 });
      this._tone('sine', 420, 980, t, 0.22, g, { dest });
      this._tone('triangle', 640, 1280, t + 0.05, 0.2, g * 0.6, { dest });
    } else if (kind === 'nitro') {
      this._tone('sine', 76, 205, t, .46, g, { dest });
      this._noise(t, 0.5, g * 0.8, { dest, type: 'bandpass', freq: 420, freqEnd: 3200, q: 1.1 });
      this._tone('sawtooth', 130, 760, t, 0.42, g * 0.7, { dest, filter: 1800 });
    } else if (kind === 'repair') {
      this._noise(t, .38, g * .72, { dest, freq: 1300, freqEnd: 4200, q: 3, attack: .065 });
      this._tone('sine', 620, 920, t, 0.12, g, { dest });
      this._tone('sine', 920, 1380, t + 0.08, 0.18, g * 0.85, { dest });
    } else if (kind === 'bolts') {
      this._tone('sine', 620, 160, t + .043, .09, g * .72, { dest });
      this._tone('square', 1600, 240, t, 0.09, g * 0.75, { dest, filter: 2600 });
      this._noise(t, 0.07, g * 0.6, { dest, type: 'highpass', freq: 1800 });
    } else if (kind === 'shockwave') {
      this._tone('triangle', 84, 250, t + .066, .23, g * .74, { dest });
      this._tone('sine', 140, 38, t, 0.36, g * 1.7, { dest });
      this._noise(t, 0.34, g * 1.2, { dest, type: 'bandpass', freq: 520, freqEnd: 120, q: 0.8 });
    } else if (kind === 'storm') {
      this._tone('triangle', 192, 54, t + .1, .48, g, { dest });
      this._noise(t, 0.12, g * 1.1, { dest, type: 'highpass', freq: 2400 });
      this._tone('sawtooth', 2600, 120, t, 0.16, g * 0.65, { dest, filter: 2200 });
      this._noise(t + 0.08, 0.55, g * 1.6, { dest, type: 'lowpass', freq: 1600, freqEnd: 110 });
    } else if (kind === 'pickup') {
      this._tone('sine', 580, 1450, t, 0.13, g, { dest });
    } else {
      this._tone('sine', 240, 1080, t, 0.4, g, { dest });
      this._tone('triangle', 720, 1440, t + 0.03, 0.34, g * 0.6, { dest });
    }
    this.remote = false;
  }

  onWreck() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const dest = this.sfxBus;
    this._tone('sine', 118, 34, t + .06, .66, A.wreckGain, { dest });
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
