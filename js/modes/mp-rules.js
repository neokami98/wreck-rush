// Wreck Rush — online multiplayer shared rules (v0.5): compact car state
// packets, remote car interpolation/prediction and gentle car-to-car contact
// with damage. Pure logic (no DOM, rendering, WebRTC or timers).

import { CONFIG } from '../config.js';

export const FLAG = {
  drifting: 1,
  boosting: 2,
  braking: 4,
  wrecked: 8,
  protected: 16,
  wall: 32,
  finished: 64,
  started: 128,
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
    | (st.started ? FLAG.started : 0);
}

// Compact array for the fast (unordered, no-retransmit) channel.
export function encodeState(num, seq, st) {
  return [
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
    st.lapsDone | 0,
  ];
}

export function decodeState(a) {
  return {
    num: a[0], seq: a[1], x: a[2], z: a[3], yaw: a[4], speed: a[5], steer: a[6],
    slip: a[7], flags: a[8], health: a[9], s: a[10], lapsDone: a[11],
  };
}

// Remote car snapshot buffer: ~100 ms interpolation for rendering, a short
// forward prediction for collisions when packets are late.
export class RemoteTrack {
  constructor() {
    this.snaps = [];
    this.max = 16;
    this.lastSeq = -1;
    this._proj = {
      s: 0, cx: 0, cz: 0, tx: 0, tz: 0, nx: 0, nz: 0, lateral: 0,
      index: 0, u: 0, segTx: 0, segTz: 0, dist2: 0, halfWidth: 0, shortcut: false,
    };
  }

  reset() {
    this.snaps.length = 0;
    this.lastSeq = -1;
  }

  // Returns false for a stale packet (sequence number not newer).
  push(snap, recvTime) {
    if (snap.seq != null) {
      if (snap.seq <= this.lastSeq) return false;
      this.lastSeq = snap.seq;
    }
    snap.t = recvTime;
    this.snaps.push(snap);
    if (this.snaps.length > this.max) this.snaps.shift();
    return true;
  }

  // delayMs = 100 for rendering; 0 for collisions (predicts up to maxExtrapMs).
  sample(nowMs, delayMs, maxExtrapMs, track, out) {
    const snaps = this.snaps;
    const n = snaps.length;
    if (!n) return false;
    const ts = nowMs - delayMs;
    const last = snaps[n - 1];
    let x, z, yaw, speed, steer, slip, flags, health, s, lapsDone;

    if (ts >= last.t) {
      const ahead = clamp((ts - last.t) / 1000, 0, maxExtrapMs / 1000);
      const travel = last.yaw - last.slip;
      x = last.x + Math.sin(travel) * last.speed * ahead;
      z = last.z + Math.cos(travel) * last.speed * ahead;
      if (ahead > 0 && track) {
        // Keep the prediction on the road instead of cutting through a wall.
        const proj = track.projectInto(x, z, this._proj);
        const limit = proj.halfWidth - CONFIG.car.halfWidth;
        if (Math.abs(proj.lateral) > limit) {
          let ox = x - proj.cx;
          let oz = z - proj.cz;
          let ol = Math.hypot(ox, oz);
          if (ol < 1e-6) {
            ox = proj.nx * (proj.lateral > 0 ? 1 : -1);
            oz = proj.nz * (proj.lateral > 0 ? 1 : -1);
            ol = 1;
          }
          x = proj.cx + (ox / ol) * limit;
          z = proj.cz + (oz / ol) * limit;
        }
      }
      yaw = last.yaw; speed = last.speed; steer = last.steer; slip = last.slip;
      flags = last.flags; health = last.health; s = last.s; lapsDone = last.lapsDone;
    } else if (ts <= snaps[0].t) {
      const a = snaps[0];
      x = a.x; z = a.z; yaw = a.yaw; speed = a.speed; steer = a.steer; slip = a.slip;
      flags = a.flags; health = a.health; s = a.s; lapsDone = a.lapsDone;
    } else {
      let a = snaps[0];
      let b = snaps[0];
      for (let i = n - 1; i > 0; i--) {
        if (snaps[i - 1].t <= ts) {
          a = snaps[i - 1];
          b = snaps[i];
          break;
        }
      }
      const span = b.t - a.t;
      const u = span > 0.0001 ? (ts - a.t) / span : 1;
      x = a.x + (b.x - a.x) * u;
      z = a.z + (b.z - a.z) * u;
      yaw = a.yaw + angleDelta(a.yaw, b.yaw) * u;
      speed = a.speed + (b.speed - a.speed) * u;
      steer = b.steer; slip = b.slip; flags = b.flags; health = b.health;
      s = b.s; lapsDone = b.lapsDone;
    }

    out.x = x;
    out.z = z;
    out.yaw = yaw;
    out.speed = speed;
    out.speedKmh = Math.abs(speed) * 3.6;
    out.steer = steer;
    out.slipAngle = slip;
    out.slip = Math.abs(speed * Math.sin(slip));
    out.drifting = (flags & FLAG.drifting) !== 0;
    out.driftTime = out.drifting ? 0.2 : 0;
    out.boosting = (flags & FLAG.boosting) !== 0;
    out.boostTime = out.boosting ? 0.2 : 0;
    out.braking = (flags & FLAG.braking) !== 0;
    out.wallContact = (flags & FLAG.wall) ? 1 : 0;
    out.wallSide = 0;
    out.longAccel = 0;
    out.health = health;
    out.wrecked = (flags & FLAG.wrecked) !== 0;
    out.protected = (flags & FLAG.protected) !== 0;
    out.finished = (flags & FLAG.finished) !== 0;
    out.started = (flags & FLAG.started) !== 0;
    out.s = s;
    out.lapsDone = lapsDone;
    return true;
  }
}

// Car-to-car contact for the local (authoritative) car against remote cars.
// Two collision circles per car, gentle capped pushes, soft bounce, damage only
// for solid/hard closing hits, once per pair per second, none in the first 3 s
// or while protected. A rammer is whoever closes faster.
export class ContactResolver {
  constructor(cfg = CONFIG.multiplayer, carCfg = CONFIG.car) {
    this.cfg = cfg;
    this.B = cfg.bump;
    this.H = cfg.health;
    this.P = carCfg;
    this.raceTime = 0;
    this.damageAt = new Map();
    this.fxAt = new Map();
    this.events = [];
  }

  reset() {
    this.raceTime = 0;
    this.damageAt.clear();
    this.fxAt.clear();
    this.events.length = 0;
  }

  resolve(car, track, remotes) {
    const events = this.events;
    events.length = 0;
    if (car.wrecked || !remotes || !remotes.length) return events;

    const B = this.B;
    const P = this.P;
    const minD = B.radius * 2;
    const minD2 = minD * minD;
    const reach = minD + B.circleOffset * 2 + 0.5;
    const off = B.circleOffset;
    const limitSpeed = P.topSpeed + P.driftBoostSpeed;
    const fA = Math.sin(car.yaw), fzA = Math.cos(car.yaw);
    const travelA = car.travel;
    const sinA = Math.sin(travelA), cosA = Math.cos(travelA);
    const vAx = sinA * car.speed, vAz = cosA * car.speed;

    for (let r = 0; r < remotes.length; r++) {
      const rem = remotes[r];
      if (!rem || rem.wrecked) continue;
      const dxc = car.x - rem.x, dzc = car.z - rem.z;
      if (dxc * dxc + dzc * dzc > reach * reach) continue;

      const fB = Math.sin(rem.yaw), fzB = Math.cos(rem.yaw);
      // Circle pairs detect contact depth and the contact point (two circles
      // per car, front and rear). The push/bounce direction, though, comes
      // from the car-to-car axis: circle-pair normals point sideways or flip
      // when two circles nearly coincide (the first frame of most hits).
      let best = 0, ax = 0, az = 0, bx = 0, bz = 0;
      for (let i = 0; i < 2; i++) {
        const oa = i === 0 ? off : -off;
        const cax = car.x + fA * oa, caz = car.z + fzA * oa;
        for (let j = 0; j < 2; j++) {
          const ob = j === 0 ? off : -off;
          const cbx = rem.x + fB * ob, cbz = rem.z + fzB * ob;
          const dx = cax - cbx, dz = caz - cbz;
          const d2 = dx * dx + dz * dz;
          if (d2 >= minD2) continue;
          const overlap = minD - Math.sqrt(d2);
          if (overlap > best) {
            best = overlap; ax = cax; az = caz; bx = cbx; bz = cbz;
          }
        }
      }
      if (best <= 0) continue;

      // n points from the remote car toward our car: our push direction.
      const centreD = Math.hypot(dxc, dzc);
      const nx = centreD > 0.05 ? dxc / centreD : fA;
      const nz = centreD > 0.05 ? dzc / centreD : fzA;
      const travelB = rem.yaw - (rem.slipAngle || 0);
      const vBx = Math.sin(travelB) * rem.speed, vBz = Math.cos(travelB) * rem.speed;
      const aInto = -(vAx * nx + vAz * nz); // our speed toward them
      const bInto = vBx * nx + vBz * nz;    // their speed toward us
      const closing = aInto + bInto;

      // Gentle capped positional fix (never teleports).
      const push = Math.min(best * B.pushShare, B.maxPushPerStep);
      car.x += nx * push;
      car.z += nz * push;
      car.keepOnRoad(track);

      // Soft bounce: bleed part of the closing speed back along the normal.
      if (closing > 0) {
        const dv = Math.min(closing * B.impulseShare, B.maxImpulse);
        const ds = (nx * Math.sin(travelA) + nz * Math.cos(travelA)) * dv;
        let ns = car.speed + ds;
        if (ns > limitSpeed) ns = limitSpeed;
        if (ns < -P.reverseMaxSpeed) ns = -P.reverseMaxSpeed;
        car.speed = ns;
      }

      // Who rammed? Whoever closed faster; within the margin it is a head-on.
      const margin = Math.max(B.rammerMargin, B.rammerMarginShare * Math.max(0, closing));
      let rammer = 0;
      if (aInto > bInto + margin) rammer = 1;
      else if (bInto > aInto + margin) rammer = -1;

      let dmg = 0;
      if (closing >= B.solidSpeed && this.raceTime >= B.noDamageSeconds
          && car.protectTimer <= 0 && !rem.protected) {
        const lastHit = this.damageAt.get(rem.num);
        const lastDmg = lastHit ? lastHit.t : -1e9;
        if (this.raceTime - lastDmg >= B.pairCooldown) {
          const hard = closing >= B.hardSpeed;
          const wanted = rammer === 1
            ? (hard ? B.rammerHardDamage : B.rammerSolidDamage)
            : (hard ? B.victimHardDamage : B.victimSolidDamage);
          if (wanted > 0) {
            dmg = car.applyDamage(wanted, this.H);
            if (dmg > 0) {
              this.damageAt.set(rem.num, { t: this.raceTime, dmg, closing });
            }
          }
        }
      }

      const lastFx = this.fxAt.has(rem.num) ? this.fxAt.get(rem.num) : -1e9;
      let fx = false;
      if (closing >= B.fxSpeed && this.raceTime - lastFx >= B.fxCooldown) {
        fx = true;
        this.fxAt.set(rem.num, this.raceTime);
      }

      if (fx || dmg > 0) {
        events.push({
          type: 'bump', num: rem.num, closing, damage: dmg, fx,
          rammer: rammer === 1, headOn: rammer === 0,
          x: (ax + bx) * 0.5, z: (az + bz) * 0.5, wrecked: car.wrecked,
        });
      }
    }
    return events;
  }

  // The other phone reported a damaging bump from this pair on the reliable
  // channel (it saw the contact first, or the remote car's state lagged on
  // one side). Our car still decides its own damage: protections, the 3 s
  // window and the pair cooldown are checked here. If we already took a
  // lighter hit from the same contact, only the difference is added.
  resolveReported(car, fromNum, info) {
    const events = this.events;
    events.length = 0;
    if (!car || car.wrecked || !info) return events;
    const B = this.B;
    const closing = Number(info.closing);
    if (!(closing >= B.solidSpeed)) return events;
    if (this.raceTime < B.noDamageSeconds || car.protectTimer > 0) return events;
    const hard = closing >= B.hardSpeed;
    const senderRammer = info.role === 'rammer';
    const senderHeadOn = info.role === 'headon';
    // The sender's role is the mirror of ours.
    const wanted = senderRammer || senderHeadOn
      ? (hard ? B.victimHardDamage : B.victimSolidDamage)
      : (hard ? B.rammerHardDamage : B.rammerSolidDamage);
    if (wanted <= 0) return events;

    const lastHit = this.damageAt.get(fromNum);
    if (lastHit) {
      if (this.raceTime - lastHit.t < B.pairCooldown) {
        // Same contact already handled locally; top up a lighter hit only
        // while it is still fresh (e.g. our view saw a solid hit, theirs hard).
        const extra = wanted - lastHit.dmg;
        if (extra <= 0 || this.raceTime - lastHit.t > B.reconcileSeconds) return events;
        const dealt = car.applyDamage(extra, this.H);
        if (dealt > 0) {
          lastHit.dmg += dealt;
          lastHit.closing = Math.max(lastHit.closing, closing);
          events.push({
            type: 'bump', num: fromNum, closing, damage: dealt, fx: false,
            rammer: !(senderRammer || senderHeadOn), headOn: senderHeadOn,
            x: car.x, z: car.z, wrecked: car.wrecked, reported: true,
          });
        }
        return events;
      }
    }
    const dmg = car.applyDamage(wanted, this.H);
    if (dmg > 0) {
      this.damageAt.set(fromNum, { t: this.raceTime, dmg, closing });
      events.push({
        type: 'bump', num: fromNum, closing, damage: dmg, fx: true,
        rammer: !(senderRammer || senderHeadOn), headOn: senderHeadOn,
        x: car.x, z: car.z, wrecked: car.wrecked, reported: true,
      });
    }
    return events;
  }
}
