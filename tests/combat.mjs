// Run with node tests/combat.mjs. Use production session routing and car health.
import assert from 'node:assert/strict';
import { Track } from '../js/track.js';
import map from '../js/maps/neon-loop.js';
import { Car, railLimit } from '../js/car.js';
import { Combat } from '../js/powerups.js';
import { MpSession } from '../js/modes/mp.js';
import { CONFIG } from '../js/config.js';
import { encodeState, decodeState, RemoteTrack, FLAG } from '../js/modes/mp-rules.js';

const track = new Track(map.track), dt = 1 / 60;
function carAt(s) {
  const c = new Car();
  c.reset(track);
  const pos = track.sampleAt(s, {});
  c.s = s; c.x = pos.x; c.z = pos.z;
  c.yaw = c.travel = pos.yaw;
  return c;
}
const game = new Combat(track);
game._driveTarget = () => {}; // Place stationary fixtures instead of following the solo path.
function setup(s = 10, victim = 30) {
  game.reset(carAt(s));
  game.observe(0, game.local.pose, 0, true);
  game.players[1].pose = carAt(victim);
  game.players[1].progress = victim;
  game.remove(2); game.remove(3);
  return game.players[1].pose;
}
function advance(t) {
  for (let i = 0; i < Math.round(t / dt); i++) {
    // Each car's own phone ticks its hit timers even when the fixture keeps
    // the car stationary (solo test targets use _driveTarget for this).
    for (const p of game.players) if (p.owned) p.pose?.tickStatus?.(dt);
    game.step(dt, game.now + dt);
  }
}
function fire(kind, back = false) {
  game.local.slots[game.local.selected] = kind;
  assert.ok(game.fire(back));
  return game.shots.find(s => s.active && s.id === game.sequence * game.players.length);
}

// The shooter must not see a local prediction as a confirmed hit. A shot
// hidden by a wall may still receive an ordered result during reportGrace.
for (const outcome of ['confirm','denied','miss']) {
  setup();
  const cues = [];
  game.cue = kind => cues.push(kind);
  const shot = fire('missile');
  shot.hidden = true;
  shot.end = game.now;
  advance(CONFIG.combat.reportGrace - dt);
  assert.deepEqual(cues, ['missile']);
  if (outcome !== 'miss') {
    const receipt = { op: 'impact', id: shot.id, num: 1, x: shot.x, z: shot.z, blocked: outcome === 'denied' };
    game._apply(receipt);
    game._apply(receipt);
  }
  advance(.2);
  assert.deepEqual(cues.filter(k=>['confirm','denied','miss'].includes(k)), [outcome]);
  assert.equal(game.players[1].pose.health, outcome === 'confirm' ? 65 : 100);
  game.cue = null;
}

setup(45);
game.step(0, 0);
assert.deepEqual(game.local.slots, ['missile', null, null]);
game.step(0, 2.99);
assert.equal(game.local.slots[1], null);
game.step(0, 3);
game.step(0, 4);
game.step(0, 6);
assert.deepEqual(game.local.slots, Array(3).fill('missile'));
game.step(0, 9);
assert.equal(game.pickups[1].generation, 3);
game.select(1); game.select(-1);
assert.equal(game.local.selected, 2);

// Straddling two shortcut triggers should grant only the nearest item.
setup();
const row = game.pickups.filter(p => p.row[4] === 'shortcut');
game.local.pose.x = row[0].x * .45 + row[1].x * .55;
game.local.pose.z = row[0].z * .45 + row[1].z * .55;
advance(.1);
assert.deepEqual(game.local.slots, [row[1].kind, null, null]);

// A moving target on a bend appears ahead even though its snapshot was
// ten metres behind us. Track the sampled car and keep the shooter immune.
const moving = new Combat(track);
moving.reset(carAt(100));
moving.observe(0, moving.local.pose, 0, true);
moving.remove(2); moving.remove(3);
const bot = moving.players[1];
bot.progress = 125;
moving._driveTarget(bot, 0);
bot.pose.s = bot.progress = 90;
moving.local.slots[0] = 'missile';
assert.ok(moving.fire());
assert.equal(moving.shots[0].target, 1);
bot.progress = 125;
for (let i = 1; i <= 90; i++) moving.step(dt, i * dt);
assert.equal(bot.pose.health, 65);
assert.equal(moving.local.pose.health, 100);

let target = setup(10, 220);
game.players[2].present = true;
game.players[2].pose = carAt(260);
game.players[2].progress = 260;
assert.equal(fire('missile').target, 1);
advance(4);
assert.equal(target.health, 65);
assert.equal(game.local.pose.health, 100);
assert.equal(game.players[2].pose.health, 100);
target = setup(28, 10);
assert.equal(fire('missile', true).target, -1);
advance(0.4);
assert.equal(target.health, 65);
const straight = fire('missile');
assert.equal(straight.target, -1);
advance(4);
assert.ok(!straight.active || straight.hidden);

target = setup(25, 21.5);
fire('mine', true);
advance(0.1);
assert.equal(target.health, 60);
target = setup(10, 38);
const thrown = fire('mine');
advance(0.2);
assert.ok(thrown.height > 0 && target.health === 100);
advance(0.3);
assert.equal(target.health, 60);
target = setup(10, 70);
const mine = fire('mine');
advance(0.5);
fire('missile');
advance(1);
assert.ok(!mine.active && target.health === 100);
const dodged = fire('mine', true);
game.step(0, 32);
assert.ok(dodged.hidden || !dodged.active);
assert.equal(target.health, 100);
assert.equal(game.local.pose.health, 100);

target = setup();
fire('shield');
assert.equal(game.local.shield, 5);
game.local.pose.applyDamage(4); // bumps bypass shield
assert.equal(game.local.pose.health, 96);
game.players[1].shield = 5;
fire('missile');
advance(1);
assert.equal(target.health, 100);
game.players[1].progress = 38;
Object.assign(target, carAt(38));
fire('mine');
advance(4.1);
assert.equal(target.health, 100);
// Round 2: Missile/Mine/Storm grant 1.5 s of attack protection, so space the
// three missiles beyond the protection window before checking the wreck.
game.players[1].slots.fill('shield');
for (let i = 0; i < 3; i++) { fire('missile'); advance(1.7); }
assert.ok(target.wrecked && game.players[1].slots.every(x => !x));
assert.equal(target.updateHealth(3, track), 'respawned');
assert.equal(target.health, 100);
assert.equal(target.protectTimer, 2);
advance(0.1);
fire('missile');
advance(0.5);
assert.equal(target.health, 100);
target = setup();
game.players[1].finished = true;
fire('missile');
advance(0.5);
assert.equal(target.health, 100);
game.local.finished = true;
game.local.slots[0] = 'mine';
assert.equal(game.fire(), false);
setup();
fire('missile'); fire('mine');
game.remove(0);
assert.ok(game.shots.every(s => !s.active));
setup();
fire('missile'); fire('mine'); fire('shield');
game.local.slots[0] = 'mine';
game.reset();
assert.ok(!game.active && game.shots.every(s => !s.active));
assert.ok(game.players.every(p => !p.shield && p.slots.every(x => !x)));
assert.ok(game.pickups.every(p => p.ready === 0));
game.reset(carAt(45));
game.step(0, 0);
assert.deepEqual(game.local.slots, ['missile', null, null]);
assert.equal(game.sequence, 0);
console.log('Inventory, pursuit, straight shots, mine interception, Shield, wreck, finish, leave and reset passed.');

// Drop fast snapshots. Model reliable retransmission by delaying every fifth
// event another RTT, preserving order. Duplicate impacts to stress idempotence.
for (const delay of [50, 150, 300]) {
  let tick = 0, lost = 0, sent = 0, warned = false, retries = 0;
  const queue = [], games = [new Combat(track), new Combat(track)];
  const cars = [carAt(45), carAt(45)];
  const sessions = ['host', 'guest'].map((role, i) => {
    const s = new MpSession({ role, track, now: () => tick * 1000 * dt });
    Object.assign(s, { phase: 'race', selfNum: i, race: { startAt: 1000, nums: [0, 1] } });
    games[i].reset(cars[i], s);
    s.onCombat = (data, from) => games[i].receive(data, from);
    return s;
  });
  function wire(deliver) {
    let due = 0, count = 0;
    return msg => {
      const retry = ++count % 5 === 0;
      if (retry) retries++;
      due = Math.max(due, tick + Math.ceil(delay * 0.06) * (retry ? 3 : 1));
      queue.push({ due, run() {
        deliver(msg);
        if (msg.data.op === 'impact') deliver(msg);
      } });
    };
  }
  const link = { num: 1, send: wire(m => sessions[1]._onGuestMessage(m)) };
  sessions[0].players = [{ num: 0 }, { num: 1, link }];
  sessions[1].link = { send: wire(m => sessions[0]._onHostMessage(link, m)) };
  games[1].cue = kind => { if (kind === 'warning') warned = true; };
  function run(seconds) {
    const end = tick + Math.round(seconds / dt);
    for (; tick < end; tick++) {
      while (queue.some(m => m.due <= tick)) queue.splice(queue.findIndex(m => m.due <= tick), 1)[0].run();
      games.forEach((g, i) => {
        g.observe(i, cars[i], 0, true);
        if (tick % 3 === 0) {
          if (++sent % 10 < 3) lost++;
          else {
            const pose = { ...cars[i] };
            queue.push({ due: tick + delay * 0.06, run: () => games[1-i].observe(i, pose, 0, true) });
          }
        }
        g.step(dt, tick * dt);
      });
    }
  }
  run(1);
  for (const g of games) {
    assert.equal(g.players[0].slots[0], 'missile');
    assert.equal(g.players[1].slots[0], null);
  }
  Object.assign(cars[0], carAt(10));
  Object.assign(cars[1], carAt(100));
  run(1);
  assert.ok(games[0].fire());
  assert.ok(games[0].shots[0].active);
  run(4);
  assert.ok(warned);
  assert.equal(cars[1].health, 65);
  Object.assign(cars[1], { ...carAt(45), health: 65 });
  Object.assign(cars[0], carAt(30));
  run(2);
  assert.ok(games[1].fire(true));
  run(4);
  assert.ok(retries > 0);
  for (const g of games) assert.deepEqual(g.players.slice(0, 2).map(p => p.health), [65, 65]);
  assert.deepEqual(cars.map(c => c.health), [65, 65]);
  sessions[1]._onGuestMessage({ t: 'combat', race: 999, data: { op: 'health', num: 0, hp: 0 } });
  assert.equal(games[1].players[0].health, 65);
  console.log(delay, 'ms one-way, fast loss', lost + '/' + sent, 'retries', retries, 'both peers [65,65]');
}

// =================================================================== Round 2
// A straight test track isolates longitudinal physics from steering and bends.
const flat = {
  halfWidth: 50, length: 100000,
  gridPose(o) { o.x = 0; o.z = 0; o.yaw = 0; return o; },
  projectInto(x, z, out) {
    out.s = z; out.cx = 0; out.cz = z; out.tx = 0; out.tz = 1; out.nx = 1; out.nz = 0;
    out.lateral = x; out.halfWidth = this.halfWidth; out.segTx = 0; out.segTz = 1;
    return out;
  },
  wrapS(s) { return s; },
  deltaS(a, b) { return b - a; },
};
function drive(car, seconds, input = { steer: 0, brake: false }) {
  let max = 0;
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    car.step(dt, input, flat);
    max = Math.max(max, car.speed);
  }
  return max;
}
function flatCar(speed = 0) {
  const c = new Car();
  c.reset(flat);
  c.speed = speed;
  return c;
}

// Clean top speed, drift boost, Nitro cap, non-stacking and durations.
assert.equal(CONFIG.car.topSpeed, 36);
{
  const clean = drive(flatCar(36), 2);
  assert.ok(clean >= 35.95 && clean <= 36.0001, 'clean top ' + clean);
  const boostCar = flatCar(36);
  boostCar.boostTime = CONFIG.car.driftBoostTime;
  const boost = drive(boostCar, CONFIG.car.driftBoostTime);
  assert.ok(boost <= 36 + CONFIG.car.driftBoostSpeed + 0.001 && boost > 45, 'drift boost ' + boost);
  const nitroCar = flatCar(36);
  assert.equal(nitroCar.applyNitro(), true);
  const nitro = drive(nitroCar, CONFIG.combat.nitro.time);
  assert.ok(nitro <= 36 + CONFIG.combat.nitro.speed + 0.001 && nitro > 50, 'nitro ' + nitro);
  assert.ok(nitro > boost, 'Nitro must beat drift boost');
  // Concurrent bursts keep the faster cap only (53, not 47.9 + 17).
  const bothCar = flatCar(36);
  bothCar.boostTime = 0.7;
  bothCar.applyNitro(2);
  const both = drive(bothCar, 2);
  assert.ok(both <= 53.001 && Math.abs(both - nitro) < 1.5, 'non-stacking ' + both);
  // Re-firing Nitro refreshes to 2 s; it never adds 2 + 2.
  const dur = flatCar(36);
  dur.applyNitro(2);
  drive(dur, 0.5);
  dur.applyNitro(2);
  drive(dur, 1.8);
  assert.ok(dur.nitroTime > 0);
  drive(dur, 0.3);
  assert.equal(dur.nitroTime, 0);
  console.log(`Caps: clean ${clean.toFixed(2)}, drift boost ${boost.toFixed(2)}, Nitro ${nitro.toFixed(2)}, both ${both.toFixed(2)} m/s`);
}

// Integrate the speed deficit until the car is back at the clean cap.
for (const kind of ['bolts', 'shockwave', 'missile', 'storm', 'mine']) {
  const c = flatCar(CONFIG.car.topSpeed), hit = CONFIG.combat[kind];
  c.applyHit(hit.slow, hit.hold || CONFIG.combat.hitHold, hit.protect || 0);
  let lost = 0;
  const straight = { steer: 0, brake: false };
  for (let i = 0; i < 120 / dt; i++) {
    c.step(dt, straight, flat);
    lost += dt * (1 - c.speed / CONFIG.car.topSpeed);
  }
  assert.ok(lost > 0 && lost < 2);
  console.log(kind, 'speed-only time loss', lost.toFixed(3), 's');
}

// Sample the entire recovery including displacement. Match a clean control
// rather than assuming that integration holds exactly 36 m/s.
for (const kind of Object.keys(CONFIG.combat.reaction)) {
  const cfg = CONFIG.combat[kind], results = [];
  for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    const c = flatCar(36), clean = flatCar(36);
    c.applyHit(cfg.slow, cfg.hold, cfg.protect);
    c.reactToAttack(kind, dx, dz);
    if (dx) assert.equal(Math.sign(c.bargeX), dx);
    const snap = encodeState(0, 1, { ...c, slip: c.slipAngle, flags: FLAG.started }, 0, 1);
    assert.equal(snap.length, 28);
    const remote = new RemoteTrack();
    remote.push(decodeState(snap), 300);
    const out = {};
    remote.sample(300, flat, out);
    drive(c, .3);
    assert.ok(Math.hypot(c.x - out.x, c.z - out.z) < .02, kind + ' velocity replay');
    drive(c, 1.2);
    assert.equal(Math.hypot(c.bargeX, c.bargeZ), 0);
    assert.ok(Math.abs(c.slipAngle) < .001);
    drive(c, 18.5);
    drive(clean, 20);
    const loss = (clean.z - c.z) / 36;
    assert.ok(loss > 0 && loss < 1.6 && Math.abs(c.x) < 10);
    results.push([+loss.toFixed(3), +c.x.toFixed(2)]);
    const rail = { ...flat, halfWidth: 5.7 };
    c.x = dx * 4.5;
    c.reactToAttack(kind, dx, dz);
    c.step(dt, { steer: 1 }, rail);
    assert.ok(c.steer > 0);
    for (let i = 0; i < 90; i++) {
      c.step(dt, { steer: 0 }, rail);
      const proj = rail.projectInto(c.x, c.z, {});
      assert.ok(Math.abs(c.x) <= railLimit(proj, c.yaw) + 1e-5);
    }
  }
  console.log(kind, 'front, left, rear, right [loss s, lateral m]', JSON.stringify(results));
}
{
  const c = flatCar(36);
  for (let i = 0; i < 12; i++) c.reactToAttack('shockwave', 1, 0);
  assert.ok(Math.abs(c.slipAngle) <= CONFIG.combat.maxSlip);
  assert.equal(c.bargeX, CONFIG.combat.shockwave.shoveSpeed);
  c.kickZ = .001;
  drive(c, dt);
  assert.ok(c.bargeX > 40, 'ending a bump must not erase attack motion');
  c.applyDamage(100);
  assert.equal(c.bargeX, 0);
}

// Closed-loop recovery on the real course with the clean-lap controller.
// Require half a second on line to distinguish recovery from overshoot.
for (const kind of Object.keys(CONFIG.combat.reaction)) {
  const c = carAt(10), cfg = CONFIG.combat[kind], pos = {};
  c.speed = 36;
  c.applyHit(cfg.slow, cfg.hold, cfg.protect);
  c.reactToAttack(kind, Math.cos(c.yaw), -Math.sin(c.yaw));
  let peak = 0, stable = 0, line = 0, pace = 0, rails = 0;
  for (let i = 1; i <= 600; i++) {
    track.sampleAt(c.s + 20, pos);
    const error = c.yaw - Math.atan2(pos.x - c.x, pos.z - c.z);
    c.step(dt, { steer: 3 * Math.atan2(Math.sin(error), Math.cos(error)) }, track);
    peak = Math.max(peak, Math.abs(c.proj.lateral));
    rails += c.wallContact;
    stable = i > 12 && Math.abs(c.proj.lateral) < .5 ? stable + 1 : 0;
    if (!line && stable >= 30) line = (i - 29) * dt;
    if (!pace && c.speed >= 36 * .95) pace = i * dt;
  }
  assert.ok(line && pace && !c.wrecked, kind + ' must recover');
  console.log(kind, 'line s, 95% speed s, peak m, rail ticks', line.toFixed(2), pace.toFixed(2), peak.toFixed(2), rails);
}

// Two heavy shots arrive on the same tick. Only one can move the victim.
for (const shield of [false, true]) {
  const c = setup(10, 30), feedback = [];
  c.speed = 36;
  game.cue = (kind, x, z, num, attack) => feedback.push([kind, num, attack?.kind]);
  if (shield) game.players[1].shield = 5;
  fire('missile');
  fire('missile');
  advance(.5);
  assert.equal(c.health, shield ? 100 : 65);
  assert.equal(c.speed, shield ? 36 : 36 * .6);
  assert.equal(feedback.filter(([k]) => k === 'confirm').length, shield ? 0 : 1);
  assert.equal(feedback.filter(([k]) => k === 'denied').length, shield ? 2 : 1);
  assert.equal(feedback.filter(([k]) => k === 'impact').length, shield ? 0 : 1);
  assert.equal(feedback.filter(([k]) => k === 'block').length, shield ? 2 : 1);
  if (shield) assert.equal(Math.hypot(c.bargeX, c.bargeZ) + Math.abs(c.slipAngle), 0);
  else assert.ok(Math.hypot(c.bargeX, c.bargeZ) > 0);
  game.cue = null;
}

// Hit speed loss: cut now, cancel bursts, hold reduced cap, protection timer.
{
  const c = flatCar(53);
  c.boostTime = 0.7;
  c.nitroTime = 1.5;
  const cut = c.applyHit(CONFIG.combat.missile.slow, 1, CONFIG.combat.missile.protect);
  assert.ok(Math.abs(cut - 53 * 0.4) < 1e-9);
  assert.ok(Math.abs(c.speed - 31.8) < 1e-9);
  assert.equal(c.boostTime, 0);
  assert.equal(c.nitroTime, 0);
  assert.equal(c.slowShare, 0.4);
  assert.equal(c.slowTime, 1);
  assert.equal(c.attackProtect, 1.5);
  drive(c, 0.95);
  assert.equal(c.slowShare, 0.4);
  drive(c, 0.1);
  assert.equal(c.slowShare, 0);
  assert.equal(c.slowTime, 0);
  // A hit at the base cap holds the reduced cap for about 1 s.
  const hold = flatCar(36);
  hold.applyHit(CONFIG.combat.missile.slow, 1, 0);
  assert.ok(Math.abs(hold.speed - 21.6) < 1e-9);
  let maxDuringHold = 0;
  for (let i = 0; i < 59; i++) {
    hold.step(dt, { steer: 0, brake: false }, flat);
    maxDuringHold = Math.max(maxDuringHold, hold.speed);
    assert.equal(hold.slowShare, 0.4);
  }
  assert.ok(maxDuringHold <= 21.6 + 0.001, 'reduced cap held ' + maxDuringHold);
  hold.step(dt, { steer: 0, brake: false }, flat);
  assert.equal(hold.slowShare, 0);
  const storm = flatCar(50);
  storm.applyHit(CONFIG.combat.storm.slow, CONFIG.combat.storm.hold, CONFIG.combat.storm.protect);
  assert.equal(storm.slowTime, 2);
  assert.equal(storm.attackProtect, 1.5);
  drive(storm, 1.5);
  assert.equal(storm.slowShare, 0.4, 'Storm slowdown holds about 2 s');
  drive(storm, 0.55);
  assert.equal(storm.slowShare, 0);
  // Repair restores 50 up to 100.
  const r = flatCar(0);
  r.health = 20;
  assert.equal(r.repair(50), 50);
  assert.equal(r.health, 70);
  r.health = 80;
  assert.equal(r.repair(50), 20);
  assert.equal(r.health, 100);
  assert.equal(r.repair(50), 0);
  // Shockwave shove displacement (~8.7 m at shoveSpeed 48, decay 5.5).
  const s = flatCar(0);
  s.applyShove(1, 0, CONFIG.combat.shockwave.shoveSpeed);
  drive(s, 3);
  const sx = s.x;
  assert.ok(sx > 8.5 && sx < 9.3, 'shove displacement ' + sx);
  const wallCar = flatCar(0);
  flat.halfWidth = 9.1;
  wallCar.speed = 36;
  wallCar.applyShove(1, 0, CONFIG.combat.shockwave.shoveSpeed);
  drive(wallCar, 2);
  flat.halfWidth = 50;
  assert.ok(Math.abs(wallCar.x) <= 9.1, 'shove clamped by wall');
  console.log(`Shockwave shove displacement ${sx.toFixed(2)} m (free), rail clamp ${wallCar.x.toFixed(2)} m`);
}

// Catch-up thresholds: none within 25 m, even rise, full 10% at 150 m.
{
  setup(10, 30);
  const local = game.local;
  for (const [gap, expected] of [[10, 0], [25, 0], [87.5, 0.05], [150, 0.1], [400, 0.1]]) {
    local.progress = 10;
    game.players[1].progress = 10 + gap;
    game.step(0, 0);
    assert.ok(Math.abs(local.pose.catchUpShare - expected) < 1e-9, `gap ${gap} -> ${local.pose.catchUpShare}`);
  }
  // Catch-up applies to the base cap only (36 * 1.1 = 39.6).
  const c = flatCar(39.6);
  c.catchUpShare = 0.1;
  const top = drive(c, 2);
  assert.ok(top > 39.5 && top <= 39.6001, 'catch-up top ' + top);
  console.log(`Catch-up: 0% at 25 m, 5% at 87.5 m, 10% at 150 m; top ${top.toFixed(2)} m/s`);
}

// Fast state carries slow, Nitro and catch-up; RemoteTrack predicts the cap.
{
  const state = {
    x: 12.34, z: 56.78, yaw: 0.5, speed: 42.5, steer: 0.25, slip: -0.1,
    drifting: false, boosting: true, nitro: true, braking: false, wrecked: false,
    protected: false, wall: false, finished: false, started: true, health: 78,
    s: 123.4, lapsDone: 1, boostTime: 0, kickX: 0, kickZ: 0, pendingX: 0,
    pendingZ: 0, pendingSpeed: 0, kickTime: 0, railRecovery: 0,
    slowShare: 0.4, slowTime: 0.75, nitroTime: 1.25, catchUpShare: 0.075,
  };
  const arr = encodeState(2, 7, { ...state, flags: FLAG.nitro | FLAG.boosting }, 1000, 500);
  assert.equal(arr.length, 26);
  const back = decodeState(arr);
  assert.equal(back.slowShare, 0.4);
  assert.equal(back.slowTime, 0.75);
  assert.equal(back.nitroTime, 1.25);
  assert.equal(back.catchUpShare, 0.075);
  const tr = new RemoteTrack();
  tr.push(back, 2000);
  // Extrapolate 250 ms on a straight: timed cap returns to normal at t+1.25.
  const out = {};
  tr.sample(2100, flat, out);
  assert.equal(out.nitro, true);
  assert.equal(out.boosting, true);
  assert.ok(out.speed < 42.5 && out.speed >= 33.3, 'predicted slowed Nitro speed ' + out.speed);
}

// =================================================================== items
// =================================================================== items
function give(num, kind, slot = 0) {
  const p = game.players[num];
  p.slots[slot] = kind;
  p.charges[slot] = kind === 'bolts' ? CONFIG.combat.bolts.count : 0;
}
function useLocal(slot = 0, back = false) {
  game.local.selected = slot;
  return game.fire(back);
}
function place(car, s, lateral = 0) {
  const p = track.sampleAt(track.wrapS(s), {});
  car.x = p.x + p.nx * lateral; car.z = p.z + p.nz * lateral;
  car.yaw = car.travel = p.yaw;
  car.s = track.wrapS(s);
  return car;
}
function findShot(seq, num = 0) {
  return game.shots.find(s => s.id === seq * game.players.length + num);
}

// All eight pickup kinds exist on the track and in test mode.
{
  const kinds = new Set(game.pickups.map(p => p.kind));
  assert.deepEqual([...kinds].sort(), Object.keys({
    nitro: 1, repair: 1, missile: 1, bolts: 1, mine: 1, shockwave: 1, storm: 1, shield: 1,
  }).sort());
  let ctx = 0;
  setup(10, 30);
  for (const kind of kinds) {
    ctx++;
    game.reset(carAt(10));
    game.observe(0, game.local.pose, 0, true);
    game.players[1].pose = carAt(30 + ctx * 15);
    game.players[1].progress = 30 + ctx * 15;
    give(0, kind, 0);
    assert.ok(useLocal(0), 'usable ' + kind);
    if (kind === 'bolts') assert.ok(game.local.slots[0] === 'bolts' && game.local.charges[0] === 2);
    else assert.equal(game.local.slots[0], null, kind + ' consumed');
  }
}

// Nitro, Repair and Shield via Combat.
{
  setup(10, 30);
  game.local.pose.speed = 36;
  give(0, 'nitro');
  assert.ok(useLocal());
  assert.equal(game.local.pose.nitroTime, 2);
  assert.equal(game.local.slots[0], null);

  setup(10, 30);
  game.local.pose.health = 40;
  give(0, 'repair');
  assert.ok(useLocal());
  assert.equal(game.local.pose.health, 90);
  assert.equal(game.local.health, 90);
  assert.equal(game.local.slots[0], null);
  game.local.pose.health = 80;
  give(0, 'repair');
  game.step(0, game.now);
  assert.equal(game.local.health, 80);
  assert.ok(useLocal());
  assert.equal(game.local.pose.health, 100);
  assert.equal(game.local.health, 100);
  // Full-health Repair is consumed and heals 0.
  give(0, 'repair');
  assert.ok(useLocal());
  assert.equal(game.local.pose.health, 100);
  assert.equal(game.local.slots[0], null);

  setup(10, 30);
  give(0, 'shield');
  assert.ok(useLocal());
  assert.equal(game.local.shield, 5);
  advance(4.9);
  assert.ok(game.local.shield > game.now);
  advance(0.2);
  assert.ok(game.local.shield <= game.now);
}

// Shield blocks Missile damage and slowdown until it expires.
{
  target = setup(10, 30);
  game.players[1].shield = 5;
  give(0, 'missile');
  assert.ok(useLocal());
  advance(1);
  assert.equal(target.health, 100);
  assert.equal(target.slowShare, 0);
  assert.equal(target.slowTime, 0);
  // Wait out the shield, then a second Missile lands.
  advance(4.3);
  assert.ok(game.players[1].shield <= game.now);
  give(0, 'missile');
  assert.ok(useLocal());
  advance(0.6);
  assert.equal(target.health, 65);
  assert.equal(target.slowShare, 0.4);
  assert.equal(target.attackProtect > 0, true);
}

// Missile grants 1.5 s attack protection; Bolts and Shockwave do not.
{
  target = setup(10, 30);
  give(0, 'missile');
  assert.ok(useLocal());
  advance(0.4);
  assert.equal(target.health, 65);
  assert.ok(target.attackProtect > 1.2 && target.attackProtect <= 1.5);
  give(0, 'bolts');
  assert.ok(useLocal());
  advance(0.5);
  assert.equal(target.health, 65, 'protected car ignores a Bolt');
  // After 1.5 s of protection expires, a Bolt lands.
  advance(1.1);
  assert.equal(target.attackProtect, 0);
  give(0, 'bolts');
  assert.ok(useLocal());
  advance(0.6);
  assert.equal(target.health, 50);
  // Bolts do not grant attack protection; another Bolt lands immediately.
  assert.equal(target.attackProtect, 0);
}

// Bolts: three straight shots, one per tap, forward and backward, walls stop.
{
  target = setup(10, 40);
  give(0, 'bolts', 0);
  assert.ok(useLocal(0));
  assert.equal(game.local.slots[0], 'bolts');
  assert.equal(game.local.charges[0], 2);
  const first = game.shots.find(s => s.active && s.id === game.sequence * game.players.length);
  assert.ok(first && first.kind === 'bolts');
  advance(0.6);
  assert.equal(target.health, 85);
  assert.equal(target.slowShare, 0.15);
  assert.equal(target.attackProtect, 0);
  assert.ok(useLocal(0));
  assert.equal(game.local.charges[0], 1);
  advance(0.6);
  assert.equal(target.health, 70);
  assert.ok(useLocal(0));
  assert.equal(game.local.slots[0], null);
  assert.equal(game.local.charges[0], 0);
  advance(0.6);
  assert.equal(target.health, 55);
  assert.equal(useLocal(0), false);

  target = setup(40, 30);
  give(0, 'bolts');
  assert.ok(useLocal(0, true));
  advance(0.3);
  assert.equal(target.health, 85);

  // Perpendicular shot leaves the corridor and is stopped by the wall.
  target = setup(10, 600);
  game.local.pose.yaw = game.local.pose.travel + Math.PI / 2;
  give(0, 'bolts');
  assert.ok(useLocal(0));
  const gone = game.shots.find(s => s.active && s.id === game.sequence * game.players.length);
  advance(0.3);
  assert.ok(gone.hidden || !gone.active, 'Bolt must be stopped by a wall');
  assert.equal(target.health, 100);

  // A Bolt in a Missile's path destroys the Missile.
  target = setup(10, 60);
  const confirmations = [];
  game.cue = kind => confirmations.push(kind);
  give(0, 'missile');
  assert.ok(useLocal(0));
  const missile = game.shots.find(s => s.active && s.id === game.sequence * game.players.length);
  game.players[1].slots[0] = 'bolts';
  game.players[1].charges[0] = 3;
  game.receive({
    op: 'fire', num: 1, seq: 1, slot: 0, kind: 'bolts', back: true, at: game.now,
    x: game.players[1].pose.x, z: game.players[1].pose.z, yaw: game.players[1].pose.yaw,
    progress: game.players[1].progress,
  }, 1);
  advance(1);
  assert.equal(target.health, 100);
  assert.equal(missile.active, false, 'Missile intercepted by Bolt');
  assert.equal(confirmations.filter(k => k === 'denied').length, 1);
  assert.ok(!confirmations.includes('confirm'));
  game.cue = null;
}

// Mine lasts 30 s.
{
  target = setup(20, 60);
  give(0, 'mine');
  assert.ok(useLocal(0, true));
  const mine = game.shots.find(s => s.active && s.id === game.sequence * game.players.length);
  advance(29.5);
  assert.ok(mine.active && !mine.hidden);
  advance(0.6);
  assert.ok(mine.hidden || !mine.active);
  assert.equal(target.health, 100);
}

// Shockwave: 15 damage, 25% slow, shove within ~10 m, no protection, self
// immune, shield blocks damage/slow/shove, destroys incoming attacks.
{
  target = setup(10, 18);
  give(0, 'shockwave');
  assert.ok(useLocal());
  advance(0.05);
  assert.equal(target.health, 85);
  assert.equal(target.slowShare, 0.25);
  assert.ok(target.slowTime > 0.9 && target.slowTime <= 1);
  assert.equal(target.attackProtect, 0);
  assert.ok(Math.hypot(target.bargeX, target.bargeZ) > 40, 'Shockwave shoves');
  assert.equal(game.local.pose.health, 100);
  assert.equal(game.local.pose.slowTime, 0);

  target = setup(10, 18);
  game.players[1].shield = 5;
  give(0, 'shockwave');
  assert.ok(useLocal());
  advance(0.05);
  assert.equal(target.health, 100);
  assert.equal(target.slowShare, 0);
  assert.equal(target.bargeX + target.bargeZ, 0);

  target = setup(10, 30);
  give(0, 'shockwave');
  assert.ok(useLocal());
  advance(0.05);
  assert.equal(target.health, 100, 'outside 10 m radius');

  // Destroy an incoming enemy Bolt.
  target = setup(10, 25);
  game.players[1].slots[0] = 'bolts';
  game.players[1].charges[0] = 3;
  game.receive({
    op: 'fire', num: 1, seq: 1, slot: 0, kind: 'bolts', back: true, at: 0,
    x: target.x, z: target.z, yaw: target.yaw, progress: 25,
  }, 1);
  const enemyBolt = game.shots.find(s => s.active && s.id === game.players.length + 1);
  advance(0.1);
  assert.ok(enemyBolt.active);
  give(0, 'shockwave');
  assert.ok(useLocal());
  assert.equal(enemyBolt.active, false, 'Shockwave destroys an incoming Bolt');

  // Destroy an enemy Mine.
  target = setup(10, 16);
  game.players[1].slots[0] = 'mine';
  game.receive({
    op: 'fire', num: 1, seq: 1, slot: 0, kind: 'mine', back: true, at: 0,
    x: target.x, z: target.z, yaw: target.yaw, progress: 16,
  }, 1);
  const enemyMine = game.shots.find(s => s.active && s.id === game.players.length + 1);
  advance(0.02);
  assert.ok(enemyMine.active);
  give(0, 'shockwave');
  assert.ok(useLocal());
  assert.equal(enemyMine.active, false, 'Shockwave destroys an incoming Mine');

  // Own shots survive your own Shockwave.
  target = setup(10, 40);
  give(0, 'missile', 0);
  assert.ok(useLocal(0));
  const own = game.shots.find(s => s.active && s.id === game.sequence * game.players.length);
  give(0, 'shockwave', 1);
  assert.ok(useLocal(1));
  assert.equal(own.active, true);
}

// =================================================================== Storm
{
  // Three patches land abreast ahead of the leading car, 1.2 s before strike.
  target = setup(10, 30);
  place(target, 30);
  target.speed = 36;
  game.players[1].progress = 30;
  give(0, 'storm');
  const cues = [];
  game.cue = kind => cues.push(kind);
  assert.ok(useLocal(0));
  assert.equal(game.local.slots[0], null);
  assert.ok(cues.includes('storm'));
  const patches = game.patches.filter(q => q.active);
  assert.equal(patches.length, 3);
  const info = patches.map(q => ({ q, p: track.projectInto(q.x, q.z, {}) }));
  for (const { q, p } of info) {
    assert.ok(Math.abs(q.warnUntil - 1.2) < 1e-9, 'warnUntil ' + q.warnUntil);
    assert.ok(Math.abs(q.end - 1.5) < 1e-9, 'end ' + q.end);
    assert.equal(p.shortcut, false);
    assert.ok(Math.abs(p.s - 73.2) < 1.2, 'patch s ' + p.s);
    assert.ok(Math.abs(q.r - 9.1 * CONFIG.combat.storm.radiusShare) < 1e-6);
  }
  const lats = info.map(m => m.p.lateral).sort((a, b) => a - b);
  assert.ok(Math.abs(lats[0] + 5.278) < 0.06 && Math.abs(lats[1]) < 0.06 && Math.abs(lats[2] - 5.278) < 0.06,
    'lanes ' + lats.map(v => v.toFixed(2)));
  // The patch window shuts after 0.3 s.
  const center = info.sort((a, b) => Math.abs(a.p.lateral) - Math.abs(b.p.lateral))[0];
  advance(1.6);
  place(target, center.p.s, 0);
  target.speed = 0;
  advance(0.1);
  assert.equal(target.health, 100, 'late car misses the strike window');
}

{
  setup(10, 20);
  const cues = [];
  game.cue = kind => cues.push(kind);
  fire('storm');
  for (const patch of game.patches.filter(q => q.active)) {
    game.local.pose.x = patch.x;
    game.local.pose.z = patch.z;
    advance(.1);
  }
  assert.equal(cues.filter(k => k === 'warning').length, 1);
  game.cue = null;
}

{
  // Anyone, even the leader, can fire Storm and be struck by it.
  target = setup(10, 5);
  place(target, 5);
  game.players[1].progress = 5;
  game.local.pose.speed = 36;
  game.observe(0, game.local.pose, 0, true);
  give(0, 'storm');
  const cues = [];
  game.cue = kind => cues.push(kind);
  assert.ok(useLocal(0));
  const patches = game.patches.filter(q => q.active);
  const center = patches
    .map(q => ({ q, p: track.projectInto(q.x, q.z, {}) }))
    .sort((a, b) => Math.abs(a.p.lateral) - Math.abs(b.p.lateral))[0];
  place(game.local.pose, center.p.s, 0);
  game.local.pose.speed = 0;
  cues.length = 0;
  advance(0.6);
  assert.equal(game.local.pose.health, 100, 'warning shows before the strike');
  assert.equal(game.local.pose.slowTime, 0);
  advance(0.62);
  assert.equal(game.local.pose.health, 75);
  assert.equal(game.local.health, 75);
  assert.equal(game.local.pose.slowShare, 0.4);
  assert.ok(game.local.pose.slowTime > 1.8 && game.local.pose.slowTime <= 2);
  assert.ok(game.local.pose.attackProtect > 1.3 && game.local.pose.attackProtect <= 1.5);
  assert.equal(target.health, 100);
  assert.equal(cues.filter(k => k === 'impact').length, 1, 'hit applied/cued once');
}

{
  // Shield blocks damage, slowdown and protection grant from Storm.
  target = setup(10, 30);
  place(target, 30);
  target.speed = 36;
  game.players[1].progress = 30;
  give(0, 'storm');
  assert.ok(useLocal(0));
  const patches = game.patches.filter(q => q.active);
  const center = patches
    .map(q => ({ q, p: track.projectInto(q.x, q.z, {}) }))
    .sort((a, b) => Math.abs(a.p.lateral) - Math.abs(b.p.lateral))[0];
  place(target, center.p.s, 0);
  target.speed = 0;
  game.players[1].shield = 5;
  advance(1.3);
  assert.equal(target.health, 100);
  assert.equal(target.slowShare, 0);
  assert.equal(target.slowTime, 0);
  assert.equal(target.attackProtect, 0);
  assert.ok(patches.some(q => (q.appliedMask & 2) !== 0));
}

{
  // Weaving between the three patches avoids Storm.
  target = setup(10, 30);
  place(target, 30);
  target.speed = 36;
  game.players[1].progress = 30;
  give(0, 'storm');
  assert.ok(useLocal(0));
  const patches = game.patches.filter(q => q.active);
  const center = patches
    .map(q => ({ q, p: track.projectInto(q.x, q.z, {}) }))
    .sort((a, b) => Math.abs(a.p.lateral) - Math.abs(b.p.lateral))[0];
  place(target, center.p.s, 2.64);
  target.speed = 0;
  advance(1.3);
  assert.equal(target.health, 100, 'gap between patches is safe');
}

{
  // On the shortcut, patches follow the shortcut's width and distance.
  const sc = track.shortcut;
  function branchPoint(d) {
    const f = Math.max(0, Math.min(sc.count - 1.001, d / sc.spacing));
    const i = Math.floor(f), u = f - i;
    return { x: sc.x[i] + u * (sc.x[i + 1] - sc.x[i]), z: sc.z[i] + u * (sc.z[i + 1] - sc.z[i]) };
  }
  setup(10, 600);
  const p1 = game.players[1];
  const bp = branchPoint(100);
  p1.pose.x = bp.x; p1.pose.z = bp.z; p1.pose.speed = 36; p1.progress = 600;
  const pref = track.projectInto(bp.x, bp.z, {});
  assert.equal(pref.shortcut, true);
  give(0, 'storm');
  assert.ok(useLocal(0));
  const ps = game.patches.filter(q => q.active);
  assert.equal(ps.length, 3);
  const expectedS = track.wrapS(sc.sFrom + (100 + 36 * 1.2) * (sc.sTo - sc.sFrom) / sc.length);
  for (const q of ps) {
    const proj = track.projectInto(q.x, q.z, {});
    assert.equal(proj.shortcut, true);
    assert.ok(Math.abs(q.r - 1.2) < 1e-6, 'shortcut radius ' + q.r);
    assert.ok(Math.abs(track.deltaS(expectedS, proj.s)) < 2, 'shortcut patch s ' + proj.s);
  }
  const shortLats = ps.map(q => Math.abs(track.projectInto(q.x, q.z, {}).lateral)).sort((a, b) => a - b);
  assert.ok(shortLats[0] < 0.1 && Math.abs(shortLats[1] - 3.306) < 0.1 && Math.abs(shortLats[2] - 3.306) < 0.1,
    'shortcut lanes ' + shortLats.map(v => v.toFixed(2)));

  // Near the shortcut exit the lead spills onto the main road.
  setup(10, 600);
  const p1b = game.players[1];
  const be = branchPoint(sc.length - 10);
  p1b.pose.x = be.x; p1b.pose.z = be.z; p1b.pose.speed = 36; p1b.progress = 600;
  give(0, 'storm');
  assert.ok(useLocal(0));
  const pe = game.patches.filter(q => q.active);
  const expectExit = track.wrapS(sc.sTo + (43.2 - 10));
  for (const q of pe) {
    const proj = track.projectInto(q.x, q.z, {});
    assert.equal(proj.shortcut, false, 'exit patch on main road');
    assert.ok(Math.abs(track.deltaS(expectExit, proj.s)) < 2, 'exit patch s ' + proj.s);
  }
}

{
  // Patch pool: 16 pooled patches, five casts fit; a sixth is refused until free.
  target = setup(10, 30);
  game.players[1].progress = 30;
  const cues = [];
  game.cue = kind => cues.push(kind);
  for (let i = 0; i < 5; i++) {
    give(0, 'storm');
    assert.ok(useLocal(0), 'cast ' + i);
  }
  assert.equal(game.patches.filter(q => q.active).length, 15);
  give(0, 'storm');
  assert.equal(useLocal(0), false, 'pool exhausted refuses cast');
  assert.equal(game.local.slots[0], 'storm', 'refused Storm stays in slot');
  advance(3.2);
  assert.equal(game.patches.filter(q => q.active).length, 0);
  assert.ok(useLocal(0), 'cast works after patches expire');
}

// ============================================================== race rules
{
  // Contested pickup: only the first valid claim on a spawn generation wins.
  setup(10, 30);
  const spot = game.pickups[0];
  game.players[1].pose.x = spot.x; game.players[1].pose.z = spot.z;
  game.receive({ op: 'take', num: 1, spot: 0, generation: 0, x: spot.x, z: spot.z }, 1);
  assert.equal(game.players[1].slots[0], spot.kind);
  assert.equal(spot.generation, 1);
  assert.equal(spot.ready, CONFIG.combat.refill);
  game.receive({ op: 'take', num: 0, spot: 0, generation: 0, x: spot.x, z: spot.z }, 0);
  assert.ok(game.local.slots.every(x => !x), 'stale generation claim rejected');
  // Out-of-range claim from a free-slot player is rejected too.
  game.receive({ op: 'take', num: 0, spot: 1, generation: 0, x: spot.x, z: spot.z }, 0);
  assert.ok(game.local.slots.every(x => !x), 'distant claim rejected');
  assert.equal(game.pickups[1].generation, 0);
}

{
  // Full inventory drives past pickups without consuming them.
  setup(45, 30);
  game.local.slots.fill('shield');
  game.step(0, 0);
  const mid = game.pickups[1];
  assert.equal(game.pickups.filter(p => p.generation > 0).length, 0);
  assert.deepEqual(game.local.slots, ['shield', 'shield', 'shield']);
  // Free a slot while still on the row: no second request during the pass.
  game.local.slots[1] = null;
  game.step(0, 0.02);
  assert.equal(mid.generation, 0, 'same row pass is not re-requested');
  // Leave the row and come back.
  const far = track.sampleAt(80, {});
  game.local.pose.x = far.x; game.local.pose.z = far.z;
  game.step(0, 0.04);
  game.local.pose.x = mid.x; game.local.pose.z = mid.z;
  game.step(0, 0.06);
  assert.equal(mid.generation, 1);
  assert.equal(game.local.slots[1], mid.kind);
  // The other two icons in the row stay available.
  assert.equal(game.pickups[0].generation + game.pickups[2].generation, 0);
}

{
  // Prediction on the victim phone: jolt/slow/cue immediately, health only
  // after host confirmation, applied and cued once.
  const sent = [];
  const session = { role: 'guest', selfNum: 1, race: { nums: [0, 1] }, sendCombat: data => sent.push(data) };
  const g = new Combat(track);
  const victim = carAt(50);
  victim.speed = 36;
  g.reset(victim, session);
  g.players[1].slots.fill(null);
  g.players[0].slots[0] = 'missile';
  const hostPose = carAt(20);
  const cues = [];
  g.cue = kind => cues.push(kind);
  g.receive({
    op: 'fire', num: 0, seq: 1, slot: 0, kind: 'missile', back: false, at: 0,
    x: hostPose.x, z: hostPose.z, yaw: hostPose.yaw, progress: 20, target: 1,
  }, 0);
  for (let i = 0; i < 36; i++) {
    victim.tickStatus(dt);
    g.step(dt, (i + 1) * dt);
  }
  const touch = sent.find(m => m.op === 'touch');
  assert.ok(touch, 'guest reports the hit');
  assert.equal(victim.speed, 36 * 0.6, 'speed loss applied immediately');
  assert.equal(victim.slowShare, 0.4);
  assert.equal(victim.health, 100, 'health waits for host');
  const predicted = Math.hypot(victim.bargeX, victim.bargeZ);
  assert.ok(predicted > 5);
  assert.equal(g.local.health, 100);
  assert.equal(cues.filter(k => k === 'impact').length, 1);
  // Host confirms the impact: damage applies once, no duplicate cue.
  g.receive({ op: 'impact', id: touch.id, num: 1, blocked: false, x: 0, z: 0 }, 0);
  assert.equal(victim.health, 65);
  assert.equal(g.local.health, 65);
  assert.equal(cues.filter(k => k === 'impact').length, 1, 'no duplicate hit cue');
  assert.ok(sent.some(m => m.op === 'health' && m.hp === 65));
  g.receive({ op: 'impact', id: touch.id, num: 1, blocked: false, x: 0, z: 0 }, 0);
  g.receive({ op: 'impact', id: touch.id, num: 1, blocked: false, x: 0, z: 0 }, 0);
  assert.equal(victim.health, 65, 'duplicate impacts ignored');
  assert.equal(Math.hypot(victim.bargeX, victim.bargeZ), predicted);
  assert.equal(g.local.health, 65);
  assert.equal(cues.filter(k => k === 'impact').length, 1);
}

{
  // Area hits are guarded per victim as well.
  target = setup(10, 18);
  give(0, 'shockwave');
  assert.ok(useLocal());
  advance(0.05);
  const shock = game.shots.find(s => s.active && s.kind === 'shockwave');
  assert.equal(target.health, 85);
  for (let i = 0; i < 3; i++) {
    game._apply({ op: 'impact', id: shock.id, num: 1, blocked: false, x: 0, z: 0 });
  }
  assert.equal(target.health, 85);
}

{
  // Wreck clears the car's items and shield; respawn restores full health.
  setup(10, 30);
  game.local.slots.fill('missile');
  game.local.charges[0] = 0;
  game.local.shield = 5;
  game.local.pose.applyDamage(100);
  assert.equal(game.local.pose.wrecked, true);
  game.step(0, 0);
  assert.ok(game.local.slots.every(x => !x));
  assert.equal(game.local.shield, 0);
  assert.ok(game.local.charges.every(x => !x));
  assert.equal(game.local.pose.updateHealth(3, track), 'respawned');
  assert.equal(game.local.pose.health, 100);
  assert.equal(game.local.pose.protectTimer, 2);
  game.step(0, 0.05);
  assert.equal(game.local.health, 100);
  assert.equal(game.local.dead, false);
  give(0, 'nitro');
  assert.ok(useLocal(0), 'respawned car can use items again');
}

{
  // Mid-attack departure removes that player's shots and mines.
  target = setup(10, 25);
  game.players[1].slots[0] = 'bolts';
  game.players[1].charges[0] = 3;
  game.receive({
    op: 'fire', num: 1, seq: 1, slot: 0, kind: 'bolts', back: true, at: 0,
    x: target.x, z: target.z, yaw: target.yaw, progress: 25,
  }, 1);
  game.players[1].slots[0] = 'mine';
  game.receive({
    op: 'fire', num: 1, seq: 2, slot: 0, kind: 'mine', back: true, at: 0,
    x: target.x, z: target.z, yaw: target.yaw, progress: 25,
  }, 1);
  advance(0.05);
  assert.ok(game.shots.some(s => s.active && s.owner === 1));
  game.remove(1);
  assert.ok(game.shots.every(s => !(s.active && s.owner === 1)));
  assert.equal(game.players[1].present, false);
  advance(3);
  assert.equal(game.local.pose.health, 100, 'departed shots cannot hit');
}

{
  // Rematch / reset clears inventory, shield, shots and Storm patches.
  target = setup(10, 30);
  target.speed = 0;
  give(0, 'storm');
  assert.ok(useLocal(0));
  assert.equal(game.patches.filter(q => q.active).length, 3);
  give(0, 'missile');
  game.local.shield = 4;
  game.reset();
  assert.equal(game.active, false);
  assert.ok(game.patches.every(q => !q.active));
  assert.ok(game.local.slots.every(x => !x));
  assert.equal(game.local.shield, 0);
  assert.ok(game.local.charges.every(x => !x));
  game.reset(carAt(45));
  game.observe(0, game.local.pose, 0, true);
  game.step(0, 0);
  assert.deepEqual(game.local.slots, ['missile', null, null]);
}

{
  // Test mode with real slow targets: all items work, targets move/collect
  // damage and never collect pickups.
  const mode = new Combat(track);
  mode.reset(carAt(45));
  mode.observe(0, mode.local.pose, 0, true);
  const cues = [];
  mode.cue = kind => cues.push(kind);
  mode.step(dt, dt);
  assert.equal(mode.local.slots[0], 'missile');
  const botStart = mode.players[1].progress;
  for (let i = 0; i < 60; i++) mode.step(dt, dt * (i + 2));
  assert.ok(mode.players[1].progress > botStart + 15, 'slow target drives');
  assert.equal(mode.players[1].slots.every(x => !x), true, 'targets do not take pickups');
  // Fire a shockwave point blank after placing a target just ahead of us.
  mode.step(dt, dt * 62);
  const t = mode.players[2];
  t.progress = mode.local.pose.s + 4;
  mode._driveTarget(t, 0);
  mode.local.slots[0] = 'shockwave';
  mode.local.selected = 0;
  assert.ok(mode.fire());
  const hpBefore = t.pose.health;
  for (let i = 0; i < 12; i++) mode.step(dt, dt * (63 + i));
  assert.ok(t.pose.health < hpBefore, 'test-mode target took Shockwave damage');
  assert.equal(mode.players[2].health, t.pose.health, 'target health synced');
  console.log('Items, Storm, race rules, prediction and test-mode targets passed.');
}

// ====================================================== Round 2 delayed + lossy
// Guest Missile and host Storm (on the guest leader) under delay, every second
// reliable event retransmitted with 3x delay, and duplicated impacts.
for (const delay of [50, 150, 300]) {
  let tick = 0, retries = 0, dupImpacts = 0;
  const queue = [], games = [new Combat(track), new Combat(track)];
  // Host ahead, guest behind: the guest's forward Missile chases the host.
  const cars = [carAt(100), carAt(10)];
  const sessions = ['host', 'guest'].map((role, i) => {
    const s = new MpSession({ role, track, now: () => tick * 1000 * dt });
    Object.assign(s, { phase: 'race', selfNum: i, race: { startAt: 1000, nums: [0, 1] } });
    games[i].reset(cars[i], s);
    s.onCombat = (data, from) => games[i].receive(data, from);
    return s;
  });
  function wire(deliver) {
    let due = 0, count = 0;
    return msg => {
      const retry = ++count % 2 === 0;
      if (retry) retries++;
      due = Math.max(due, tick + Math.ceil(delay * 0.06) * (retry ? 3 : 1));
      queue.push({ due, run() {
        deliver(msg);
        if (msg.data.op === 'impact') { dupImpacts++; deliver(msg); }
      } });
    };
  }
  const link = { num: 1, send: wire(m => sessions[1]._onGuestMessage(m)) };
  sessions[0].players = [{ num: 0 }, { num: 1, link }];
  sessions[1].link = { send: wire(m => sessions[0]._onHostMessage(link, m)) };
  const seen = { hostSelf: 0, guestSelf: 0, hostSlow: false, guestStorm: false };
  games[0].cue = (kind, x, z, num) => { if (kind === 'impact' && num === 0) seen.hostSelf++; };
  games[1].cue = (kind, x, z, num) => { if (kind === 'impact' && num === 1) seen.guestSelf++; };
  function run(seconds) {
    const end = tick + Math.round(seconds / dt);
    for (; tick < end; tick++) {
      while (queue.some(m => m.due <= tick)) queue.splice(queue.findIndex(m => m.due <= tick), 1)[0].run();
      for (let i = 0; i < 2; i++) if (games[i].players[i].owned) cars[i].tickStatus(dt);
      games.forEach((g, i) => {
        g.observe(i, cars[i], 0, true);
        g.step(dt, tick * dt);
      });
      if (cars[0].health === 65 && cars[0].slowShare === 0.4) seen.hostSlow = true;
      if (cars[1].health === 75 && cars[1].slowShare === 0.4) seen.guestStorm = true;
    }
  }
  run(0.02);
  // Pickups are granted to both peers' inventories before the guest fires.
  for (const g of games) g.players[1].slots[0] = 'missile';
  games[1].players[1].selected = 0;
  assert.ok(games[1].fire(), 'guest fires missile');
  run(4);
  assert.equal(cars[0].health, 65);
  assert.equal(games[0].players[0].health, 65);
  assert.equal(games[1].players[0].health, 65);
  assert.ok(seen.hostSlow, 'host slows immediately on predicted hit');
  assert.equal(seen.hostSelf, 1, 'host hit cued once');
  assert.equal(games[0].players[1].slots[0], null);
  // Host casts Storm on the guest leader. Move the guest ahead onto the centre patch.
  Object.assign(cars[1], carAt(130));
  run(0.1);
  for (const g of games) g.players[0].slots[0] = 'storm';
  games[0].players[0].selected = 0;
  assert.ok(games[0].fire(), 'host casts Storm');
  const center = games[0].patches
    .filter(q => q.active)
    .map(q => ({ q, p: track.projectInto(q.x, q.z, {}) }))
    .sort((a, b) => Math.abs(a.p.lateral) - Math.abs(b.p.lateral))[0];
  assert.ok(center);
  cars[1].x = center.q.x; cars[1].z = center.q.z; cars[1].yaw = center.p.yaw;
  cars[1].speed = 0;
  run(4.5);
  assert.equal(cars[1].health, 75, 'Storm struck the guest');
  assert.equal(games[0].players[1].health, 75, 'host got guest health 75');
  assert.equal(games[1].players[1].health, 75);
  assert.ok(seen.guestStorm, 'guest slowed immediately on predicted Storm');
  assert.equal(seen.guestSelf, 1, 'guest cued its Storm hit once');
  assert.ok(retries > 0 && dupImpacts > 0);
  console.log(`${delay} ms one-way R2 health [${games[0].players[0].health},${games[0].players[1].health}] / [${games[1].players[0].health},${games[1].players[1].health}], retries ${retries}`);
}
