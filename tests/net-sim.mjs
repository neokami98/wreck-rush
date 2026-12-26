// node tests/net-sim.mjs — seeded two-hop fast traffic and reliable events.
import assert from 'node:assert/strict';
import { Car } from '../js/car.js';
import { Track } from '../js/track.js';
import map from '../js/maps/neon-loop.js';
import { MpSession } from '../js/modes/mp.js';
import { ContactResolver } from '../js/modes/mp-rules.js';

const track = new Track(map.track);
const dt = 1 / 60;

// v0.5.0 rendered 100 ms behind reception, then dead-reckoned for up to 150 ms.
function baseline(buf, now) {
  const t = now - 100;
  while (buf.length > 1 && buf[1].recv <= t) buf.shift();
  const [a, b] = buf;
  if (!b) {
    const d = a.speed * Math.min(0.15, Math.max(0, t - a.recv) / 1000);
    const x = a.x + Math.sin(a.yaw - a.slip) * d, z = a.z + Math.cos(a.yaw - a.slip) * d;
    const p = track.projectInto(x, z, {}), limit = p.halfWidth - 0.95;
    const scale = Math.min(1, limit / Math.abs(p.lateral));
    return [p.cx + (x - p.cx) * scale, p.cz + (z - p.cz) * scale];
  }
  const u = Math.max(0, (t - a.recv) / (b.recv - a.recv));
  return [a.x + u * (b.x - a.x), a.z + u * (b.z - a.z)];
}

function simulate(rtt, loss) {
  let now = 0, seed = 12345, host;
  const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 2 ** 32;
  const queue = [], phones = [], buf = [];
  const net = {
    host(code, handlers) { host = handlers; },
    join(code, handlers) {
      const wire = (other) => {
        let ordered = 0;
        function post(msg, fast) {
          if (fast && random() < loss) return;
          let at = now + rtt * (0.3 + random() * 0.4);
          if (!fast) ordered = at = Math.max(at, ordered);
          queue.push({ at, run: () => {
            const peer = other();
            if (fast) peer.onFast(msg);
            else peer.onMessage(msg);
          } });
        }
        return { send: m => post(m, false), sendFast: m => post(m, true) };
      };
      const a = wire(() => b), b = wire(() => a);
      host.onGuest(a);
      handlers.onOpen(b);
    },
  };
  for (const skew of [0, 7300, 1800]) {
    const phone = new MpSession({ net, track, now: () => now + skew });
    phones.push(phone);
    if (skew) phone.join('ABCD');
    else phone.host('ABCD');
  }
  const [h, a, b] = phones;
  function tick() {
    now += dt * 1000;
    queue.sort((x, y) => x.at - y.at);
    while (queue.length && queue[0].at <= now) {
      queue.shift().run();
      const st = b.tracks.get(a.selfNum)?.last;
      if (st && st.seq !== buf.at(-1)?.seq) buf.push({ ...st, recv: now });
    }
    phones.forEach(p => p.update());
  }
  function wait(n) { for (let i = 0; i < n; i++) tick(); }
  wait(120);
  assert.deepEqual(h.players.map(p => p.name), ['Racer 1', 'Racer 2', 'Racer 3']);
  a.guestPick({ ready: true });
  b.guestPick({ ready: true });
  wait(40);
  assert(h.hostStart());
  wait(240);
  const car = new Car(), pose = {};
  car.reset(track);
  let old = 0, current = 0, count = 0;
  for (let i = 0; i < 900; i++) {
    tick();
    car.step(dt, { steer: 0.45 * Math.sin(i / 38), brake: i % 240 < 30 }, track);
    if (i * 25 % 60 < 25) {
      a.sendLocalState({ ...car, slip: car.slipAngle, started: true, wall: car.wallContact });
    }
    if (!b.sampleRemote(a.selfNum, b.now(), pose) || i < 120) continue;
    const [x, z] = baseline(buf, now);
    old += Math.hypot(x - car.x, z - car.z);
    current += Math.hypot(pose.x - car.x, pose.z - car.z);
    count++;
  }
  assert(count > 750 && current < old * 0.6);
  assert(a.link.ping > 0 && h.info(a.selfNum).ping > 0 && b.netStats().includes('Correction'));
  const tr = b.tracks.get(a.selfNum);
  assert.equal(tr.push(tr.last, now), false);

  // Both report a ram. Hold contact past cooldown, separate, then only
  // the rammer sees a solid hit (zero damage to its own car).
  const owners = [a, b].map((phone, i) => {
    const c = new Car(), resolver = new ContactResolver(), hits = [];
    resolver.reset(phone.selfNum);
    resolver.raceTime = 10;
    phone.onRemoteBump = hit => {
      hits.push(hit.id);
      resolver.confirm(c, hit);
      assert.equal(resolver.confirm(c, hit), false);
    };
    return { c, resolver, hits, phone, i };
  });
  function contact(owner, gap, closing) {
    const { c, resolver, phone, i } = owner;
    const start = track.sampleAt(0, {});
    c.x = start.x; c.z = start.z; c.yaw = c.travel = start.yaw;
    c.speed = i ? 20 : 20 + closing;
    const d = i ? -gap : gap;
    const remote = { num: (i ? a : b).selfNum, yaw: c.yaw, speed: i ? 20 + closing : 20,
      x: c.x + start.tx * d, z: c.z + start.tz * d };
    resolver.raceTime = now / 1000;
    for (const ev of resolver.resolve(c, track, [remote])) phone.sendBump(ev.num, ev);
  }
  for (const o of owners) contact(o, 3.8, 16);
  wait(80);
  for (const o of owners) contact(o, 3.8, 16);
  wait(40);
  for (const o of owners) contact(o, 7, 0);
  contact(owners[0], 3.8, 7);
  wait(29);
  // A separate hard hit within 1 s gives feedback but no extra damage.
  for (const o of owners) contact(o, 7, 0);
  contact(owners[1], 3.8, 16);
  wait(45);
  for (const o of owners) assert.deepEqual(o.hits, [1, 2, 3]);
  assert.deepEqual(owners.map(o => o.c.health), [95, 86]);
  console.log(`${rtt} ms RTT, ${loss * 100}% loss per hop: guest mean ${(old/count).toFixed(2)} -> ${(current/count).toFixed(2)} m, hits agree`);
}

for (const [rtt, loss] of [[50, 0.05], [150, 0.15], [300, 0.30]]) simulate(rtt, loss);

const car = new Car(), p = track.sampleAt(0, {}), resolver = new ContactResolver();
car.x = p.x + p.nx * 6; car.z = p.z + p.nz * 6;
car.travel = car.yaw = p.yaw;
car.speed = 35;
car.knock(p.nx, p.nz, 24, 'victim', 1);
let minSpeed = Infinity, hit = false, escaped = false;
for (let i = 0; i < 120; i++) {
  car.step(dt, { steer: 0 }, track);
  const q = car.proj;
  if (i < 35) resolver.resolve(car, track, [{ num: 1, x: car.x - q.nx * 1.85,
    z: car.z - q.nz * 1.85, yaw: car.yaw, speed: car.speed }]);
  hit ||= !!car.wallContact;
  escaped ||= hit && Math.abs(q.lateral) < q.halfWidth - 1.6;
  minSpeed = Math.min(minSpeed, car.speed);
  for (const f of [-2.06, 2.06]) for (const s of [-1.04, 1.04]) {
    const corner = track.projectInto(car.x + f*Math.sin(car.yaw) + s*Math.cos(car.yaw),
      car.z + f*Math.cos(car.yaw) - s*Math.sin(car.yaw), {});
    assert(Math.abs(corner.lateral) <= corner.halfWidth);
  }
}
assert(hit && escaped && minSpeed > 5);
console.log('Wall squeeze: stayed inside, escaped, minimum', minSpeed.toFixed(1), 'm/s');
