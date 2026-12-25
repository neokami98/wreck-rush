// Wreck Rush — bootstrap, game states and the fixed-step loop.

import { CONFIG, VERSION } from './config.js';
import { Track } from './track.js';
import { Car } from './car.js';
import { Input } from './input.js';
import { Hud, formatTime } from './hud.js';
import { Renderer } from './render.js';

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

function boot() {
  const track = new Track();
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
  let bestLap = readNumber(CONFIG.storage.bestLapKey);
  let colour = readIndex(CONFIG.storage.carColorKey, CONFIG.carColors.length);

  function setColour(index) {
    colour = index;
    renderer.setCarColor(index);
    hud.setColour(index);
    writeRaw(CONFIG.storage.carColorKey, index);
  }

  // ---- race state
  let state = 'menu';
  const stepH = CONFIG.physics.step;
  let accumulator = 0;
  let raceTime = 0;
  let lapStart = 0;
  let raceStartTime = 0;
  let started = false;
  let nextCp = 1;
  let lap = 1;
  let lapTimes = [];
  let raceBest = null;
  let lastLap = null;
  let finished = false;
  let finishShown = false;
  let finishTimer = 0;
  let totalTime = 0;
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
    if (!document.hidden && wantWake && state === 'race' && !finished) requestWake();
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
    raceTime = 0;
    lapStart = 0;
    raceStartTime = 0;
    started = false;
    nextCp = 1;
    lap = 1;
    lapTimes = [];
    raceBest = null;
    lastLap = null;
    finished = false;
    finishShown = false;
    finishTimer = 0;
    totalTime = 0;
    accumulator = 0;
    input.clear();
  }

  function startRace() {
    if (document.body.classList.contains('portrait-lock')) return;
    resetRace();
    hud.showRace();
    renderer.enterRace(pose);
    state = 'race';
    requestWake();
    maybeAutoFullscreen();
  }

  function toMenu() {
    releaseWake();
    resetRace();
    renderer.enterMenu(pose);
    hud.setBest(bestLap);
    hud.showMenu();
    state = 'menu';
    input.clear();
  }

  document.getElementById('start-btn').addEventListener('click', () => startRace());
  document.getElementById('again-btn').addEventListener('click', () => startRace());
  document.getElementById('menu-btn').addEventListener('click', () => toMenu());

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Enter' && e.code !== 'NumpadEnter') return;
    if (e.repeat) return;
    if (!document.getElementById('error-box').classList.contains('hidden')) return;
    if (document.body.classList.contains('portrait-lock')) return;
    if (state === 'menu') {
      e.preventDefault();
      startRace();
    } else if (state === 'race' && finishShown) {
      e.preventDefault();
      startRace();
    }
  });

  // ---- fixed-step race logic
  function stepRace(h) {
    events.length = 0;
    if (finished) {
      stepInput.steer = 0;
      stepInput.brake = false;
      stepInput.coast = true;
    } else {
      stepInput.steer = input.state.steer;
      stepInput.brake = input.state.brake;
      stepInput.coast = false;
    }
    car.step(h, stepInput, track, events);
    raceTime += h;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'wallHit') {
        renderer.onWallHit(ev);
      } else if (ev.type === 'driftBoost') {
        renderer.onDriftBoost();
        if (!finished) hud.toast('BOOST!', true);
      }
    }

    if (finished) {
      if (!finishShown) {
        finishTimer -= h;
        if (finishTimer <= 0) {
          finishShown = true;
          releaseWake();
          hud.showFinish(totalTime, raceBest, lapTimes);
        }
      }
      return;
    }

    // Ordered checkpoints: the car has to pass each one going forward.
    const prevS = car.prevS;
    const curS = car.s;

    if (!started) {
      if (track.crossedForward(prevS, curS, 0)) {
        started = true;
        lapStart = raceTime;
        raceStartTime = raceTime;
        nextCp = 1;
        lap = 1;
        hud.toast('LAP 1', false);
      }
      return;
    }

    const N = track.checkpointCount;
    const target = nextCp < N ? (nextCp * track.length) / N : 0;
    if (!track.crossedForward(prevS, curS, target)) return;
    if (nextCp < N) {
      nextCp++;
      return;
    }

    // Lap complete.
    const t = raceTime - lapStart;
    lapTimes.push(t);
    lastLap = t;
    const newOverall = bestLap == null || t < bestLap;
    const newRaceBest = raceBest == null || t < raceBest;
    if (newRaceBest) raceBest = t;
    if (newOverall) {
      bestLap = t;
      writeNumber(CONFIG.storage.bestLapKey, bestLap);
    }
    lapStart = raceTime;
    nextCp = 1;

    if (lapTimes.length >= track.lapCount) {
      finished = true;
      finishShown = false;
      finishTimer = 1.2;
      totalTime = raceTime - raceStartTime;
      hud.toast('FINISH!', true);
    } else {
      lap++;
      if (newOverall) hud.toast('NEW BEST LAP! ' + formatTime(t), true);
      else if (newRaceBest) hud.toast('BEST LAP ' + formatTime(t), false);
      else hud.toast('LAP ' + (lap - 1) + ' · ' + formatTime(t), false);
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
    if (document.hidden || document.body.classList.contains('portrait-lock')) dt = 0;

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

      hudInfo.lap = lap;
      hudInfo.laps = track.lapCount;
      hudInfo.time = finished ? totalTime : started ? raceTime - lapStart : 0;
      hudInfo.bestLap = bestLap;
      hudInfo.lastLap = lastLap;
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
  hud.setBest(bestLap);
  onResize();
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
