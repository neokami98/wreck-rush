// Wreck Rush — arcade car physics. Pure math (no rendering, no DOM).
//
// The car has a heading (yaw) and a direction of travel (travel). Normally
// travel follows yaw almost instantly (grip). While drifting the travel
// direction follows slowly, so the nose points into the corner while the car
// slides — without scrubbing all the speed away. No spin-outs: the slip angle
// is bounded by yawRate / grip.

import { CONFIG } from './config.js';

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

const B = CONFIG.multiplayer.bump;

// Support of the rotated body along the rail normal, including the splitter.
export function railLimit(proj, yaw) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  return proj.halfWidth - B.railMargin
    - B.bodyHalfLength * Math.abs(sin * proj.nx + cos * proj.nz)
    - B.bodyHalfWidth * Math.abs(cos * proj.nx - sin * proj.nz);
}

export class Car {
  constructor(cfg = CONFIG.car) {
    this.cfg = cfg;
    this.clearImpulse();

    // Current physics state
    this.x = 0;
    this.z = 0;
    this.yaw = 0;          // heading
    this.travel = 0;       // direction of travel (forward driving)
    this.speed = 0;        // signed speed along travel: + forward, - reverse (m/s)
    this.vx = 0;
    this.vz = 0;
    this.steer = 0;        // smoothed steering: -1 left .. +1 right
    this.slipAngle = 0;    // yaw - travel (rad), positive = nose left of travel
    this.slipSpeed = 0;    // sideways speed (m/s), for effects
    this.drifting = false;
    this.driftTime = 0;
    this.boostTime = 0;
    this.nitroTime = 0;       // active Nitro burst (overrides drift boost cap)
    this.slowShare = 0;       // active hit slowdown share
    this.slowTime = 0;        // remaining slowed speed-cap hold
    this.catchUpShare = 0;    // extra base-top-speed share from catch-up
    this.attackProtect = 0;   // 1.5 s post-Missile/Mine/Storm attack protection
    this.bargeX = 0;          // world-space attack velocity
    this.bargeZ = 0;
    this.braking = false;
    this.coasting = false;
    this.reverseHeld = false;
    this.stillTime = 0;
    this.wallContact = 0;  // 1 while scraping a wall
    this.wallSide = 0;     // -1 left wall, +1 right wall
    this.longAccel = 0;    // last longitudinal acceleration, for body pitch
    this.wallImpact = 0;

    // Health (multiplayer). Solo stays at full health; walls never damage.
    this.maxHealth = CONFIG.multiplayer.health.max;
    this.health = this.maxHealth;
    this.wrecked = false;
    this.respawnTimer = 0;
    this.protectTimer = 0;

    // Track progress
    this.s = 0;

    // Previous state for render interpolation
    this.prevX = 0;
    this.prevZ = 0;
    this.prevYaw = 0;
    this.prevS = 0;

    // Scratch objects (never allocate inside step)
    this.proj = { s: 0, cx: 0, cz: 0, tx: 0, tz: 0, nx: 0, nz: 0, lateral: 0, index: 0 };
    this._pose = { x: 0, z: 0, tx: 0, tz: 0, nx: 0, nz: 0, yaw: 0 };
  }

  reset(track) {
    const g = track.gridPose(this._pose);
    this.x = g.x;
    this.z = g.z;
    this.yaw = g.yaw;
    this._settle(track);
    this.resetHealth();
  }

  // Starting grid slot: two per row, host in slot 0.
  placeOnGrid(track, slot, G = CONFIG.multiplayer.grid) {
    const s = track.length - G.back - Math.floor(slot / 2) * G.rowSpacing;
    const lateral = (slot % 2 === 0 ? -1 : 1) * G.side;
    const p = track.sampleAt(s, this._pose);
    this.x = p.x + p.nx * lateral;
    this.z = p.z + p.nz * lateral;
    this.yaw = p.yaw;
    this._settle(track);
    this.resetHealth();
  }

  // Zero motion at the current x/z/yaw (used by reset, grid and respawn).
  _settle(track) {
    this.clearImpulse();
    this.travel = this.yaw;
    this.speed = 0;
    this.vx = 0;
    this.vz = 0;
    this.steer = 0;
    this.slipAngle = 0;
    this.slipSpeed = 0;
    this.drifting = false;
    this.driftTime = 0;
    this.boostTime = 0;
    this.nitroTime = 0;
    this.slowShare = 0;
    this.slowTime = 0;
    this.catchUpShare = 0;
    this.braking = false;
    this.coasting = false;
    this.reverseHeld = false;
    this.stillTime = 0;
    this.wallContact = 0;
    this.wallSide = 0;
    this.wallImpact = 0;
    this.longAccel = 0;
    this.prevX = this.x;
    this.prevZ = this.z;
    this.prevYaw = this.yaw;
    track.projectInto(this.x, this.z, this.proj);
    this.s = this.proj.s;
    this.prevS = this.s;
  }

  // ---------------------------------------------------------------- health

  resetHealth(H = CONFIG.multiplayer.health) {
    this.maxHealth = H.max;
    this.health = H.max;
    this.wrecked = false;
    this.respawnTimer = 0;
    this.protectTimer = 0;
    this.attackProtect = 0;
  }

  // Applies damage to this car (wrecking it at 0). Returns health removed.
  applyDamage(amount, H = CONFIG.multiplayer.health) {
    if (this.wrecked || this.protectTimer > 0 || !(amount > 0)) return 0;
    const dealt = Math.min(this.health, amount);
    this.health -= dealt;
    if (this.health <= 0) {
      this.health = 0;
      this.wrecked = true;
      this.clearImpulse();
      this.respawnTimer = H.wreckRespawn;
      this.speed = 0;
      this.vx = 0;
      this.vz = 0;
      this.boostTime = 0;
      this.nitroTime = 0;
      this.slowShare = 0;
      this.slowTime = 0;
      this.attackProtect = 0;
      this.bargeX = 0;
      this.bargeZ = 0;
      this.drifting = false;
      this.driftTime = 0;
      this.slipAngle = 0;
      this.slipSpeed = 0;
      this.wallContact = 0;
    }
    return dealt;
  }

  // Restore health up to the maximum (Repair). Returns health restored.
  repair(amount = CONFIG.combat.repair.heal, H = CONFIG.multiplayer.health) {
    if (this.wrecked || !(amount > 0)) return 0;
    const before = this.health;
    this.health = Math.min(H.max, this.health + amount);
    return this.health - before;
  }

  // Start (or refresh) a Nitro burst. Bursts replace, never add.
  applyNitro(seconds = CONFIG.combat.nitro.time) {
    if (this.wrecked) return false;
    this.nitroTime = Math.max(this.nitroTime, seconds);
    return true;
  }

  // Combat hit speed loss: cut speed now, cancel bursts, hold a reduced cap.
  // attackProtect > 0 grants post-hit protection from attacks (not bumps).
  applyHit(share, hold = CONFIG.combat.hitHold, protect = 0) {
    if (this.wrecked || !(share > 0)) return 0;
    this.boostTime = 0;
    this.nitroTime = 0;
    const before = this.speed;
    this.speed *= Math.max(0, 1 - share);
    if (this.slowTime > 0) {
      this.slowShare = Math.max(this.slowShare, share);
      this.slowTime = Math.max(this.slowTime, hold);
    } else {
      this.slowShare = share;
      this.slowTime = hold;
    }
    if (protect > 0) this.attackProtect = Math.max(this.attackProtect, protect);
    return Math.abs(before) - Math.abs(this.speed);
  }

  // Deflect travel, never the driver's steering target. Grip immediately
  // starts recovering the slip. A square strike glances toward clear road.
  reactToAttack(kind, dx, dz) {
    if (this.wrecked) return;
    const C = CONFIG.combat, hit = C.reaction[kind];
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const len = Math.hypot(dx, dz) || 1;
    const along = (dx * fx + dz * fz) / len;
    const across = (dx * fz - dz * fx) / len;
    const side = Math.abs(across) < .04 ? (this.proj.lateral < 0 ? -1 : 1) : Math.sign(across);
    const glance = side * Math.max(C.minGlance, Math.abs(across));
    if (kind === 'shockwave') {
      this.applyShove(dx / len, dz / len);
    } else {
      const lateral = hit.kick * glance;
      const forward = hit.transfer * (kind === 'storm' ? -1 : along > 0 ? along * C.rearTransfer : along);
      this.applyShove(fz * lateral + fx * forward, -fx * lateral + fz * forward, 1);
    }
    const slip = angleDelta(this.yaw, this.travel) + glance * hit.slip;
    this.travel = this.yaw + clamp(slip, -C.maxSlip, C.maxSlip);
    this.slipAngle = this.yaw - this.travel;
  }

  // Push the car away from an explosion. Walls still clamp and cancel it.
  applyShove(nx, nz, speed = CONFIG.combat.shockwave.shoveSpeed) {
    if (this.wrecked) return;
    this.bargeX += nx * speed;
    this.bargeZ += nz * speed;
    const mag = Math.hypot(this.bargeX, this.bargeZ);
    const cap = CONFIG.combat.shockwave.shoveSpeed;
    if (mag > cap) {
      const k = cap / mag;
      this.bargeX *= k;
      this.bargeZ *= k;
    }
  }

  // Ticks combat hit timers. Called by step() and by non-physics car drivers.
  tickStatus(dt) {
    if (this.slowTime > 0) {
      this.slowTime = Math.max(0, this.slowTime - dt);
      if (this.slowTime === 0) this.slowShare = 0;
    }
    if (this.attackProtect > 0) this.attackProtect = Math.max(0, this.attackProtect - dt);
  }

  // Ticks protection and respawn timers. Returns 'respawned' on the step the
  // car is placed back on the track, otherwise null.
  updateHealth(dt, track, H = CONFIG.multiplayer.health) {
    if (this.protectTimer > 0) this.protectTimer = Math.max(0, this.protectTimer - dt);
    if (!this.wrecked) return null;
    this.respawnTimer -= dt;
    if (this.respawnTimer > 0) return null;
    // Back on the track at the nearest centreline point, facing forward.
    const proj = track.projectInto(this.x, this.z, this.proj);
    this.x = proj.cx;
    this.z = proj.cz;
    const yaw = Math.atan2(proj.segTx || proj.tx, proj.segTz || proj.tz);
    this.yaw = yaw;
    this._settle(track);
    this.wrecked = false;
    this.health = H.max;
    this.respawnTimer = 0;
    this.protectTimer = H.protection;
    return 'respawned';
  }

  clearImpulse() {
    this.bargeX = this.bargeZ = 0;
    this.clearBump();
  }

  clearBump() {
    this.kickX = this.kickZ = 0;
    this.pendingX = this.pendingZ = this.pendingSpeed = this.kickTime = 0;
    this.railRecovery = 0;
  }

  // Keep body motion separate from tyre grip so steering stays responsive.
  knock(nx, nz, closing, role, side) {
    const fx = Math.sin(this.travel), fz = Math.cos(this.travel);
    const along = nx * fx + nz * fz;
    const strength = Math.min(B.maxImpulse, closing * B.impulseShare);
    let across = nx * fz - nz * fx;
    if (role === 'victim' && Math.abs(across) < B.glance) {
      across = (Math.abs(across) > 0.03 ? Math.sign(across) : side) * B.glance;
    } else if (role === 'headon' && Math.abs(across) < B.glance) {
      // Opposing headings deflect to the same side in each driver's frame.
      across = (Math.sign(across) || 1) * B.glance;
    }
    const kick = across * strength * (role === 'rammer' ? 0.55 : 1);
    this.pendingX = clamp(this.pendingX + fz * kick, -B.maxImpulse, B.maxImpulse);
    this.pendingZ = clamp(this.pendingZ - fx * kick, -B.maxImpulse, B.maxImpulse);
    this.pendingSpeed = clamp(this.pendingSpeed + along * strength * 0.65, -B.maxImpulse, B.maxImpulse);
    this.kickTime = B.impulseTime;
  }

  // Cancel outward pressure, including the undelivered part of a ram.
  rebound(ox, oz, impact) {
    const push = Math.max(0, this.bargeX * ox + this.bargeZ * oz);
    this.bargeX -= ox * push;
    this.bargeZ -= oz * push;
    const pending = Math.max(0, this.pendingX * ox + this.pendingZ * oz);
    this.pendingX -= pending * ox;
    this.pendingZ -= pending * oz;
    const outward = Math.max(0, this.kickX * ox + this.kickZ * oz);
    const bounce = Math.min(B.maxImpulse, (impact + pending) * B.railBounce);
    this.kickX -= ox * (outward + bounce);
    this.kickZ -= oz * (outward + bounce);
  }

  // Clamp after positional separation. Never inject speed from overlap.
  keepOnRoad(track) {
    const p = track.projectInto(this.x, this.z, this.proj);
    this.s = p.s;
    const limit = railLimit(p, this.yaw);
    const distance = Math.abs(p.lateral);
    if (distance <= limit) return;
    const ox = (this.x - p.cx) / distance, oz = (this.z - p.cz) / distance;
    this.x = p.cx + ox * limit;
    this.z = p.cz + oz * limit;
    this.rebound(ox, oz, Math.max(0, this.kickX * ox + this.kickZ * oz));
  }

  // Advances one fixed physics step.
  // input:  { steer: -1..1, brake: boolean, coast?: boolean }
  // events: optional array that receives plain event objects.
  step(dt, input, track, events) {
    const P = this.cfg;
    this.prevX = this.x;
    this.prevZ = this.z;
    this.prevYaw = this.yaw;
    this.prevS = this.s;

    // Hit timers tick on the fixed step so prediction matches live play.
    this.tickStatus(dt);

    // 1. Smooth steering toward the target.
    const target = clamp(input.steer || 0, -1, 1);
    const dSteer = target - this.steer;
    if (dSteer !== 0) {
      const towardOrAway = target * this.steer < 0 || Math.abs(target) > Math.abs(this.steer);
      const maxStep = (towardOrAway ? P.steerRate : P.steerReturn) * dt;
      this.steer += clamp(dSteer, -maxStep, maxStep);
    }

    let speed = this.speed;
    const brakeHeld = !!input.brake;
    const absSteer = Math.abs(this.steer);
    const slipBefore = angleDelta(this.travel, this.yaw); // + = nose left of travel

    // 2. Drift state machine (hysteresis on steering).
    if (brakeHeld && speed > P.driftMinSpeed && absSteer > P.driftSteerEnter) {
      this.drifting = true;
      this.driftTime += dt;
    } else if (this.drifting) {
      if (!brakeHeld || speed < P.driftMinSpeed || absSteer < P.driftSteerExit) {
        this.drifting = false;
        if (this.driftTime >= P.driftBoostMinTime) {
          this.boostTime = P.driftBoostTime;
          if (events) events.push({ type: 'driftBoost' });
        }
        this.driftTime = 0;
      } else {
        this.driftTime += dt;
      }
    }
    const boosting = this.boostTime > 0;
    const nitro = this.nitroTime > 0;
    const top = P.topSpeed * (1 + (this.catchUpShare || 0));
    // Bursts do not stack: the faster burst sets the cap. Hit slowdown
    // scales whichever cap is active, then fades after its hold.
    let cap = top;
    if (boosting) cap = top + P.driftBoostSpeed;
    if (nitro) cap = Math.max(cap, top + CONFIG.combat.nitro.speed);
    cap *= Math.max(0, 1 - (this.slowShare || 0));

    // 3. Longitudinal acceleration.
    let accel = 0;
    let holdStill = false;
    this.braking = false;
    this.coasting = !!input.coast;
    if (brakeHeld) {
      if (speed > P.reverseEnterSpeed) {
        this.braking = true;
        this.reverseHeld = false;
        this.stillTime = 0;
        if (this.drifting) {
          const ratio = clamp(speed / P.topSpeed, 0, 1);
          const drag = P.driftDrag * clamp(Math.abs(slipBefore) / P.driftFullSlip, 0, 1);
          accel = P.accel * (1 - ratio * ratio) * P.driftThrottle - drag;
        } else {
          accel = -P.brakeDecel;
        }
      } else if (speed > 0) {
        // Rolling slowly forward: finish the stop first.
        accel = -P.brakeDecel;
        this.reverseHeld = false;
        this.stillTime = 0;
      } else {
        // At a standstill with brake held: wait a beat, then reverse.
        if (!this.reverseHeld) {
          this.stillTime += dt;
          if (this.stillTime >= P.reverseDelay) this.reverseHeld = true;
        }
        if (this.reverseHeld) {
          if (speed > -P.reverseMaxSpeed) accel = -P.reverseAccel;
        } else {
          holdStill = true;
        }
      }
    } else {
      this.reverseHeld = false;
      this.stillTime = 0;
      if (this.coasting) {
        accel = speed > 0 ? -P.coastDecel : speed < 0 ? P.coastDecel : 0;
      } else if (speed < 0) {
        accel = P.brakeDecel; // let go of brake while reversing: snap back to forward
      } else if (speed < cap) {
        const ratio = speed / cap;
        let a = P.accel * (1 - ratio * ratio);
        if (this.drifting) {
          const drag = P.driftDrag * clamp(Math.abs(slipBefore) / P.driftFullSlip, 0, 1);
          a = a * P.driftThrottle - drag;
        } else {
          let burst = boosting ? P.driftBoostAccel : 0;
          if (nitro) burst = Math.max(burst, CONFIG.combat.nitro.accel);
          a += burst;
        }
        accel = a;
      } else {
        accel = -P.overspeedDecel;
      }
    }
    this.longAccel = accel;

    let newSpeed = holdStill ? 0 : speed + accel * dt;
    if (accel > 0 && speed <= cap && newSpeed > cap) newSpeed = cap;
    if (brakeHeld && !this.reverseHeld && newSpeed < 0) newSpeed = 0;
    if (brakeHeld && !this.drifting && speed > -P.reverseMaxSpeed && newSpeed < -P.reverseMaxSpeed) {
      newSpeed = -P.reverseMaxSpeed;
    }
    if (this.coasting && newSpeed * speed < 0) newSpeed = 0;
    speed = newSpeed;

    // Boost timer ticks down unless we are drifting (a drift keeps it in reserve).
    if (boosting && !this.drifting) {
      this.boostTime = Math.max(0, this.boostTime - dt);
    }
    // Nitro always runs its 2 s burst.
    if (this.nitroTime > 0) this.nitroTime = Math.max(0, this.nitroTime - dt);

    // 4. Steering rotates the nose. Positive input = right; right turns
    //    decrease yaw in this coordinate convention.
    const speedAbs = Math.abs(speed);
    const dir = speed >= 0 ? 1 : -1;
    const blend = clamp(speedAbs / P.turnFullSpeed, 0, 1);
    let turn = P.turnRate * (1 - P.turnFalloff * clamp(speedAbs / P.topSpeed, 0, 1));
    if (this.drifting) turn *= P.driftTurnMul;
    const yawRate = -this.steer * turn * blend * dir;
    this.yaw += yawRate * dt;
    // A square strike can lift us off the wall with the nose still pointing
    // into it. Finish that alignment briefly while the rebound clears it.
    if (this.railRecovery > 0) {
      this.railRecovery = Math.max(0, this.railRecovery - dt);
      const tangent = Math.atan2(this.proj.tx, this.proj.tz);
      const target = Math.cos(tangent - this.travel) >= 0 ? tangent : tangent + Math.PI;
      this.yaw += angleDelta(this.yaw, target) * (1 - Math.exp(-P.wallAlignRate * dt));
    }

    // 5. Travel direction catches up with the heading (grip).
    if (speed > 0) {
      const grip = this.drifting ? P.driftGrip : P.grip;
      this.travel += angleDelta(this.travel, this.yaw) * (1 - Math.exp(-grip * dt));
    } else {
      this.travel = this.yaw; // reverse and standstill drive straight along the heading
    }

    // 6. World velocity and integration.
    if (this.kickTime > 0) {
      const share = Math.min(1, dt / this.kickTime);
      this.kickX = clamp(this.kickX + this.pendingX * share, -B.maxImpulse, B.maxImpulse);
      this.kickZ = clamp(this.kickZ + this.pendingZ * share, -B.maxImpulse, B.maxImpulse);
      if (speed >= 0) {
        speed = clamp(speed + this.pendingSpeed * share, speed * (1 - dt / B.impulseTime),
          Math.max(speed, cap));
      }
      this.pendingX *= 1 - share;
      this.pendingZ *= 1 - share;
      this.pendingSpeed *= 1 - share;
      this.kickTime = Math.max(0, this.kickTime - dt);
    } else if (this.kickX || this.kickZ) {
      const decay = Math.exp(-B.impulseDrag * dt);
      this.kickX *= decay;
      this.kickZ *= decay;
      if (Math.abs(this.kickX) + Math.abs(this.kickZ) < 0.01) this.clearBump();
    }
    this.speed = speed;
    let vx = speed * Math.sin(this.travel);
    let vz = speed * Math.cos(this.travel);
    const bgx = this.bargeX, bgz = this.bargeZ;
    this.x += (vx + this.kickX + bgx) * dt;
    this.z += (vz + this.kickZ + bgz) * dt;
    if (bgx || bgz) {
      const decay = Math.exp(-P.bargeDecay * dt);
      this.bargeX *= decay;
      this.bargeZ *= decay;
      if (Math.abs(this.bargeX) + Math.abs(this.bargeZ) < 0.05) this.bargeX = this.bargeZ = 0;
    }

    // 7. Walls: clamp to the road and slide along the barrier.
    const proj = this.proj;
    track.projectInto(this.x, this.z, proj);
    const limit = railLimit(proj, this.yaw);
    const wasContact = this.wallContact === 1;
    this.wallContact = 0;
    this.wallImpact = 0;
    if (Math.abs(proj.lateral) > limit) {
      const side = proj.lateral > 0 ? 1 : -1;
      // Clamp along the radial direction from the nearest centreline point,
      // not just its normal: at a tight corner this keeps any tangential
      // offset around the apex so the car slides past instead of wedging.
      let ox = this.x - proj.cx;
      let oz = this.z - proj.cz;
      let ol = Math.hypot(ox, oz);
      if (ol < 1e-6) {
        ox = proj.nx * side;
        oz = proj.nz * side;
        ol = 1;
      }
      ox /= ol;
      oz /= ol;
      this.x = proj.cx + ox * limit;
      this.z = proj.cz + oz * limit;

      // Inward normal (points back into the road).
      const wX = -ox;
      const wZ = -oz;
      const vOut = -(vx * wX + vz * wZ); // > 0 means moving into the wall
      const impact = Math.max(0, vOut + this.kickX * ox + this.kickZ * oz);
      this.rebound(ox, oz, !wasContact && impact >= P.wallHitSpeed ? impact : 0);
      if (vOut > 0) {
        // Remove the into-wall component, keep the tangential slide.
        const vn = vx * wX + vz * wZ;
        vx -= wX * vn;
        vz -= wZ * vn;
      }

      // A nearly square strike needs a tangent even when the slide is zero.
      if (speed > 0 && Math.hypot(vx, vz) < speed * B.tangentKeep) {
        this.railRecovery = B.impulseTime;
        const sign = vx * proj.tx + vz * proj.tz < -1.5 ? -1 : 1;
        vx = proj.tx * speed * B.tangentKeep * sign;
        vz = proj.tz * speed * B.tangentKeep * sign;
      }

      // A fresh impact scrubs some sliding speed.
      if (!wasContact && impact > 0) {
        const keep = Math.max(P.wallMinSpeedKeep, 1 - P.wallScrub * clamp(impact / P.topSpeed, 0, 1));
        vx *= keep;
        vz *= keep;
      }

      // Continuous scraping steadily bleeds speed, so riding a wall is
      // slower than taking a clean line. Drag fades in below the minimum
      // scrape speed, keeping the car sliding along instead of stopping.
      const scrapeMag = Math.hypot(vx, vz);
      if (scrapeMag > 0.5) {
        const fade = Math.min(1, scrapeMag / P.wallScrapeMinSpeed);
        const dragKeep = Math.max(0, scrapeMag - P.wallScrapeDrag * fade * dt) / scrapeMag;
        vx *= dragKeep;
        vz *= dragKeep;
      }

      // The wall pulls the nose along the barrier so the car slides, even
      // when it is resting against a tight corner with no inward speed.
      if (speed > 0) {
        const vt = vx * proj.tx + vz * proj.tz;
        if (Math.abs(vt) > 1.5) {
          const dirSign = vt >= 0 ? 1 : -1;
          const tangentYaw = Math.atan2(proj.segTx * dirSign, proj.segTz * dirSign);
          const k = 1 - Math.exp(-P.wallAlignRate * dt);
          this.yaw += angleDelta(this.yaw, tangentYaw) * k;
        }
      }
      if (((!wasContact && impact >= P.wallHitSpeed) || impact >= P.wallHitSpeed * 2.5) && events) {
        events.push({
          type: 'wallHit',
          x: this.x - wX * P.halfWidth,
          z: this.z - wZ * P.halfWidth,
          impact,
          side,
        });
      }
      this.wallImpact = impact;

      // Rebuild speed / travel from the slid velocity.
      if (speed >= 0) {
        const mag = Math.hypot(vx, vz);
        this.speed = mag;
        if (mag > 0.01) this.travel = Math.atan2(vx, vz);
      } else {
        const fwd = vx * Math.sin(this.yaw) + vz * Math.cos(this.yaw);
        this.speed = Math.min(0, fwd);
        this.travel = this.yaw;
      }
      const alignedLimit = railLimit(proj, this.yaw);
      if (alignedLimit < limit) {
        this.x = proj.cx + ox * alignedLimit;
        this.z = proj.cz + oz * alignedLimit;
      }
      this.wallContact = 1;
      this.wallSide = side;
      speed = this.speed;
      vx = speed * Math.sin(this.travel);
      vz = speed * Math.cos(this.travel);
    }
    this.vx = vx + this.kickX;
    this.vz = vz + this.kickZ;

    // 8. Refresh slip and progress for HUD, effects and the next step.
    this.slipAngle = angleDelta(this.travel, this.yaw);
    this.slipSpeed = Math.abs(this.speed * Math.sin(this.slipAngle));
    this.s = proj.s;
  }

  get speedKmh() {
    return Math.abs(this.speed) * 3.6;
  }

  // Fill `out` with the render pose interpolated between the last two steps.
  interpolate(alpha, out) {
    out.x = this.prevX + (this.x - this.prevX) * alpha;
    out.z = this.prevZ + (this.z - this.prevZ) * alpha;
    out.yaw = this.prevYaw + angleDelta(this.prevYaw, this.yaw) * alpha;
    out.speed = this.speed;
    out.speedKmh = Math.abs(this.speed) * 3.6;
    out.steer = this.steer;
    out.drifting = this.drifting;
    out.driftTime = this.driftTime;
    out.boostTime = this.boostTime;
    out.nitroTime = this.nitroTime;
    out.boosting = this.boostTime > 0 || this.nitroTime > 0;
    out.nitro = this.nitroTime > 0;
    out.slowShare = this.slowShare;
    out.slowTime = this.slowTime;
    out.catchUpShare = this.catchUpShare;
    out.attackProtect = this.attackProtect;
    out.bargeX = this.bargeX;
    out.bargeZ = this.bargeZ;
    out.braking = this.braking;
    out.slip = this.slipSpeed;
    out.slipAngle = this.slipAngle;
    out.wallContact = this.wallContact;
    out.wallSide = this.wallSide;
    out.longAccel = this.longAccel;
    out.s = this.prevS + (this.s - this.prevS) * alpha;
    return out;
  }
}

export default Car;
