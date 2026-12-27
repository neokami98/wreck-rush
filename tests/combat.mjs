// Run with node tests/combat.mjs. Use production session routing and car health.
import assert from 'node:assert/strict';
import { Track } from '../js/track.js';
import map from '../js/maps/neon-loop.js';
import { Car } from '../js/car.js';
import { Combat } from '../js/powerups.js';
import { MpSession } from '../js/modes/mp.js';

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
  for (let i = 0; i < Math.round(t / dt); i++) game.step(dt, game.now + dt);
}
function fire(kind, back = false) {
  game.local.slots[game.local.selected] = kind;
  assert.ok(game.fire(back));
  return game.shots.find(s => s.active && s.id === game.sequence * 4);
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
game.players[1].slots.fill('shield');
for (let i = 0; i < 3; i++) { fire('missile'); advance(0.5); }
assert.ok(target.wrecked && game.players[1].slots.every(x => !x));
assert.equal(target.updateHealth(3, track), 'respawned');
assert.equal(target.health, 100);
assert.equal(target.protectTimer, 2);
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
