// Wreck Rush — bootstrap, game states and the fixed-step loop.

import { CONFIG, VERSION } from './config.js';
import MAP from './maps/neon-loop.js';
import { Track } from './track.js';
import { Car } from './car.js';
import { RaceMode } from './modes/race.js';
import { Input } from './input.js';
import { Hud, formatTime } from './hud.js';
import { Renderer } from './render.js';
import { AudioEngine } from './audio.js';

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
  const track = new Track(MAP.track);
  const car = new Car();

  // Reused per-frame pose (interpolated for rendering).
  const pose = {
    x: 0, z: 0, yaw: 0, speed: 0, speedKmh: 0, steer: 0, drifting: false, driftTime: 0,
    boostTime: 0, boosting: false, braking: false, slip: 0, slipAngle: 0,
    wallContact: 0, wallSide: 0, longAccel: 0, s: 0,
  };

  const steerZone = document.getElementById('steer-zone');
  const brakeButton = document.getElementById('brake-button');
  const input = new Input({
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
    onPause: () => pauseRace(),
    onResume: () => resumeRace(),
    onRestart: () => startRace(),
    onPauseMenu: () => toMenu(),
    onOpenSettings: () => openSettings(),
    onCloseSettings: () => closeSettings(),
    onMusicVolume: (v) => setMusicVolume(v),
    onSfxVolume: (v) => setSoundVolume(v),
    onCameraSelect: (name) => selectCameraView(name),
    onGraphicsSelect: (q) => setGraphics(q),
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

  // ---- persistent bits
  const bestLapKey = CONFIG.storage.bestLapPrefix + MAP.id + '_v' + MAP.trackVersion;
  let colour = readIndex(CONFIG.storage.carColorKey, CONFIG.carColors.length);
  const race = new RaceMode(track, { bestLap: readNumber(bestLapKey) });

  function setColour(index) {
    colour = index;
    renderer.setCarColor(index);
    hud.setColour(index);
    writeRaw(CONFIG.storage.carColorKey, index);
  }

  // ---- graphics quality ('high' default, 'low' for weaker phones)
  let graphics = readString(CONFIG.storage.graphicsKey) === 'low' ? 'low' : 'high';
  renderer.setQuality(graphics);
  hud.setGraphics(graphics);

  function setGraphics(q) {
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

  // ---- camera view (Far / Near / Driver), remembered between visits
  const viewOrder = CONFIG.camera.viewOrder;
  const savedView = readString(CONFIG.storage.cameraViewKey);
  let cameraView = viewOrder.indexOf(savedView) >= 0 ? savedView : 'far';

  function syncCameraBody() {
    document.body.classList.toggle('cam-driver', cameraView === 'driver' && state === 'race');
  }

  function applyCameraView(name, announce) {
    cameraView = CONFIG.camera.views[name] ? name : 'far';
    renderer.setCameraView(cameraView);
    hud.setCameraView(cameraView);
    syncCameraBody();
    if (announce) hud.toast(cameraView.toUpperCase() + ' VIEW', false);
  }

  function cycleCameraView() {
    if (state !== 'race' || paused || race.finishShown) return;
    const next = viewOrder[(viewOrder.indexOf(cameraView) + 1) % viewOrder.length];
    applyCameraView(next, true);
    writeRaw(CONFIG.storage.cameraViewKey, next);
  }

  // Chosen from the settings panel (menu or pause screen).
  function selectCameraView(name) {
    if (!CONFIG.camera.views[name]) return;
    if (state === 'race' && !paused) return;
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

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && wantWake && state === 'race' && !race.finished) requestWake();
  });

  // ---- fullscreen (offered where supported)
  const fsEl = document.documentElement;
  const fsEnabled = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const fsButton = document.getElementById('fullscreen-btn');
  const coarsePointer = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

  function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  function toggleFullscreen() {
    try {
      if (isFullscreen()) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) {
          const p = exit.call(document);
          if (p && p.catch) p.catch(() => {});
        }
      } else {
        const req = fsEl.requestFullscreen || fsEl.webkitRequestFullscreen;
        if (req) {
          const p = req.call(fsEl);
          if (p && p.catch) p.catch(() => {});
        }
      }
    } catch (err) {
      /* fullscreen not available */
    }
  }

  function maybeAutoFullscreen() {
    if (fsEnabled && coarsePointer && !isFullscreen()) toggleFullscreen();
  }

  hud.setFullscreenVisible(fsEnabled);
  if (fsButton) {
    fsButton.addEventListener('click', (e) => {
      e.preventDefault();
      toggleFullscreen();
    });
  }

  function onFullscreenChange() {
    if (fsButton) fsButton.setAttribute('aria-pressed', isFullscreen() ? 'true' : 'false');
    setTimeout(onResize, 80);
  }
  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);

  // ---- viewport / portrait lock
  function onResize() {
    renderer.resize(window.innerWidth, window.innerHeight);
    const portrait = window.innerHeight > window.innerWidth * 1.05;
    document.body.classList.toggle('portrait-lock', portrait);
  }
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', () => setTimeout(onResize, 120));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);

  // ---- state changes
  function resetRace() {
    car.reset(track);
    car.interpolate(0, pose);
    race.reset();
    accumulator = 0;
    input.clear();
  }

  function startRace() {
    if (document.body.classList.contains('portrait-lock')) return;
    paused = false;
    settingsOpen = false;
    resetRace();
    audio.unlock();
    hud.showRace();
    renderer.enterRace(pose);
    state = 'race';
    syncCameraBody();
    requestWake();
    maybeAutoFullscreen();
    maybeShowHint();
  }

  function pauseRace() {
    if (state !== 'race' || paused || race.finished) return;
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

  // ---- settings panel (menu or pause; closing returns to pause during a race)
  function openSettings() {
    if (state !== 'menu' && !(state === 'race' && paused)) return;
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
    if (!document.getElementById('error-box').classList.contains('hidden')) return;
    if (e.repeat) return;
    if (e.code === 'KeyC' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (state === 'race' && !paused && !race.finishShown) {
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
      }
      return;
    }
    if (e.code !== 'Enter' && e.code !== 'NumpadEnter') return;
    if (settingsOpen) return;
    if (document.body.classList.contains('portrait-lock')) return;
    if (state === 'menu') {
      e.preventDefault();
      startRace();
    } else if (state === 'race' && race.finishShown) {
      e.preventDefault();
      startRace();
    } else if (state === 'race' && paused) {
      e.preventDefault();
      resumeRace();
    }
  });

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
    car.step(h, stepInput, track, events);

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
        hud.showFinish(race.totalTime, race.raceBest, race.lapTimes, race.bestLap);
      }
    }
  }

  // ---- main loop (fixed 60 Hz physics, interpolated rendering)
  let last = performance.now();
  let clock = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000;
    last = now;
    if (!(dt > 0) || dt > CONFIG.physics.maxFrameDt) dt = 0;
    const hidden = document.hidden;
    const portrait = document.body.classList.contains('portrait-lock');
    const realDt = dt;
    if (paused || hidden || portrait) dt = 0;

    // Audio: engine / drift / scrape follow the car; silent in menu, pause
    // and when the tab is hidden.
    const a = audioState;
    a.active = state === 'race' && !paused && !race.finished && !hidden && !portrait;
    a.speed = pose.speed;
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

      hudInfo.lap = race.lap;
      hudInfo.laps = track.lapCount;
      hudInfo.time = race.time;
      hudInfo.bestLap = race.bestLap;
      hudInfo.lastLap = race.lastLap;
      hudInfo.speedKmh = pose.speedKmh;
      hudInfo.boosting = pose.boosting;
      hudInfo.x = pose.x;
      hudInfo.z = pose.z;
      hudInfo.yaw = pose.yaw;
      hud.update(hudInfo);
      renderer.frame(dt, clock, pose, 'race');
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
  onResize();
  applyCameraView(cameraView, false);
  hud.showMenu();
  renderer.enterMenu(pose);
  state = 'menu';
  last = performance.now();
  requestAnimationFrame(frame);
  window.__wrBooted = true;

  // Optional test hook (only with ?debug in the URL).
  if (new URLSearchParams(window.location.search).has('debug')) {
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
