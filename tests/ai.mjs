import assert from 'node:assert/strict';
import { CONFIG, RACER_IDS } from '../js/config.js';
import { Track } from '../js/track.js';
import map from '../js/maps/neon-loop.js';
import { Car } from '../js/car.js';
import { MpSession } from '../js/modes/mp.js';
import { Fleet } from '../js/modes/ai.js';
import { ContactResolver } from '../js/modes/mp-rules.js';
import { Combat, ITEMS } from '../js/powerups.js';

const track = new Track(map.track);
const dt = CONFIG.physics.step;

function grid(humans, level = 'medium') {
  let s;
  s = new MpSession({ track, solo: humans === 1, now: () => s?.ms ?? 0 });
  s.ms = 0;
  for (let i = 0; i < humans; i++) {
    const p = s._mkPlayer(i, 'Player ' + i, i, !i);
    if (i) p.link = { send() {}, sendFast() {} };
    p.ready = true;
    s.players.push(p);
  }
  s.setAI(level);
  assert.ok(s.hostStart());
  s.ms = s.race.startAt;
  s.update();
  return s;
}

for (let n = 1; n <= 4; n++) {
  const s = grid(n), cars = [];
  assert.equal(s.players.length, n);
  assert.equal(s.race.nums.length, 6);
  assert.equal(s.race.drivers.size, 6 - n);
  assert.equal(new Set(s.race.nums).size, 6);
  assert.equal(new Set(s.race.players.map(p => p.colour)).size, 6);
  assert.equal(s._standings().total, 6);
  let mask = 0;
  for (const p of s.race.players) {
    assert.equal(!!p.ai, p.num >= 4);
    assert.ok(p.num < RACER_IDS && new ContactResolver().pairs[p.num]);
    assert.equal(mask & (1 << p.num), 0);
    mask |= 1 << p.num;
    const c = new Car();
    c.placeOnGrid(track, p.grid);
    assert.ok(c.s > track.length - 30 && Math.abs(c.proj.lateral) < 4);
    for (const other of cars) assert.ok(Math.hypot(c.x - other.x, c.z - other.z) > 5);
    cars.push(c);
  }
  const ids = [...s.race.nums];
  s._finishRace();
  assert.equal(s.race.results.length, 6);
  assert.ok(s.hostRematch());
  for (const p of s.players) p.ready = true;
  assert.ok(s.hostStart());
  assert.deepEqual(s.race.nums, ids);
}
assert.deepEqual(grid(2, null).race.nums, [0, 1]);
console.log('Human slots, grid, racer IDs, colours, masks, standings and rematch passed.');

// Separation can carry a bot over the next timing line after driving has
// already been sampled. Exercise the real resolver without an attack or kick.
for (const stage of ['checkpoint','finish','reverse','unordered']) {
  const s=grid(1), game=new Combat(track), player=new Car();
  const fleet=s.bots=new Fleet(s,537);
  fleet.list.length=1;
  const {car,race,num}=fleet.list[0];
  const finish=stage==='finish', sign=stage==='reverse' ? -1 : 1;
  const target=finish ? 0 : 7*track.length/track.checkpointCount;
  const point=track.sampleAt(target-sign*.08,{});
  Object.assign(car,{x:point.x,z:point.z,yaw:point.yaw});
  car._settle(track);
  Object.assign(player,{num:0,x:point.x-sign*point.tx*3,z:point.z-sign*point.tz*3,yaw:point.yaw});
  player._settle(track);
  game.reset(player,s);
  race.started=true;
  race.raceTime=150;
  race.nextCp=finish ? track.checkpointCount : stage==='unordered' ? 6 : 7;
  if (finish) { race.lap=3; race.lapTimes.push(50,50); race.lapStart=100; }
  const before=car.s;
  fleet.step(dt,game,[player]);
  assert.ok(sign*track.deltaS(target,car.s)>0 && sign*track.deltaS(before,target)>0);
  assert.equal(race.raceTime,150+dt);
  assert.equal(race.nextCp,finish ? 1 : stage==='checkpoint' ? 8 : stage==='reverse' ? 7 : 6);
  assert.equal(race.finished,finish);
  assert.equal(game.players[num].finished,finish);
  fleet.step(dt,game,[]);
  assert.equal(s.race.finishers.length,finish ? 1 : 0);
}
console.log('Contact checkpoint, finish, reverse and order passed.');

function simulate(level, seed, combat = true) {
  const s = grid(1, level), game = new Combat(track);
  const fleet = s.bots = new Fleet(s, seed);
  const player = new Car();
  player.placeOnGrid(track, 0);
  game.reset(player, s);
  // Stationary entrant behind the pack. Isolate driving in the clean trial.
  if (!combat) {
    for (const spot of game.pickups) spot.ready = Infinity;
    fleet.list.length = 1;
    for (const b of fleet.byNum) if (b && b !== fleet.list[0]) game.remove(b.num);
  }
  let wall = 0, drift = 0, boost = 0, brake = 0, cut = 0, ticks = 0;
  let back = 0, wreck = 0, passes = 0, battles = 0;
  const order = new Map(), fired = new Set(), slots = new Set();
  s.sendCombat = m => {
    if (m.op === 'fire' || m.op === 'cast') {
      fired.add(m.kind);
      slots.add(m.slot);
      if (m.back) back++;
    }
    if (m.op === 'health' && m.hp === 0) wreck++;
  };
  for (let step = 0; step < 260 / dt && fleet.list.some(b => !b.race.finished); step++) {
    s.ms += dt * 1000;
    fleet.step(dt, game, []);
    game.step(dt, (step + 1) * dt);
    for (const b of fleet.list) {
      if (b.race.finished) continue;
      const c = b.car;
      ticks++;
      if (c.wallContact) wall++;
      if (c.drifting) drift++;
      if (c.braking && !c.drifting) brake++;
      if (c.boostTime > 0) boost++;
      if (c.proj.shortcut) cut++;
      if (step % 30) continue;
      for (const other of fleet.list) {
        if (other.num <= b.num || other.race.finished) continue;
        const gap = game.players[b.num].progress - game.players[other.num].progress;
        const key = b.num * RACER_IDS + other.num;
        if (Math.abs(gap) < 25) battles++;
        if (Math.abs(gap) < 4) continue;
        if (order.get(key) * gap < 0) passes++;
        order.set(key, gap);
      }
    }
  }
  const times = fleet.list.map(b => +b.race.totalTime.toFixed(2));
  console.log(level, seed, JSON.stringify({ times, wall: +(100 * wall / ticks).toFixed(2),
    brake, drift, boost, cut, passes, battles, back, wreck, fired: [...fired], slots: [...slots] }));
  for (const b of fleet.list) assert.equal(b.race.lapTimes.length, 3);
  return { times, wall, ticks, drift, boost, cut, passes, fired, back, slots, brake };
}
let previous = Infinity;
for (const level of ['easy', 'medium', 'hard']) {
  const clean = simulate(level, 100, false);
  assert.ok(clean.times[0] < previous - 3);
  previous = clean.times[0];
  for (const seed of [537, 101, 902]) {
    const field = simulate(level, seed);
    assert.ok(field.wall < field.ticks / 100 && field.passes > 0);
    assert.ok(field.drift && field.boost && field.brake && field.back);
    if (level === 'hard') assert.ok(field.cut > 0);
    if (seed === 537) {
      assert.deepEqual(field.fired, new Set(Object.keys(ITEMS)));
      assert.equal(field.slots.size, 3);
    }
  }
}

// Exercise all pairs including IDs beyond the room limit and both mirrors.
{
  const s = grid(1);
  s.bots = new Fleet(s, 19);
  s.ms += 4000;
  const car = new Car(), resolver = new ContactResolver();
  car.placeOnGrid(track, 0);
  s.onRemoteBump = hit => resolver.confirm(car, hit);
  for (const a of s.race.nums) for (const b of s.race.nums) {
    if (a >= b) continue;
    const ev = { closing: 6, role: 'rammer', nx: 1, nz: 0, previous: 0, vulnerable: true };
    s.sendBump(b, ev, a);
    s.sendBump(a, ev, b);
    assert.equal(s.bots.byNum[b].contacts.pairs[a].id, 1);
  }
  assert.equal(s._hits.size, 15);
  assert.equal(car.health, 100);
  for (const bot of s.bots.list) assert.equal(bot.car.health, 100 - bot.num * 4 + 12);
}

// A guest, host and four bots in a tight group. Send real state arrays,
// reorder/drop movement and duplicate authoritative confirmations.
for (const delay of [50, 150, 300]) {
  let tick = 0, sent = 0, lost = 0;
  const h = grid(2), link = h.players[1].link, queue = [];
  const guest = new MpSession({ role: 'guest', track, now: () => h.ms });
  guest.selfNum = 1;
  guest.phase = 'race';
  guest.race = { startAt: h.race.startAt, nums: h.race.nums.slice() };
  const games = [new Combat(track), new Combat(track)];
  h.bots = new Fleet(h, 44);
  const cars = [new Car(), new Car()];
  const ids = h.race.nums;
  const actors = [...cars, ...h.bots.list.map(b => b.car)];
  actors.forEach((c, i) => {
    const pos = track.sampleAt(200 + i, {});
    Object.assign(c, pos);
    c._settle(track);
  });
  function wire(deliver) {
    let due = 0, seq = 0;
    return m => {
      due = Math.max(due, tick + delay * 0.06 + (++seq % 4 ? 0 : 6));
      queue.push({ due, run() {
        deliver(m);
        if (m.data?.op === 'impact') deliver(m);
      } });
    };
  }
  link.num = 1;
  link.send = wire(m => guest._onGuestMessage(m));
  guest.link = { send: wire(m => h._onHostMessage(link, m)) };
  link.sendFast = packet => {
    if (++sent % 10 < 3) { lost++; return; }
    queue.push({ due: tick + delay * 0.06 + sent % 7, run: () => guest._onGuestFast(packet) });
  };
  for (const [i, s] of [h, guest].entries()) {
    const game = games[i];
    game.reset(cars[i], s);
    s.onCombat = (m, from) => game.receive(m, from);
    actors.forEach((c, j) => game.observe(ids[j], i === 1 && j !== 1 ? { ...c } : c, 0, true));
  }
  function run(seconds) {
    const until = tick + seconds * 60;
    for (; tick < until; tick++) {
      h.ms += dt * 1000;
      for (let i = 0; i < queue.length;) {
        if (queue[i].due <= tick) queue.splice(i, 1)[0].run();
        else i++;
      }
      if (tick % 3 === 0) for (const b of h.bots.list) {
        h.sendLocalState({ ...b.car, slip: b.car.slipAngle }, h.ms, b.num);
      }
      for (const c of actors) c.tickStatus(dt);
      for (const g of games) g.step(dt, tick * dt);
    }
  }
  function shoot(num, kind) {
    for (const g of games) g.players[num].slots[0] = kind;
    const g = games[num === 1 ? 1 : 0];
    g.players[num].selected = 0;
    assert.ok(g.fire(false, g.players[num]));
  }
  run(1);
  shoot(7, 'shield');
  run(1);
  shoot(4, 'shockwave');
  run(2);
  shoot(1, 'shockwave');
  run(2);
  const hp = [70, 85, 85, 70, 70, 100];
  assert.deepEqual(actors.map(c => c.health), hp);
  for (const g of games) assert.deepEqual(ids.map(n => g.players[n].health), hp);
  assert.equal(guest.tracks.size, 4);
  for (const bot of h.bots.list) assert.ok(guest.sampleRemote(bot.num, h.ms, {}));
  h._removePlayer(1, 'left');
  assert.deepEqual(h.race.nums, [0, 4, 5, 6, 7]);
  console.log(delay, 'ms mixed health', hp.join(','), 'both peers, movement loss', lost, '/', sent);
}

// One spawn generation can only go to one owner. A high-ID wreck must
// empty all slots and restore a protected, steerable car on the same road.
{
  const s = grid(1), game = new Combat(track);
  s.bots = new Fleet(s, 5);
  const c = new Car();
  c.placeOnGrid(track, 0);
  game.reset(c, s);
  const spot = game.pickups[1];
  for (const num of [8, 0, 4]) {
    game.receive({ op: 'take', num, spot: 1, generation: 0, x: spot.x, z: spot.z }, num);
  }
  const bot = s.bots.byNum[8], p = game.players[8];
  assert.equal(p.slots[0], 'missile');
  assert.equal(game.players[4].slots[0], null);
  assert.equal(game.local.slots[0], null);
  bot.car.applyDamage(100);
  game.step(dt, dt);
  assert.ok(p.dead && p.slots.every(x => !x));
  for (let step = 1; step <= 185; step++) {
    s.bots.step(dt, game, []);
    game.step(dt, step * dt);
  }
  assert.equal(p.health, 100);
  assert.ok(bot.car.protectTimer > 1.8 && bot.car.speed > 0);
  console.log('Mixed pickup contest and protected AI respawn passed.');
}

// Non-drifting route control with the same pursuit law on both roads.
let mainLap;
for (const cut of [false, true]) {
  const s = grid(1);
  const b = new Fleet(s, 3).list[0];
  b.cut = cut;
  let wall = 0;
  for (let i = 0; i < 220 / dt && !b.race.finished; i++) {
    const c = b.car, target = b.aim(20, b.near);
    const error = c.yaw - Math.atan2(target.x - c.x, target.z - c.z);
    b.input.steer = Math.atan2(Math.sin(error), Math.cos(error)) * 3;
    c.step(dt, b.input, track);
    if (c.wallContact) wall++;
    b.race.step(dt, c.prevS, c.s);
  }
  assert.ok(b.race.finished && wall === 0);
  if (!cut) mainLap = b.race.lapTimes[1];
  else assert.ok(mainLap - b.race.lapTimes[1] > 2);
  console.log(cut ? 'Shortcut' : 'Main', b.race.lapTimes.map(t => t.toFixed(3)), 'wall', wall);
}
