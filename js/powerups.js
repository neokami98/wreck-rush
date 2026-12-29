// Fixed-step combat shared by phones and the hidden solo range. Only discrete
// actions cross the reliable channel. Attack velocity travels with the car.
import { CONFIG, RACER_IDS as COUNT } from './config.js';
import { Car } from './car.js';

const C = CONFIG.combat;

export const ITEMS = {
  nitro: { colour: '#ff8a2b', path: 'M12 2Q16 7 14 11Q18 12 17 16Q16 22 12 22Q8 22 7 16Q6 12 10 11Q8 6 12 2Z M12 15v4' },
  repair: { colour: '#56ff8f', path: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z' },
  missile: { colour: '#ff477c', path: 'M12 2 Q18 7 15 15 L19 20 14 18 12 22 10 18 5 20 9 15 Q6 7 12 2Z M12 9v2' },
  bolts: { colour: '#ffe93d', path: 'M13.5 2L5 13h6l-2 9 8.5-11.5h-6Z' },
  mine: { colour: '#ffba39', path: 'M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0 M12 1v4 M12 19v4 M1 12h4 M19 12h4 M9 9l6 6 M9 15l6-6' },
  shockwave: { colour: '#c77dff', path: 'M12 5a7 7 0 1 0 0 14a7 7 0 1 0 0-14 M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6 M12 2v3 M12 19v3 M2 12h3 M19 12h3' },
  storm: { colour: '#7fb2ff', path: 'M13 2L5 12h6l-2 10 9-12h-6Z M6 4l2 2 M18 18l2 2 M18 5l-2 2' },
  shield: { colour: '#41faff', path: 'M12 2L21 6 20 13Q19 18 12 22Q5 18 4 13L3 6Z M8 12l3 3 5-6' },
};

function near(a, b, r) {
  const x = a.x - b.x, z = a.z - b.z;
  return x * x + z * z <= r * r;
}

// Sample the open shortcut at its actual distance, not the longer main span.
export function sampleBranch(sc, distance, out) {
  const f = Math.max(0, Math.min(sc.count - 1, distance / sc.spacing));
  const i = Math.min(sc.count - 2, Math.floor(f)), u = f - i;
  out.x = sc.x[i] + u * (sc.x[i + 1] - sc.x[i]);
  out.z = sc.z[i] + u * (sc.z[i + 1] - sc.z[i]);
  out.nx = sc.nx[i];
  out.nz = sc.nz[i];
  out.yaw = Math.atan2(sc.tx[i], sc.tz[i]);
  return out;
}

function makePickups(track) {
  const points = [], pose = {};
  for (const row of track.cfg.pickups) {
    const branch = row[4] === 'shortcut';
    if (branch) sampleBranch(track.shortcut, row[0], pose);
    else track.sampleAt(row[0], pose);
    const width = branch ? track.cfg.shortcutPickupSpacing : track.cfg.pickupSpacing;
    for (let i = 0; i < 3; i++) {
      const d = (i - 1) * width;
      points.push({ row, lane: d, kind: row[i + 1], x: pose.x + pose.nx * d, z: pose.z + pose.nz * d });
    }
  }
  return points;
}

export class Combat {
  constructor(track) {
    this.track = track;
    this.pickups = makePickups(track);
    this.shots = Array.from({ length: C.poolSize }, () => ({ active: false }));
    this.patches = Array.from({ length: C.storm.poolSize }, () => ({ active: false }));
    this.players = Array.from({ length: COUNT }, (_, num) => ({
      num, slots: Array(C.slots).fill(null), charges: Array(C.slots).fill(0),
      pose: null, targetCar: num && num <= C.targets.length ? new Car() : null,
    }));
    this._pose = {};
    this._proj = {};
    this._stormBuf = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    this.reset();
  }

  reset(car = null, session = null) {
    this.session = session;
    this.self = session?.selfNum ?? 0;
    this.host = !session || session.role === 'host';
    this.test = !!car && !session;
    this.active = !!car;
    this.now = this.frameTime = this.sequence = this.revision = 0;
    this.warning = null;
    this.warnUntil = 0;
    for (const spot of this.pickups) {
      spot.ready = spot.generation = 0;
    }
    for (const shot of this.shots) shot.active = false;
    for (const patch of this.patches) patch.active = false;
    for (const p of this.players) {
      p.slots.fill(null);
      p.charges.fill(0);
      p.selected = p.shield = p.lastFire = p.lastCast = p.progress = 0;
      p.health = CONFIG.multiplayer.health.max;
      p.finished = p.dead = false;
      p.pose = p.num === this.self ? car : null;
      p.lastRow = null;
      p.present = !!car && (this.test ? p.num <= C.targets.length : session.race.nums.includes(p.num));
      const bot = session?.bots?.byNum[p.num];
      p.owned = p.present && (this.test || p.num === this.self || !!bot);
      if (bot) p.pose = bot.car;
      if (this.test && p.present && p.num) {
        p.pose = p.targetCar;
        p.pose.reset(this.track);
        p.progress = C.targets[p.num - 1].start;
        this._driveTarget(p, 0);
      }
    }
    this.local = this.players[this.self];
  }

  _driveTarget(p, dt) {
    const c = p.pose, cfg = C.targets[p.num - 1];
    if (dt > 0) c.tickStatus?.(dt);
    if (c.updateHealth(dt, this.track) === 'respawned') {
      p.progress += this.track.deltaS(this.track.wrapS(p.progress), c.s);
    }
    if (c.wrecked) return;
    const speed = cfg.speed * Math.max(0, 1 - (c.slowShare || 0));
    p.progress += speed * dt;
    c.s = this.track.wrapS(p.progress);
    const pos = this.track.sampleAt(c.s, this._pose);
    c.x = pos.x + pos.nx * cfg.lane;
    c.z = pos.z + pos.nz * cfg.lane;
    c.yaw = c.travel = pos.yaw;
    c.speed = speed;
  }

  // Same rendering interface as MpSession for non-competitive targets.
  sampleRemote(num, now, out) {
    const c = this.players[num].pose;
    if (!c) return false;
    out.x = c.x; out.z = c.z; out.yaw = c.yaw; out.speed = c.speed;
    out.steer = out.slipAngle = 0;
    out.drifting = out.braking = false;
    out.nitro = c.nitroTime > 0;
    out.boosting = c.boostTime > 0 || c.nitroTime > 0;
    out.health = c.health; out.wrecked = c.wrecked; out.protected = c.protectTimer > 0;
    return true;
  }

  observe(num, pose, laps, started) {
    const p = this.players[num];
    p.pose = pose;
    p.progress = pose.s + (laps - (started || laps ? 0 : 1)) * this.track.length;
    if (pose.finished) p.finished = true;
  }

  remove(num) {
    const p = this.players[num];
    p.present = false;
    p.pose = null;
    p.slots.fill(null);
    p.charges.fill(0);
    p.shield = 0;
    for (let i = 0; i < this.shots.length; i++) {
      const s = this.shots[i];
      if (s.owner === num) s.active = false;
    }
    for (const patch of this.patches) if (patch.owner === num) patch.active = false;
    this.revision++;
  }

  select(index) {
    const p = this.local;
    if (index < 0) {
      for (let i = 1; i <= C.slots; i++) {
        const at = (p.selected + i) % C.slots;
        if (p.slots[at]) { p.selected = at; break; }
      }
    } else if (index < C.slots) p.selected = index;
    this.revision++;
  }

  _ahead(owner = this.local) {
    let best = Infinity, target = -1;
    for (let i = 0; i < COUNT; i++) {
      const p = this.players[i];
      if (p === owner || !p.present || !p.pose || p.finished || p.dead || p.pose.wrecked) continue;
      // The last snapshot carries lap progress, while x/z have already been
      // predicted to the present. Use that same visible position for targeting.
      const visible = this.track.projectInto(p.pose.x, p.pose.z, this._proj);
      const gap = p.progress + this.track.deltaS(p.pose.s, visible.s) - owner.progress;
      if (gap > 0 && gap < best) {
        best = gap;
        target = i;
      }
    }
    return target;
  }

  // Catch-up: no help within zeroWithin of the leader, rising evenly to the
  // full share at fullAt metres behind. Only owned cars are written here;
  // rivals carry their own value in the fast state.
  _updateCatchUp() {
    let lead = -Infinity;
    for (let i = 0; i < COUNT; i++) {
      const p = this.players[i];
      if (!p.present || !p.pose || p.finished) continue;
      if (p.progress > lead) lead = p.progress;
    }
    const cfg = C.catchUp;
    for (let i = 0; i < COUNT; i++) {
      const p = this.players[i];
      if (!p.present || !p.owned || !p.pose) continue;
      if (p.finished || !Number.isFinite(lead)) {
        if (typeof p.pose.catchUpShare === 'number') p.pose.catchUpShare = 0;
        continue;
      }
      const gap = lead - p.progress;
      const share = gap <= cfg.zeroWithin ? 0
        : Math.min(cfg.maxShare, ((gap - cfg.zeroWithin) / (cfg.fullAt - cfg.zeroWithin)) * cfg.maxShare);
      p.pose.catchUpShare = share;
    }
  }

  _validFireMsg(p, m) {
    return m.seq > p.lastFire && !p.finished && !p.dead && Number.isSafeInteger(m.seq)
      && Number.isInteger(m.slot) && m.slot >= 0 && m.slot < C.slots
      && p.slots[m.slot] === m.kind && Object.hasOwn(ITEMS, m.kind)
      && [m.at, m.x, m.z, m.yaw, m.progress].every(Number.isFinite);
  }

  fire(back = false, p = this.local) {
    if (!p.owned || this.test && p !== this.local) return false;
    const c = p.pose, slot = p.selected, kind = p.slots[slot];
    if (!this.active || !kind || p.finished || p.dead || !c || c.wrecked) return false;
    const msg = {
      op: 'fire', num: p.num, seq: ++this.sequence, slot, kind, back,
      at: this.now, x: c.x, z: c.z, yaw: c.yaw, progress: p.progress,
      target: kind === 'missile' && !back ? this._ahead(p) : -1,
    };
    if (kind === 'storm') {
      // The host places the three lightning patches ahead of the leader and
      // broadcasts the cast to everyone, including the shooter.
      if (this.host) return this._castStorm(p, msg);
      this.session?.sendCombat(msg);
      return true;
    }
    if (!this._launch(p, msg)) return false;
    this.session?.sendCombat(msg);
    return true;
  }

  _initShot(s, p, m) {
    const proj = this.track.projectInto(m.x, m.z, this._proj);
    s.id = m.seq * COUNT + p.num;
    s.active = true;
    s.hidden = s.claimed = s.area = false;
    s.owner = p.num;
    s.kind = m.kind;
    s.at = s.sim = m.at;
    s.end = m.at + (C[m.kind].lifetime ?? C[m.kind].active ?? 1);
    s.x = m.x; s.z = m.z; s.height = 0; s.born = this.now;
    s.yaw = m.yaw + (m.back ? Math.PI : 0);
    s.target = m.target;
    s.progress = m.progress;
    s.lane = proj.lateral;
    s.branch = proj.shortcut;
    s.claimedMask = s.appliedMask = s.localMask = s.predictedMask = 0;
    return s;
  }

  _launch(p, m) {
    if (!this._validFireMsg(p, m)) return false;
    const kind = m.kind;
    if (kind === 'shield') {
      p.shield = m.at + C.shieldSeconds;
    } else if (kind === 'nitro' || kind === 'repair') {
      if (p.owned && p.pose) {
        if (kind === 'nitro') p.pose.applyNitro?.(C.nitro.time);
        else if (p.pose.repair) {
          p.pose.repair(C.repair.heal);
          this._syncHealth(p);
        }
      }
    } else if (kind === 'storm') {
      return false;
    } else {
      const s = this.shots.find(q => !q.active);
      if (!s) return false;
      this._initShot(s, p, m);
      if (kind === 'mine') {
        s.duration = m.back ? 0 : C.mine.flight;
        const offset = m.back ? -C.mine.drop : C.mine.throw;
        // Use the launch centreline so throws start from the car's road lane.
        const proj = this.track.projectInto(m.x, m.z, this._proj);
        s.landing = proj.s + offset;
        s.progress = proj.s;
        this._mine(s, 0);
      } else if (kind === 'shockwave') {
        s.area = true;
        s.radius = C.shockwave.radius;
        s.x = m.x; s.z = m.z; s.yaw = m.yaw;
        this._shockwaveSweep(s);
      }
      // Missile and Bolts start at the launch pose and move in step().
    }
    let cleared = true;
    if (kind === 'bolts') {
      let left = p.charges[m.slot] > 0 ? p.charges[m.slot] : C.bolts.count;
      left--;
      p.charges[m.slot] = left;
      if (left > 0) cleared = false;
      else p.slots[m.slot] = null;
    } else {
      p.slots[m.slot] = null;
      p.charges[m.slot] = 0;
    }
    p.lastFire = m.seq;
    if (p === this.local && cleared) this.select(-1);
    this.revision++;
    this.cue?.(kind, m.x, m.z, p.num, null, m.back);
    return true;
  }

  // Storm placement is host-authoritative. Patches land three abreast in the
  // leading car's lane of travel, far enough ahead to strike after the warning.
  _stormTargets() {
    const sc = this.track.shortcut || null;
    let lead = -1, best = -Infinity;
    for (let i = 0; i < COUNT; i++) {
      const p = this.players[i];
      if (!p.present || !p.pose || p.finished) continue;
      const pr = Number.isFinite(p.progress) ? p.progress : 0;
      if (pr > best) { best = pr; lead = i; }
    }
    if (lead < 0) return null;
    const leader = this.players[lead];
    const pose = leader.pose;
    const lp = this.track.projectInto(pose.x, pose.z, this._proj);
    const speed = Math.max(0, Number(pose.speed) || 0);
    const offset = Math.max(C.storm.minLead, Math.min(C.storm.maxLead, speed * C.storm.warning));
    const out = this._pose;
    let halfWidth = this.track.halfWidth;
    if (sc && lp.shortcut) {
      const d0 = (lp.s - sc.sFrom) * sc.length / (sc.sTo - sc.sFrom);
      const d1 = d0 + offset;
      if (d1 <= sc.length) {
        sampleBranch(sc, d1, out);
        halfWidth = sc.halfWidth;
      } else {
        this.track.sampleAt(this.track.wrapS(sc.sTo + (d1 - sc.length)), out);
      }
    } else {
      this.track.sampleAt(this.track.wrapS(lp.s + offset), out);
    }
    const lane = halfWidth * C.storm.laneShare;
    const radius = Math.max(C.storm.minRadius || 1.2, halfWidth * C.storm.radiusShare);
    const buf = this._stormBuf;
    for (let k = 0; k < 3; k++) {
      const lat = (k - 1) * lane;
      buf[k * 3] = out.x + out.nx * lat;
      buf[k * 3 + 1] = out.z + out.nz * lat;
      buf[k * 3 + 2] = radius;
    }
    return buf;
  }

  _freePatchCount() {
    let n = 0;
    for (let i = 0; i < this.patches.length; i++) if (!this.patches[i].active) n++;
    return n;
  }

  _nextFreePatch() {
    for (let i = 0; i < this.patches.length; i++) {
      if (!this.patches[i].active) return this.patches[i];
    }
    return null;
  }

  _castStorm(p, m) {
    if (!this.host || m.kind !== 'storm' || !this._validFireMsg(p, m)) return false;
    if (this._freePatchCount() < C.storm.count) return false;
    const pats = this._stormTargets();
    if (!pats) return false;
    const cast = {
      op: 'cast', num: p.num, seq: m.seq, slot: m.slot, kind: 'storm',
      at: m.at, x: m.x, z: m.z, warn: C.storm.warning,
      strikeAt: this.now + C.storm.warning,
      pats: pats.slice(),
    };
    this.session?.sendCombat(cast);
    this._apply(cast);
    return true;
  }

  // Strike times are absolute on the shared host combat clock so every phone
  // strikes when the leading car actually reaches the patches. A laggy guest
  // sees a correspondingly shorter warning before its own strike window.
  _applyCast(m) {
    const p = this.players[m.num];
    if (!p || !p.present || !Number.isInteger(m.slot) || m.slot < 0 || m.slot >= C.slots
        || !Number.isFinite(m.strikeAt)
        || !Array.isArray(m.pats) || m.pats.length !== C.storm.count * 3
        || !(m.seq > 0) || m.seq <= p.lastCast) return;
    if (p.finished || p.dead || p.slots[m.slot] !== 'storm') return;
    p.lastCast = m.seq;
    if (p.lastFire < m.seq) p.lastFire = m.seq;
    p.slots[m.slot] = null;
    p.charges[m.slot] = 0;
    if (p === this.local) this.select(-1);
    this.revision++;
    const strikeAt = Math.max(this.now, m.strikeAt);
    let made = 0;
    for (let n = 0; n < C.storm.count; n++) {
      const x = m.pats[n * 3], z = m.pats[n * 3 + 1], r = m.pats[n * 3 + 2];
      if (![x, z, r].every(Number.isFinite)) continue;
      const patch = this._nextFreePatch();
      if (!patch) break;
      patch.id = -((m.seq * COUNT + m.num) * 4 + n + 1);
      patch.active = true;
      patch.area = true;
      patch.kind = 'storm';
      patch.owner = p.num;
      patch.x = x; patch.z = z; patch.r = r;
      patch.at = m.at;
      patch.warnUntil = strikeAt;
      patch.end = strikeAt + C.storm.active;
      patch.born = this.now;
      patch.claimedMask = patch.appliedMask = patch.localMask = patch.predictedMask = 0;
      made++;
    }
    if (made) this.cue?.('storm', m.x, m.z, p.num);
  }

  // The host orders grants and consumes a projectile on its first claim.
  // A close race for a pickup is resolved against its spawn generation.
  _request(msg) {
    if (this.host) this.receive(msg, msg.num);
    else this.session.sendCombat(msg);
  }

  _publish(msg) {
    this.session?.sendCombat(msg);
    this._apply(msg);
  }

  receive(m, from) {
    if (!this.active || !m || !this.players[from]?.present) return;
    if (!this.host) {
      if (from === 0) this._apply(m);
      return;
    }
    const p = this.players[from];
    if (from !== m.num || p.finished) return;
    if (m.op === 'take') {
      const spot = this.pickups[m.spot], slot = p.slots.indexOf(null);
      if (!spot || p.dead || slot < 0 || spot.generation !== m.generation
          || spot.ready > this.now || !near(spot, m, C.pickupRadius)) return;
      this._publish({ op: 'grant', num: from, slot, spot: m.spot, generation: m.generation, ready: this.now + C.refill });
    } else if (m.op === 'fire') {
      if (m.kind === 'storm') this._castStorm(p, m);
      else if (this._launch(p, m)) this.session?.sendCombat(m, from);
    } else if (m.op === 'touch') {
      const attack = this._attack(m.id);
      if (!attack || p.dead) return;
      if (attack.area) {
        if (attack.kind !== 'storm' && attack.owner === from) return;
        const bit = 1 << from;
        if (attack.claimedMask & bit) return;
        attack.claimedMask |= bit;
      } else if (attack.owner === from) return;
      this._publish({ op: 'impact', id: m.id, num: from, blocked: !!m.blocked, x: m.x, z: m.z });
    } else if (m.op === 'health' && Number.isFinite(m.hp) && m.hp >= 0 && m.hp <= CONFIG.multiplayer.health.max) {
      this._apply(m);
      this.session.sendCombat(m, from);
    }
  }

  _shot(id) {
    for (let i = 0; i < this.shots.length; i++) {
      const s = this.shots[i];
      if (s.active && s.id === id) return s;
    }
    return null;
  }

  _attack(id) {
    const s = this._shot(id);
    if (s) return s;
    for (let i = 0; i < this.patches.length; i++) {
      const q = this.patches[i];
      if (q.active && q.id === id) return q;
    }
    return null;
  }

  _apply(m) {
    const p = this.players[m.num];
    if (m.op === 'grant') {
      const spot = this.pickups[m.spot];
      if (!spot || spot.generation !== m.generation) return;
      spot.generation++;
      spot.ready = m.ready;
      if (!p.present || p.dead || p.finished) return;
      p.slots[m.slot] = spot.kind;
      p.charges[m.slot] = spot.kind === 'bolts' ? C.bolts.count : 0;
      if (!p.slots[p.selected]) p.selected = m.slot;
      this.revision++;
      if (p === this.local) this.cue?.('pickup', spot.x, spot.z, p.num, spot);
    } else if (m.op === 'fire') {
      this._launch(p, m);
    } else if (m.op === 'cast') {
      this._applyCast(m);
    } else if (m.op === 'health') {
      this._health(p, m.hp);
    } else if (m.op === 'impact') {
      const attack = this._attack(m.id);
      if (!attack) return;
      const bit = m.num >= 0 ? (1 << m.num) : 0;
      if (attack.area) {
        if (attack.appliedMask & bit) return;
        attack.appliedMask |= bit;
      } else {
        attack.active = false;
        const other = this._shot(m.mine);
        if (other) {
          other.active = false;
          if (other.owner === this.self && attack.owner !== this.self) {
            this.cue?.('counter', m.x, m.z, this.self, other);
          }
        }
      }
      if (p && p.owned && !p.dead && !p.finished && !m.blocked && p.pose
          && !p.pose.wrecked && !(p.pose.protectTimer > 0)) {
        p.pose.applyDamage(C[attack.kind].damage);
        this._syncHealth(p);
      }
      const predicted = p && (attack.predictedMask & bit);
      if (predicted) attack.predictedMask &= ~bit;
      else this.cue?.(m.blocked ? 'block' : 'impact', m.x, m.z, m.num, attack);
      if (attack.owner === this.self && m.num !== this.self) {
        this.cue?.(m.num < 0 || m.blocked ? 'denied' : 'confirm', m.x, m.z, this.self, attack);
      }
    }
  }

  _health(p, hp) {
    p.health = hp;
    p.dead = hp <= 0;
    if (p.dead) {
      p.slots.fill(null);
      p.charges.fill(0);
      p.shield = 0;
      this.revision++;
    }
  }

  _syncHealth(p) {
    if (!p.pose || p.health === p.pose.health) return;
    this._health(p, p.pose.health);
    this.session?.sendCombat({ op: 'health', num: p.num, hp: p.health });
  }

  // Own-phone hit prediction: cut speed, jolt/effect and protection now.
  // Health stays untouched until the host confirms the hit.
  _predictHit(p, s, blocked) {
    const bit = 1 << p.num;
    s.predictedMask |= bit;
    if (blocked) {
      this.cue?.('block', s.x, s.z, p.num, s);
      return;
    }
    const cfg = C[s.kind];
    const hold = cfg.hold || C.hitHold;
    p.pose.applyHit?.(cfg.slow, hold, cfg.protect || 0);
    const dx = p.pose.x - s.x, dz = p.pose.z - s.z;
    p.pose.reactToAttack?.(s.kind, dx, dz);
    this.cue?.('impact', p.pose.x, p.pose.z, p.num, s);
  }

  _collect(c, p = this.local) {
    if (!c) return;
    // On the narrower shortcut the trigger circles overlap. Pick the nearest
    // icon once per pass, even while a guest is waiting for a reliable grant.
    let id = -1, closest = C.pickupRadius * C.pickupRadius;
    for (let i = 0; i < this.pickups.length; i++) {
      const spot = this.pickups[i];
      if (spot.ready > this.now) continue;
      const dx = spot.x - c.x, dz = spot.z - c.z, d2 = dx * dx + dz * dz;
      if (d2 <= closest) { closest = d2; id = i; }
    }
    if (id < 0) { p.lastRow = null; return; }
    const spot = this.pickups[id];
    if (spot.row === p.lastRow) return;
    p.lastRow = spot.row;
    if (!p.slots.includes(null)) return;
    this._request({ op: 'take', num: p.num, spot: id, generation: spot.generation, x: c.x, z: c.z });
  }

  _route(s, distance) {
    const sc = this.track.shortcut;
    if (s.branch && sc && distance >= sc.sFrom && distance <= sc.sTo) {
      return sampleBranch(sc, (distance - sc.sFrom) * sc.length / (sc.sTo - sc.sFrom), this._pose);
    }
    return this.track.sampleAt(distance, this._pose);
  }

  _mine(s, age) {
    const u = s.duration ? Math.min(1, age / s.duration) : 1;
    const pos = this._route(s, s.landing - C.mine.throw * (1 - u));
    s.height = 4 * u * (1 - u) * C.mine.height;
    s.x = pos.x + s.lane * pos.nx;
    s.z = pos.z + s.lane * pos.nz;
  }

  _missile(s, dt) {
    const t = this.players[s.target], cfg = C.missile;
    const advance = dt * cfg.speed;
    if (!t?.present || !t.pose || t.finished || t.pose.wrecked) s.target = -1;
    if (s.target < 0) {
      s.x += Math.sin(s.yaw) * advance;
      s.z += Math.cos(s.yaw) * advance;
      const wall = this.track.projectInto(s.x, s.z, this._proj);
      if (Math.abs(wall.lateral) > wall.halfWidth) s.hidden = true;
      return;
    }
    const sc = this.track.shortcut;
    const before = this.track.wrapS(s.progress);
    const target = this.track.projectInto(t.pose.x, t.pose.z, this._proj);
    const gap = t.progress + this.track.deltaS(t.pose.s, target.s) - s.progress;
    if (sc && before < sc.sFrom && before + advance >= sc.sFrom) s.branch = target.shortcut;
    if (sc && before > sc.sTo) s.branch = false;
    const ratio = sc && s.branch && before >= sc.sFrom && before < sc.sTo
      ? (sc.sTo - sc.sFrom) / sc.length : 1;
    s.progress += advance * ratio;
    const pos = this._route(s, this.track.wrapS(s.progress));
    const lane = gap < cfg.seekRange ? target.lateral : 0;
    const max = dt * cfg.lateralSpeed;
    s.lane += Math.max(-max, Math.min(max, lane - s.lane));
    s.x = pos.x + pos.nx * s.lane;
    s.z = pos.z + pos.nz * s.lane;
    s.yaw = pos.yaw;
    if (gap < -cfg.radius) s.target = -1;
  }

  _bolts(s, dt) {
    const advance = dt * C.bolts.speed;
    s.x += Math.sin(s.yaw) * advance;
    s.z += Math.cos(s.yaw) * advance;
    const wall = this.track.projectInto(s.x, s.z, this._proj);
    if (Math.abs(wall.lateral) > wall.halfWidth) s.hidden = true;
  }

  // Shockwave clears enemy missiles, bolts and mines around its centre.
  _shockwaveSweep(s) {
    const r2 = C.shockwave.radius * C.shockwave.radius;
    for (let i = 0; i < this.shots.length; i++) {
      const q = this.shots[i];
      if (!q.active || q === s || q.owner === s.owner || q.claimed) continue;
      if (q.kind === 'shockwave' || q.kind === 'storm') continue;
      const dx = q.x - s.x, dz = q.z - s.z;
      if (dx * dx + dz * dz <= r2) {
        q.active = false;
        if (s.owner === this.self) this.cue?.('counter', q.x, q.z, this.self, q);
      }
    }
  }

  _contacts(s) {
    const kind = s.kind, area = !!s.area;
    const missile = kind === 'missile', projectile = missile || kind === 'bolts';
    if (missile && this.host) {
      // A missile in the path of a Mine or an enemy Bolt is destroyed.
      for (let i = 0; i < this.shots.length; i++) {
        const q = this.shots[i];
        if (!q.active || q === s || q.hidden) continue;
        if (q.kind === 'mine' && this.now >= q.at + q.duration && near(q, s, C.interceptRadius)) {
          this._publish({ op: 'impact', id: s.id, mine: q.id, num: -1, x: s.x, z: s.z });
          return;
        }
        if (q.kind === 'bolts' && q.owner !== s.owner && near(q, s, C.interceptRadius)) {
          this._publish({ op: 'impact', id: s.id, mine: q.id, num: -1, x: s.x, z: s.z });
          return;
        }
      }
    }
    for (let i = 0; i < COUNT; i++) {
      const p = this.players[i], c = p.pose;
      if (!p.owned || !p.present || p.finished || c.wrecked || s.owner === i) continue;
      if (area && (s.localMask & (1 << i))) continue;
      const dx = s.x - c.x, dz = s.z - c.z;
      const dist = Math.hypot(dx, dz);
      const blocked = p.shield > this.now || c.protectTimer > 0 || (c.attackProtect || 0) > 0;
      if (!area && p === this.local && !blocked && dist < this._closest) {
        const heading = kind === 'mine' ? c.travel : s.yaw;
        const along = dx * Math.sin(heading) + dz * Math.cos(heading);
        const across = dx * Math.cos(heading) - dz * Math.sin(heading);
        const closing = s.target === i || (Math.abs(across) < C.warningWidth
          && (projectile ? along < 0 : along * c.speed > 0));
        const range = C.warningSeconds * (projectile ? C[kind].speed : Math.abs(c.speed));
        if (closing && dist < range) {
          this._closest = dist;
          this.threat = s;
        }
      }
      const hitDist = area ? s.radius : C[kind].radius;
      if (dist > hitDist) continue;
      if (kind === 'mine' && s.sim < s.at + s.duration) continue;
      if (area) s.localMask |= 1 << i;
      else s.claimed = true;
      this._predictHit(p, s, blocked);
      this._request({ op: 'touch', num: i, id: s.id, blocked, x: s.x, z: s.z });
      if (!area) return;
    }
  }

  _patchesStep(now) {
    const local = this.local;
    const c = local.pose;
    const warnRange = C.storm.warnRange || 130;
    for (let i = 0; i < this.patches.length; i++) {
      const patch = this.patches[i];
      if (!patch.active) continue;
      if (now > patch.end + C.reportGrace) { patch.active = false; continue; }
      if (c && !local.finished && !local.dead && !local.wrecked && !c.wrecked && local.shield <= now
          && now <= patch.end) {
        const dx = patch.x - c.x, dz = patch.z - c.z;
        const dist = Math.hypot(dx, dz);
        if (dist < warnRange && dist < this._closest) {
          this._closest = dist;
          this.threat = patch;
        }
      }
      if (now < patch.warnUntil || now > patch.end) continue;
      for (let j = 0; j < COUNT; j++) {
        const p = this.players[j], pose = p.pose;
        if (!p.owned || !p.present || !pose || p.finished || pose.wrecked) continue;
        if (patch.localMask & (1 << j)) continue;
        const dx = patch.x - pose.x, dz = patch.z - pose.z;
        if (dx * dx + dz * dz > patch.r * patch.r) continue;
        const blocked = p.shield > this.now || pose.protectTimer > 0 || (pose.attackProtect || 0) > 0;
        patch.localMask |= 1 << j;
        this._predictHit(p, patch, blocked);
        this._request({ op: 'touch', num: j, id: patch.id, blocked, x: patch.x, z: patch.z });
      }
    }
  }

  step(dt, now) {
    if (!this.active) return;
    this.now = now;
    this.frameTime = now * 1000;
    for (let i = 0; i < COUNT; i++) {
      const p = this.players[i];
      if (!p.present || !p.owned) continue;
      if (this.test && i) this._driveTarget(p, dt);
      this._syncHealth(p);
      if (!p.dead && !p.finished && (!this.test || !i)) this._collect(p.pose, p);
    }
    this._updateCatchUp();
    this.threat = null;
    this._closest = Infinity;
    for (let i = 0; i < this.shots.length; i++) {
      const s = this.shots[i];
      if (!s.active) continue;
      if (now > s.end + C.reportGrace) {
        s.active = false;
        // No earlier miss receipt: a reliable hit can still be in flight.
        if (s.owner === this.self && !s.area && !s.claimed && !this.local.finished) {
          this.cue?.('miss', s.x, s.z, this.self, s);
        }
        continue;
      }
      if (s.hidden || s.claimed || now < s.at) continue;
      if (s.kind === 'shockwave') {
        if (now <= s.born + C.shockwave.active) {
          this._shockwaveSweep(s);
          this._contacts(s);
        }
        continue;
      }
      if (now > s.end) { s.hidden = true; continue; }
      // Catch up a delayed fire event in collision-sized substeps.
      if (s.kind === 'mine') {
        if (s.duration && s.sim < s.at + s.duration) this._mine(s, now - s.at);
        s.sim = now;
        this._contacts(s);
      } else {
        while (s.sim < now && s.active && !s.hidden && !s.claimed) {
          const h = Math.min(CONFIG.physics.step, now - s.sim);
          if (s.kind === 'missile') this._missile(s, h);
          else this._bolts(s, h);
          s.sim += h;
          if (!s.hidden) this._contacts(s);
        }
        if (s.hidden) s.end = now;
      }
    }
    this._patchesStep(now);
    const t = this.threat;
    if (t && !this.local.dead) {
      const c = this.local.pose;
      const dir = (t.x - c.x) * Math.sin(c.yaw) + (t.z - c.z) * Math.cos(c.yaw);
      // A Storm has three adjacent patches. Changing nearest patch while
      // weaving across the road should not replay the alarm or vibration.
      if (this.warning !== t && !(t.kind === 'storm' && this.warning?.kind === 'storm'
          && t.warnUntil === this.warning.warnUntil)) this.cue?.('warning', t.x, t.z, this.self);
      this.warning = t;
      this.ahead = dir >= 0;
      this.warnUntil = now + C.warningHold;
    } else if (now >= this.warnUntil || this.local.dead || this.local.shield > now) this.warning = null;
  }
}
