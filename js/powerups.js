// Fixed-step combat shared by phones and the hidden solo range. Only discrete
// actions cross the reliable channel. Movement snapshots stay unchanged.
import { CONFIG } from './config.js';
import { Car } from './car.js';

const C = CONFIG.combat;
const COUNT = CONFIG.multiplayer.maxPlayers;
export const ITEMS = {
  missile: { colour: '#ff477c', path: 'M12 2 Q18 7 15 15 L19 20 14 18 12 22 10 18 5 20 9 15 Q6 7 12 2Z M12 9v2' },
  mine: { colour: '#ffba39', path: 'M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0 M12 1v4 M12 19v4 M1 12h4 M19 12h4 M9 9l6 6 M9 15l6-6' },
  shield: { colour: '#41faff', path: 'M12 2L21 6 20 13Q19 18 12 22Q5 18 4 13L3 6Z M8 12l3 3 5-6' },
};

function near(a, b, r) {
  const x = a.x - b.x, z = a.z - b.z;
  return x * x + z * z <= r * r;
}

// Sample the open shortcut at its actual distance, not the longer main span.
function sampleBranch(sc, distance, out) {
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
      points.push({ row, kind: row[i + 1], x: pose.x + pose.nx * d, z: pose.z + pose.nz * d });
    }
  }
  return points;
}

export class Combat {
  constructor(track) {
    this.track = track;
    this.pickups = makePickups(track);
    this.shots = Array.from({ length: C.poolSize }, () => ({ active: false }));
    this.players = Array.from({ length: COUNT }, (_, num) => ({
      num, slots: Array(C.slots), pose: null, targetCar: num ? new Car() : null,
    }));
    this._pose = {};
    this._proj = {};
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
    this.lastRow = null;
    this.warnUntil = 0;
    for (const spot of this.pickups) {
      spot.ready = spot.generation = 0;
    }
    for (const shot of this.shots) shot.active = false;
    for (const p of this.players) {
      p.slots.fill(null);
      p.selected = p.shield = p.lastFire = p.progress = 0;
      p.health = CONFIG.multiplayer.health.max;
      p.finished = p.dead = false;
      p.pose = p.num === this.self ? car : null;
      p.present = !!car && (this.test || session.race.nums.includes(p.num));
      p.owned = this.test || p.num === this.self;
      if (this.test && p.num) {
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
    if (c.updateHealth(dt, this.track) === 'respawned') {
      p.progress += this.track.deltaS(this.track.wrapS(p.progress), c.s);
    }
    if (c.wrecked) return;
    p.progress += cfg.speed * dt;
    c.s = this.track.wrapS(p.progress);
    const pos = this.track.sampleAt(c.s, this._pose);
    c.x = pos.x + pos.nx * cfg.lane;
    c.z = pos.z + pos.nz * cfg.lane;
    c.yaw = c.travel = pos.yaw;
    c.speed = cfg.speed;
  }

  // Same rendering interface as MpSession for non-competitive targets.
  sampleRemote(num, now, out) {
    const c = this.players[num].pose;
    if (!c) return false;
    out.x = c.x; out.z = c.z; out.yaw = c.yaw; out.speed = c.speed;
    out.steer = out.slipAngle = 0;
    out.drifting = out.boosting = out.braking = false;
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
    for (let i = 0; i < this.shots.length; i++) {
      const s = this.shots[i];
      if (s.owner === num) s.active = false;
    }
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

  _ahead() {
    let best = Infinity, target = -1;
    for (let i = 0; i < COUNT; i++) {
      const p = this.players[i];
      if (p === this.local || !p.present || !p.pose || p.finished || p.dead || p.pose.wrecked) continue;
      // The last snapshot carries lap progress, while x/z have already been
      // predicted to the present. Use that same visible position for targeting.
      const visible = this.track.projectInto(p.pose.x, p.pose.z, this._proj);
      const gap = p.progress + this.track.deltaS(p.pose.s, visible.s) - this.local.progress;
      if (gap > 0 && gap < best) {
        best = gap;
        target = i;
      }
    }
    return target;
  }

  fire(back = false) {
    const p = this.local, c = p.pose, slot = p.selected, kind = p.slots[slot];
    if (!this.active || !kind || p.finished || c.wrecked || p.dead) return false;
    const msg = { op: 'fire', num: this.self, seq: ++this.sequence, slot, kind, back,
      at: this.now, x: c.x, z: c.z, yaw: c.yaw, progress: p.progress,
      target: kind === 'missile' && !back ? this._ahead() : -1 };
    if (!this._launch(p, msg)) return false;
    this.session?.sendCombat(msg);
    return true;
  }

  _launch(p, m) {
    if (m.seq <= p.lastFire || p.finished || p.dead || p.slots[m.slot] !== m.kind
        || !Object.hasOwn(ITEMS, m.kind) || !Number.isSafeInteger(m.seq)
        || ![m.at, m.x, m.z, m.yaw, m.progress].every(Number.isFinite)) return false;
    if (m.kind === 'shield') p.shield = m.at + C.shieldSeconds;
    else {
      const s = this.shots.find(q => !q.active);
      if (!s) return false;
      const proj = this.track.projectInto(m.x, m.z, this._proj);
      s.id = m.seq * COUNT + p.num;
      s.active = true;
      s.hidden = s.claimed = false;
      s.owner = p.num;
      s.kind = m.kind;
      s.at = s.sim = m.at;
      s.end = m.at + C[m.kind].lifetime;
      s.x = m.x; s.z = m.z; s.height = 0;
      s.yaw = m.yaw + (m.back ? Math.PI : 0);
      s.target = m.target;
      s.progress = m.progress;
      s.lane = proj.lateral;
      s.branch = proj.shortcut;
      if (m.kind === 'mine') {
        s.duration = m.back ? 0 : C.mine.flight;
        const offset = m.back ? -C.mine.drop : C.mine.throw;
        s.landing = proj.s + offset;
        this._mine(s, 0);
      }
    }
    p.lastFire = m.seq;
    p.slots[m.slot] = null;
    if (p === this.local) this.select(-1);
    this.revision++;
    this.cue?.(m.kind, m.x, m.z, p.num);
    return true;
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
      if (this._launch(p, m)) this.session?.sendCombat(m, from);
    } else if (m.op === 'touch') {
      const shot = this._shot(m.id);
      if (!shot || shot.owner === from || p.dead) return;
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

  _apply(m) {
    const p = this.players[m.num];
    if (m.op === 'grant') {
      const spot = this.pickups[m.spot];
      if (spot.generation !== m.generation) return;
      spot.generation++;
      spot.ready = m.ready;
      if (!p.present || p.dead || p.finished) return;
      p.slots[m.slot] = spot.kind;
      if (!p.slots[p.selected]) p.selected = m.slot;
      this.revision++;
      if (p === this.local) this.cue?.('pickup', spot.x, spot.z, p.num);
    } else if (m.op === 'fire') {
      this._launch(p, m);
    } else if (m.op === 'health') {
      this._health(p, m.hp);
    } else if (m.op === 'impact') {
      const shot = this._shot(m.id);
      if (!shot) return;
      shot.active = false;
      const mine = this._shot(m.mine);
      if (mine) mine.active = false;
      if (p?.owned && !p.finished && !m.blocked && !p.pose.wrecked && !p.pose.protectTimer) {
        p.pose.applyDamage(C[shot.kind].damage);
        this._syncHealth(p);
      }
      this.cue?.(m.blocked ? 'block' : 'impact', m.x, m.z, m.num);
    }
  }

  _health(p, hp) {
    p.health = hp;
    p.dead = hp <= 0;
    if (p.dead) {
      p.slots.fill(null);
      p.shield = 0;
      this.revision++;
    }
  }

  _syncHealth(p) {
    if (p.health === p.pose.health) return;
    this._health(p, p.pose.health);
    this.session?.sendCombat({ op: 'health', num: p.num, hp: p.health });
  }

  _collect(c) {
    // On the narrower shortcut the trigger circles overlap. Pick the nearest
    // icon once per pass, even while a guest is waiting for a reliable grant.
    let id = -1, closest = C.pickupRadius * C.pickupRadius;
    for (let i = 0; i < this.pickups.length; i++) {
      const spot = this.pickups[i];
      if (spot.ready > this.now) continue;
      const dx = spot.x - c.x, dz = spot.z - c.z, d2 = dx * dx + dz * dz;
      if (d2 <= closest) { closest = d2; id = i; }
    }
    if (id < 0) { this.lastRow = null; return; }
    const spot = this.pickups[id];
    if (spot.row === this.lastRow) return;
    this.lastRow = spot.row;
    if (!this.local.slots.includes(null)) return;
    this._request({ op: 'take', num: this.self, spot: id, generation: spot.generation, x: c.x, z: c.z });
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

  _contacts(s) {
    const missile = s.kind === 'missile';
    if (missile && this.host) {
      for (let i = 0; i < this.shots.length; i++) {
        const q = this.shots[i];
        if (q.active && !q.hidden && q.kind === 'mine' && this.now >= q.at + q.duration
            && near(q, s, C.interceptRadius)) {
          this._publish({ op: 'impact', id: s.id, mine: q.id, num: -1, x: s.x, z: s.z });
          return;
        }
      }
    }
    for (let i = 0; i < COUNT; i++) {
      const p = this.players[i], c = p.pose;
      if (!p.owned || !p.present || p.finished || c.wrecked || s.owner === i) continue;
      const dx = s.x - c.x, dz = s.z - c.z;
      const dist = Math.hypot(dx, dz);
      const blocked = p.shield > this.now || c.protectTimer > 0;
      if (p === this.local && !blocked && dist < this._closest) {
        const heading = missile ? s.yaw : c.travel;
        const along = dx * Math.sin(heading) + dz * Math.cos(heading);
        const across = dx * Math.cos(heading) - dz * Math.sin(heading);
        const closing = s.target === i || (Math.abs(across) < C.warningWidth
          && (missile ? along < 0 : along * c.speed > 0));
        const range = C.warningSeconds * (missile ? C.missile.speed : Math.abs(c.speed));
        if (closing && dist < range) {
          this._closest = dist;
          this.threat = s;
        }
      }
      if (dist > C[s.kind].radius || (!missile && s.sim < s.at + s.duration)) continue;
      s.claimed = true;
      this._request({ op: 'touch', num: i, id: s.id, blocked, x: s.x, z: s.z });
      return;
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
    }
    if (!this.local.dead && !this.local.finished) this._collect(this.local.pose);
    this.threat = null;
    this._closest = Infinity;
    for (let i = 0; i < this.shots.length; i++) {
      const s = this.shots[i];
      if (!s.active) continue;
      if (now > s.end + C.reportGrace) { s.active = false; continue; }
      if (s.hidden || s.claimed || now < s.at) continue;
      if (now > s.end) { s.hidden = true; continue; }
      // Catch up a delayed fire event in collision-sized substeps.
      if (s.kind === 'mine') {
        if (s.duration && s.sim < s.at + s.duration) this._mine(s, now - s.at);
        s.sim = now;
        this._contacts(s);
      } else {
        while (s.sim < now && s.active && !s.hidden && !s.claimed) {
          const h = Math.min(CONFIG.physics.step, now - s.sim);
          this._missile(s, h);
          s.sim += h;
          if (!s.hidden) this._contacts(s);
        }
        if (s.hidden) s.end = now;
      }
    }
    const t = this.threat;
    if (t && !this.local.dead) {
      const c = this.local.pose;
      const dir = (t.x - c.x) * Math.sin(c.yaw) + (t.z - c.z) * Math.cos(c.yaw);
      if (this.warning !== t) this.cue?.('warning', t.x, t.z, this.self);
      this.warning = t;
      this.ahead = dir >= 0;
      this.warnUntil = now + C.warningHold;
    } else if (now >= this.warnUntil || this.local.dead || this.local.shield > now) this.warning = null;
  }
}
