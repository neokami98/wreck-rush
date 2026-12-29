// Wreck Rush — every tunable number lives here.

export const VERSION = '0.6.5';

export const CONFIG = {
  display: { idleHz: 20, mapHz: 30, statusMs: 2800, compactHeight: 350 },
  monitor: {
    capacity: 32768,         // 128 KiB, percentiles over latest active intervals
    refreshMs: 1000,
    longMs: 25,
    severeMs: 50,
  },
  physics: {
    step: 1 / 60,        // fixed physics tick (60 Hz)
    maxFrameDt: 0.25,    // longer frames (tab switches, stalls) are skipped
  },

  car: {
    // Auto-throttle
    topSpeed: 36,             // m/s (~130 km/h); Round 2 rebalance (v0.4-v0.6.0 were 39.6)
    accel: 19,                // m/s^2 at standstill, tapers near top speed
    brakeDecel: 32,           // m/s^2 when braking without steering
    reverseMaxSpeed: 9,       // m/s
    reverseAccel: 16,         // m/s^2
    reverseEnterSpeed: 1.2,   // below this forward speed, brake starts stopping the car
    reverseDelay: 0.25,       // seconds held at standstill before reverse engages
    coastDecel: 7,            // m/s^2 when coasting (after the finish line)
    overspeedDecel: 14,       // m/s^2 bleed-off above the current speed cap

    // Steering
    steerRate: 7.5,           // steering input build-up per second
    steerReturn: 10,          // steering recentre per second
    turnRate: 2.2,            // rad/s at full lock at low speed
    turnFalloff: 0.3,         // share of turn rate lost at top speed
    turnFullSpeed: 6,         // m/s at which full turn rate is available

    // Grip and drift
    grip: 12,                 // how fast travel direction follows heading (1/s)
    driftGrip: 4.8,           // same, while drifting (lower = wider slide)
    driftTurnMul: 1.42,       // extra steering lock while drifting
    driftSteerEnter: 0.18,    // minimum steering to start a drift
    driftSteerExit: 0.08,     // drift ends below this steering
    driftMinSpeed: 9,         // m/s needed to start and hold a drift
    driftThrottle: 0.65,      // share of engine power kept while drifting
    driftDrag: 7,             // speed scrub (m/s^2) at a full-slip drift
    driftFullSlip: 0.6,       // slip angle (rad, ~34 deg) that counts as full slip

    // Drift mini-boost (reward for a clean drift)
    driftBoostMinTime: 0.55,  // seconds of drift needed to earn the boost
    driftBoostTime: 0.7,      // boost duration in seconds
    driftBoostSpeed: 11.9,    // extra top speed while boosting (m/s): cap ~30% above topSpeed
    driftBoostAccel: 14,      // extra acceleration while boosting (m/s^2)

    // Walls (slide, never stop dead)
    halfWidth: 0.95,          // collision half-width of the car (m)
    wallScrub: 0.5,           // share of head-on impact speed scrubbed off the slide
    wallMinSpeedKeep: 0.7,    // hard hits never scrub below this share of sliding speed
    wallAlignRate: 9,         // how quickly the nose is pulled along the wall (1/s)
    wallHitSpeed: 2.2,        // normal impact speed (m/s) that counts as a hit
    wallScrapeDrag: 12,       // m/s^2 bled off while scraping a wall at speed
    wallScrapeMinSpeed: 12,   // scrape drag fades below this speed so walls never stop the car dead
    bargeDecay: 5.5,          // 1/s decay of attack velocity, independent of tyre grip
  },

  camera: {
    fov: 62,
    maxFov: 90,
    boostFovAdd: 7,           // stronger drift-boost FOV kick (v0.3 was 3)
    driftFovAdd: 1.5,
    near: 0.3,
    far: 1600,
    // Keep the persisted Far and Near keys for Standard and Close.
    viewOrder: ['far', 'near', 'wide', 'driver'],
    followShare: .62, cornerLead: .19, driftFollow: .48, railInset: .8,
    loadFov: 2.2, nitroFov: 2, sideDecay: 9,
    views: {
      // Current chase view.
      far: {
        distance: 6.6, height: 2.8, lookAhead: 4.2, lookHeight: 1.05,
        label: 'Standard Chase', fov: 62, fovMax: 78,
      },
      // Clearly closer chase view; the car sits lower and the road ahead stays open.
      near: {
        distance: 5.05, height: 2.05, lookAhead: 5.4, lookHeight: .76,
        label: 'Close Chase', fov: 64, fovMax: 76,
      },
      wide: {
        distance: 9.4, height: 4.1, lookAhead: 5.8, lookHeight: 1.15,
        label: 'Wide Chase', fov: 68, fovMax: 84,
      },
      // Behind the steering wheel. Offsets are in car space (metres):
      // full-width dashboard along the bottom, bonnet ahead, low wheel.
      // Horizontal FOV is kept constant across screen shapes so the cockpit
      // layout stays stable and clear of the touch controls.
      driver: {
        label: 'Driver',
        eyeY: 1.33, eyeZ: -0.58, lookAhead: 14, lookDrop: 0.4,
        hFov: 96, hFovSpeedAdd: 8, boostFovAdd: 6.5, driftFovAdd: 1,
        yawFollow: 18, fovStiffness: 3.5, shakeScale: 0.28, shakeMax: 0.045,
      },
    },
    posStiffness: 7.5,
    lookStiffness: 11,
    fovStiffness: 4.5,
    reverseDistanceAdd: 1.5,
    idleRadius: 10.5,
    idleHeight: 3.1,
    idleSpeed: 0.22,
    shakeDecay: 7,
    shakeMax: 0.35,
  },

  // Web Audio synth levels (no audio files). Sliders scale the music and
  // effects buses from 0 (off) to 1. Music is balanced to stay clearly
  // audible at full speed, above the lowered engine, drift and scrape.
  audio: {
    master: 0.85,
    voices: 36, remoteVoices: 14, brakeGain: .033, overrunGain: .012, pan: .72,
    musicLevel: 0.5,         // music bus (v0.3 was 0.17)
    sfxLevel: 0.9,
    engineMinHz: 52,
    engineMaxHz: 168,
    engineGainIdle: 0.02,
    engineGainMax: 0.05,     // v0.3 was 0.1
    driftGain: 0.075,        // v0.3 was 0.15
    windGain: .058, engineLoadHz: 14, skidGain: .066,
    scrapeGain: 0.06,        // v0.3 was 0.12
    boostGain: 0.24,
    hitGain: 0.22,
    chimeGain: 0.2,
    bumpGain: 0.3,          // car-to-car hits (v0.5)
    wreckGain: 0.34,
    countdownGain: 0.15,
    bpm: 122,
  },

  // Racing combat. Distances in metres and durations in seconds unless specified.
  combat: {
    slots: 3, pickupRadius: 2.35, refill: 3, swipePx: 28,
    pickupIconScale: 5.2,      // world size of pickup badges (readable from 100 m)
    pickupIconHeight: 2.9, pickupRingScale: 2.0,
    shieldSeconds: 5, warningSeconds: 1.4, warningWidth: 4, warningHold: 0.35, vibrationMs: 65,
    hitHold: 1,                // slowed speed cap hold after a normal hit
    // Lateral kick (m/s), longitudinal transfer, slip (radians) and feedback.
    reaction: {
      missile:   { kick: 15, transfer: 8, slip: .18, lift: .09, pitch: .115, roll: .16, shake: .16, buzz: 85 },
      bolts:     { kick: 3, transfer: 2, slip: .045, lift: .025, pitch: .044, roll: .05, shake: .042, buzz: 14 },
      mine:      { kick: 18, transfer: 9, slip: .22, lift: .32, pitch: .15, roll: .19, shake: .18, buzz: 105 },
      shockwave: { slip: .16, lift: .065, pitch: .065, roll: .23, shake: .12, buzz: 55 },
      storm:     { kick: 4, transfer: 3, slip: .08, lift: .04, pitch: .06, roll: .09, shake: .065, buzz: 38 },
    },
    minGlance: .46, maxSlip: .62, rearTransfer: .32,
    fx: {
      bursts: 22, shards: 7, duration: .46, suspension: .56, message: .85,
      flareTime: .21, beamCount: 192, smokeCount: 5, wakeLength: 12,
      blockBuzz: 28, launchBuzz: 20, sparkCount: 26, lowShare: .3,
    },
    poolSize: 96, reportGrace: 1.5,
    nitro: { time: 2, speed: 17, accel: 16 },
    repair: { heal: 50 },
    missile: { damage: 35, slow: 0.4, protect: 1.5, speed: 75, radius: 1.85, lifetime: 70, seekRange: 38, lateralSpeed: 30 },
    bolts: { damage: 15, count: 3, slow: 0.15, speed: 70, radius: 1.7, lifetime: 1.6 },
    mine: { damage: 40, slow: 0.6, protect: 1.5, lifetime: 30, radius: 1.85, drop: 3.5, throw: 28, flight: 0.46, height: 4 },
    shockwave: { damage: 15, slow: 0.25, radius: 10, active: 0.18, shoveSpeed: 48 },
    storm: {
      damage: 25, slow: 0.4, hold: 2, protect: 1.5, warning: 1.2, active: 0.3,
      count: 3, poolSize: 16, laneShare: 0.58, radiusShare: 0.19, minRadius: 1.2,
      minLead: 14, maxLead: 58, warnRange: 130,
    },
    catchUp: { maxShare: 0.1, zeroWithin: 25, fullAt: 150 },
    interceptRadius: 1.45, drawDistance: 180, effectGain: 0.16, soundRange: 55,
    targets: [
      { start: 65, speed: 19, lane: 0 },
      { start: 124, speed: 22, lane: -3 },
      { start: 224, speed: 24, lane: 3 },
    ],
  },

  racing: {
    target: 6, // Total grid with AI. Human connection slots stay reserved.
    // Steering runs at 60 Hz. Plan route, passing and tactics less often.
    skills: {
      easy:   { think: 0.32, pace: 0.78, precision: 1.6, cut: 0.25, drift: 0.32, use: 0.54 },
      medium: { think: 0.19, pace: 0.91, precision: 0.8, cut: 0.66, drift: 0.70, use: 0.80 },
      hard:   { think: 0.10, pace: 1.00, precision: 0.3, cut: 0.91, drift: 0.95, use: 0.96 },
    },
    lookTime: 0.44, minLook: 9, turnGain: 3.2, laneRate: 8,
    lineRange: 48, trafficRange: 26, passWidth: 3.5, defendRange: 15,
    hazardRange: 42, boltRange: 45, counterRange: 30, fireGap: 0.32,
    cornerAngle: 0.34, driftAngle: 0.26, straightAngle: 0.24,
    names: ['Flux', 'Kite', 'Vega', 'Sparks', 'Echo'],
    colours: [
      { body: 0x995aff, accent: 0xf1dfff, glow: 0xb895ff },
      { body: 0xff334d, accent: 0xffe8cd, glow: 0xff5264 },
      { body: 0x36f5a3, accent: 0xe0fff0, glow: 0x48ffb0 },
      { body: 0xffdf38, accent: 0xffffdd, glow: 0xffef60 },
      { body: 0x527aff, accent: 0xdeeaff, glow: 0x759dff },
    ],
  },

  multiplayer: {
    maxPlayers: 4,
    codeLength: 4,
    codeAlphabet: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', // no 0/O/1/I/L
    peerPrefix: 'wreckrush-neon-', // app prefix on the PeerJS id: prefix + code
    // Direct WebRTC only. PeerJS Cloud still brokers signalling.
    ice: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
      ],
      sdpSemantics: 'unified-plan',
    },
    joinTimeoutMs: 20000,      // per-attempt join wait (3 attempts = 60 s total)
    joinAttempts: 3,           // automatic join attempts
    silentMs: 10000,           // race timeout, otherwise mark Away and resume
    stallMs: 1800,             // stop an unsynchronised online simulation
    resumeLeadMs: 1500,        // future host-clock barrier for all owners
    maxHoldSkew: 2,            // maximum difference in simulated ticks
    retryMs: 1000,             // initial signalling / rejoin backoff
    retryMaxMs: 12000,
    pingMs: 900,               // fast channel round-trip probes
    pingWeight: 0.2,
    clockSlewMs: 3,            // max in-race offset adjustment per sync
    rosterMs: 1000,            // roster / ping refresh
    countdown: 3,              // synced 3-2-1
    countdownLeadMs: 350,      // delivery margin before the "3" appears
    stateHz: 25,               // car states per second (20-30) on the fast channel
    progressHz: 8,             // race progress packets per second
    maxExtrapolation: 0.52,    // seconds, includes both guest-to-host legs
    minExtrapolation: 0.18,
    correctionMs: 55,          // exponential correction time, increased with jitter
    snapDistance: 12,          // metres
    statsMs: 500,
    routeMs: 5000,
    finishGrace: 30,           // seconds after the winner before the race ends
    standingsMs: 220,          // host position broadcast interval
    grid: {
      back: 9,                 // front row distance behind the start line (m)
      rowSpacing: 5.6,         // rear row sits this far further back (m)
      side: 2.8,               // lateral offset from the centreline (m)
    },
    // Car-to-car contact. Two collision circles per car.
    bump: {
      radius: 1.02,            // collision circle radius (m)
      circleOffset: 0.95,      // front / rear circle offset along heading (m)
      pushShare: 0.5,          // share of overlap pushed out per step
      maxPushPerStep: 0.2,     // position fix cap per 60 Hz step (no teleporting)
      impulseShare: 0.78,      // closing speed converted to knockback
      maxImpulse: 18,          // m/s
      impulseTime: 0.15,       // seconds
      impulseDrag: 3.6,        // lateral recovery per second after impact
      glance: 0.42,            // sideways component of a rear-end ram
      releaseGap: 0.45,        // separation beyond contact before rearming
      railBounce: 0.38,
      bodyHalfLength: 2.06,
      bodyHalfWidth: 1.04,
      railMargin: 0.14,        // curvature clearance
      tangentKeep: 0.35,       // minimum slide before scrub on a square strike
      solidSpeed: 5,           // closing speed (m/s) for a solid hit
      hardSpeed: 12,           // closing speed (m/s) for a hard high-speed ram
      rammerMargin: 0.6,       // m/s; closer than this = head-on (both rammers)
      rammerMarginShare: 0.08,
      victimSolidDamage: 4,    // solid hit: car that was hit
      rammerSolidDamage: 0,    // solid hit: rammer
      victimHardDamage: 10,    // hard ram: car that was hit
      rammerHardDamage: 5,     // hard ram: rammer
      pairCooldown: 1.0,       // same pair can damage at most once per second
      noDamageSeconds: 3.0,    // no damage in the first 3 s of the race
      fxSpeed: 2.2,            // closing speed that makes sparks / impact sound
      fxCooldown: 0.3,         // ignore a delayed echo after a predicted separation
    },
    health: {
      max: 100,
      low: 30,                 // below this: smoke
      wreckRespawn: 3.0,       // seconds wrecked before respawning on track
      protection: 2.0,         // seconds of flashing protection after respawn
    },
  },

  // Speed streaks near the screen edges only: a few faint ones near base top
  // speed, a full burst during drift boost. Never across the road centre/car.
  speedFx: {
    streakCount: 36,         // total pool; the first streakNormal show at normal speed
    streakNormal: 7,         // few streaks near base top speed
    normalMinShare: 0.82,    // share of topSpeed where the first streaks fade in
    streakOpacity: 0.62,     // boost streak brightness
    normalOpacity: 0.42,     // normal-speed streak brightness
    streakInner: 0.86,       // band start (share of distance from centre to edge)
    streakOuter: 1.18,       // band end (streaks restart past the corner)
    streakLengthMin: 0.06,   // radial length in half-screen units
    streakLengthMax: 0.13,
    streakThickness: 0.0038,
    nitroRate: 1.24, brakingFov: 1.4,
    streakSpeed: 1.5,        // outward cycles per second
  },

  render: {
    // Graphics quality: Low lowers the pixel ratio, hides scenery and effects.
    maxPixelRatio: 2,
    lowPixelRatio: 1,
    fogNear: 150,
    fogFar: 620,
    edgeLineWidth: 0.3,
    wallHeight: 0.95,
    wallOffset: 0.28,     // how far outside the road edge the barrier sits
    postSpacing: 12,      // metres between neon marker posts
    postOffset: 2.4,      // metres outside the road edge
    skyRadius: 1000,
    sunElevation: 0.075,
    sunAzimuth: [-0.78, -0.62], // direction of the low sun (x, z)
    // Shortcut guidance (metres / seconds at top speed).
    shortcutSignLead: 138,    // warning gantry this far before the fork (3.83 s at 36 m/s)
    shortcutArrowLead: 120,   // road arrows start this far before the fork (3.33 s)
    shortcutArrowEvery: 9,
    shortcutRoadFade: 16,     // metallic road tint fades in/out over this length at the mouths
    shortcutGateInset: 48,    // lit entrance gate sits this far along the shortcut (clear of the main road)
  },

  colors: {
    skyTop: 0x070316,
    skyMid: 0x2b0c57,
    skyHorizon: 0xff5f8a,
    skyHorizonWarm: 0xffa14a,
    skyGround: 0x1a0836,
    fog: 0x3a1258,
    sunCore: 0xffd27a,
    sunEdge: 0xff4f8f,
    moon: 0xa9c8ff,
    ground: 0x120826,
    gridLine: 0x34195c,
    road: 0x191030,
    roadLine: 0x8f7bff,
    roadEdgeLeft: 0x14f1ff,
    roadEdgeRight: 0xff2bd6,
    shortcutEdge: 0xffd23d,
    wall: 0x241442,
    wallRailLeft: 0x14f1ff,
    wallRailRight: 0xff2bd6,
    gantry: 0x1c1038,
    postA: 0x19f4ff,
    postB: 0xff2bd6,
    postC: 0xc6ff3d,
    crystalA: 0x19f4ff,
    crystalB: 0xff2bd6,
    tower: 0x1d1138,
    towerNeon: [0x19f4ff, 0xff2bd6, 0xffd23d],
    mountain: 0x160b30,
    hemiSky: 0x8a6bff,
    hemiGround: 0x2a0f3f,
    warmLight: 0xff8b6b,
    coolLight: 0x4d7dff,
    sparkDrift: 0x4ff6ff,
    sparkDriftBoost: 0xffd23d,
    sparkWall: 0xffb347,
    streak: [0xffffff, 0x8df9ff, 0xa98bff, 0xff2bd6],
  },

  // 1 car, 4 colours. Order matches the swatches in the menu.
  carColors: [
    { name: 'Cyan Storm',   body: 0x18d9ff, accent: 0xe8fdff, glow: 0x14f1ff },
    { name: 'Magenta Mayhem', body: 0xff2bd6, accent: 0xffe3fb, glow: 0xff2bd6 },
    { name: 'Volt Lime',    body: 0xb8ff2e, accent: 0xf4ffd6, glow: 0xc6ff3d },
    { name: 'Sunset Orange', body: 0xff7a2b, accent: 0xfff0dc, glow: 0xffb03d },
  ],

  storage: {
    splitKey: 'wr_split_fire_v1', largeKey: 'wr_large_pads_v1', opacityKey: 'wr_pad_opacity_v1',
    bestLapPrefix: 'wr_best_lap_', // + map id + '_v' + map trackVersion
    carColorKey: 'wr_car_color_v1',
    cameraViewKey: 'wr_camera_view_v1',
    shakeKey: 'wr_shake_v1',
    motionKey: 'wr_motion_v1',
    musicVolKey: 'wr_music_vol_v1',
    sfxVolKey: 'wr_sfx_vol_v1',
    graphicsKey: 'wr_graphics_v1',
    legacyMusicKey: 'wr_music_on_v1', // v0.3 on/off toggles, read once to migrate
    legacySoundKey: 'wr_sound_on_v1',
    hintSeenKey: 'wr_hint_seen_v1',
    netStatsKey: 'wr_net_stats_v1',
    nicknameKey: 'wr_nickname_v1',
  },
};

export default CONFIG;

// IDs below maxPlayers are always human, including late joiners. Area hits
// use one bit per address. Reject unsupported configurations at startup.
export const RACER_IDS = CONFIG.multiplayer.maxPlayers + CONFIG.racing.target - 1;
if (RACER_IDS > 32 || CONFIG.racing.target < CONFIG.multiplayer.maxPlayers) {
  throw new RangeError('Grid must fit human slots and 32-bit combat masks');
}

export function racerColour(index) {
  return CONFIG.carColors[index] || CONFIG.racing.colours[(index - CONFIG.carColors.length)
    % CONFIG.racing.colours.length] || CONFIG.carColors[0];
}
