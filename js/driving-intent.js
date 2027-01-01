// Isolated default-Car stages 1–6. Keep expression order in sync with car.js.
// A proposal has no spatial authority, including when it fits the adapter domain.
import { CONFIG } from './config.js';

const P = Object.freeze({...CONFIG.car});
const B = Object.freeze({...CONFIG.multiplayer.bump});
const burstConfig = Object.freeze({...CONFIG.combat.nitro});
const h = CONFIG.physics.step;
const catchMax = CONFIG.combat.catchUp.maxShare;
const maxSpeed = P.topSpeed * (1 + catchMax)
  + Math.max(P.driftBoostSpeed, burstConfig.speed) + CONFIG.combat.shockwave.shoveSpeed;
const maxRate = P.turnRate * P.driftTurnMul;
const timers = ['driftTime','boostTime','nitroTime','slowTime','attackProtect',
  'kickTime','railRecovery','stillTime'];
const numbers = ['yaw','travel','speed','steer','slowShare','catchUpShare','bargeX','bargeZ',
  'kickX','kickZ','pendingX','pendingZ','pendingSpeed','longAccel',...timers];
const flags = ['wrecked','drifting','braking','coasting','reverseHeld'];
const controls = ['steer','brake','coast'];
const tangent = ['tx','tz'];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Shortest signed angle from a to b.
function angleDelta(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function wrapped(yaw) {
  const angle = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  return angle === Math.PI ? -Math.PI : angle;
}

function buffer() {
  const next = {};
  for (const k of numbers) next[k] = 0;
  for (const k of flags) next[k] = false;
  const out = {vx:0, vz:0, heading:0, delta:0, yawRate:0, domain:null, driftBoost:false};
  Object.defineProperty(out, 'next', {value:Object.seal(next), enumerable:true});
  return Object.seal(out);
}

// Plain, own data only. Never call a getter to validate an input.
function plain(obj) {
  if (obj === null || typeof obj !== 'object') return false;
  const proto = Object.getPrototypeOf(obj);
  return proto === null || proto === Object.prototype;
}

function shape(obj, keys) {
  if (!plain(obj)) return false;
  for (const key of Reflect.ownKeys(obj)) {
    if (!keys.includes(key) || !Object.hasOwn(Object.getOwnPropertyDescriptor(obj,key),'value')) return false;
  }
  return true;
}

function valid(s) {
  for (const k of numbers) if (!Number.isFinite(s[k])) return false;
  for (const k of timers) if (s[k] < 0) return false;
  return Math.abs(s.steer) <= 1 && s.slowShare >= 0 && s.slowShare <= 1 &&
    s.catchUpShare >= 0 && s.catchUpShare <= catchMax;
}

function stage(s, steer, brake, coast, dt, context, out) {
  const before = s.yaw;
  out.driftBoost = false;
  if (s.slowTime > 0) {
    s.slowTime = Math.max(0, s.slowTime - dt);
    if (s.slowTime === 0) s.slowShare = 0;
  }
  if (s.attackProtect > 0) s.attackProtect = Math.max(0, s.attackProtect - dt);

  // 1. Smooth steering toward the target.
  const target = clamp(steer || 0, -1, 1);
  const dSteer = target - s.steer;
  if (dSteer !== 0) {
    const towardOrAway = target * s.steer < 0 || Math.abs(target) > Math.abs(s.steer);
    const maxStep = (towardOrAway ? P.steerRate : P.steerReturn) * dt;
    s.steer += clamp(dSteer, -maxStep, maxStep);
  }

  let speed = s.speed;
  const brakeHeld = brake;
  const absSteer = Math.abs(s.steer);
  const slipBefore = angleDelta(s.travel, s.yaw); // + = nose left of travel

  // 2. Drift state machine (hysteresis on steering).
  if (brakeHeld && speed > P.driftMinSpeed && absSteer > P.driftSteerEnter) {
    s.drifting = true;
    s.driftTime += dt;
  } else if (s.drifting) {
    if (!brakeHeld || speed < P.driftMinSpeed || absSteer < P.driftSteerExit) {
      s.drifting = false;
      if (s.driftTime >= P.driftBoostMinTime) {
        s.boostTime = P.driftBoostTime;
        out.driftBoost = true;
      }
      s.driftTime = 0;
    } else {
      s.driftTime += dt;
    }
  }
  const boosting = s.boostTime > 0;
  const nitro = s.nitroTime > 0;
  const top = P.topSpeed * (1 + (s.catchUpShare || 0));
  // Bursts do not stack: the faster burst sets the cap. Hit slowdown
  // scales whichever cap is active, then fades after its hold.
  let cap = top;
  if (boosting) cap = top + P.driftBoostSpeed;
  if (nitro) cap = Math.max(cap, top + burstConfig.speed);
  cap *= Math.max(0, 1 - (s.slowShare || 0));

  // 3. Longitudinal acceleration.
  let accel = 0;
  let holdStill = false;
  s.braking = false;
  s.coasting = coast;
  if (brakeHeld) {
    if (speed > P.reverseEnterSpeed) {
      s.braking = true;
      s.reverseHeld = false;
      s.stillTime = 0;
      if (s.drifting) {
        const ratio = clamp(speed / P.topSpeed, 0, 1);
        const drag = P.driftDrag * clamp(Math.abs(slipBefore) / P.driftFullSlip, 0, 1);
        accel = P.accel * (1 - ratio * ratio) * P.driftThrottle - drag;
      } else {
        accel = -P.brakeDecel;
      }
    } else if (speed > 0) {
      // Rolling slowly forward: finish the stop first.
      accel = -P.brakeDecel;
      s.reverseHeld = false;
      s.stillTime = 0;
    } else {
      // At a standstill with brake held: wait a beat, then reverse.
      if (!s.reverseHeld) {
        s.stillTime += dt;
        if (s.stillTime >= P.reverseDelay) s.reverseHeld = true;
      }
      if (s.reverseHeld) {
        if (speed > -P.reverseMaxSpeed) accel = -P.reverseAccel;
      } else {
        holdStill = true;
      }
    }
  } else {
    s.reverseHeld = false;
    s.stillTime = 0;
    if (s.coasting) {
      accel = speed > 0 ? -P.coastDecel : speed < 0 ? P.coastDecel : 0;
    } else if (speed < 0) {
      accel = P.brakeDecel; // let go of brake while reversing: snap back to forward
    } else if (speed < cap) {
      const ratio = speed / cap;
      let a = P.accel * (1 - ratio * ratio);
      if (s.drifting) {
        const drag = P.driftDrag * clamp(Math.abs(slipBefore) / P.driftFullSlip, 0, 1);
        a = a * P.driftThrottle - drag;
      } else {
        let burst = boosting ? P.driftBoostAccel : 0;
        if (nitro) burst = Math.max(burst, burstConfig.accel);
        a += burst;
      }
      accel = a;
    } else {
      accel = -P.overspeedDecel;
    }
  }
  s.longAccel = accel;

  let newSpeed = holdStill ? 0 : speed + accel * dt;
  if (accel > 0 && speed <= cap && newSpeed > cap) newSpeed = cap;
  if (brakeHeld && !s.reverseHeld && newSpeed < 0) newSpeed = 0;
  if (brakeHeld && !s.drifting && speed > -P.reverseMaxSpeed && newSpeed < -P.reverseMaxSpeed) {
    newSpeed = -P.reverseMaxSpeed;
  }
  if (s.coasting && newSpeed * speed < 0) newSpeed = 0;
  speed = newSpeed;

  // Boost timer ticks down unless we are drifting (a drift keeps it in reserve).
  if (boosting && !s.drifting) {
    s.boostTime = Math.max(0, s.boostTime - dt);
  }
  // Nitro always runs its 2 s burst.
  if (s.nitroTime > 0) s.nitroTime = Math.max(0, s.nitroTime - dt);

  // 4. Steering rotates the nose. Positive input = right; right turns
  //    decrease yaw in this coordinate convention.
  const speedAbs = Math.abs(speed);
  const dir = speed >= 0 ? 1 : -1;
  const blend = clamp(speedAbs / P.turnFullSpeed, 0, 1);
  let turn = P.turnRate * (1 - P.turnFalloff * clamp(speedAbs / P.topSpeed, 0, 1));
  if (s.drifting) turn *= P.driftTurnMul;
  const yawRate = -s.steer * turn * blend * dir;
  s.yaw += yawRate * dt;
  // A square strike can lift us off the wall with the nose still pointing
  // into it. Finish that alignment briefly while the rebound clears it.
  if (s.railRecovery > 0) {
    s.railRecovery = Math.max(0, s.railRecovery - dt);
    const tangent = Math.atan2(context.tx, context.tz);
    const target = Math.cos(tangent - s.travel) >= 0 ? tangent : tangent + Math.PI;
    s.yaw += angleDelta(s.yaw, target) * (1 - Math.exp(-P.wallAlignRate * dt));
  }

  // 5. Travel direction catches up with the heading (grip).
  if (speed > 0) {
    const grip = s.drifting ? P.driftGrip : P.grip;
    s.travel += angleDelta(s.travel, s.yaw) * (1 - Math.exp(-grip * dt));
  } else {
    s.travel = s.yaw; // reverse and standstill drive straight along the heading
  }

  // 6. World velocity and integration.
  if (s.kickTime > 0) {
    const share = Math.min(1, dt / s.kickTime);
    s.kickX = clamp(s.kickX + s.pendingX * share, -B.maxImpulse, B.maxImpulse);
    s.kickZ = clamp(s.kickZ + s.pendingZ * share, -B.maxImpulse, B.maxImpulse);
    if (speed >= 0) {
      speed = clamp(speed + s.pendingSpeed * share, speed * (1 - dt / B.impulseTime),
        Math.max(speed, cap));
    }
    s.pendingX *= 1 - share;
    s.pendingZ *= 1 - share;
    s.pendingSpeed *= 1 - share;
    s.kickTime = Math.max(0, s.kickTime - dt);
  } else if (s.kickX || s.kickZ) {
    const decay = Math.exp(-B.impulseDrag * dt);
    s.kickX *= decay;
    s.kickZ *= decay;
    if (Math.abs(s.kickX) + Math.abs(s.kickZ) < 0.01) {
      s.kickX = s.kickZ = 0;
      s.pendingX = s.pendingZ = s.pendingSpeed = s.kickTime = 0;
      s.railRecovery = 0;
    }
  }
  s.speed = speed;
  const vx = speed * Math.sin(s.travel);
  const vz = speed * Math.cos(s.travel);
  const bgx = s.bargeX, bgz = s.bargeZ;
  out.vx = vx + s.kickX + bgx;
  out.vz = vz + s.kickZ + bgz;
  if (bgx || bgz) {
    const decay = Math.exp(-P.bargeDecay * dt);
    s.bargeX *= decay;
    s.bargeZ *= decay;
    if (Math.abs(s.bargeX) + Math.abs(s.bargeZ) < 0.05) s.bargeX = s.bargeZ = 0;
  }

  out.heading = wrapped(s.yaw);
  out.delta = angleDelta(before, s.yaw);
  out.yawRate = out.delta / dt;
  const magnitude = Math.hypot(out.vx, out.vz);
  if (!valid(s) || !Number.isFinite(magnitude) || !Number.isFinite(out.yawRate)) return false;
  const fast = magnitude > maxSpeed, turning = Math.abs(out.yawRate) > maxRate;
  out.domain = fast ? (turning ? 'both' : 'velocity') : (turning ? 'rate' : 'compatible');
  return true;
}

// One instance per stream. The last successful buffer survives refusals.
// Private scratch keeps both borrowed results intact on input refusal.
export class DrivingIntent {
  #draft = buffer();
  #spare = buffer();
  #last = buffer();
  #status = 'empty';

  get result() { return this.#status === 'staged' ? this.#last : null; }
  get status() { return this.#status; }

  compute(state, input, dt, context) {
    this.#status = 'invalid';
    try {
      this.#status = this.#prepare(state, input, dt, context);
    } catch {
      this.#status = 'invalid';
    }
    return this.#status;
  }

  #prepare(state, input, dt, context) {
    if (dt !== h) return 'invalid-step';
    const out = this.#draft, s = out.next;
    if (!plain(state) || state === this.#spare.next ||
        Reflect.ownKeys(state).length !== numbers.length + flags.length)
      return 'invalid-state';
    for (const k of numbers) s[k] = Object.getOwnPropertyDescriptor(state,k)?.value;
    for (const k of flags) {
      s[k] = Object.getOwnPropertyDescriptor(state,k)?.value;
      if (typeof s[k] !== 'boolean') return 'invalid-state';
    }
    if (!valid(s)) return 'invalid-state';
    if (s.wrecked) return 'wrecked';
    if (!shape(input, controls)) return 'invalid-input';
    const steer = Object.hasOwn(input,'steer') ? input.steer : 0;
    const brake = Object.hasOwn(input,'brake') ? input.brake : false;
    const coast = Object.hasOwn(input,'coast') ? input.coast : false;
    if (!Number.isFinite(steer) || Math.abs(steer) > 1 ||
        typeof brake !== 'boolean' || typeof coast !== 'boolean') return 'invalid-input';
    if (s.railRecovery > 0 || context !== undefined) {
      if (!shape(context, tangent) || !Object.hasOwn(context,'tx') || !Object.hasOwn(context,'tz') ||
          !Number.isFinite(context.tx) || !Number.isFinite(context.tz) ||
          Math.abs(Math.hypot(context.tx, context.tz) - 1) > 1e-12) return 'invalid-tangent';
    }
    if (!stage(s, steer, brake, coast, dt, context, out)) return 'invalid-result';
    const target = this.#spare;
    Object.assign(target.next, s);
    target.vx = out.vx;
    target.vz = out.vz;
    target.heading = out.heading;
    target.delta = out.delta;
    target.yawRate = out.yawRate;
    target.domain = out.domain;
    target.driftBoost = out.driftBoost;
    this.#spare = this.#last;
    this.#last = target;
    return 'staged';
  }
}
