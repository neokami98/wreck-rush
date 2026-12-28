import assert from 'node:assert/strict';
import { CONFIG, RACER_IDS } from '../js/config.js';
import { Track } from '../js/track.js';
import map from '../js/maps/neon-loop.js';
import { Car } from '../js/car.js';
import { MpSession } from '../js/modes/mp.js';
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
