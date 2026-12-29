// Wreck Rush — DOM HUD, minimap, overlays.

import { CONFIG, racerColour } from './config.js';
import { ITEMS } from './powerups.js';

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
    this.elCombat = $('combat-controls');
    this.elItem = $('selected-item');
    this.triggers = document.querySelectorAll('.triggers button');
    this.elFeedback = $('combat-feedback');
    this.elThreat = $('threat');
    this.slotButtons = document.querySelectorAll('#slots button');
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

    // v0.5 online + health elements
    this.elPos = $('pos-label');
    this.elHealthRow = $('health-row');
    this.elHealthLabel = $('health-label');
    this.elHealthFill = $('health-fill');
    this.elMpNote = $('mp-note');
    this.elNetStats = $('net-stats');
    this.elNetToggle = $('net-toggle');
    this.elShake = $('shake-toggle');
    this.elMotion = $('motion-toggle');
    this.elCountdown = $('countdown');
    this.elMenuMsg = $('menu-msg');
    this.elNick = $('nickname-input');
    this.elJoin = $('join-overlay');
    this.elJoinCode = $('join-code');
    this.elJoinStatus = $('join-status');
    this.elLobby = $('lobby-overlay');
    this.elLobbyBanner = $('lobby-banner');
    this.elLobbyCode = $('lobby-code');
    this.elShareCode = $('share-code');
    this.roomStatus = [$('lobby-room-status'), $('results-room-status'), $('race-room-status')];
    this.elLobbyPlayers = $('lobby-players');
    this.elLobbySwatches = $('lobby-swatches');
    this.elLobbyColourName = $('lobby-colour-name');
    this.elLobbyHint = $('lobby-hint');
    this.elLobbyReady = $('lobby-ready-btn');
    this.elLobbyStart = $('lobby-start-btn');
    this.elLobbyLeave = $('lobby-leave-btn');
    this.elMpResults = $('mp-results-overlay');
    this.elMpResultsList = $('mp-results-list');
    this.elMpResultsSub = $('mp-results-sub');
    this.elMpRematch = $('mp-rematch-btn');
    this.elPauseTitle = $('pause-title');
    this.elRestartBtn = $('restart-btn');
    this.elPauseMenuBtn = $('pause-menu-btn');
    this.elLeaveRace = $('leave-race-btn');

    // Last values written to the DOM (skip redundant work).
    this._lap = '';
    this._timer = '';
    this._best = '';
    this._last = '';
    this._speed = -1;
    this._boost = false;
    this._fill = -1;
    this._mapAt = -Infinity;
    this._markers = [];
    this._pos = '';
    this._healthKey = '';
    this._mpNote = '';
    this._countdownText = '';
    this._countdownShown = false;
    this._lobbyKey = '';
    this._lobbySwatchKey = '';

    this._setupSwatches();
    this._setupLobbySwatches();
    this._setupMinimap();
    this._setupButtons();
  }

  _setupLobbySwatches() {
    this.lobbySwatches = [];
    CONFIG.carColors.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lobby-swatch';
      b.style.setProperty('--swatch', hex(c.body));
      b.title = c.name;
      b.setAttribute('aria-label', c.name);
      b.addEventListener('click', () => {
        if (b.disabled || b.classList.contains('taken')) return;
        if (this.cb.onLobbyColour) this.cb.onLobbyColour(i);
      });
      if (this.elLobbySwatches) this.elLobbySwatches.appendChild(b);
      this.lobbySwatches.push(b);
    });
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
    tap(this.elNetToggle, () => this.cb.onNetStats());
    tap(this.elShake, () => this.cb.onMotion('shake'));
    tap(this.elMotion, () => this.cb.onMotion('motion'));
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

    // Online buttons (v0.5)
    tap(document.getElementById('host-btn'), () => this.cb.onHost && this.cb.onHost());
    tap(document.getElementById('join-btn'), () => this.cb.onJoin && this.cb.onJoin());
    tap(document.getElementById('join-go-btn'), () => this.cb.onJoinGo && this.cb.onJoinGo());
    tap(document.getElementById('join-back-btn'), () => this.cb.onJoinBack && this.cb.onJoinBack());
    tap(this.elLobbyReady, () => this.cb.onLobbyReady && this.cb.onLobbyReady());
    tap(this.elLobbyStart, () => this.cb.onLobbyStart && this.cb.onLobbyStart());
    tap(this.elLobbyLeave, () => this.cb.onLobbyLeave && this.cb.onLobbyLeave());
    tap(this.elShareCode, () => this.cb.onShareCode());
    tap(this.elMpRematch, () => this.cb.onRematch && this.cb.onRematch());
    tap(document.getElementById('mp-results-leave-btn'), () => this.cb.onResultsLeave && this.cb.onResultsLeave());
    tap(this.elLeaveRace, () => this.cb.onLeaveRace && this.cb.onLeaveRace());

    if (this.elNick) {
      this.elNick.addEventListener('input', () => {
        if (this.cb.onNickname) this.cb.onNickname(this.elNick.value);
      });
      this.elNick.addEventListener('blur', () => {
        if (this.cb.onNickname) this.cb.onNickname(this.elNick.value);
        if (this.cb.onNicknameCommitted) this.cb.onNicknameCommitted();
      });
    }
    if (this.elJoinCode) {
      this.elJoinCode.addEventListener('input', () => {
        const clean = this.elJoinCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CONFIG.multiplayer.codeLength);
        if (clean !== this.elJoinCode.value) this.elJoinCode.value = clean;
      });
      this.elJoinCode.addEventListener('keydown', (e) => {
        if (e.code === 'Enter' || e.code === 'NumpadEnter') {
          e.preventDefault();
          e.stopPropagation();
          if (this.cb.onJoinGo) this.cb.onJoinGo();
        }
      });
    }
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
    const pad = 28;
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
    g.strokeStyle = 'rgba(25, 244, 255, 0.36)';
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
      g.setLineDash([10, 7]);
      g.lineWidth = 6;
      g.stroke();
    }

    g.setLineDash([]);
    // Neon loop.
    const grad = g.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#19f4ff');
    grad.addColorStop(0.55, '#8a78ff');
    grad.addColorStop(1, '#ff2bd6');
    tracePath();
    g.strokeStyle = grad;
    g.lineWidth = 6;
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
    // Keep coincident rivals distinct. Short leader lines pin displaced
    // markers to the actual pose. Progress is lap-aware, no guessed gaps.
    let n = 0;
    if (this.combat) for (const p of this.combat.players) {
      if (!p.present || !p.pose || p === this.combat.local || p.finished || p.dead || p.pose.wrecked) continue;
      const mx = p.pose.x * scale + this._mapOx, my = p.pose.z * scale + this._mapOy;
      const gap = p.progress - this.combat.local.progress;
      let cx = mx, cy = my;
      for (let j = 0; j < 24; j++) {
        let crowded = (cx-px)**2 + (cy-py)**2 < 25**2;
        for (let k = 0; k < n && !crowded; k++) {
          const v = this._markers[k];
          crowded = (cx-v.x)**2 + (cy-v.y)**2 < 18**2;
        }
        if (!crowded) break;
        const a = j * 2.4 + p.num, d = 26 + (j >> 3) * 14;
        cx = Math.max(10, Math.min(W-10, mx + d * Math.cos(a)));
        cy = Math.max(10, Math.min(H-10, my + d * Math.sin(a)));
      }
      const marker = this._markers[n++];
      marker.x = cx; marker.y = cy;
      g.lineWidth = 2;
      g.strokeStyle = '#bbaeff';
      g.beginPath(); g.moveTo(mx,my); g.lineTo(cx,cy); g.stroke();
      g.fillStyle = p.marker || '#ffae3d';
      g.strokeStyle = '#09061e';
      g.lineWidth = 3;
      g.beginPath();
      if (gap > 0) {
        g.moveTo(cx,cy-11); g.lineTo(cx+10,cy+7); g.lineTo(cx-10,cy+7);
        g.closePath();
      } else g.arc(cx,cy,8,0,Math.PI*2);
      g.fill(); g.stroke();
    }
    // White compass needle with a dark keyline, always on top.
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    g.strokeStyle = '#08081c'; g.lineWidth = 4; g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(px+dx*22,py+dz*22);
    g.lineTo(px-dx*13-dz*14,py-dz*13+dx*14);
    g.lineTo(px-dx*6,py-dz*6);
    g.lineTo(px-dx*13+dz*14,py-dz*13-dx*14);
    g.closePath(); g.stroke(); g.fill();
  }

  // ------------------------------------------------------------ overlays

  showMenu() {
    this.elStart.classList.remove('hidden');
    this.elFinish.classList.add('hidden');
    this.elHud.classList.add('hidden');
    if (this.elJoin) this.elJoin.classList.add('hidden');
    if (this.elLobby) this.elLobby.classList.add('hidden');
    if (this.elMpResults) this.elMpResults.classList.add('hidden');
    this.setCountdown('', false, false);
    this.setMpNote('');
    this.hidePause();
    this.closeSettings();
    this.hideHint();
    document.body.classList.remove('playing');
    this._resetCaches();
  }

  showRace() {
    this.elNetStats.textContent = '';
    this.elStart.classList.add('hidden');
    this.elFinish.classList.add('hidden');
    this.elHud.classList.remove('hidden');
    if (this.elJoin) this.elJoin.classList.add('hidden');
    if (this.elLobby) this.elLobby.classList.add('hidden');
    if (this.elMpResults) this.elMpResults.classList.add('hidden');
    if (this.elHealthRow) this.elHealthRow.classList.add('hidden');
    if (this.elPos) this.elPos.classList.add('hidden');
    this.setCountdown('', false, false);
    this.setMpNote('');
    this.hidePause();
    this.closeSettings();
    document.body.classList.add('playing');
    this._resetCaches();
  }

  // Online race HUD: health bar and position label shown, overlays hidden.
  showMpRace() {
    this.showRace();
    if (this.elHealthRow) this.elHealthRow.classList.remove('hidden');
    if (this.elPos) this.elPos.classList.remove('hidden');
    this._healthKey = '';
    this._pos = '';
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

  // Solo pause freezes the race; online "pause" only opens a menu (race goes on):
  // Resume, Settings, Leave race. No Restart and no Menu in online play.
  showPause(mp = false) {
    this.hideHint();
    if (this.elPauseTitle) this.elPauseTitle.textContent = mp ? 'RACE MENU' : 'PAUSED';
    if (this.elRestartBtn) this.elRestartBtn.classList.toggle('hidden', mp);
    if (this.elPauseMenuBtn) this.elPauseMenuBtn.classList.toggle('hidden', mp);
    if (this.elLeaveRace) this.elLeaveRace.classList.toggle('hidden', !mp);
    this.elPauseOverlay.classList.remove('hidden');
    document.body.classList.add('paused');
  }

  hidePause() {
    this.elPauseOverlay.classList.add('hidden');
    this.closeSettings();
    document.body.classList.remove('paused');
  }

  // ------------------------------------------------------ online (v0.5)

  setNickname(name) {
    if (this.elNick && this.elNick.value !== name) this.elNick.value = name;
  }

  getNickname() {
    return this.elNick ? this.elNick.value : '';
  }

  setMenuMessage(text) {
    if (!this.elMenuMsg) return;
    const msg = text || '';
    this.elMenuMsg.textContent = msg;
    this.elMenuMsg.classList.toggle('hidden', !msg);
  }

  showJoin(code = '') {
    if (!this.elJoin) return;
    this.setJoinStatus('', '');
    if (this.elJoinCode) this.elJoinCode.value = code;
    this.elJoin.classList.remove('hidden');
    if (this.elJoinCode && !code) {
      try { this.elJoinCode.focus(); } catch (err) { /* ignore */ }
    }
  }

  hideJoin() {
    if (this.elJoin) this.elJoin.classList.add('hidden');
  }

  setJoinStatus(text, kind = '') {
    if (!this.elJoinStatus) return;
    this.elJoinStatus.textContent = text || '';
    this.elJoinStatus.className = 'join-status' + (kind ? ' ' + kind : '');
  }

  _lobbyPad(n) {
    return String(n).padStart(2, '0');
  }

  setRoomStatus(message) {
    if (this._roomMessage === message) return;
    this._roomMessage = message;
    for (const el of this.roomStatus) {
      el.textContent = message;
      el.classList.toggle('hidden', !message);
    }
  }

  _removeButton(player, label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'room-action remove';
    button.textContent = label;
    button.setAttribute('aria-label', 'Remove ' + player.name);
    button.addEventListener('click', () => this.cb.onRemoveAway(player.num));
    return button;
  }

  setResultsPresence(players) {
    const away = players.filter(p => p.away);
    this.elMpRematch.disabled = away.length > 0;
    this.elMpRematch.classList.toggle('off', away.length > 0);
    this.elMpResultsSub.textContent = away.length ? 'Away ' : 'Rematch returns everyone to the lobby.';
    for (const p of away) this.elMpResultsSub.appendChild(this._removeButton(p, 'Remove ' + p.name));
  }

  // Renders the online lobby (host and guests share this view).
  showLobby(state) {
    if (!this.elLobby || !state) return;
    this.elStart.classList.add('hidden');
    this.elFinish.classList.add('hidden');
    this.elHud.classList.add('hidden');
    this.hideJoin();
    if (this.elMpResults) this.elMpResults.classList.add('hidden');
    this.elLobby.classList.remove('hidden');
    document.body.classList.remove('playing');

    const maxPlayers = state.maxPlayers || CONFIG.multiplayer.maxPlayers;
    const selfNum = state.selfNum;
    const isHost = !!state.isHost;
    this.elShareCode.classList.toggle('hidden', !isHost);
    const players = state.players || [];
    const ai = document.getElementById('lobby-ai');
    ai.classList.toggle('hidden', !isHost);
    if (ai.value !== (state.ai || '')) ai.value = state.ai || '';
    const grid = state.ai ? CONFIG.racing.target : players.length;
    this.elLobbyStart.querySelector('small').textContent = players.length + ' HUMAN · ' +
      (grid - players.length) + ' AI';
    let me = null;
    for (let i = 0; i < players.length; i++) if (players[i].num === selfNum) me = players[i];
    const waiting = !!(me && me.waiting) || !!state.waiting;

    if (this.elLobbyCode) {
      const code = state.code || '----';
      if (this.elLobbyCode.textContent !== code) this.elLobbyCode.textContent = code;
    }

    // Banner: waiting guests and race in progress.
    if (this.elLobbyBanner) {
      let banner = '';
      if (waiting) banner = 'RACE IN PROGRESS — YOU WILL JOIN THE NEXT RACE';
      else if (state.phase && state.phase !== 'lobby' && !isHost) banner = 'RACE IN PROGRESS';
      this.elLobbyBanner.textContent = banner;
      this.elLobbyBanner.classList.toggle('hidden', !banner);
    }

    // Player rows + empty slots.
    let key = state.phase + '|' + waiting + '|' + maxPlayers + '|' + selfNum;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      key += '|' + p.num + ',' + p.name + ',' + p.colour + ',' + (p.ready ? 1 : 0) + ',' + p.ping + ',' + p.route + ',' + (p.waiting ? 1 : 0) + ',' + (p.isHost ? 1 : 0) + ',' + p.away;
    }
    if (key !== this._lobbyKey) {
      this._lobbyKey = key;
      const list = this.elLobbyPlayers;
      if (list) {
        list.textContent = '';
        for (let i = 0; i < players.length; i++) {
          const p = players[i];
          const li = document.createElement('li');
          li.className = 'lobby-row' + (p.num === selfNum ? ' you' : '');
          const dot = document.createElement('span');
          dot.className = 'lobby-dot';
          const col = CONFIG.carColors[p.colour] || CONFIG.carColors[0];
          dot.style.setProperty('--dot', hex(col.body));
          li.appendChild(dot);
          const nm = document.createElement('span');
          nm.className = 'lobby-name';
          nm.textContent = p.name + (p.num === selfNum ? ' (YOU)' : '');
          li.appendChild(nm);
          const tag = document.createElement('span');
          if (p.away) {
            tag.className = 'lobby-tag wait';
            tag.textContent = 'Away';
          } else if (p.waiting) {
            tag.className = 'lobby-tag wait';
            tag.textContent = 'NEXT RACE';
          } else if (p.ready) {
            tag.className = 'lobby-tag ready';
            tag.textContent = 'READY';
          } else if (p.isHost) {
            tag.className = 'lobby-tag notready';
            tag.textContent = 'HOST';
          } else {
            tag.className = 'lobby-tag notready';
            tag.textContent = 'NOT READY';
          }
          li.appendChild(tag);
          const ping = document.createElement('span');
          ping.className = 'lobby-ping';
          ping.textContent = p.num === selfNum ? '' : (p.ping > 0 ? p.ping + ' ms' : '—') + (p.route ? ' ' + p.route : '');
          if (p.away && isHost) li.appendChild(this._removeButton(p, 'Remove'));
          else if (!p.away) li.appendChild(ping);
          list.appendChild(li);
        }
        for (let i = players.length; i < maxPlayers; i++) {
          const li = document.createElement('li');
          li.className = 'lobby-row empty';
          const nm = document.createElement('span');
          nm.className = 'lobby-name';
          nm.textContent = 'EMPTY SLOT — SHARE THE CODE';
          li.appendChild(nm);
          list.appendChild(li);
        }
      }
    }

    // Colour picker: own colour selected, colours taken by others disabled.
    const myColour = me ? me.colour : 0;
    const taken = {};
    for (let i = 0; i < players.length; i++) {
      if (players[i].num !== selfNum) taken[players[i].colour] = true;
    }
    const swKey = myColour + '|' + JSON.stringify(taken) + '|' + waiting;
    if (swKey !== this._lobbySwatchKey) {
      this._lobbySwatchKey = swKey;
      for (let i = 0; i < this.lobbySwatches.length; i++) {
        const b = this.lobbySwatches[i];
        const isTaken = !!taken[i];
        b.classList.toggle('selected', i === myColour);
        b.classList.toggle('taken', isTaken);
        b.disabled = isTaken || waiting;
        b.setAttribute('aria-pressed', i === myColour ? 'true' : 'false');
      }
      if (this.elLobbyColourName) {
        this.elLobbyColourName.textContent = (CONFIG.carColors[myColour] || CONFIG.carColors[0]).name;
      }
    }

    // Buttons and hint.
    let hint = '';
    let warn = false;
    if (isHost) {
      if (this.elLobbyReady) this.elLobbyReady.classList.add('hidden');
      if (this.elLobbyStart) {
        this.elLobbyStart.classList.remove('hidden');
        this.elLobbyStart.disabled = !state.canStart;
        this.elLobbyStart.classList.toggle('off', !state.canStart);
      }
      if (players.length < 2) {
        hint = 'Waiting for at least 2 players — friends tap JOIN and enter code ' + (state.code || '');
        warn = true;
      } else if (players.some(p => p.away)) {
        hint = 'Wait for away players to return or remove them.';
        warn = true;
      } else if (!state.canStart) {
        hint = 'Everyone needs to tap READY before the race can start';
        warn = true;
      } else {
        hint = "All ready — you're the host, start the race!";
      }
    } else {
      if (this.elLobbyStart) this.elLobbyStart.classList.add('hidden');
      if (this.elLobbyReady) {
        this.elLobbyReady.classList.toggle('hidden', waiting);
        this.elLobbyReady.textContent = (me && me.ready) ? 'CANCEL READY' : 'READY';
        this.elLobbyReady.classList.toggle('off', !!(me && me.ready));
      }
      if (waiting) {
        hint = 'Waiting for the current race to finish…';
      } else if (me && me.ready) {
        hint = 'Ready — waiting for the host to start';
      } else {
        hint = 'Pick a free colour and tap READY';
      }
    }
    if (this.elLobbyHint) {
      this.elLobbyHint.textContent = !isHost && state.ai && !waiting
        ? grid + ' racers · ' + state.ai + ' AI · ' + hint : hint;
      this.elLobbyHint.classList.toggle('warn', warn);
    }
  }

  hideLobby() {
    if (this.elLobby) this.elLobby.classList.add('hidden');
    this._lobbyKey = '';
    this._lobbySwatchKey = '';
  }

  _ordinal(n) {
    const v = n | 0;
    const suf = v === 1 ? 'st' : v === 2 ? 'nd' : v === 3 ? 'rd' : 'th';
    return v + suf;
  }

  setPos(place, total) {
    if (!this.elPos) return;
    let text = '';
    if (place >= 1 && total >= 1) text = this._ordinal(place) + '/' + total;
    if (text === this._pos) return;
    this._pos = text;
    this.elPos.textContent = text;
    this.elPos.classList.toggle('hidden', !text);
  }

  setMpNote(text) {
    if (!this.elMpNote) return;
    const msg = text || '';
    if (msg === this._mpNote) return;
    this._mpNote = msg;
    this.elMpNote.textContent = msg;
    this.elMpNote.classList.toggle('hidden', !msg);
  }

  // text '' hides; otherwise shows the big countdown (3 / 2 / 1 / GO!).
  setCountdown(text, go = false, show = true) {
    if (!this.elCountdown) return;
    const visible = !!show && !!text;
    if (!visible) {
      if (this._countdownShown) {
        this.elCountdown.classList.add('hidden');
        this._countdownShown = false;
      }
      this._countdownText = '';
      return;
    }
    if (text !== this._countdownText || !this._countdownShown) {
      this._countdownText = text;
      this._countdownShown = true;
      this.elCountdown.classList.add('hidden');
      this.elCountdown.textContent = text;
      this.elCountdown.classList.toggle('go', !!go);
      void this.elCountdown.offsetWidth; // restart the pop animation
      this.elCountdown.classList.remove('hidden');
    } else {
      this.elCountdown.classList.toggle('go', !!go);
    }
  }

  // Online results: results = [{ num, name, colour, place, finished, totalTime }]
  showMpResults(results, selfNum, isHost, solo) {
    if (!this.elMpResults) return;
    this.hideLobby();
    this.hideJoin();
    this.elFinish.classList.add('hidden');
    this.elHud.classList.add('hidden');
    this.hidePause();
    this.closeSettings();
    this.setCountdown('', false, false);
    document.body.classList.remove('playing');

    if (this.elMpResultsList) {
      this.elMpResultsList.textContent = '';
      (results || []).forEach((r, i) => {
        const li = document.createElement('li');
        li.className = 'mp-result' + (r.num === selfNum ? ' you' : '') + (r.place === 1 ? ' first' : '') + (r.finished ? '' : ' dnf');
        const place = document.createElement('span');
        place.className = 'mp-place';
        place.textContent = this._ordinal(r.place || i + 1);
        li.appendChild(place);
        const dot = document.createElement('span');
        dot.className = 'lobby-dot';
        const col = racerColour(r.colour);
        dot.style.setProperty('--dot', hex(col.body));
        li.appendChild(dot);
        const name = document.createElement('span');
        name.className = 'mp-name';
        name.textContent = r.name + (r.num === selfNum ? ' (YOU)' : '');
        li.appendChild(name);
        const time = document.createElement('span');
        time.className = 'mp-time';
        time.textContent = r.finished ? formatTime(r.totalTime) : 'DNF';
        li.appendChild(time);
        this.elMpResultsList.appendChild(li);
      });
    }
    if (this.elMpResultsSub) {
      this.elMpResultsSub.textContent = solo ? 'Solo race · ' + results.length + ' racers' : (isHost
        ? 'Rematch returns everyone to the lobby.'
        : 'Waiting for the host to start a rematch…');
    }
    this.elMpRematch.querySelector('small').textContent = solo ? 'RACE AGAIN' : 'BACK TO LOBBY';
    this.elMpRematch.disabled = false;
    this.elMpRematch.classList.remove('off');
    if (this.elMpRematch) this.elMpRematch.classList.toggle('hidden', !isHost);
    this.elMpResults.classList.remove('hidden');
  }

  hideMpResults() {
    if (this.elMpResults) this.elMpResults.classList.add('hidden');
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

  _toggle(button, enabled) {
    button.classList.toggle('selected', enabled);
    button.setAttribute('aria-pressed', String(enabled));
    button.textContent = enabled ? 'ON' : 'OFF';
  }

  setMotion(shake, motion) {
    this._toggle(this.elShake, shake);
    this._toggle(this.elMotion, motion);
  }

  setNetStats(enabled) {
    this._toggle(this.elNetToggle, enabled);
    if (!enabled) this.elNetStats.textContent = '';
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
    const label = CONFIG.camera.views[name].label;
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

  // Called every rendered frame with the reused `info` object.
  setCombat(game) {
    this.combat = game;
    this._mapAt = -Infinity;
    if (game && !this._markers.length) this._markers = game.players.map(() => ({ x: 0, y: 0 }));
    this.elHud.classList.toggle('combat', !!game);
    this.elFeedback.textContent = '';
    if (game?.session) {
      for (const p of game.session.race.players) game.players[p.num].marker = hex(racerColour(p.colour).body);
    }
    this.combatRevision = -1;
    this.message = this.lastMessage = '';
    this.messageEnd = 0;
    this.threat = null;
    this.shieldLeft = 0;
    this.elThreat.classList.add('hidden');
    this.elCombat.classList.toggle('hidden', !game);
  }

  feedback(kind, weapon, back) {
    if (!this.combat) return;
    const name = weapon?.toUpperCase();
    const text = kind === 'confirm' ? '✓ ' + name + ' HIT'
      : kind === 'denied' ? name + ' BLOCKED' : kind === 'counter' ? 'INTERCEPT'
      : kind === 'impact' ? name + ' IMPACT'
      : kind === 'miss' ? name + ' EXPIRED'
      : kind === 'pickup' ? '+ ' + name
      : kind === 'block' ? 'ABSORBED' : kind === 'repair' ? 'REPAIR'
      : kind === 'nitro' ? 'NITRO' : kind === 'shield' ? 'SHIELD UP'
      : kind === 'shockwave' ? 'SHOCKWAVE' : kind === 'storm' ? 'STORM CAST'
      : ITEMS[kind] ? kind.toUpperCase() + (back ? ' ↓' : ' ↑') : '';
    const priority = kind === 'confirm' || kind === 'denied' || kind === 'block' || kind === 'counter' ? 2
      : kind === 'impact' || kind === 'pickup' ? 1 : 0;
    if (!text || (this.combat.now < this.messageEnd && this.priority > priority)) return;
    this.priority = priority;
    this.message = text;
    this.messageKind = kind === 'block' || kind === 'denied' ? 'shield' : weapon || kind;
    this.messageEnd = this.combat.now + CONFIG.combat.fx.message;
  }

  _combatHud(game) {
    const p = game.local;
    const changed = game.revision !== this.combatRevision || this.finished !== p.finished;
    this.finished = p.finished;
    if (changed) {
      this.combatRevision = game.revision;
      for (let i = 0; i < p.slots.length; i++) {
        const button = this.slotButtons[i], item = ITEMS[p.slots[i]];
        button.querySelector('path').setAttribute('d', item?.path || '');
        button.style.setProperty('--item', item?.colour || '');
        button.setAttribute('aria-label', p.slots[i] || 'Empty slot');
        button.dataset.count = p.slots[i] === 'bolts' ? String(p.charges?.[i] || 0) : '';
        button.classList.toggle('chosen', p.selected === i && !!item);
      }
      const selected = p.slots[p.selected];
      this.elCombat.style.setProperty('--item', ITEMS[selected]?.colour || '');
      this.elItem.textContent = selected ? selected.toUpperCase() : 'EMPTY';
      for (const trigger of this.triggers) trigger.setAttribute('aria-disabled', String(!selected || p.dead || p.finished));
    }
    const kind = game.warning?.kind || null;
    const shield = Math.max(0, Math.ceil(p.shield - game.now));
    const message = game.now < this.messageEnd ? this.message : '';
    if (!changed && this.threat === kind && this.front === game.ahead && this.shieldLeft === shield
        && this.lastMessage === message) return;
    this.lastMessage = message;
    this.threat = kind;
    this.front = game.ahead;
    this.shieldLeft = shield;
    this.elFeedback.textContent = message;
    if (message) this.elFeedback.style.setProperty('--item', ITEMS[this.messageKind].colour);
    this.elThreat.classList.toggle('hidden', !kind && !shield);
    this.elThreat.style.setProperty('--item', ITEMS[kind || 'shield'].colour);
    const available = p.slots;
    const action = available.includes('shield') ? 'SHIELD'
      : kind !== 'storm' && available.includes('shockwave') ? 'SHOCKWAVE'
      : kind === 'missile' && available.includes('bolts') ? (game.ahead ? 'BOLT ↑' : 'BOLT ↓')
      : kind === 'storm' ? 'LEAVE ZONE' : 'DODGE';
    this.elThreat.textContent = kind ? (game.ahead ? '▲ ' : '▼ ') + kind.toUpperCase()
      + (game.ahead ? ' AHEAD' : ' BEHIND') + '\n' + action : shield ? 'SHIELD ' + shield + 's' : '';
  }

  update(info) {
    if (this.combat) this._combatHud(this.combat);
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
    const drive = info.wrecked && info.mp ? '' : info.nitro ? 'NITRO' : info.boosting ? 'BOOST'
      : info.drifting ? (info.charged ? 'RELEASE' : 'DRIFT') : info.braking ? 'BRAKE' : '';
    if (drive !== this._boost) {
      this._boost = drive;
      this.elBoost.textContent = drive;
      this.elBoost.classList.toggle('on', !!drive);
    }

    if (info.mp) this._updateHealth(info);

    if (info.now - this._mapAt >= 1000 / CONFIG.display.mapHz) {
      this._mapAt = info.now;
      this._drawMinimap(info.x, info.z, info.yaw);
    }
  }

  _updateHealth(info) {
    if (!this.elHealthRow) return;
    const H = CONFIG.multiplayer.health;
    const max = info.maxHealth || H.max;
    const hp = Math.max(0, Math.min(max, info.health != null ? info.health : max));
    const wrecked = !!info.wrecked;
    const protect = !wrecked && info.protected && info.protectTimer > 0;
    let label;
    let rowCls = 'health-row';
    if (wrecked) {
      label = 'WRECKED ' + Math.max(0, Math.ceil(info.respawnTimer || 0)) + 's';
      rowCls += ' wrecked low';
    } else if (protect) {
      label = 'SAFE ' + Math.ceil(info.protectTimer) + 's';
      rowCls += ' safe';
    } else {
      label = (info.guard ? 'GUARD ' : 'HP ') + Math.round(hp);
      if (info.guard) rowCls += ' safe';
      if (hp < H.low) rowCls += ' low';
    }
    const fillCls = hp < H.low ? 'low' : hp < max * 0.6 ? 'mid' : '';
    const pct = Math.round((hp / max) * 100);
    const key = label + '|' + rowCls + '|' + fillCls + '|' + pct;
    if (key === this._healthKey) return;
    this._healthKey = key;
    this.elHealthRow.className = rowCls;
    if (this.elHealthLabel) this.elHealthLabel.textContent = label;
    if (this.elHealthFill) {
      this.elHealthFill.style.width = pct + '%';
      this.elHealthFill.className = fillCls;
    }
  }
}

export default Hud;
