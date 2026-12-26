// Wreck Rush — every tunable number lives here.

export const VERSION = '0.4.0';

export const CONFIG = {
  physics: {
    step: 1 / 60,        // fixed physics tick (60 Hz)
    maxFrameDt: 0.25,    // longer frames (tab switches, stalls) are skipped
  },

  car: {
    // Auto-throttle
    topSpeed: 39.6,           // m/s (~143 km/h); v0.3 was 36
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
  },

  camera: {
    fov: 62,
    maxFov: 90,
    boostFovAdd: 7,           // stronger drift-boost FOV kick (v0.3 was 3)
    driftFovAdd: 1.5,
    near: 0.3,
    far: 1600,
    viewOrder: ['far', 'near', 'driver'],
    views: {
      // Current chase view.
      far: {
        distance: 6.6, height: 2.8, lookAhead: 4.2, lookHeight: 1.05,
        fov: 62, fovMax: 90,
      },
      // Clearly closer chase view; the car sits lower and the road ahead stays open.
      near: {
        distance: 4.15, height: 1.95, lookAhead: 5.4, lookHeight: 0.95,
        fov: 64, fovMax: 88,
      },
      // Behind the steering wheel. Offsets are in car space (metres):
      // full-width dashboard along the bottom, bonnet ahead, low wheel.
      // Horizontal FOV is kept constant across screen shapes so the cockpit
      // layout stays stable and clear of the touch controls.
      driver: {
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
    musicLevel: 0.5,         // music bus (v0.3 was 0.17)
    sfxLevel: 0.9,
    engineMinHz: 52,
    engineMaxHz: 168,
    engineGainIdle: 0.02,
    engineGainMax: 0.05,     // v0.3 was 0.1
    driftGain: 0.075,        // v0.3 was 0.15
    scrapeGain: 0.06,        // v0.3 was 0.12
    boostGain: 0.24,
    hitGain: 0.22,
    chimeGain: 0.2,
    bpm: 122,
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
    shortcutSignLead: 138,    // warning gantry this far before the fork (3.48 s at 39.6 m/s)
    shortcutArrowLead: 120,   // road arrows start this far before the fork (3.03 s)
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
    bestLapPrefix: 'wr_best_lap_', // + map id + '_v' + map trackVersion
    carColorKey: 'wr_car_color_v1',
    cameraViewKey: 'wr_camera_view_v1',
    musicVolKey: 'wr_music_vol_v1',
    sfxVolKey: 'wr_sfx_vol_v1',
    graphicsKey: 'wr_graphics_v1',
    legacyMusicKey: 'wr_music_on_v1', // v0.3 on/off toggles, read once to migrate
    legacySoundKey: 'wr_sound_on_v1',
    hintSeenKey: 'wr_hint_seen_v1',
  },
};

export default CONFIG;
