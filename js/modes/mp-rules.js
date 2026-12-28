// Wreck Rush — shared packet, prediction and contact rules. No DOM or timers.
import { Car, railLimit } from '../car.js';
import { CONFIG, RACER_IDS } from '../config.js';

export const FLAG = {
  drifting: 1,
  boosting: 2,
  braking: 4,
  wrecked: 8,
  protected: 16,
  wall: 32,
  finished: 64,
  started: 128,
  nitro: 256,
};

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

export function packFlags(st) {
  return (st.drifting ? FLAG.drifting : 0)
    | (st.boosting ? FLAG.boosting : 0)
    | (st.braking ? FLAG.braking : 0)
    | (st.wrecked ? FLAG.wrecked : 0)
    | (st.protected ? FLAG.protected : 0)
    | (st.wall ? FLAG.wall : 0)
    | (st.finished ? FLAG.finished : 0)
    | (st.started ? FLAG.started : 0)
    | (st.nitro ? FLAG.nitro : 0);
}

// Compact array for the fast (unordered, no-retransmit) channel.
export function encodeState(num, seq, st, time, raceId) {
  const packet = [
    num, seq,
    Math.round(st.x * 100) / 100,
    Math.round(st.z * 100) / 100,
    Math.round(st.yaw * 1000) / 1000,
    Math.round(st.speed * 100) / 100,
    Math.round(st.steer * 100) / 100,
    Math.round(st.slip * 1000) / 1000,
    st.flags | 0,
    Math.round(st.health),
    Math.round(st.s * 10) / 10,
    st.lapsDone | 0, time, raceId,
    Math.round((st.boostTime || 0) * 1000),
    Math.round((st.kickX || 0) * 100), Math.round((st.kickZ || 0) * 100),
    Math.round((st.pendingX || 0) * 100), Math.round((st.pendingZ || 0) * 100),
    Math.round((st.pendingSpeed || 0) * 100), Math.round((st.kickTime || 0) * 1000),
    Math.round((st.railRecovery || 0) * 1000),
    Math.round((st.slowShare || 0) * 1000),
    Math.round((st.slowTime || 0) * 1000),
    Math.round((st.nitroTime || 0) * 1000),
    Math.round((st.catchUpShare || 0) * 1000),
  ];
  // Only pay for the extra velocity while a weapon is moving this car.
  if (st.bargeX || st.bargeZ) packet.push(Math.round(st.bargeX * 100), Math.round(st.bargeZ * 100));
  return packet;
}

export function decodeState(a) {
  return {
    num: a[0], seq: a[1], x: a[2], z: a[3], yaw: a[4], speed: a[5], steer: a[6],
    slip: a[7], flags: a[8], health: a[9], s: a[10], lapsDone: a[11], t: a[12],
    boostTime: a[14] / 1000, kickX: a[15] / 100, kickZ: a[16] / 100,
    pendingX: a[17] / 100, pendingZ: a[18] / 100, pendingSpeed: a[19] / 100,
    kickTime: a[20] / 1000, railRecovery: a[21] / 1000,
    slowShare: a[22] / 1000, slowTime: a[23] / 1000,
    nitroTime: a[24] / 1000, catchUpShare: a[25] / 1000,
    bargeX: (a[26] || 0) / 100, bargeZ: (a[27] || 0) / 100,
  };
}

// Predict once per remote, shared by contact checks and rendering. On packet
// arrival rewind only this private car. Decay the difference in world space
// so a steady-speed car doesn't acquire an extra smoothing delay.
export class RemoteTrack {
  constructor() {
    this.car = new Car();
    this.input = {};
    this.proj = {};
    this.reset();
  }

  reset() {
    this.last = this.base = null;
    this.lastSeq = -1;
    this.jitter = this.correction = this.age = 0;
    this.dx = this.dz = this.dyaw = 0;
    this.time = this.sampleAt = -Infinity;
  }

  push(snap, now) {
    if (!Number.isSafeInteger(snap.seq) || snap.seq <= this.lastSeq || !Number.isFinite(snap.t)
        || (this.last && snap.t < this.last.t)) return false;
    const age = Math.max(0, now - snap.t);
    if (this.last) {
      this.jitter += (Math.abs(age - this.previousAge) - this.jitter) / 8;
      this.age += (age - this.age) / 8;
    } else this.age = age;
    this.previousAge = age;
    this.last = snap;
    this.lastSeq = snap.seq;
    return true;
  }

  _load(st, track) {
    const c = this.car;
    c.x = st.x;
    c.z = st.z;
    c.yaw = st.yaw;
    c.travel = st.yaw - st.slip;
    c.speed = st.speed;
    c.steer = this.input.steer = st.steer;
    c.drifting = !!(st.flags & FLAG.drifting);
    c.driftTime = 0;
    c.boostTime = st.boostTime;
    c.nitroTime = st.nitroTime || 0;
    c.slowShare = st.slowShare || 0;
    c.slowTime = st.slowTime || 0;
    c.catchUpShare = st.catchUpShare || 0;
    c.attackProtect = 0;
    c.bargeX = st.bargeX || 0;
    c.bargeZ = st.bargeZ || 0;
    c.wallContact = st.flags & FLAG.wall ? 1 : 0;
    c.reverseHeld = st.speed < 0;
    c.stillTime = 0;
    c.kickX = st.kickX;
    c.kickZ = st.kickZ;
    c.pendingX = st.pendingX;
    c.pendingZ = st.pendingZ;
    c.pendingSpeed = st.pendingSpeed;
    c.kickTime = st.kickTime;
    c.railRecovery = st.railRecovery;
    if (c.railRecovery && track) track.projectInto(c.x, c.z, c.proj);
    this.input.brake = !!(st.flags & FLAG.braking) || c.drifting || c.reverseHeld;
    this.input.coast = !!(st.flags & FLAG.finished);
    this.base = st;
    this.time = st.t;
  }

  _advance(now, track) {
    const cfg = CONFIG.multiplayer;
    const horizon = clamp((this.age + 3 * this.jitter) / 1000 + 2 / cfg.stateHz,
      cfg.minExtrapolation, cfg.maxExtrapolation);
    const st = this.base, c = this.car;
    const end = Math.min(now, st.t + horizon * 1000);
    if (end <= this.time || (st.flags & FLAG.wrecked) || (!st.speed && !(st.flags & FLAG.started))) return;
    let left = (end - this.time) / 1000;
    this.time = end;
    if (!track) {
      c.x += left * c.speed * Math.sin(c.travel);
      c.z += left * c.speed * Math.cos(c.travel);
      return;
    }
    while (left > 0.000001) {
      const dt = Math.min(left, CONFIG.physics.step);
      c.step(dt, this.input, track);
      left -= dt;
    }
  }

  sample(now, track, out) {
    const st = this.last;
    if (!st) return false;
    const cfg = CONFIG.multiplayer, c = this.car;
    const cached = this.sampleAt === now && st === this.base;
    const dt = Math.max(0, now - this.sampleAt);
    const decay = Math.exp(-dt / (cfg.correctionMs + Math.min(this.jitter, cfg.correctionMs)));
    this.dx *= decay;
    this.dz *= decay;
    this.dyaw *= decay;
    this.sampleAt = now;
    if (this.base) this._advance(now, track);
    if (st !== this.base) {
      const prev = this.base;
      const x = c.x + this.dx, z = c.z + this.dz, yaw = c.yaw + this.dyaw;
      this._load(st, track);
      this._advance(now, track);
      const error = prev ? Math.hypot(x - c.x, z - c.z) : 0;
      this.correction += (error - this.correction) / 8;
      const snap = !prev || error > cfg.snapDistance || ((prev.flags ^ st.flags) & FLAG.wrecked);
      this.dx = snap ? 0 : x - c.x;
      this.dz = snap ? 0 : z - c.z;
      this.dyaw = snap ? 0 : angleDelta(c.yaw, yaw);
    }
    out.x = c.x + this.dx;
    out.z = c.z + this.dz;
    out.yaw = c.yaw + this.dyaw;
    // A blended pose can cross a curved rail even when both endpoints fit.
    if (cached) {
      out.x = this.cachedX;
      out.z = this.cachedZ;
    } else if (track) {
      const p = track.projectInto(out.x, out.z, this.proj);
      const limit = railLimit(p, out.yaw), d = Math.abs(p.lateral);
      if (d > limit) {
        out.x = p.cx + (out.x - p.cx) * limit / d;
        out.z = p.cz + (out.z - p.cz) * limit / d;
      }
    }
    this.cachedX = out.x;
    this.cachedZ = out.z;
    const flags = st.flags;
    out.speed = c.speed;
    out.speedKmh = Math.abs(c.speed) * 3.6;
    out.steer = c.steer;
    out.slipAngle = angleDelta(c.travel, c.yaw);
    out.slip = Math.abs(c.speed * Math.sin(out.slipAngle));
    out.kickX = c.kickX;
    out.kickZ = c.kickZ;
    out.drifting = !!(flags & FLAG.drifting);
    out.driftTime = out.drifting ? 0.2 : 0;
    out.boosting = !!(flags & FLAG.boosting);
    out.boostTime = c.boostTime;
    out.nitro = !!(flags & FLAG.nitro) || c.nitroTime > 0;
    out.nitroTime = c.nitroTime;
    out.slowShare = c.slowShare;
    out.slowTime = c.slowTime;
    out.catchUpShare = c.catchUpShare;
    out.braking = !!(flags & FLAG.braking);
    out.wallContact = c.wallContact;
    out.wallSide = 0;
    out.longAccel = 0;
    out.health = st.health;
    out.wrecked = !!(flags & FLAG.wrecked);
    out.protected = !!(flags & FLAG.protected);
    out.finished = !!(flags & FLAG.finished);
    out.started = !!(flags & FLAG.started);
    out.s = st.s;
    out.lapsDone = st.lapsDone;
    return true;
  }
}

// Predict the shove and effects immediately. Only the host's numbered
// confirmation can debit health. Reports carry the previous confirmed id.
export class ContactResolver {
  constructor(cfg = CONFIG.multiplayer) {
    this.B = cfg.bump;
    this.H = cfg.health;
    this.pairs = Array.from({ length: RACER_IDS }, () => ({}));
    this.events = [];
    this.reset();
  }

  reset(selfNum = 0) {
    this.selfNum = selfNum;
    this.raceTime = 0;
    for (const p of this.pairs) {
      p.id = 0;
      p.locked = p.predicted = false;
      p.damageAt = p.fxAt = -Infinity;
    }
    this.events.length = 0;
  }

  resolve(car, track, remotes) {
    const events = this.events;
    events.length = 0;
    if (car.wrecked) return events;
    const B = this.B, off = B.circleOffset;
    const minD = B.radius * 2, release = minD + B.releaseGap;
    const reach = release + off * 2;
    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    const vx = Math.sin(car.travel) * car.speed + car.kickX;
    const vz = Math.cos(car.travel) * car.speed + car.kickZ;

    for (let i = 0; i < remotes.length; i++) {
      const rem = remotes[i], pair = this.pairs[rem.num];
      const dx = car.x - rem.x, dz = car.z - rem.z;
      if (rem.wrecked || dx * dx + dz * dz > reach * reach) {
        pair.locked = false;
        continue;
      }
      const rx = Math.sin(rem.yaw), rz = Math.cos(rem.yaw);
      let nearest = Infinity, x = 0, z = 0;
      for (let j = -1; j <= 1; j += 2) {
        const ax = car.x + fx * off * j, az = car.z + fz * off * j;
        for (let k = -1; k <= 1; k += 2) {
          const bx = rem.x + rx * off * k, bz = rem.z + rz * off * k;
          const d2 = (ax - bx) ** 2 + (az - bz) ** 2;
          if (d2 < nearest) {
            nearest = d2;
            x = (ax + bx) / 2;
            z = (az + bz) / 2;
          }
        }
      }
      if (nearest > release * release) pair.locked = false;
      if (nearest >= minD * minD) continue;

      const side = this.selfNum < rem.num ? 1 : -1;
      const distance = Math.hypot(dx, dz);
      const nx = distance > 0.05 ? dx / distance : fz * side;
      const nz = distance > 0.05 ? dz / distance : -fx * side;
      // Prefer sideways separation when rubbing doors. A trapped car
      // slides along the rail instead of being pressed through it.
      const push = Math.min((minD - Math.sqrt(nearest)) * B.pushShare, B.maxPushPerStep);
      let px = nx, pz = nz;
      if (Math.abs(nx * fx + nz * fz) < 0.6) {
        const sign = Math.sign(nx * fz - nz * fx) || side;
        px = fz * sign;
        pz = -fx * sign;
      }
      const p = car.proj;
      if (Math.abs(p.lateral) + push >= railLimit(p, car.yaw)
          && (px * p.nx + pz * p.nz) * p.lateral > 0) {
        px = p.tx;
        pz = p.tz;
      }
      car.x += px * push;
      car.z += pz * push;
      car.keepOnRoad(track);
      if (pair.locked || pair.predicted) continue;

      const travel = rem.yaw - (rem.slipAngle || 0);
      const rvx = Math.sin(travel) * rem.speed + (rem.kickX || 0);
      const rvz = Math.cos(travel) * rem.speed + (rem.kickZ || 0);
      const a = -(vx * nx + vz * nz), b = rvx * nx + rvz * nz;
      const closing = a + b;
      if (closing < B.fxSpeed) continue;
      pair.locked = true;
      if (this.raceTime - pair.fxAt < B.fxCooldown) continue;
      const margin = Math.max(B.rammerMargin, B.rammerMarginShare * closing);
      const role = a > b + margin ? 'rammer' : b > a + margin ? 'victim' : 'headon';
      pair.predicted = true;
      pair.fxAt = this.raceTime;
      car.knock(nx, nz, closing, role, side);
      events.push({
        type: 'bump', num: rem.num, closing, role, nx, nz, previous: pair.id, x, z,
        vulnerable: !rem.protected && car.protectTimer <= 0 && this.raceTime >= B.noDamageSeconds,
      });
    }
    return events;
  }

  // Both owners receive this. A missed contact gets one mirrored shove
  // and returns true so the caller can play the effects.
  confirm(car, info) {
    const pair = this.pairs[info.num], B = this.B;
    if (!pair || info.id <= pair.id) return false;
    pair.id = info.id;
    const predicted = pair.predicted;
    pair.predicted = false;
    if (car.wrecked) return false;
    if (!predicted) {
      pair.locked = true;
      pair.fxAt = this.raceTime;
      car.knock(info.nx, info.nz, info.closing, info.role, this.selfNum < info.num ? 1 : -1);
    }
    if (info.damage && car.protectTimer <= 0 && info.elapsed >= B.noDamageSeconds
        && info.elapsed - pair.damageAt >= B.pairCooldown) {
      pair.damageAt = info.elapsed;
      const hard = info.closing >= B.hardSpeed;
      const amount = info.role === 'rammer'
        ? (hard ? B.rammerHardDamage : B.rammerSolidDamage)
        : (hard ? B.victimHardDamage : B.victimSolidDamage);
      car.applyDamage(amount, this.H);
    }
    return !predicted;
  }
}
