// Wreck Rush — DOM HUD, minimap, overlays.

import { CONFIG } from './config.js';

export function formatTime(seconds) {
  if (seconds == null || !isFinite(seconds) || seconds < 0) return '--:--.--';
  const total = Math.floor(seconds * 100 + 1e-6);
  const cs = total % 100;
  const s = Math.floor(total / 100) % 60;
  const m = Math.floor(total / 6000);
  return `${m}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function hex(color) {
  return '#' + color.toString(16).padStart(6, '0');
}

export class Hud {
  constructor(track, callbacks = {}) {
    this.track = track;
    this.cb = callbacks;

    const $ = (id) => document.getElementById(id);
    this.elHud = $('hud');
    this.elStart = $('start-overlay');
    this.elFinish = $('finish-overlay');
    this.elLap = $('lap-label');
    this.elTimer = $('timer');
    this.elBest = $('best-lap');
    this.elLast = $('last-lap');
    this.elSpeed = $('speed-value');
    this.elSpeedFill = $('speed-fill');
    this.elBoost = $('boost-tag');
    this.elToast = $('toast');
    this.elVersion = $('hud-version');
    this.elMenuVersion = $('menu-version');
    this.elMenuBest = $('menu-best');
    this.elSwatches = $('swatches');
    this.elColourName = $('colour-name');
    this.elFinishTotal = $('finish-total');
    this.elFinishBest = $('finish-best');
    this.elFinishAllBest = $('finish-allbest');
    this.elFinishLaps = $('finish-laps');
    this.elMinimap = $('minimap');
    this.elFullscreen = $('fullscreen-btn');
    this.elCamera = $('camera-btn');
    this.elPauseBtn = $('pause-btn');
    this.elPauseOverlay = $('pause-overlay');
    this.elHint = $('hint-overlay');
    this.elHintBtn = $('hint-btn');
    this.elSettings = $('settings-overlay');
    this.elMusicVol = $('music-volume');
    this.elMusicVolVal = $('music-volume-val');
    this.elSfxVol = $('sfx-volume');
    this.elSfxVolVal = $('sfx-volume-val');
    const cameraOpts = $('camera-options');
    const graphicsOpts = $('graphics-options');
    this._cameraOpts = cameraOpts ? Array.from(cameraOpts.querySelectorAll('[data-camera]')) : [];
    this._graphicsOpts = graphicsOpts ? Array.from(graphicsOpts.querySelectorAll('[data-graphics]')) : [];
    this._hintTimer = 0;

    // Last values written to the DOM (skip redundant work).
    this._lap = '';
    this._timer = '';
    this._best = '';
    this._last = '';
    this._speed = -1;
    this._boost = false;
    this._fill = -1;
    this._minimapFrame = 0;

    this._setupSwatches();
    this._setupMinimap();
    this._setupButtons();
  }

  _setupButtons() {
    const tap = (el, fn) => {
      if (!el) return;
      el.addEventListener('click', (e) => {
        e.preventDefault();
        if (fn) fn();
      });
    };
    tap(this.elCamera, () => this.cb.onCamera && this.cb.onCamera());
    tap(this.elPauseBtn, () => this.cb.onPause && this.cb.onPause());
    tap(document.getElementById('resume-btn'), () => this.cb.onResume && this.cb.onResume());
    tap(document.getElementById('restart-btn'), () => this.cb.onRestart && this.cb.onRestart());
    tap(document.getElementById('pause-menu-btn'), () => this.cb.onPauseMenu && this.cb.onPauseMenu());
    tap(document.getElementById('menu-settings-btn'), () => this.cb.onOpenSettings && this.cb.onOpenSettings());
    tap(document.getElementById('pause-settings-btn'), () => this.cb.onOpenSettings && this.cb.onOpenSettings());
    tap(document.getElementById('settings-close-btn'), () => this.cb.onCloseSettings && this.cb.onCloseSettings());
    const wireSlider = (el, labelEl, cb) => {
      if (!el) return;
      el.addEventListener('input', () => {
        const v = el.value / 100;
        this._setVolumeLabel(labelEl, v);
        if (cb) cb(v);
      });
      // Arrow keys adjust the slider while it has focus instead of steering.
      el.addEventListener('keydown', (e) => {
        if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'ArrowUp' || e.code === 'ArrowDown') {
          e.stopPropagation();
        }
      });
    };
    wireSlider(this.elMusicVol, this.elMusicVolVal, this.cb.onMusicVolume);
    wireSlider(this.elSfxVol, this.elSfxVolVal, this.cb.onSfxVolume);
    this._cameraOpts.forEach((b) => {
      tap(b, () => {
        const name = b.getAttribute('data-camera');
        if (this.cb.onCameraSelect) this.cb.onCameraSelect(name);
      });
    });
    this._graphicsOpts.forEach((b) => {
      tap(b, () => {
        const q = b.getAttribute('data-graphics');
        if (this.cb.onGraphicsSelect) this.cb.onGraphicsSelect(q);
      });
    });
    tap(this.elHintBtn, () => {
      this.hideHint();
      if (this.cb.onHintDismiss) this.cb.onHintDismiss();
    });
  }

  setVersion(version) {
    const text = 'v' + version;
    this.elVersion.textContent = text;
    this.elMenuVersion.textContent = 'Wreck Rush ' + text;
  }

  _setupSwatches() {
    this.swatches = [];
    CONFIG.carColors.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.style.setProperty('--swatch', hex(c.body));
      b.title = c.name;
      b.setAttribute('aria-label', c.name);
      b.addEventListener('click', () => {
        if (this.cb.onColour) this.cb.onColour(i);
      });
      this.elSwatches.appendChild(b);
      this.swatches.push(b);
    });
  }

  setColour(index) {
    this.swatches.forEach((b, i) => b.classList.toggle('selected', i === index));
    this.elColourName.textContent = CONFIG.carColors[index].name;
  }

  // ---------------------------------------------------------------- map

  _setupMinimap() {
    const W = this.elMinimap.width;
    const H = this.elMinimap.height;
    const pad = 30;
    const b = this.track.bounds;
    const spanX = b.maxX - b.minX;
    const spanZ = b.maxZ - b.minZ;
    const scale = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanZ);
    const ox = (W - spanX * scale) / 2 - b.minX * scale;
    const oy = (H - spanZ * scale) / 2 - b.minZ * scale;
    this._mapScale = scale;
    this._mapOx = ox;
    this._mapOy = oy;

    const base = document.createElement('canvas');
    base.width = W;
    base.height = H;
    const g = base.getContext('2d');
    const t = this.track;
    const tracePath = () => {
      g.beginPath();
      for (let i = 0; i <= t.count; i += 2) {
        const j = i % t.count;
        const x = t.x[j] * scale + ox;
        const y = t.z[j] * scale + oy;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.closePath();
    };

    g.lineJoin = 'round';
    g.lineCap = 'round';
    // Fake glow.
    tracePath();
    g.strokeStyle = 'rgba(25, 244, 255, 0.22)';
    g.lineWidth = 16;
    g.stroke();
    // Dark road bed.
    tracePath();
    g.strokeStyle = 'rgba(16, 8, 44, 0.95)';
    g.lineWidth = 9;
    g.stroke();

    // Shortcut (amber, narrower).
    const sc = t.shortcut;
    if (sc) {
      const traceShortcut = () => {
        g.beginPath();
        for (let i = 0; i < sc.count; i++) {
          const x = sc.x[i] * scale + ox;
          const y = sc.z[i] * scale + oy;
          if (i === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
      };
      traceShortcut();
      g.strokeStyle = 'rgba(255, 210, 61, 0.2)';
      g.lineWidth = 12;
      g.stroke();
      traceShortcut();
      g.strokeStyle = 'rgba(16, 8, 44, 0.95)';
      g.lineWidth = 7;
      g.stroke();
      traceShortcut();
      g.strokeStyle = '#ffd23d';
      g.lineWidth = 2.4;
      g.stroke();
    }

    // Neon loop.
    const grad = g.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#19f4ff');
    grad.addColorStop(0.55, '#8a78ff');
    grad.addColorStop(1, '#ff2bd6');
    tracePath();
    g.strokeStyle = grad;
    g.lineWidth = 3.2;
    g.stroke();

    // Start/finish tick.
    const sx = t.x[0] * scale + ox;
    const sy = t.z[0] * scale + oy;
    const nx = t.nx[0];
    const nz = t.nz[0];
    g.strokeStyle = '#ffffff';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(sx - nx * 9, sy - nz * 9);
    g.lineTo(sx + nx * 9, sy + nz * 9);
    g.stroke();

    this._mapBase = base;
    this._mapG = this.elMinimap.getContext('2d');
  }

  _drawMinimap(x, z, yaw) {
    const g = this._mapG;
    const W = this.elMinimap.width;
    const H = this.elMinimap.height;
    const scale = this._mapScale;
    g.clearRect(0, 0, W, H);
    g.drawImage(this._mapBase, 0, 0);

    const px = x * scale + this._mapOx;
    const py = z * scale + this._mapOy;
    // Heading tick.
    const dx = Math.sin(yaw) * 16;
    const dz = Math.cos(yaw) * 16;
    g.strokeStyle = 'rgba(255, 210, 61, 0.95)';
    g.lineWidth = 3;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(px, py);
    g.lineTo(px + dx, py + dz);
    g.stroke();
    // Dot with glow.
    g.fillStyle = 'rgba(255, 43, 214, 0.4)';
    g.beginPath();
    g.arc(px, py, 11, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(px, py, 4.6, 0, Math.PI * 2);
    g.fill();
  }

  // ------------------------------------------------------------ overlays

  showMenu() {
    this.elStart.classList.remove('hidden');
    this.elFinish.classList.add('hidden');
    this.elHud.classList.add('hidden');
    this.hidePause();
    this.closeSettings();
    this.hideHint();
    document.body.classList.remove('playing');
    this._resetCaches();
  }

  showRace() {
    this.elStart.classList.add('hidden');
    this.elFinish.classList.add('hidden');
    this.elHud.classList.remove('hidden');
    this.hidePause();
    this.closeSettings();
    document.body.classList.add('playing');
    this._resetCaches();
  }

  showFinish(total, raceBest, laps, allTimeBest) {
    this.elFinishTotal.textContent = formatTime(total);
    this.elFinishBest.textContent = formatTime(raceBest);
    this.elFinishAllBest.textContent = formatTime(allTimeBest);
    this.elFinishLaps.textContent = '';
    laps.forEach((t, i) => {
      const li = document.createElement('li');
      if (t === raceBest) li.className = 'best';
      const label = document.createElement('span');
      label.textContent = 'LAP ' + (i + 1);
      li.appendChild(label);
      li.appendChild(document.createTextNode(formatTime(t)));
      this.elFinishLaps.appendChild(li);
    });
    this.elFinish.classList.remove('hidden');
    this.closeSettings();
    this.hideHint();
    document.body.classList.remove('playing');
  }

  showPause() {
    this.hideHint();
    this.elPauseOverlay.classList.remove('hidden');
    document.body.classList.add('paused');
  }

  hidePause() {
    this.elPauseOverlay.classList.add('hidden');
    this.closeSettings();
    document.body.classList.remove('paused');
  }

  // ---- settings panel
  openSettings() {
    if (this.elSettings) this.elSettings.classList.remove('hidden');
  }

  closeSettings() {
    if (this.elSettings) this.elSettings.classList.add('hidden');
  }

  _setVolumeLabel(el, v) {
    if (!el) return;
    const pct = Math.round(v * 100);
    el.textContent = pct <= 0 ? 'OFF' : pct + '%';
  }

  setAudioVolumes(musicVol, sfxVol) {
    const m = Math.max(0, Math.min(1, musicVol));
    const s = Math.max(0, Math.min(1, sfxVol));
    if (this.elMusicVol) this.elMusicVol.value = String(Math.round(m * 100));
    if (this.elSfxVol) this.elSfxVol.value = String(Math.round(s * 100));
    this._setVolumeLabel(this.elMusicVolVal, m);
    this._setVolumeLabel(this.elSfxVolVal, s);
  }

  setGraphics(q) {
    const low = q === 'low';
    this._graphicsOpts.forEach((b) => {
      const on = (b.getAttribute('data-graphics') === 'low') === low;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  showHint(ms = 14000) {
    if (this._hintTimer) clearTimeout(this._hintTimer);
    this.elHint.classList.remove('hidden');
    this._hintTimer = setTimeout(() => {
      this._hintTimer = 0;
      this.elHint.classList.add('hidden');
    }, ms);
  }

  hideHint() {
    if (this._hintTimer) {
      clearTimeout(this._hintTimer);
      this._hintTimer = 0;
    }
    if (this.elHint) this.elHint.classList.add('hidden');
  }

  setCameraView(name) {
    const label = name === 'near' ? 'Near' : name === 'driver' ? 'Driver' : 'Far';
    if (this.elCamera) {
      this.elCamera.setAttribute('aria-label', 'Camera view: ' + label);
      this.elCamera.title = 'Camera: ' + label + ' (C)';
    }
    this._cameraOpts.forEach((b) => {
      const on = b.getAttribute('data-camera') === name;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  _resetCaches() {
    this._lap = '';
    this._timer = '';
    this._best = '';
    this._last = '';
    this._speed = -1;
    this._fill = -1;
  }

  toast(text, gold = false) {
    const el = this.elToast;
    el.textContent = text;
    el.classList.toggle('gold', gold);
    el.classList.remove('show');
    void el.offsetWidth; // restart the CSS animation
    el.classList.add('show');
  }

  setBest(best) {
    this.elMenuBest.textContent = formatTime(best);
  }

  setFullscreenVisible(visible) {
    this.elFullscreen.classList.toggle('hidden', !visible);
  }

  // Called every rendered frame with the reused `info` object.
  update(info) {
    // Lap label.
    const lapText = `LAP ${info.lap}/${info.laps}`;
    if (lapText !== this._lap) {
      this._lap = lapText;
      this.elLap.textContent = lapText;
    }

    // Timer (main.js decides whether this is lap time or frozen total time).
    const timeText = formatTime(info.time);
    if (timeText !== this._timer) {
      this._timer = timeText;
      this.elTimer.textContent = timeText;
    }

    const bestText = formatTime(info.bestLap);
    if (bestText !== this._best) {
      this._best = bestText;
      this.elBest.textContent = bestText;
    }
    const lastText = formatTime(info.lastLap);
    if (lastText !== this._last) {
      this._last = lastText;
      this.elLast.textContent = lastText;
    }

    const kmh = Math.round(info.speedKmh);
    if (kmh !== this._speed) {
      this._speed = kmh;
      this.elSpeed.textContent = String(kmh);
    }
    const fill = Math.max(0, Math.min(1, info.speedKmh / info.maxKmh));
    const pct = Math.round(fill * 100);
    if (pct !== this._fill) {
      this._fill = pct;
      this.elSpeedFill.style.width = pct + '%';
    }
    if (info.boosting !== this._boost) {
      this._boost = info.boosting;
      this.elBoost.classList.toggle('on', info.boosting);
    }

    this._drawMinimap(info.x, info.z, info.yaw);
  }
}

export default Hud;
