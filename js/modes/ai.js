// Host-side driving decisions. The controller writes ordinary inputs and
// spends real inventory. Car, RaceMode and Combat own all consequences.
import { CONFIG, RACER_IDS } from '../config.js';
import { Car } from '../car.js';
import { sampleBranch } from '../powerups.js';
import { RaceMode } from './race.js';
import { ContactResolver } from './mp-rules.js';

const A = CONFIG.racing, C = CONFIG.combat;
const clamp = (v, r) => Math.max(-r, Math.min(r, v));
const angle = d => Math.atan2(Math.sin(d), Math.cos(d));

export class Driver {
  constructor(track, entry, seed) {
    this.track = track;
    this.num = entry.num;
    this.skill = A.skills[entry.ai];
    this.seed = seed;
    this.car = new Car();
    this.car.placeOnGrid(track, entry.grid);
    this.car.num = this.num;
    this.race = new RaceMode(track);
    this.race.records = false;
    this.contacts = new ContactResolver();
    this.contacts.reset(this.num);
    this.input = { steer: 0, brake: false, coast: false };
    this.near = {};
    this.far = {};
    this.snapshot = {};
    this.remotes = [];
    this.lane = this.desired = this.car.proj.lateral;
    this.bias = this.random() * 2 - 1;
    this.think = this.random() * this.skill.think;
    this.nextFire = this.bend = this.error = this.change = this.driftUntil = 0;
    this.cut = false;
    this.routeLap = -1;
  }

  random() {
    this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  // Look ahead in actual metres even on the compressed shortcut.
  aim(distance, out) {
    const c = this.car, t = this.track, sc = t.shortcut;
    if (sc && this.cut && c.s < sc.sTo) {
      const offset = c.s - sc.sFrom;
      const d = distance + (offset < 0 ? offset : offset * sc.length / (sc.sTo - sc.sFrom));
      if (d >= 0 && d < sc.length) return sampleBranch(sc, d, out);
      if (d >= sc.length) return t.sampleAt(sc.sTo + d - sc.length, out);
    }
    return t.sampleAt(c.s + distance, out);
  }

  plan(game) {
    const c = this.car, p = game.players[this.num], road = c.proj, sc = this.track.shortcut;
    const now = game.now, skill = this.skill;
    if (sc && c.s > sc.sFrom - 100 && c.s < sc.sTo) {
      if (this.routeLap !== this.race.lap) {
        this.routeLap = this.race.lap;
        this.cut = this.random() < skill.cut;
      }
      // A shove at the fork can put us on the other road.
      if (road.shortcut || c.s > sc.sFrom + 30) this.cut = road.shortcut;
    }
    this.aim(5, this.near);
    this.aim(A.lineRange, this.far);
    this.bend = angle(this.near.yaw - this.far.yaw);
    if (now >= this.change) {
      this.error = (this.random() * 2 - 1) * skill.precision;
      this.change = now + 0.8 + this.random();
      this.tryDrift = this.random() < skill.drift;
    }
    const fork = sc && this.cut && c.s > sc.sFrom - 35 && c.s < sc.sTo + 10;
    const limit = (fork ? sc.halfWidth : road.halfWidth) - 2;
    let lane = clamp(this.bend * 3, 2) + this.bias + this.error;
    let ahead = Infinity, rear = Infinity, nearest = Infinity, pass = null, defend = null;
    let leading = true, frontShot = Infinity, rearShot = Infinity;
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    for (const rival of game.players) {
      const other = rival.pose;
      if (!other || !rival.present || rival === p || rival.finished || other.wrecked) continue;
      if (rival.progress > p.progress) leading = false;
      const dx = other.x - c.x, dz = other.z - c.z;
      const d = Math.hypot(dx, dz);
      const along = dx * fx + dz * fz, across = dx * fz - dz * fx;
      if (rival.shield <= now && !other.protected) {
        nearest = Math.min(nearest, d);
        if (Math.abs(across) < C.bolts.radius) {
          if (along > 0) frontShot = Math.min(frontShot, d);
          else rearShot = Math.min(rearShot, d);
        }
      }
      if (d > A.trafficRange) continue;
      const relative = dx * road.nx + dz * road.nz;
      if (along > -2 && d < ahead && Math.abs(relative) < A.passWidth &&
          (other.speed < c.speed + 1 || d < 8)) {
        pass = road.lateral + relative;
        ahead = d;
      } else if (along < -5 && d < rear && other.speed > c.speed) {
        defend = road.lateral + relative;
        rear = d;
      }
    }

    // Prefer useful pickups reachable from this line. Give up contested
    // lanes when there's a slower car or a visible hazard in the way.
    if (p.slots.includes(null)) {
      let best = -Infinity;
      for (const spot of game.pickups) {
        if (spot.ready > now) continue;
        const dx = spot.x - c.x, dz = spot.z - c.z;
        const along = dx * road.tx + dz * road.tz;
        if (along < 2 || along > A.lineRange || Math.abs(dx * road.nx + dz * road.nz) > 16) continue;
        const branch = spot.row[4] === 'shortcut';
        if (branch !== !!road.shortcut) continue;
        const value = spot.kind === 'repair' ? (c.health <= 60 ? 6 : -2)
          : spot.kind === 'storm' ? (leading ? -2 : 4)
          : spot.kind === 'shield' || spot.kind === 'nitro' ? 3 : 2;
        const score = value - Math.abs(spot.lane - road.lateral) * 0.38 + this.random() * skill.precision;
        if (score > best) { best = score; lane = spot.lane; }
      }
    }
    if (defend !== null && rear < A.defendRange && leading) lane = clamp(defend, limit / 2);
    if (pass !== null) {
      const side = Math.abs(pass) < 1 ? Math.sign(this.bias) : -Math.sign(pass);
      lane = pass + side * A.passWidth;
    }

    let danger = false, counter = false, incomingRear = false;
    for (const s of game.shots) {
      if (!s.active || s.hidden || s.claimed || s.owner === this.num || s.area) continue;
      const dx = s.x - c.x, dz = s.z - c.z, d = Math.hypot(dx, dz);
      if (d > A.hazardRange) continue;
      const along = dx * road.tx + dz * road.tz;
      const across = dx * road.nx + dz * road.nz;
      if (s.kind === 'mine') {
        if (along < 0 || Math.abs(across) > A.passWidth) continue;
        lane = road.lateral + across > 0 ? -limit : limit;
      } else if (s.target !== this.num && (Math.abs(across) > A.passWidth ||
          dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw) >= 0)) continue;
      danger = true;
      counter ||= d < C.shockwave.radius;
      incomingRear ||= along < 0 && d < A.counterRange && s.kind === 'missile';
    }
    for (const s of game.patches) {
      if (!s.active || now > s.end) continue;
      const dx = s.x - c.x, dz = s.z - c.z;
      if (dx * road.tx + dz * road.tz < 0 || Math.hypot(dx, dz) > A.hazardRange) continue;
      danger = true;
      lane = Math.sign(this.bias) * C.storm.laneShare * road.halfWidth / 2;
    }
    this.desired = clamp(lane, limit);
    if (now < this.nextFire || this.random() > skill.use) return;
    let best = 0, slot = -1, back = false;
    for (let i = 0; i < C.slots; i++) {
      let score = 0, reverse = false;
      switch (p.slots[i]) {
        case 'repair': if (c.health <= 65 || (danger && c.health < 85)) score = 8; break;
        case 'shield': if (p.shield <= now && (danger || nearest < 9)) score = 9; break;
        case 'shockwave': if (counter || nearest < C.shockwave.radius) score = counter ? 10 : 7; break;
        case 'nitro':
          if (c.nitroTime <= 0 && c.boostTime <= 0 && c.slowTime <= 0 &&
              Math.abs(this.bend) < A.straightAngle && !c.wallContact) score = 4;
          break;
        case 'storm': if (!leading) score = 5; break;
        case 'missile':
          reverse = rearShot < A.boltRange && (leading || rearShot < frontShot);
          if (reverse || !leading || frontShot < A.boltRange) score = 5;
          break;
        case 'bolts':
          reverse = incomingRear || rearShot < frontShot;
          if (incomingRear || Math.min(frontShot, rearShot) < A.boltRange) score = incomingRear ? 8 : 6;
          break;
        case 'mine':
          reverse = incomingRear || rear < A.trafficRange || rearShot < A.boltRange || leading;
          if (reverse || frontShot < C.mine.throw) score = incomingRear ? 8 : 3;
          break;
      }
      if (score > best) { best = score; slot = i; back = reverse; }
    }
    if (slot >= 0) {
      p.selected = slot;
      if (game.fire(back, p)) this.nextFire = now + A.fireGap;
    }
  }

  drive(h, game) {
    const c = this.car, input = this.input;
    if (game.now >= this.think) {
      this.plan(game);
      this.think = game.now + this.skill.think;
    }
    const recovery = c.wallContact || Math.abs(c.proj.lateral) > c.proj.halfWidth - 1.6;
    this.lane += clamp((recovery ? 0 : this.desired) - this.lane, A.laneRate * h);
    const target = this.aim(Math.max(A.minLook, c.speed * A.lookTime), this.near);
    const yaw = Math.atan2(target.x + target.nx * this.lane - c.x, target.z + target.nz * this.lane - c.z);
    const error = angle(c.yaw - yaw);
    const bend = Math.abs(this.bend);
    input.steer = clamp(error * A.turnGain, 1);
    const cornerSpeed = CONFIG.car.topSpeed * this.skill.pace;
    if (this.tryDrift && !recovery && bend > A.driftAngle && Math.abs(input.steer) > 0.24 &&
        c.speed > cornerSpeed * 0.8 && c.boostTime <= 0 && !c.drifting) {
      this.driftUntil = game.now + CONFIG.car.driftBoostMinTime + 0.06;
    }
    input.brake = !recovery && c.speed > CONFIG.car.driftMinSpeed &&
      ((game.now < this.driftUntil && Math.abs(input.steer) > 0.13) ||
       (bend > A.cornerAngle && c.speed > cornerSpeed + 1));
    return input;
  }
}

// A single fleet exists only on the host (including the offline solo host).
export class Fleet {
  constructor(session, seed = Math.random() * 4294967296) {
    this.session = session;
    this.byNum = Array(RACER_IDS).fill(null);
    this.list = [];
    this.alpha = 1;
    for (const entry of session.race.players) {
      if (!entry.ai) continue;
      const bot = new Driver(session.track, entry, (seed + entry.num * 2654435761) >>> 0);
      this.list.push(bot);
      this.byNum[entry.num] = bot;
    }
  }

  confirm(num, hit) {
    const bot = this.byNum[num];
    if (!bot.race.finished) bot.contacts.confirm(bot.car, hit);
  }

  sample(num, out) {
    const b = this.byNum[num], c = b.car;
    c.interpolate(this.alpha, out);
    out.health = c.health;
    out.protected = c.protectTimer > 0;
    out.wrecked = c.wrecked;
    out.finished = b.race.finished;
    return true;
  }

  step(h, game, humans) {
    const s = this.session;
    for (const b of this.list) {
      const c = b.car, r = b.race, prev = c.s;
      if (!c.wrecked) {
        if (r.finished) {
          b.input.coast = true;
          b.input.steer = 0;
          b.input.brake = false;
        } else b.drive(h, game);
        c.step(h, b.input, s.track);
      }
      if (c.updateHealth(h, s.track) === 'respawned') {
        b.lane = b.desired = b.think = b.driftUntil = 0;
      }
      const finished = r.finished;
      r.step(h, prev, c.s);
      game.observe(b.num, c, r.lapTimes.length, r.started);
      if (!finished && r.finished) {
        game.players[b.num].finished = true;
        s._recordFinish(b.num, r.totalTime, r.lapTimes);
      }
      c.protected = c.protectTimer > 0;
    }
    for (const b of this.list) {
      if (b.race.finished || b.car.wrecked) continue;
      const others = b.remotes;
      others.length = 0;
      for (const rival of humans) if (!game.players[rival.num].finished) others.push(rival);
      for (const rival of this.list) if (rival !== b && !rival.race.finished) others.push(rival.car);
      b.contacts.raceTime = b.race.raceTime;
      const before = b.car.s;
      for (const ev of b.contacts.resolve(b.car, s.track, others)) s.sendBump(ev.num, ev, b.num);
      // Positional separation happens after the bot's normal race step.
      // Account for that segment before the next step forgets its origin.
      if (b.car.s !== before) {
        const r = b.race;
        r.checkCrossing(before, b.car.s);
        game.observe(b.num, b.car, r.lapTimes.length, r.started);
        if (r.finished) {
          game.players[b.num].finished = true;
          s._recordFinish(b.num, r.totalTime, r.lapTimes);
        }
      }
    }
  }
}
