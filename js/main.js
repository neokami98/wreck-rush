// Wreck Rush — bootstrap, game states and the fixed-step loop.

import { CONFIG, VERSION, RACER_IDS } from './config.js';
import { loadDefaultTrack } from './maps/registry.js';
import { Car } from './car.js';
import { Combat } from './powerups.js';
import { RaceMode } from './modes/race.js';
import { MpSession, consumeRoomCode, generateCode, sanitizeCode, sanitizeName, sanitizeColour } from './modes/mp.js';
import { ContactResolver } from './modes/mp-rules.js';
import { Fleet } from './modes/ai.js';
import { Net } from './net.js';
import { Input } from './input.js';
import { Hud, formatTime } from './hud.js';
import { Renderer } from './render.js';
import { AudioEngine } from './audio.js';
import { PerformanceMonitor } from './performance.js';

function showError(message) {
  const box = document.getElementById('error-box');
  const txt = document.getElementById('error-text');
  if (txt) txt.textContent = message;
  if (box) box.classList.remove('hidden');
}

function readNumber(key) {
  try {
    const v = parseFloat(localStorage.getItem(key));
    return isFinite(v) && v > 0 ? v : null;
  } catch (err) {
    return null;
  }
}

function writeNumber(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch (err) {
    /* storage may be unavailable in private mode */
  }
}

function readIndex(key, count) {
  try {
    const v = parseInt(localStorage.getItem(key), 10);
    return v >= 0 && v < count ? v : 0;
  } catch (err) {
    return 0;
  }
}

function writeRaw(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch (err) {
    /* ignore */
  }
}

function readString(key) {
  try {
    return localStorage.getItem(key);
  } catch (err) {
    return null;
  }
}

function readBool(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    if (v === '1') return true;
    if (v === '0') return false;
  } catch (err) { /* ignore */ }
  return fallback;
}

// Volume stored as 0..1. Falls back to the old v0.3 on/off key once.
function readVolume(key, legacyKey, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw != null) {
      const v = parseFloat(raw);
      if (isFinite(v) && v >= 0 && v <= 1) return v;
    }
    if (legacyKey) {
      const old = localStorage.getItem(legacyKey);
      if (old === '0') return 0;
    }
  } catch (err) { /* ignore */ }
  return fallback;
}

function boot() {
  const { definition, track } = loadDefaultTrack();
  const car = new Car();
  const testMode = new URLSearchParams(location.search).get('testmode') === '1';
  const combat = new Combat(track);

  function canUseItems() {
    return combat.active && !activeSession?.hold && !paused && !settingsOpen && !race.finished && !car.wrecked
      && (state === 'race' || (state === 'mp' && mp.phase === 'race'));
  }

  // Reused per-frame pose (interpolated for rendering).
  const pose = {
    x: 0, z: 0, yaw: 0, speed: 0, speedKmh: 0, steer: 0, drifting: false, driftTime: 0,
    boostTime: 0, boosting: false, braking: false, slip: 0, slipAngle: 0,
    wallContact: 0, wallSide: 0, longAccel: 0, s: 0,
  };

  const steerZone = document.getElementById('steer-zone');
  const brakeButton = document.getElementById('brake-button');
  const input = new Input({
    onFire: back => { if (canUseItems()) combat.fire(back); },
    onSelect: i => { if (canUseItems()) combat.select(i); },
    steerZone,
    brakeButton,
    steerButtons: {
      left: steerZone.querySelector('[data-side="left"]'),
      right: steerZone.querySelector('[data-side="right"]'),
    },
  });

  const hud = new Hud(track, {
    onColour: (index) => setColour(index),
    onCamera: () => cycleCameraView(),
    onPause: () => (state === 'mp' ? pauseOnline() : pauseRace()),
    onResume: () => (state === 'mp' ? resumeOnline() : resumeRace()),
    onRestart: () => activeSession?.solo ? startCompetitive() : startRace(),
    onPauseMenu: () => activeSession?.solo ? leaveOnline() : toMenu(),
    onOpenSettings: () => openSettings(),
    onCloseSettings: () => closeSettings(),
    onMusicVolume: (v) => setMusicVolume(v),
    onSfxVolume: (v) => setSoundVolume(v),
    onCameraSelect: (name) => selectCameraView(name),
    onMotion: (key) => {
      const prop = key + 'Enabled';
      renderer[prop] = !renderer[prop];
      writeRaw(CONFIG.storage[key + 'Key'], renderer[prop] ? '1' : '0');
      hud.setMotion(renderer.shakeEnabled, renderer.motionEnabled);
    },
    onNetStats: () => {
      netStats = !netStats;
      hud.setNetStats(netStats);
      writeRaw(CONFIG.storage.netStatsKey, netStats ? '1' : '0');
    },
    onGraphicsSelect: (q) => setGraphics(q),
    onNickname: (v) => onNickname(v),
    onNicknameCommitted: () => onNicknameCommitted(),
    onHost: () => hostOnline(),
    onJoin: () => openJoin(),
    onJoinGo: () => submitJoin(),
    onJoinBack: () => cancelJoin(),
    onLobbyReady: () => lobbyReady(),
    onLobbyColour: (i) => lobbyColour(i),
    onLobbyStart: () => lobbyStart(),
    onLobbyLeave: () => leaveOnline(),
    onShareCode: () => shareCode(),
    onRemoveAway: (num) => activeSession?.removeAway(num),
    onRematch: () => activeSession?.solo ? startCompetitive() : rematchOnline(),
    onResultsLeave: () => leaveOnline(),
    onLeaveRace: () => leaveOnline(),
  });
  hud.setVersion(VERSION);

  let renderer;
  try {
    renderer = new Renderer(document.getElementById('game'), track);
  } catch (err) {
    const friendly = new Error('Wreck Rush needs WebGL, which this browser could not start. Try another browser or enable hardware acceleration.');
    friendly.userFriendly = true;
    throw friendly;
  }

  const monitor = new PerformanceMonitor(renderer);

  // ---- persistent bits
  const bestLapKey = CONFIG.storage.bestLapPrefix + definition.id + '_v' + definition.trackVersion;
  let colour = readIndex(CONFIG.storage.carColorKey, CONFIG.carColors.length);
  const race = new RaceMode(track, { bestLap: readNumber(bestLapKey) });

  function setColour(index) {
    colour = index;
    renderer.setCarColor(index);
    hud.setColour(index);
    writeRaw(CONFIG.storage.carColorKey, index);
  }

  // ---- nickname (remembered; shown in online lobby, cars and results)
  let nick = readString(CONFIG.storage.nicknameKey) || '';
  nick = String(nick).replace(/\s+/g, ' ').slice(0, 10);
  hud.setNickname(nick);
  function onNickname(v) {
    nick = String(v == null ? '' : v).replace(/\s+/g, ' ').slice(0, 10);
    writeRaw(CONFIG.storage.nicknameKey, nick.trim());
  }
  function onNicknameCommitted() {
    nick = sanitizeName(nick, '');
    hud.setNickname(nick);
    writeRaw(CONFIG.storage.nicknameKey, nick);
  }
  function nickname() {
    return sanitizeName(nick);
  }

  let netStats = readString(CONFIG.storage.netStatsKey) === '1';
  hud.setNetStats(netStats);

  // ---- graphics quality ('high' default, 'low' for weaker phones)
  let graphics = readString(CONFIG.storage.graphicsKey) === 'low' ? 'low' : 'high';
  renderer.setQuality(graphics);
  hud.setGraphics(graphics);

  function setGraphics(q) {
    redraw = true;
    graphics = q === 'low' ? 'low' : 'high';
    renderer.setQuality(graphics);
    hud.setGraphics(graphics);
    writeRaw(CONFIG.storage.graphicsKey, graphics);
  }

  // ---- audio (Web Audio synth, started on the first tap / key press)
  const audio = new AudioEngine({
    music: readVolume(CONFIG.storage.musicVolKey, CONFIG.storage.legacyMusicKey, 1),
    sound: readVolume(CONFIG.storage.sfxVolKey, CONFIG.storage.legacySoundKey, 1),
  });
  hud.setAudioVolumes(audio.musicVolume, audio.soundVolume);

  combat.cue = (kind, x, z, num, attack, back) => {
    const local = num === combat.self;
    const cfg = CONFIG.combat, weapon = attack?.kind;
    const distance = Math.hypot(car.x - x, car.z - z);
    const level = local ? 1 : .58 * (1 - distance / cfg.soundRange);
    if (level > 0) {
      const side = (x - car.x) * Math.cos(car.yaw) - (z - car.z) * Math.sin(car.yaw);
      const pan = !local || kind === 'warning' ? side / Math.max(1, distance) : 0;
      audio.onCombat(kind, weapon, level, pan);
    }
    if (local) {
      hud.feedback(kind, weapon, back);
      const buzz = kind === 'warning' ? cfg.vibrationMs : kind === 'impact' ? cfg.reaction[weapon]?.buzz
        : kind === 'block' ? cfg.fx.blockBuzz : kind === 'missile' ? cfg.fx.launchBuzz : 0;
      if (buzz && !document.hidden) {
        try { navigator.vibrate?.(buzz); } catch { /* unavailable on this device */ }
      }
    }
    if (distance > cfg.drawDistance || kind === 'miss') return;
    if (kind === 'impact' || kind === 'block') {
      renderer.combatView.impact(x, z, kind === 'block', local, attack, num);
    } else if (!attack) renderer.combatView.launch(kind, x, z, num, back);
  };

  function setCombat(enabled, session = null) {
    combat.reset(enabled ? car : null, session);
    hud.setCombat(enabled ? combat : null);
    renderer.setCombat(enabled ? combat : null);
  }

  function setMusicVolume(v) {
    audio.setMusicVolume(v);
    writeRaw(CONFIG.storage.musicVolKey, audio.musicVolume);
    hud.setAudioVolumes(audio.musicVolume, audio.soundVolume);
  }

  function setSoundVolume(v) {
    audio.setSoundVolume(v);
    writeRaw(CONFIG.storage.sfxVolKey, audio.soundVolume);
    hud.setAudioVolumes(audio.musicVolume, audio.soundVolume);
  }

  const unlockAudio = () => audio.unlock();
  window.addEventListener('pointerdown', unlockAudio, { capture: true });
  window.addEventListener('keydown', unlockAudio, { capture: true });

  const audioState = {
    active: false, speed: 0, boosting: false, drifting: false, slip: 0, scrape: false,
  };

  // ---- camera view and comfort settings, remembered between visits
  const motionDefault = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  renderer.shakeEnabled = readBool(CONFIG.storage.shakeKey, motionDefault);
  renderer.motionEnabled = readBool(CONFIG.storage.motionKey, motionDefault);
  hud.setMotion(renderer.shakeEnabled, renderer.motionEnabled);
  const viewOrder = CONFIG.camera.viewOrder;
  const savedView = readString(CONFIG.storage.cameraViewKey);
  let cameraView = viewOrder.indexOf(savedView) >= 0 ? savedView : 'far';

  function syncCameraBody() {
    const onlineRace = state === 'mp' && mp && (mp.phase === 'race' || mp.phase === 'countdown');
    document.body.classList.toggle('cam-driver', cameraView === 'driver' && (state === 'race' || onlineRace));
  }

  function applyCameraView(name, announce) {
    cameraView = CONFIG.camera.views[name] ? name : 'far';
    redraw = true;
    renderer.setCameraView(cameraView);
    hud.setCameraView(cameraView);
    syncCameraBody();
    if (announce) hud.toast(CONFIG.camera.views[cameraView].label.toUpperCase(), false);
  }

  function cycleCameraView() {
    const solo = state === 'race' && !paused && !race.finishShown;
    const online = state === 'mp' && mp && mp.phase === 'race' && !paused;
    if (!solo && !online) return;
    const next = viewOrder[(viewOrder.indexOf(cameraView) + 1) % viewOrder.length];
    applyCameraView(next, true);
    writeRaw(CONFIG.storage.cameraViewKey, next);
  }

  // Chosen from the settings panel (menu or pause screen).
  function selectCameraView(name) {
    if (!CONFIG.camera.views[name]) return;
    if ((state === 'race' || state === 'mp') && !paused) return;
    applyCameraView(name, false);
    writeRaw(CONFIG.storage.cameraViewKey, name);
  }

  // ---- first-race hint (shown once, skippable)
  let hintSeen = readBool(CONFIG.storage.hintSeenKey, false);
  function maybeShowHint() {
    if (hintSeen) return;
    hintSeen = true;
    writeRaw(CONFIG.storage.hintSeenKey, '1');
    hud.showHint();
  }

  // ---- race state
  let state = 'menu';
  let paused = false;
  let settingsOpen = false;
  const stepH = CONFIG.physics.step;
  let accumulator = 0;
  const events = [];
  const stepInput = { steer: 0, brake: false, coast: false };

  const hudInfo = {
    lap: 1, laps: track.lapCount, time: 0, bestLap: null, lastLap: null,
    speedKmh: 0, maxKmh: (CONFIG.car.topSpeed + CONFIG.car.driftBoostSpeed) * 3.6,
    boosting: false, x: 0, z: 0, yaw: 0,
  };

  // ---- wake lock (keeps the screen awake during a race)
  let wakeLock = null;
  let wantWake = false;

  function requestWake() {
    wantWake = true;
    if (!('wakeLock' in navigator) || wakeLock) return;
    try {
      navigator.wakeLock.request('screen').then((lock) => {
        if (!wantWake) {
          try { lock.release(); } catch (err) { /* ignore */ }
          return;
        }
        wakeLock = lock;
        lock.addEventListener('release', () => {
          if (wakeLock === lock) wakeLock = null;
        });
      }).catch(() => {
        wakeLock = null;
      });
    } catch (err) {
      wakeLock = null;
    }
  }

  function releaseWake() {
    wantWake = false;
    if (wakeLock) {
      try { wakeLock.release(); } catch (err) { /* ignore */ }
      wakeLock = null;
    }
  }

  function checkAvailability() {
    monitor.breakSample();
    const away = document.hidden || document.body.classList.contains('portrait-lock');
    if (away) input.clear();
    activeSession?.setUnavailable(away);
  }

  document.addEventListener('visibilitychange', () => {
    checkAvailability();
    if (document.hidden) return;
    activeSession?.onVisible();
    if (wantWake) requestWake();
  });

  window.addEventListener('pagehide', (event) => {
    if (!event.persisted) activeSession?.leave();
    else activeSession?.setUnavailable(true);
  });
  window.addEventListener('pageshow', checkAvailability);

  // Only explicit gestures enter fullscreen. The API owns state, including
  // browser-initiated exits. Keep recovery available on every overlay.
  const root = document.documentElement;
  const screens = document.querySelectorAll('[data-screen]');
  const status = document.getElementById('screen-status');
  const enter = root.requestFullscreen || root.webkitRequestFullscreen;
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  const fullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  let statusTimer;
  function screenError(unsupported = false) {
    status.textContent = unsupported ? 'Fullscreen unavailable in this browser' : 'Fullscreen request denied';
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { status.textContent = ''; }, CONFIG.display.statusMs);
  }
  function syncScreen() {
    const active = fullscreen();
    const label = active ? 'Exit fullscreen' : 'Fullscreen';
    for (const button of screens) {
      button.setAttribute('aria-pressed', String(active));
      button.setAttribute('aria-label', label);
      button.title = label;
      if (!button.querySelector('svg')) button.textContent = label;
    }
    status.textContent = '';
    input.cancelFire();
    onResize();
  }
  for (const button of screens) button.addEventListener('click', async e => {
    e.preventDefault();
    button.blur();
    if (!enter || !exit || (document.fullscreenEnabled ?? document.webkitFullscreenEnabled) === false) {
      return screenError(true);
    }
    try {
      if (fullscreen()) await exit.call(document);
      else await enter.call(root);
    } catch { screenError(); }
  });
  for (const prefix of ['', 'webkit']) {
    document.addEventListener(prefix + 'fullscreenchange', syncScreen);
    document.addEventListener(prefix + 'fullscreenerror', () => screenError());
  }

  const split = document.getElementById('split-fire');
  const opacity = document.getElementById('pad-opacity');
  function padOption(button, key, on, off) {
    let enabled = readBool(key, false);
    function refresh() {
      button.setAttribute('aria-pressed', String(enabled));
      button.textContent = enabled ? on : off;
      document.body.classList.toggle(button.id, enabled);
      if (button === split) {
        input.split = enabled;
        document.querySelector('#fire-button small').textContent = enabled ? '↑ FRONT' : '↓ BACK';
        document.querySelector('.howto div:last-child').innerHTML = enabled
          ? '<b>COMBAT</b> Front and rear buttons · E / Q · Tab'
          : '<b>COMBAT</b> Tap to fire · swipe down for rear · E / Q · Tab';
      }
    }
    refresh();
    button.onclick = () => {
      enabled = !enabled;
      writeRaw(key, enabled ? '1' : '0');
      refresh();
    };
  }
  padOption(split, CONFIG.storage.splitKey, 'SEPARATE', 'SWIPE');
  padOption(document.getElementById('large-pads'), CONFIG.storage.largeKey, 'LARGE', 'NORMAL');
  opacity.value = readNumber(CONFIG.storage.opacityKey) || 100;
  function updatePads() {
    document.body.style.setProperty('--pad-opacity', opacity.value / 100);
    document.getElementById('pad-value').textContent = opacity.value + '%';
  }
  updatePads();
  opacity.oninput = () => { updatePads(); writeRaw(CONFIG.storage.opacityKey, opacity.value); };

  // Browser bars can shrink the visible area without changing orientation.
  let redraw = true;
  function onResize() {
    const v = window.visualViewport;
    const width = Math.round(v?.width || innerWidth), height = Math.round(v?.height || innerHeight);
    const body = document.body;
    body.style.width = width + 'px';
    body.style.height = height + 'px';
    body.style.setProperty('--visible-height', height + 'px');
    body.style.left = (v?.offsetLeft || 0) + 'px';
    body.style.top = (v?.offsetTop || 0) + 'px';
    body.classList.toggle('short', height <= CONFIG.display.compactHeight);
    renderer.resize(width, height);
    redraw = true;
    const portrait = innerHeight > innerWidth * 1.05;
    if (body.classList.contains('portrait-lock') !== portrait) {
      body.classList.toggle('portrait-lock', portrait);
      checkAvailability();
    }
  }
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', () => setTimeout(onResize, 120));
  window.visualViewport?.addEventListener('resize', onResize);
  window.visualViewport?.addEventListener('scroll', onResize);

  // ---- state changes
  function resetRace() {
    audio.resetRace();
    monitor.reset();
    if (combat.test) renderer.setMpSession(null);
    setCombat(false);
    car.reset(track);
    pose.wrecked = pose.protected = false;
    car.interpolate(0, pose);
    race.reset();
    accumulator = 0;
    input.clear();
  }

  function startRace() {
    if (state === 'mp') return;
    if (document.body.classList.contains('portrait-lock')) return;
    paused = false;
    settingsOpen = false;
    resetRace();
    audio.setAwake(true);
    audio.unlock();
    hud.showRace();
    race.records = !testMode;
    if (testMode) {
      setCombat(true);
      renderer.setRacePlayers(combat.players.filter(p => p.present).map(p => ({
        num: p.num, name: 'Target ' + p.num, colour: (colour + p.num) % CONFIG.carColors.length,
      })), 0);
      renderer.setMpSession(combat);
      hud.elHealthRow.classList.remove('hidden');
    }
    renderer.enterRace(pose);
    state = 'race';
    syncCameraBody();
    requestWake();
    maybeShowHint();
  }

  function pauseRace() {
    if (state !== 'race' || paused || race.finished) return;
    monitor.breakSample();
    paused = true;
    accumulator = 0;
    input.clear();
    releaseWake();
    hud.showPause();
    syncCameraBody();
  }

  function resumeRace() {
    if (!paused) return;
    paused = false;
    settingsOpen = false;
    accumulator = 0;
    last = performance.now();
    hud.hidePause();
    syncCameraBody();
    requestWake();
  }

  function toMenu() {
    if (state === 'mp') return;
    paused = false;
    settingsOpen = false;
    releaseWake();
    resetRace();
    renderer.enterMenu(pose);
    hud.setBest(race.bestLap);
    hud.showMenu();
    state = 'menu';
    syncCameraBody();
    input.clear();
  }

  // ---- online multiplayer (v0.5): host star via PeerJS, car states phone-to-phone
  // Each session creates its own Net so a delayed close from an old session can
  // never tear down the next one (for example after an id-taken retry).
  const resolver = new ContactResolver();
  let activeSession = null;
  let mp = null; // online UI/race state while state === 'mp'
  let hostTries = 0;
  let joinProgressKey = '';
  const remScratch = [];
  for (let i = 0; i < RACER_IDS; i++) {
    remScratch.push({
      num: i, x: 0, z: 0, yaw: 0, speed: 0, speedKmh: 0, steer: 0, slipAngle: 0, slip: 0,
      drifting: false, driftTime: 0, boosting: false, boostTime: 0, braking: false,
      wallContact: 0, wallSide: 0, longAccel: 0, health: 100, wrecked: false,
      protected: false, finished: false, s: 0, lapsDone: 0,
    });
  }
  const remotesBuf = [];
  const humanPoses = [];
  let soloClock = 0;

  function startCompetitive() {
    if (document.body.classList.contains('portrait-lock')) return;
    if (activeSession && !activeSession.solo) return;
    cleanupSession(activeSession);
    soloClock = 0;
    const s = new MpSession({ track, solo: true, now: () => soloClock });
    activeSession = s;
    wireSession(s);
    s.host('', { name: nickname(), colour });
    s.setAI(document.getElementById('solo-ai').value);
    s.hostStart();
  }

  document.getElementById('compete-btn').addEventListener('click', startCompetitive);
  document.getElementById('lobby-ai').addEventListener('change', e => activeSession?.setAI(e.target.value));
  document.getElementById('grid-count').textContent = CONFIG.racing.target + ' CARS';
  if (testMode) document.querySelector('#start-btn small').textContent = 'TEST RANGE';

  function findPlayer(list, num) {
    if (!list) return null;
    for (let i = 0; i < list.length; i++) if (list[i].num === num) return list[i];
    return null;
  }

  function joinErrorText(err) {
    const code = err && err.code;
    if (code === 'not-found') return 'No room with that code. Check the code on the host screen.';
    if (code === 'full') return 'That room is full (' + (err.max || CONFIG.multiplayer.maxPlayers) + ' players max).';
    if (code === 'version') {
      return 'Different game versions. Both players should reload and check for the same version. You have v' + VERSION + '.';
    }
    if (code === 'timeout') {
      const total = Math.round((CONFIG.multiplayer.joinTimeoutMs * CONFIG.multiplayer.joinAttempts) / 1000);
      return 'No connection after ' + total + ' s. Your network may be blocking a direct connection. Try mobile data.';
    }
    if (code === 'server') {
      const type = ['network', 'disconnected', 'socket-error', 'socket-closed', 'server-error',
        'invalid-id', 'invalid-key', 'ssl-unavailable', 'timeout'].includes(err.type) ? err.type : 'service error';
      return 'Signalling failed (' + type + '). Check your connection and retry.';
    }
    if (code === 'direct') return (err.type === 'ice-failed' ? 'ICE negotiation failed.' :
      err.type === 'timeout' ? 'Direct connection timed out.' : 'Direct connection failed.') +
      ' Check that the host is online. A network may block peer connections. Try another network.';
    if (code === 'welcome') return 'Connected, but the room did not respond. Ask the host to reopen the game.';
    if (code === 'unsupported') return 'This browser cannot use WebRTC. Try an updated browser.';
    if (code === 'nolib') return 'Online play could not load (PeerJS missing). Check your connection and reload.';
    if (code === 'host-closed') return 'Room connection closed before joining. Check with the host.';
    return 'Could not connect (' + (code || 'error') + '). Try again.';
  }

  function hostErrorText(err) {
    const code = err && err.code;
    if (code === 'unsupported') return joinErrorText(err);
    if (code === 'server') return 'Could not host — the online service is unreachable. Check your connection and try again.';
    if (code === 'nolib') return 'Online play could not load (PeerJS missing). Check your connection and reload.';
    return 'Could not host a room (' + (code || 'error') + '). Try again.';
  }

  function cleanupSession(s) {
    if (!s) return;
    if (activeSession === s) activeSession = null;
    s.onError = s.onClosed = s.onLobby = s.onStart = s.onStandings = s.onFinisher = null;
    s.onRemovePlayer = s.onResults = s.onHostReady = s.onRemoteBump = null;
    s.onResultsPresence = null;
    s.onCombat = null;
    hud.setRoomStatus('');
    try { s.leave(); } catch (err) { /* ignore */ }
  }

  // Stop any online race and return to the solo menu (optionally with a message).
  function endOnlineToMenu(message) {
    releaseWake();
    paused = false;
    settingsOpen = false;
    mp = null;
    resetRace();
    car.interpolate(0, pose);
    renderer.clearRacePlayers();
    renderer.setMpSession(null);
    renderer.setCarColor(colour);
    renderer.enterMenu(pose);
    hud.setPos(0, 0);
    hud.setMpNote('');
    hud.setCountdown('', false, false);
    hud.hidePause();
    hud.setBest(race.bestLap);
    hud.showMenu();
    hud.setMenuMessage(message || '');
    state = 'menu';
    syncCameraBody();
  }

  function leaveOnline() {
    const s = activeSession;
    if (!s && state !== 'mp') return;
    cleanupSession(s);
    endOnlineToMenu('');
  }

  async function shareCode() {
    const s = activeSession;
    if (!s || s.role !== 'host' || s.phase !== 'lobby') return;
    const text = 'Join my Wreck Rush race! Code: ' + s.code;
    const url = 'https://neokami98.github.io/wreck-rush/?room=' + s.code;
    if (navigator.share) {
      try {
        await navigator.share({ text, url });
        return;
      } catch (err) {
        if (err.name === 'AbortError') return;
      }
    }
    const message = text + ' ' + url;
    let copied = false;
    try {
      await navigator.clipboard.writeText(message);
      copied = true;
    } catch {
      const field = document.createElement('textarea');
      field.value = message;
      field.readOnly = true;
      document.body.appendChild(field);
      field.select();
      try { copied = document.execCommand('copy'); } catch { /* denied */ }
      field.remove();
    }
    if (s !== activeSession) return;
    hud.elShareCode.textContent = copied ? 'Copied' : 'Copy failed';
    setTimeout(() => { hud.elShareCode.textContent = 'Share code'; }, 1800);
  }

  function enterLobbyView(s, lst) {
    requestWake();
    paused = false;
    settingsOpen = false;
    mp = { phase: 'lobby', selfNum: s.selfNum, players: lst.players, state: lst, results: null };
    resetRace();
    car.interpolate(0, pose);
    renderer.clearRacePlayers();
    renderer.setMpSession(null);
    const self = findPlayer(lst.players, s.selfNum);
    renderer.setCarColor(self ? self.colour : colour);
    renderer.enterMenu(pose);
    hud.setPos(0, 0);
    hud.setMpNote('');
    hud.setCountdown('', false, false);
    hud.hidePause();
    hud.showLobby(lst);
    state = 'mp';
    syncCameraBody();
    input.clear();
    accumulator = 0;
  }

  function wireSession(s) {
    s.ticks = () => Math.round(race.raceTime / stepH);
    s.setUnavailable(document.hidden || document.body.classList.contains('portrait-lock'));
    s.onError = (err) => {
      if (s !== activeSession) return;
      if (s.role === 'guest') {
        cleanupSession(s);
        joinProgressKey = '';
        hud.setJoinStatus(joinErrorText(err), '');
        return;
      }
      if (err && err.code === 'id-taken' && hostTries < 3) {
        hostTries++;
        cleanupSession(s);
        startHost();
        return;
      }
      cleanupSession(s);
      endOnlineToMenu(hostErrorText(err));
    };

    s.onClosed = (info) => {
      if (s !== activeSession) return;
      cleanupSession(s);
      const reason = info && info.reason;
      let msg = 'Host left the room — returned to the menu.';
      if (reason === 'host-silent') msg = 'Host stopped responding — returned to the menu.';
      else if (reason === 'interrupted') msg = info.message;
      else if (reason === 'removed') msg = info.message || 'Removed from the room.';
      endOnlineToMenu(msg);
    };

    s.onLobby = (lst) => {
      if (s !== activeSession || !lst) return;
      if (lst.phase === 'lobby') {
        const sameLobby = mp && mp.phase === 'lobby';
        if (!sameLobby) {
          enterLobbyView(s, lst);
          return;
        }
        mp.state = lst;
        mp.players = lst.players;
        const self = findPlayer(lst.players, s.selfNum);
        if (self) renderer.setCarColor(self.colour);
        hud.showLobby(lst);
      } else {
        // Waiting guest while the current race finishes.
        if (!mp) mp = { phase: 'waiting', selfNum: s.selfNum, players: lst.players, results: null };
        mp.phase = 'waiting';
        mp.state = lst;
        paused = false;
        settingsOpen = false;
        if (state !== 'mp') {
          state = 'mp';
          renderer.enterMenu(pose);
          syncCameraBody();
        }
        hud.showLobby(lst);
        requestWake();
      }
    };

    s.onStart = (info) => {
      if (s !== activeSession) return;
      beginOnlineRace(s, info);
    };

    s.onStandings = (st) => {
      if (s !== activeSession || !mp) return;
      const total = st.total || mp.total || 0;
      mp.place = st.place | 0;
      mp.total = total;
      if (mp.place >= 1) hud.setPos(mp.place, total);
      else hud.setPos(0, 0);
    };

    s.onCombat = (msg, from) => {
      if (s === activeSession && combat.session === s) combat.receive(msg, from);
    };

    s.onFinisher = (f) => {
      if (s !== activeSession || !mp) return;
      if (combat.active) combat.players[f.num].finished = true;
      if (f.num === mp.selfNum) {
        hud.toast(f.place === 1 ? 'YOU WIN!' : 'FINISHED ' + hud._ordinal(f.place).toUpperCase(), true);
      } else {
        hud.toast(String(f.name || 'RACER').toUpperCase() + ' ' + hud._ordinal(f.place).toUpperCase(), f.place === 1);
      }
    };

    s.onRemovePlayer = (info) => {
      if (s !== activeSession || !mp || !info || info.num === mp.selfNum) return;
      if (combat.active) combat.remove(info.num);
      if (mp.phase === 'race') {
        const what = info.reason === 'silent' ? ' LOST CONNECTION' : ' LEFT';
        hud.toast(String(info.name || 'RACER').toUpperCase() + what, false);
      }
    };

    s.onRemoteBump = (info) => {
      if (s !== activeSession || !mp || mp.phase !== 'race' || !info || race.finished) return;
      resolver.raceTime = race.raceTime;
      if (resolver.confirm(car, info)) {
        info.x = car.x - info.nx;
        info.z = car.z - info.nz;
        renderer.onBump(info);
        audio.onBump(info.closing);
      }
    };

    s.onResultsPresence = players => {
      if (!s.solo && s === activeSession && mp?.phase === 'results') hud.setResultsPresence(players);
    };

    s.onResults = (info) => {
      if (s !== activeSession || !mp) return;
      mp.phase = 'results';
      setCombat(false);
      mp.results = info.results;
      paused = false;
      settingsOpen = false;
      if (s.solo) releaseWake();
      else requestWake();
      hud.hidePause();
      syncCameraBody();
      hud.showMpResults(info.results, mp.selfNum, s.role === 'host', s.solo);
      monitor.finish();
    };
  }

  function startHost() {
    const s = new MpSession({ role: 'host', net: new Net(), track });
    activeSession = s;
    wireSession(s);
    const code = generateCode();
    s.host(code, { name: nickname(), colour: sanitizeColour(colour) });
    enterLobbyView(s, s._lobbyState());
  }

  function hostOnline() {
    if (state !== 'menu' || activeSession) return;
    hud.setMenuMessage('');
    audio.unlock();
    hostTries = 0;
    startHost();
  }

  function openJoin() {
    if (state !== 'menu' || activeSession) return;
    hud.setMenuMessage('');
    audio.unlock();
    hud.showJoin();
  }

  // "Connecting... 12 s · attempt 2/3" while a guest waits for a room.
  function tickJoinProgress(s) {
    if (!s || s.role !== 'guest' || !s.joinProgress) return;
    const p = s.joinProgress();
    if (!p) return;
    const stage = s.joinStage === 'direct' ? 'Connecting directly' : s.joinStage === 'welcome'
      ? 'Waiting for host' : 'Contacting room service';
    const text = stage + '… ' + p.elapsed + ' s · attempt ' + p.attempt + (p.attempts ? '/' + p.attempts : '');
    if (text === joinProgressKey) return;
    joinProgressKey = text;
    hud.setJoinStatus(text, 'info');
  }

  // Back from the join panel: also cancel a connection attempt still pending.
  function cancelJoin() {
    const s = activeSession;
    if (s && s.role === 'guest') {
      cleanupSession(s);
      joinProgressKey = '';
    }
    hud.hideJoin();
  }

  function submitJoin() {
    if (activeSession) return;
    const raw = hud.elJoinCode ? hud.elJoinCode.value : '';
    const code = sanitizeCode(raw);
    if (code.length !== CONFIG.multiplayer.codeLength || [...code].some(c => !CONFIG.multiplayer.codeAlphabet.includes(c))) {
      joinProgressKey = '';
      hud.setJoinStatus('Check the four characters. Codes never use 0, O, 1, I or L.', 'info');
      return;
    }
    const s = new MpSession({ role: 'guest', net: new Net(), track });
    activeSession = s;
    wireSession(s);
    joinProgressKey = '';
    s.join(code, { name: nickname(), colour: sanitizeColour(colour) });
    tickJoinProgress(s);
  }

  function selfLobbyPlayer() {
    const s = activeSession;
    if (!s) return null;
    if (s.role === 'host') return findPlayer(s.players, 0);
    return findPlayer(s.players, s.selfNum);
  }

  function lobbyReady() {
    const s = activeSession;
    if (!s || !mp || mp.phase !== 'lobby') return;
    const p = selfLobbyPlayer();
    if (!p || p.waiting) return;
    if (s.role === 'host') s.hostPick({ ready: !p.ready });
    else s.guestPick({ ready: !p.ready });
  }

  function lobbyColour(i) {
    const s = activeSession;
    if (!s || !mp || mp.phase !== 'lobby') return;
    if (s.role === 'host') s.hostPick({ colour: i });
    else s.guestPick({ colour: i });
  }

  function lobbyStart() {
    const s = activeSession;
    if (!s || s.role !== 'host' || !mp || mp.phase !== 'lobby') return;
    s.hostStart();
  }

  function rematchOnline() {
    const s = activeSession;
    if (!s || s.role !== 'host' || !mp || mp.phase !== 'results') return;
    s.hostRematch();
  }

  function beginOnlineRace(s, info) {
    if (s !== activeSession) return;
    audio.resetRace();
    monitor.reset();
    const players = [];
    const src = (info && info.players) || [];
    for (let i = 0; i < src.length; i++) {
      players.push({ num: src[i].num, name: src[i].name, colour: src[i].colour, grid: src[i].grid });
    }
    const me = findPlayer(players, s.selfNum);
    const selfColour = me ? me.colour : sanitizeColour(colour);
    const slot = me && me.grid != null ? me.grid : 0;
    car.placeOnGrid(track, slot);
    car.interpolate(0, pose);
    race.reset();
    race.records = !s.solo;
    if (s.role === 'host' && s.ai) s.bots = new Fleet(s);
    car.num = s.selfNum;
    setCombat(true, s);
    resolver.reset(s.selfNum);
    mp = {
      phase: 'countdown', selfNum: s.selfNum, players, selfName: me?.name, statsAt: 0,
      atLocal: info && info.atLocal != null ? info.atLocal : s.now(),
      goUntil: 0, started: false, finishedSent: false, results: null, selfColour,
      place: 0, total: players.length, countNum: -1, stateAcc: 0, wasWrecked: false,
    };
    paused = false;
    settingsOpen = false;
    accumulator = 0;
    input.clear();
    renderer.setCarColor(selfColour);
    renderer.setRacePlayers(players, s.selfNum);
    renderer.setMpSession(s);
    renderer.enterRace(pose);
    hud.setMpNote('GET READY');
    hud.setCountdown('', false, false);
    hud.showMpRace();
    hud.setPos(slot + 1, players.length);
    state = 'mp';
    syncCameraBody();
    requestWake();
    audio.setAwake(true);
    audio.unlock();
    maybeShowHint();
  }

  const outgoing = {};
  function sendLocalState(s) {
    const at = s.now() - accumulator * 1000;
    sendCarState(s, at, s.selfNum, car, race, outgoing);
    if (s.bots) for (const b of s.bots.list) sendCarState(s, at, b.num, b.car, b.race, b.snapshot);
  }

  function sendCarState(s, at, num, car, race, outgoing) {
    outgoing.x = car.x;
    outgoing.z = car.z;
    outgoing.yaw = car.yaw;
    outgoing.speed = car.speed;
    outgoing.steer = car.steer;
    outgoing.slip = car.slipAngle;
    outgoing.health = car.health;
    outgoing.s = car.s;
    outgoing.lapsDone = race.lapTimes.length;
    outgoing.drifting = car.drifting;
    outgoing.boosting = car.boostTime > 0 || car.nitroTime > 0;
    outgoing.boostTime = car.boostTime;
    outgoing.nitro = car.nitroTime > 0;
    outgoing.nitroTime = car.nitroTime;
    outgoing.slowShare = car.slowShare;
    outgoing.slowTime = car.slowTime;
    outgoing.catchUpShare = car.catchUpShare;
    outgoing.braking = car.braking;
    outgoing.wrecked = car.wrecked;
    outgoing.protected = car.protectTimer > 0;
    outgoing.wall = !!car.wallContact;
    outgoing.finished = race.finished;
    outgoing.started = race.started;
    outgoing.kickX = car.kickX;
    outgoing.kickZ = car.kickZ;
    outgoing.bargeX = car.bargeX;
    outgoing.bargeZ = car.bargeZ;
    outgoing.pendingX = car.pendingX;
    outgoing.pendingZ = car.pendingZ;
    outgoing.pendingSpeed = car.pendingSpeed;
    outgoing.kickTime = car.kickTime;
    outgoing.railRecovery = car.railRecovery;
    s.sendLocalState(outgoing, at, num);
  }

  // Per-frame housekeeping and synced countdown.
  function updateOnline(nowMs) {
    const s = activeSession;
    if (!s) return;
    s.update();
    if (state !== 'mp' || !mp || s !== activeSession) return;
    const away = s.awaySince == null ? -1 : Math.floor((nowMs - s.awaySince) / 1000);
    if (s.hold) {
      hud.setRoomStatus(s.hold.committed ? 'Host back — resuming together…' : 'Host away — race paused');
      hud.setCountdown('', false, false);
      mp.countNum = -1;
      input.clear();
      return;
    }
    hud.setRoomStatus(s.reconnecting ? 'Reconnecting room signalling…' : away < 0 ? s.notice
      : 'Host is away - ' + Math.floor(away / 60) + ':' + String(away % 60).padStart(2, '0'));

    if (mp.phase === 'countdown') {
      const left = mp.atLocal + (s.race.pausedMs || 0) - nowMs;
      if (left > 0) {
        const num = Math.max(1, Math.min(CONFIG.multiplayer.countdown, Math.ceil(left / 1000)));
        if (num !== mp.countNum) {
          mp.countNum = num;
          hud.setCountdown(String(num), false, true);
          audio.onCountdown(false);
        }
      } else {
        mp.phase = 'race';
        mp.started = true;
        mp.goUntil = nowMs + 900;
        mp.countNum = 0;
        accumulator = 0;
        last = performance.now();
        hud.setCountdown('GO!', true, true);
        hud.setMpNote('');
        audio.onCountdown(true);
      }
    } else if (mp.phase === 'race' && mp.goUntil && nowMs >= mp.goUntil) {
      mp.goUntil = 0;
      hud.setCountdown('', false, false);
    } else if (mp.phase === 'results') {
      return;
    }

    if (!s.solo && netStats && (mp.phase === 'countdown' || mp.phase === 'race') && nowMs >= mp.statsAt) {
      hud.elNetStats.textContent = s.netStats();
      mp.statsAt = nowMs + CONFIG.multiplayer.statsMs;
    }
  }

  // One fixed 60 Hz step for an online race: local car authority + contact
  // against sampled remote cars + race rules + health/respawn.
  function stepOnline(h) {
    const s = activeSession;
    if (!s || !mp || mp.phase !== 'race') return;
    const H = CONFIG.multiplayer.health;
    events.length = 0;
    const prevS = car.s;

    if (car.wrecked) {
      car.prevX = car.x;
      car.prevZ = car.z;
      car.prevYaw = car.yaw;
      car.prevS = prevS;
      car.speed = 0;
    } else if (race.finished) {
      stepInput.steer = 0;
      stepInput.brake = false;
      stepInput.coast = true;
      car.step(h, stepInput, track, events);
    } else {
      // While the pause menu is open online, the race goes on but our car
      // ignores controls so nobody steers by accident from the menu.
      stepInput.steer = paused ? 0 : input.state.steer;
      stepInput.brake = paused ? false : input.state.brake;
      stepInput.coast = false;
      car.step(h, stepInput, track, events);
    }

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'wallHit') {
        renderer.onWallHit(ev);
        audio.onWallHit(ev.impact);
      } else if (ev.type === 'driftBoost') {
        renderer.onDriftBoost();
        audio.onDriftBoost();
        if (!race.finished) hud.toast('BOOST!', true);
      }
    }

    const hpRes = car.updateHealth(h, track, H);
    if (hpRes === 'respawned') {
      mp.wasWrecked = false;
      recovered();
      hud.toast('BACK ON TRACK', false);
    }

    // Keep homing shots tracking through their owner's wreck or finish.
    {
      remotesBuf.length = humanPoses.length = 0;
      car.protected = car.protectTimer > 0;
      if (!race.finished) humanPoses.push(car);
      if (s.bots) combat.observe(s.selfNum, car, race.lapTimes.length, race.started);
      const nums = s.remoteNums();
      const nowMs = s.frameTime;
      for (let i = 0; i < nums.length; i++) {
        const num = nums[i];
        if (s.bots?.byNum[num]) continue;
        const o = remScratch[num];
        if (!o) continue;
        if (s.sampleRemote(num, nowMs, o, true)) {
          combat.observe(num, o, o.lapsDone, o.started);
          o.num = num;
          if (!combat.players[num].finished) {
            remotesBuf.push(o);
            humanPoses.push(o);
          }
        }
      }
      if (s.bots) {
        s.bots.step(h, combat, humanPoses);
        for (const b of s.bots.list) if (!b.race.finished) remotesBuf.push(b.car);
      }
      if (!car.wrecked && !race.finished && remotesBuf.length) {
        resolver.raceTime = race.raceTime;
        const bevs = resolver.resolve(car, track, remotesBuf);
        for (let i = 0; i < bevs.length; i++) {
          const ev = bevs[i];
          renderer.onBump(ev);
          audio.onBump(ev.closing);
          s.sendBump(ev.num, ev);
        }
      }
    }

    if (car.wrecked) {
      if (!mp.wasWrecked) {
        mp.wasWrecked = true;
        renderer.onWreck({ x: car.x, z: car.z });
        audio.onWreck();
      }
    } else {
      mp.wasWrecked = false;
    }

    race.step(h, prevS, car.s);
    combat.local.finished = race.finished;
    combat.observe(s.selfNum, car, race.lapTimes.length, race.started);
    const elapsed = (s.frameTime + s.clockOffset - s.race.startAt - (s.race.pausedMs || 0)) / 1000 - accumulator;
    combat.step(h, Math.max(combat.now, elapsed));
    for (let i = 0; i < race.events.length; i++) {
      const ev = race.events[i];
      if (ev.type === 'started') {
        hud.toast('LAP 1', false);
      } else if (ev.type === 'lap') {
        audio.onLap(ev.newOverall);
        if (ev.newOverall) hud.toast('NEW BEST LAP! ' + formatTime(ev.time), true);
        else if (ev.newRaceBest) hud.toast('BEST LAP ' + formatTime(ev.time), false);
        else hud.toast('LAP ' + ev.lap + ' · ' + formatTime(ev.time), false);
      } else if (ev.type === 'bestLap') {
        writeNumber(bestLapKey, ev.value);
      } else if (ev.type === 'finished') {
        audio.onFinish();
        if (!mp.finishedSent) {
          mp.finishedSent = true;
          s.localFinished(race.totalTime, race.lapTimes);
        }
      }
    }
  }

  function pauseOnline() {
    if (state !== 'mp' || !mp || paused) return;
    if (mp.phase !== 'race' && mp.phase !== 'countdown') return;
    paused = true;
    settingsOpen = false;
    input.clear();
    if (activeSession.solo) {
      monitor.breakSample();
      accumulator = 0;
      releaseWake();
    }
    hud.showPause(!activeSession.solo);
  }

  function resumeOnline() {
    if (state !== 'mp' || !paused) return;
    paused = false;
    settingsOpen = false;
    if (activeSession.solo) {
      last = performance.now();
      requestWake();
    }
    hud.hidePause();
  }

  // ---- settings panel (menu or pause; closing returns to pause during a race)
  function openSettings() {
    if (state !== 'menu' && !((state === 'race' || state === 'mp') && paused)) return;
    settingsOpen = true;
    hud.setAudioVolumes(audio.musicVolume, audio.soundVolume);
    hud.setGraphics(graphics);
    hud.setCameraView(cameraView);
    hud.openSettings();
  }

  function closeSettings() {
    if (!settingsOpen) return;
    settingsOpen = false;
    hud.closeSettings();
  }

  document.getElementById('start-btn').addEventListener('click', () => startRace());
  document.getElementById('again-btn').addEventListener('click', () => startRace());
  document.getElementById('menu-btn').addEventListener('click', () => toMenu());

  window.addEventListener('keydown', (e) => {
    if (monitor.summary.open) return;
    const box = document.getElementById('error-box');
    if (box && !box.classList.contains('hidden')) return;
    const tgt = e.target;
    if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'SELECT' || tgt.tagName === 'TEXTAREA' || tgt.isContentEditable)) return;
    if (e.repeat || tgt?.hasAttribute?.('data-screen')) return;
    if (e.code === 'KeyC' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const soloOk = state === 'race' && !paused && !race.finishShown;
      const mpOk = state === 'mp' && mp && mp.phase === 'race' && !paused;
      if (soloOk || mpOk) {
        e.preventDefault();
        cycleCameraView();
      }
      return;
    }
    if (e.code === 'Escape') {
      if (settingsOpen) {
        e.preventDefault();
        closeSettings();
        return;
      }
      if (state === 'race' && !race.finishShown) {
        e.preventDefault();
        if (paused) resumeRace();
        else pauseRace();
      } else if (state === 'mp' && mp && (mp.phase === 'race' || mp.phase === 'countdown')) {
        e.preventDefault();
        if (paused) resumeOnline();
        else pauseOnline();
      }
      return;
    }
    if (e.code !== 'Enter' && e.code !== 'NumpadEnter') return;
    if (settingsOpen) return;
    if (document.body.classList.contains('portrait-lock')) return;
    if (state === 'menu') {
      if (activeSession) return;
      if (hud.elJoin && !hud.elJoin.classList.contains('hidden')) return;
      e.preventDefault();
      startRace();
    } else if (state === 'race' && race.finishShown) {
      e.preventDefault();
      startRace();
    } else if (state === 'race' && paused) {
      e.preventDefault();
      resumeRace();
    } else if (state === 'mp' && paused) {
      e.preventDefault();
      resumeOnline();
    }
  });

  function recovered() {
    audio.onCombat('respawn');
    renderer.combatView?.recovery(car.x, car.z, combat.self);
  }

  // ---- fixed-step race logic
  function stepRace(h) {
    events.length = 0;
    const wasFinished = race.finished;
    if (wasFinished) {
      stepInput.steer = 0;
      stepInput.brake = false;
      stepInput.coast = true;
    } else {
      stepInput.steer = input.state.steer;
      stepInput.brake = input.state.brake;
      stepInput.coast = false;
    }
    if (!car.wrecked) car.step(h, stepInput, track, events);
    if (combat.test && car.updateHealth(h, track) === 'respawned') recovered();

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'wallHit') {
        renderer.onWallHit(ev);
        audio.onWallHit(ev.impact);
      } else if (ev.type === 'driftBoost') {
        renderer.onDriftBoost();
        audio.onDriftBoost();
        if (!wasFinished) hud.toast('BOOST!', true);
      }
    }

    race.step(h, car.prevS, car.s);
    if (combat.test) {
      combat.local.finished = race.finished;
      combat.observe(0, car, race.lapTimes.length, race.started);
      const alive = !car.wrecked;
      combat.step(h, race.raceTime);
      if (alive && car.wrecked) {
        renderer.onWreck(car);
        audio.onWreck();
      }
    }

    for (let i = 0; i < race.events.length; i++) {
      const ev = race.events[i];
      if (ev.type === 'started') {
        hud.toast('LAP 1', false);
      } else if (ev.type === 'lap') {
        audio.onLap(ev.newOverall);
        if (ev.newOverall) hud.toast('NEW BEST LAP! ' + formatTime(ev.time), true);
        else if (ev.newRaceBest) hud.toast('BEST LAP ' + formatTime(ev.time), false);
        else hud.toast('LAP ' + ev.lap + ' · ' + formatTime(ev.time), false);
      } else if (ev.type === 'finished') {
        audio.onFinish();
        hud.toast('FINISH!', true);
      } else if (ev.type === 'bestLap') {
        writeNumber(bestLapKey, ev.value);
      } else if (ev.type === 'finishPanel') {
        releaseWake();
        hud.showFinish(race.totalTime, race.raceBest, race.lapTimes, race.records ? race.bestLap : null);
        monitor.finish();
      }
    }
  }

  function updateHud(now) {
    hudInfo.now = now;
    hudInfo.nitro = pose.nitro;
    hudInfo.drifting = pose.drifting;
    hudInfo.charged = pose.driftTime >= CONFIG.car.driftBoostMinTime;
    hudInfo.braking = pose.braking;
    hudInfo.guard = car.attackProtect > 0;
    hud.update(hudInfo);
  }

  function drawRace(now, dt, mode, frozen) {
    const measure = monitor.stats && !frozen && !paused && !race.finished &&
      (state === 'race' || mp?.phase === 'race');
    const start = measure ? performance.now() : 0;
    renderer.frame(dt, clock, pose, mode);
    if (measure) monitor.sample(now, start, activeSession, combat.test);
    else if (monitor.stats) monitor.breakSample();
  }

  // ---- main loop (fixed 60 Hz physics, interpolated rendering)
  let last = performance.now();
  let clock = 0, lastIdle = -Infinity;
  let wasFrozen = false;

  function frame(now) {
    requestAnimationFrame(frame);
    const gap = now - last;
    let dt = gap / 1000;
    last = now;
    if (!(dt > 0) || dt > CONFIG.physics.maxFrameDt) dt = 0;
    const hidden = document.hidden;
    const portrait = document.body.classList.contains('portrait-lock');
    const realDt = dt;
    activeSession?.checkContinuity(gap);
    let online = state === 'mp';
    const offlineRace = activeSession?.solo;
    const frozen = hidden || portrait || !!activeSession?.hold || ((!online || offlineRace) && paused);
    if (frozen) dt = 0;
    if (offlineRace) soloClock += dt * 1000;

    // Online housekeeping runs on wall time even when the tab is hidden. A
    // guest still connecting from the menu also needs its join timeout ticked.
    if (activeSession && (online || activeSession.phase === 'joining')) {
      updateOnline(activeSession.now());
      online = state === 'mp';
      if (!online) tickJoinProgress(activeSession);
    }
    const mpPhase = mp ? mp.phase : 'lobby';

    // Only throttle idle drawing, after session updates. Leave input, active
    // play (including the online race menu) and heartbeat cadence untouched.
    const racing = online ? mpPhase === 'race' || mpPhase === 'countdown' : state === 'race' && !race.finishShown;
    audio.setAwake(racing && !frozen);
    const unchanged = wasFrozen && frozen && !redraw;
    wasFrozen = frozen;
    if (hidden || portrait || unchanged) return;
    if (!racing && !redraw && now - lastIdle < 1000 / CONFIG.display.idleHz - 1) {
      clock += dt;
      return;
    }
    if (!racing) lastIdle = now;
    redraw = false;

    // Audio: engine / drift / scrape follow the car; silent in menu, pause
    // and when the tab is hidden. Online the race keeps running while the
    // pause/leave menu is open, so the engine stays live.
    const a = audioState;
    if (state === 'race') {
      a.active = !paused && !car.wrecked && !race.finished && !hidden && !portrait;
    } else if (online) {
      a.active = mpPhase === 'race' && !frozen && !car.wrecked && !race.finished;
    } else {
      a.active = false;
    }
    a.speed = pose.speed;
    a.accel = pose.longAccel;
    a.skid = Math.hypot(car.bargeX, car.bargeZ);
    a.nitro = !!pose.nitro;
    a.braking = !!pose.braking;
    a.boosting = !!pose.boosting;
    a.drifting = !!pose.drifting;
    a.slip = pose.slipAngle || 0;
    a.scrape = !!pose.wallContact && Math.abs(pose.speed) > 5;
    audio.update(realDt, a);

    if (state === 'race') {
      accumulator += dt;
      let n = 0;
      while (accumulator >= stepH && n < 8) {
        accumulator -= stepH;
        n++;
        stepRace(stepH);
      }
      if (accumulator > stepH * 2) accumulator = 0; // drop debt after a slow frame
      const alpha = accumulator / stepH;
      car.interpolate(alpha, pose);

      hudInfo.mp = combat.test;
      if (combat.test) {
        pose.health = hudInfo.health = car.health;
        hudInfo.maxHealth = car.maxHealth;
        pose.wrecked = hudInfo.wrecked = car.wrecked;
        pose.respawnTimer = hudInfo.respawnTimer = car.respawnTimer;
        pose.protected = hudInfo.protected = car.protectTimer > 0;
        pose.protectTimer = hudInfo.protectTimer = car.protectTimer;
      }
      hudInfo.lap = race.lap;
      hudInfo.laps = track.lapCount;
      hudInfo.time = race.time;
      hudInfo.bestLap = race.records ? race.bestLap : null;
      hudInfo.lastLap = race.lastLap;
      hudInfo.speedKmh = pose.speedKmh;
      hudInfo.boosting = pose.boosting;
      hudInfo.x = pose.x;
      hudInfo.z = pose.z;
      hudInfo.yaw = pose.yaw;
      updateHud(now);
      drawRace(now, dt, 'race', frozen);
    } else if (online) {
      if (mp && mp.phase === 'race') {
        if (!frozen) {
          accumulator += dt;
          let n = 0;
          while (accumulator >= stepH && n < 8) {
            accumulator -= stepH;
            n++;
            stepOnline(stepH);
            if (!mp || mp.phase !== 'race') break;
          }
          if (accumulator > stepH * 2) accumulator = 0;
        }
        const alpha = frozen ? 1 : Math.min(1, accumulator / stepH);
        car.interpolate(alpha, pose);
        if (activeSession.bots) activeSession.bots.alpha = alpha;
      }
      pose.health = car.health;
      pose.wrecked = car.wrecked;
      pose.protected = car.protectTimer > 0;
      pose.protectTimer = car.protectTimer;
      pose.respawnTimer = car.respawnTimer;

      if (mp && (mp.phase === 'race' || mp.phase === 'countdown')) {
        // Timestamp the latest fixed step, after physics and contact.
        mp.stateAcc += dt;
        const interval = 1 / CONFIG.multiplayer.stateHz;
        if (dt > 0 && mp.stateAcc >= interval) {
          mp.stateAcc = Math.min(mp.stateAcc - interval, interval);
          sendLocalState(activeSession);
        }
        hudInfo.mp = true;
        hudInfo.lap = race.lap;
        hudInfo.laps = track.lapCount;
        hudInfo.time = race.time;
        hudInfo.bestLap = race.records ? race.bestLap : null;
        hudInfo.lastLap = race.lastLap;
        hudInfo.speedKmh = pose.speedKmh;
        hudInfo.boosting = !!pose.boosting;
        hudInfo.x = pose.x;
        hudInfo.z = pose.z;
        hudInfo.yaw = pose.yaw;
        hudInfo.health = car.health;
        hudInfo.maxHealth = car.maxHealth;
        hudInfo.wrecked = car.wrecked;
        hudInfo.respawnTimer = car.respawnTimer;
        hudInfo.protected = car.protectTimer > 0;
        hudInfo.protectTimer = car.protectTimer;
        updateHud(now);
      }
      const rmode = mpPhase === 'lobby' || mpPhase === 'waiting' ? 'idle' : 'race';
      drawRace(now, dt, rmode, frozen);
    } else {
      accumulator = 0;
      renderer.frame(dt, clock, pose, 'idle');
    }
    clock += dt;
  }

  // ---- go
  car.reset(track);
  car.interpolate(0, pose);
  renderer.setCarColor(colour);
  hud.setColour(colour);
  hud.setBest(race.bestLap);
  syncScreen();
  applyCameraView(cameraView, false);
  hud.showMenu();
  renderer.enterMenu(pose);
  state = 'menu';
  last = performance.now();
  requestAnimationFrame(frame);
  // A slow CDN can finish after the fallback timer. A successful boot
  // must not leave a stale loading error intercepting the menu.
  document.getElementById('error-box').classList.add('hidden');
  window.__wrBooted = true;

  const url = new URL(window.location.href);
  const room = consumeRoomCode(url);
  if (room) {
    window.history.replaceState(window.history.state, '', url.href);
    hud.showJoin(room);
    submitJoin();
  }

  // Optional test hook (only with ?debug in the URL).
  if (url.searchParams.has('debug')) {
    window.__wrDebug = { car, track, input, renderer };
  }
}

try {
  boot();
} catch (err) {
  console.error('[Wreck Rush] boot failed', err);
  if (err && err.userFriendly) showError(err.message);
  else showError('Wreck Rush could not start (' + (err && err.message ? err.message : 'unknown error') + '). Try reloading the page.');
}
