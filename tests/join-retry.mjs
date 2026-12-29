// node tests/join-retry.mjs — guest join retries (3 x 20 s), clean teardown and cancel.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Net } from '../js/net.js';
import { MpSession, consumeRoomCode } from '../js/modes/mp.js';

// An invitation is consumed once, leaving unrelated parameters and fragments.
{
  const base = 'https://neokami98.github.io/wreck-rush/';
  const url = new URL('?debug=1&room=aB29#race', base);
  assert.equal(consumeRoomCode(url), 'AB29');
  assert.equal(url.href, base + '?debug=1#race');
  assert.equal(consumeRoomCode(url), '');
  for (const query of ['', '?room=', '?room=ABC', '?room=ABCDE', '?room=AB-CD',
    '?room=A%20BC', '?room=ABCD&room=EFGH', '?room=0ABC', '?room=O1IL']) {
    assert.equal(consumeRoomCode(new URL(query, base)), '');
  }
}

class FakeLink {
  constructor() {
    this.remote = null;
    this.closed = false;
    this.onMessage = null;
    this.onFast = null;
    this.onClose = null;
    this.lastSeen = 0;
    this.num = null;
  }
  send(msg) {
    if (this.closed || !this.remote || this.remote.closed) return false;
    if (this.remote.onMessage) this.remote.onMessage(JSON.parse(JSON.stringify(msg)));
    return true;
  }
  sendFast(msg) {
    if (this.closed || !this.remote || this.remote.closed) return false;
    if (this.remote.onFast) this.remote.onFast(msg);
    return true;
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    const cb = this.onClose;
    const other = this.remote;
    if (cb) cb();
    if (other && !other.closed) other.close();
  }
}

function pair() {
  const a = new FakeLink();
  const b = new FakeLink();
  a.remote = b;
  b.remote = a;
  return [a, b];
}

// Both channels accept writes, but neither data nor close reaches the other
// end. Even explicit local teardown leaves the remote link looking open.
function goSilent(guest) {
  const a = guest.link, b = a.remote;
  a.send = a.sendFast = b.send = b.sendFast = () => true;
  a.remote = b.remote = null;
  return b;
}

// Fake guest transports. Each join() is one attempt; behavior(rec, net) decides
// whether it hangs, fails or connects. No timers: the clock advances manually.
class AttemptNet {
  constructor(behavior) {
    this.behavior = behavior;
    this.attempts = [];
    this.closeAllCalls = 0;
    this.active = null;
    this.violations = [];
  }
  join(code, handlers) {
    const prev = this.active;
    const n = this.attempts.length + 1;
    if (prev && !prev.closed) this.violations.push('attempt ' + prev.n + ' still open when attempt ' + n + ' started');
    const rec = {
      n, code, handlers, link: null,
      roomClosed: false, netClosed: false, closed: false,
    };
    const net = this;
    rec.updateClosed = () => {
      rec.closed = (rec.roomClosed || rec.netClosed) && (!rec.link || rec.link.closed);
    };
    rec.room = {
      close() {
        if (rec.roomClosed) return;
        rec.roomClosed = true;
        net.closeAll();
      },
    };
    this.attempts.push(rec);
    this.active = rec;
    this.behavior(rec, this);
    return rec.room;
  }
  closeAll() {
    this.closeAllCalls++;
    const rec = this.active;
    if (!rec) return;
    rec.netClosed = true;
    if (rec.link && !rec.link.closed) rec.link.close();
    rec.updateClosed();
  }
}

function makeClock() {
  const clock = { t: 0 };
  clock.now = () => clock.t;
  return clock;
}

function advanceTo(guest, clock, t, step = 100) {
  while (clock.t < t) {
    clock.t = Math.min(t, clock.t + step);
    guest.update();
  }
}

function makeHost(clock, code = 'ABCD') {
  let hostHandlers = null;
  const net = {
    host(c, h) { hostHandlers = h; return { close() {} }; },
    closeAll() {},
  };
  const host = new MpSession({ role: 'host', net, now: clock.now, track: null });
  host.host(code, { name: 'Host', colour: 0 });
  return { host, handlers: () => hostHandlers };
}

const connect = (hostSetup) => (rec) => {
  const [hostLink, guestLink] = pair();
  rec.link = guestLink;
  hostSetup.handlers().onGuest(hostLink);
  rec.handlers.onOpen(guestLink);
};

// 1. Two timed-out attempts are fully closed before the third joins cleanly.
{
  const clock = makeClock();
  const hostSetup = makeHost(clock);
  const net = new AttemptNet((rec) => {
    if (rec.n === 3) connect(hostSetup)(rec);
  });
  const guest = new MpSession({ role: 'guest', net, now: clock.now, track: null });
  const errors = [];
  guest.onError = (e) => errors.push(e);
  guest.join('ABCD', { name: 'Guest', colour: 1 });
  assert.deepEqual(guest.joinProgress(), { attempt: 1, attempts: 3, elapsed: 0, total: 60 });
  assert.equal(net.attempts.length, 1);

  advanceTo(guest, clock, 19999);
  assert.equal(net.attempts.length, 1);
  assert.equal(guest.joinProgress().attempt, 1);
  assert.equal(guest.joinProgress().elapsed, 19);

  advanceTo(guest, clock, 20000, 1);
  assert.equal(net.attempts.length, 2);
  assert(net.attempts[0].closed, 'attempt 1 closed before attempt 2');
  assert.equal(guest.joinProgress().attempt, 2);
  assert.equal(guest.joinProgress().elapsed, 20);
  // Late callbacks from the closed attempt must not disturb the retry.
  net.attempts[0].handlers.onError({ code: 'not-found' });
  net.attempts[0].handlers.onClose();
  assert.equal(guest.closed, false);
  assert.equal(guest.phase, 'joining');
  assert.equal(net.attempts.length, 2);

  advanceTo(guest, clock, 40000, 1);
  assert.equal(net.attempts.length, 3);
  assert(net.attempts[1].closed, 'attempt 2 closed before attempt 3');
  assert.equal(guest.phase, 'lobby');
  assert.equal(guest.selfNum, 1);
  assert.equal(guest.joinProgress(), null);
  assert.equal(errors.length, 0);
  assert.deepEqual(net.violations, []);
  assert.deepEqual(hostSetup.host.players.map((p) => p.name), ['Host', 'Guest']);
  assert.equal(guest.players.length, 2);

  // Well past the 60 s deadline: no more attempts, no duplicate/ghost player,
  // and the connection stays alive.
  advanceTo(guest, clock, 130000);
  assert.equal(net.attempts.length, 3);
  assert.equal(errors.length, 0);
  assert.equal(guest.phase, 'lobby');
  assert.deepEqual(hostSetup.host.players.map((p) => p.name), ['Host', 'Guest']);
}

// 2. A wrong code fails straight away with no retry.
{
  const clock = makeClock();
  const net = new AttemptNet((rec) => rec.handlers.onError({ code: 'not-found' }));
  const guest = new MpSession({ role: 'guest', net, now: clock.now, track: null });
  const errors = [];
  guest.onError = (e) => errors.push(e);
  guest.join('ZZZZ', {});
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, 'not-found');
  assert.equal(guest.closed, true);
  assert.equal(guest.phase, 'left');
  assert.equal(net.attempts.length, 1);
  assert(net.attempts[0].closed, 'failed attempt closed');
  advanceTo(guest, clock, 90000);
  assert.equal(net.attempts.length, 1);
  assert.equal(errors.length, 1);
  assert.equal(guest.joinProgress(), null);
}

// 3. Fatal errors (full, version, missing library) are not retried.
for (const code of ['full', 'version', 'nolib']) {
  const clock = makeClock();
  const net = new AttemptNet((rec) => rec.handlers.onError({ code }));
  const guest = new MpSession({ role: 'guest', net, now: clock.now, track: null });
  const errors = [];
  guest.onError = (e) => errors.push(e);
  guest.join('ABCD', {});
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, code);
  assert.equal(net.attempts.length, 1);
  assert(net.attempts[0].closed);
}

// 4. Three timeouts end with a timeout error at 60 s.
{
  const clock = makeClock();
  const net = new AttemptNet(() => {});
  const guest = new MpSession({ role: 'guest', net, now: clock.now, track: null });
  const errors = [];
  guest.onError = (e) => errors.push(e);
  guest.join('ABCD', { name: 'Guest' });

  advanceTo(guest, clock, 39999);
  assert.equal(net.attempts.length, 2);
  assert.equal(guest.joinProgress().attempt, 2);
  assert.equal(errors.length, 0);

  advanceTo(guest, clock, 40000, 1);
  assert.equal(net.attempts.length, 3);
  assert.equal(guest.joinProgress().attempt, 3);
  assert.equal(guest.joinProgress().elapsed, 40);

  advanceTo(guest, clock, 59000);
  assert.equal(guest.joinProgress().elapsed, 59);
  advanceTo(guest, clock, 59999, 1);
  assert.equal(errors.length, 0);
  assert.equal(net.attempts.length, 3);

  advanceTo(guest, clock, 60000, 1);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, 'timeout');
  assert.equal(guest.closed, true);
  assert.equal(guest.phase, 'left');
  assert.equal(guest.joinProgress(), null);
  assert.equal(net.attempts.length, 3);
  assert(net.attempts.every((a) => a.closed));
  assert.deepEqual(net.violations, []);

  advanceTo(guest, clock, 130000);
  assert.equal(net.attempts.length, 3);
  assert.equal(errors.length, 1);
}

// 5. Back (leave) cancels immediately: attempt 1, a retry, and an open handshake.
{
  const clock = makeClock();
  const net = new AttemptNet(() => {});
  const guest = new MpSession({ role: 'guest', net, now: clock.now, track: null });
  const errors = [];
  guest.onError = (e) => errors.push(e);
  guest.join('ABCD', {});
  advanceTo(guest, clock, 5000);
  guest.leave();
  assert.equal(guest.closed, true);
  assert.equal(guest.phase, 'left');
  assert(net.attempts[0].closed, 'cancelled attempt 1 closed immediately');
  net.attempts[0].handlers.onError({ code: 'timeout' });
  net.attempts[0].handlers.onClose();
  advanceTo(guest, clock, 120000);
  assert.equal(net.attempts.length, 1);
  assert.equal(errors.length, 0);
}
{
  const clock = makeClock();
  const net = new AttemptNet(() => {});
  const guest = new MpSession({ role: 'guest', net, now: clock.now, track: null });
  const errors = [];
  guest.onError = (e) => errors.push(e);
  guest.join('ABCD', {});
  advanceTo(guest, clock, 25000);
  assert.equal(net.attempts.length, 2);
  assert.equal(guest.joinProgress().attempt, 2);
  guest.leave();
  assert(net.attempts[1].closed, 'cancelled retry closed immediately');
  advanceTo(guest, clock, 120000);
  assert.equal(net.attempts.length, 2);
  assert.equal(errors.length, 0);
}
{
  const clock = makeClock();
  const net = new AttemptNet((rec) => {
    const [hostLink, guestLink] = pair();
    rec.link = guestLink;
    rec.handlers.onOpen(guestLink);
  });
  const guest = new MpSession({ role: 'guest', net, now: clock.now, track: null });
  guest.join('ABCD', {});
  assert.equal(guest.phase, 'joining');
  assert(guest.link, 'handshake link open');
  advanceTo(guest, clock, 5000);
  guest.leave();
  assert(guest.link === null);
  assert(net.attempts[0].link.closed, 'open handshake link closed immediately on cancel');
  assert(net.attempts[0].closed, 'cancelled handshake attempt fully closed');
  advanceTo(guest, clock, 90000);
  assert.equal(net.attempts.length, 1);
}

// 6. An early dropped handshake retries at once and the total budget stays 60 s.
{
  const clock = makeClock();
  const net = new AttemptNet((rec) => {
    if (rec.n === 1) rec.handlers.onClose();
  });
  const guest = new MpSession({ role: 'guest', net, now: clock.now, track: null });
  const errors = [];
  guest.onError = (e) => errors.push(e);
  guest.join('ABCD', {});
  assert.equal(net.attempts.length, 2);
  assert(net.attempts[0].closed);
  assert.equal(guest.joinProgress().attempt, 2);
  advanceTo(guest, clock, 20000, 1);
  assert.equal(net.attempts.length, 3);
  assert(net.attempts[1].closed);
  advanceTo(guest, clock, 40000, 1);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, 'timeout');
  assert.equal(net.attempts.length, 3);
  assert(net.attempts.every((a) => a.closed));
  assert.deepEqual(net.violations, []);
}

console.log('Join retry/cancel: 60 s budget (3 x 20 s), clean teardown, immediate cancel, not-found fails fast — ok');

// A service failure uses the full wall-clock budget, including backoff.
{
  const clock = makeClock();
  const net = new AttemptNet(rec => rec.handlers.onError({ code: 'server', type: 'socket-error' }));
  const g = new MpSession({ net, now: clock.now });
  let failure;
  g.onError = err => { failure = err; };
  g.join('ABCD');
  advanceTo(g, clock, 59999);
  assert(!failure && net.attempts.length > 3 && net.attempts.length < 15);
  advanceTo(g, clock, 60000);
  assert.deepEqual(failure, { code: 'server', type: 'socket-error' });
  assert.deepEqual(net.violations, []);
}

function player(setup, clock, name = 'Sam', start = 1) {
  const net = new AttemptNet(rec => {
    if (rec.n < start) rec.handlers.onError({ code: 'server', type: 'network' });
    else connect(setup)(rec);
  });
  const g = new MpSession({ net, now: clock.now });
  g.join('ABCD', { name, colour: 2 });
  return g;
}

// If the first welcome never arrives, don't reserve a ghost on retry.
{
  const clock = makeClock(), setup = makeHost(clock);
  const net = new AttemptNet(rec => {
    if (rec.n > 1) return connect(setup)(rec);
    const [a, b] = pair();
    a.send = () => false;
    setup.handlers().onGuest(a);
    rec.link = b;
    rec.handlers.onOpen(b);
  });
  const g = new MpSession({ net, now: clock.now });
  g.join('ABCD');
  advanceTo(g, clock, 20000);
  assert.equal(g.phase, 'lobby');
  assert.equal(setup.host.players.length, 2);
  assert.deepEqual(net.violations, []);
}

// A suspended host can remain unreachable long after the normal join budget.
{
  const clock = makeClock(), setup = makeHost(clock), h = setup.host;
  const g = player(setup, clock);
  g.guestPick({ ready: true });
  const slot = h.info(1);
  const old = goSilent(g);
  const first = g.net.active;
  g.net.behavior = rec => {
    if (rec.n === 2) return; // hung handshake
    rec.handlers.onError(rec.n % 2 ? { code: 'not-found' } : { code: 'server', type: 'network' });
  };
  advanceTo(g, clock, 9999);
  assert.equal(g.net.attempts.length, 1);
  advanceTo(g, clock, 10000);
  assert(first.closed && first.netClosed && first.link.closed, 'silent guest must tear down its peer and link');
  advanceTo(g, clock, 300000);
  assert(!g.closed && g.awaySince === 0 && !old.closed);
  assert(g.net.attempts.length > 5 && g.net.attempts.length < 40);
  h.update();
  assert(slot.away && !h.hostStart());
  g.net.behavior = connect(setup);
  advanceTo(g, clock, 313000);
  assert(old.closed && g.awaySince == null && h._canStart());
  for (let i = 0; i < 2; i++) {
    const stale = goSilent(g);
    const n = g.net.attempts.length;
    clock.t += 15000;
    g.onVisible(); g.onVisible();
    assert.equal(g.net.attempts.length, n + 1);
    assert(stale.closed && !slot.away && h._canStart());
    assert.equal(h.info(1), slot);
    assert.deepEqual(h.players.map(p => p.name), ['Host', 'Sam']);
    assert.equal(slot.colour, 2);
    assert.equal(g.selfNum, 1);
  }
  assert.deepEqual(g.net.violations, []);
  assert(g.net.attempts.every(a => a.code === 'ABCD'));
}

// No lobby deadline in either direction. Link loss reserves the slot even
// while someone else joins with exactly the same name and preferred colour.
{
  const clock = makeClock(), setup = makeHost(clock), h = setup.host;
  const g = player(setup, clock, 'Sam', 2);
  advanceTo(g, clock, 1000);
  g.guestPick({ ready: true });
  assert(h._canStart());
  const link = g.link, old = link.remote;
  const send = link.send, fast = link.sendFast;
  link.send = link.sendFast = old.send = old.sendFast = () => false;
  clock.t += 3600000;
  h.update(); g.update();
  assert(!g.closed && g.awaySince != null && h.info(1).away && !h.hostStart());
  link.send = old.send = send;
  link.sendFast = old.sendFast = fast;
  clock.t += 1000;
  h.update(); g.update();
  assert(!h.info(1).away && g.awaySince == null);
  assert(link.closed && g.link !== link);
  g.link.close();
  assert(h.info(1).away && !h.hostStart());
  const other = player(setup, clock);
  assert.equal(other.selfNum, 2);
  assert.notEqual(h.info(2).colour, 2);
  assert(!other.players.some(p => p.token));
  g.net.behavior = rec => {
    if (rec.n < 11) rec.handlers.onError({ code: 'not-found' });
    else connect(setup)(rec);
  };
  advanceTo(g, clock, clock.t + 90000);
  assert.equal(g.phase, 'lobby');
  assert.equal(g.selfNum, 1);
  assert.equal(h.info(1).colour, 2);
  assert.equal(h.info(1).name, 'Sam');
  assert.equal(h.players.length, 3);
  assert(g.net.attempts.every(a => a.code === 'ABCD'));
  assert.deepEqual(g.net.violations, []);
  old.onClose();
  old.onMessage({ t: 'leave' });
  assert(!h.info(1).away);
  g.link.close();
  h.removeAway(1);
  assert(!h.info(1));
  advanceTo(g, clock, clock.t + 10000);
  assert(g.closed && !h.info(1));
  other.leave();
  assert.equal(h.players.length, 1);
  const back = player(setup, clock);
  back.link.close();
  back.leave();
  advanceTo(back, clock, clock.t + 60000);
  assert.equal(back.net.attempts.length, 1);
}

// Removal while the return path is dead rejects the resume token. Leave
// cancels pending retries, and a received goodbye stays final on visibility.
for (const action of ['remove', 'leave', 'goodbye']) {
  const clock = makeClock(), setup = makeHost(clock), h = setup.host;
  const g = player(setup, clock);
  if (action === 'goodbye') h.leave();
  else {
    goSilent(g);
    clock.t = 10001;
    h.update(); g.update();
    if (action === 'remove') h.removeAway(1);
    else g.leave();
  }
  advanceTo(g, clock, clock.t + 1500);
  assert(g.closed);
  g.onVisible();
  advanceTo(g, clock, clock.t + 90000);
  assert.equal(g.net.attempts.length, action === 'remove' ? 2 : 1);
  if (action === 'remove') assert(!h.info(1));
}

// Waiting guests survive an active race. Results retain returning racers
// on the results screen, and Rematch waits for every reserved slot.
{
  const clock = makeClock(), setup = makeHost(clock), h = setup.host;
  const g = player(setup, clock);
  g.guestPick({ ready: true });
  assert(h.hostStart());
  clock.t = 4000;
  h.update(); g.update();
  const waiting = player(setup, clock, 'Next');
  assert(waiting.waiting);
  waiting.link.close();
  clock.t += 20000;
  g.update(); h.update();
  assert(h.info(2).away);
  h._finishRace();
  assert.equal(g.phase, 'results');
  assert(!h.hostRematch());
  waiting.update();
  assert(waiting.waiting && !h.info(2).away);
  g.link.sendFast = waiting.link.sendFast = () => false;
  clock.t += 120000;
  h.update();
  assert(h.info(1).away && !h.hostRematch());
  g.link.close();
  advanceTo(g, clock, clock.t + 1500);
  assert.equal(g.phase, 'results');
  assert.equal(g.selfNum, 1);
  assert(!h.hostRematch());
  h.removeAway(2);
  assert(waiting.closed && h.hostRematch());
  assert.equal(g.phase, 'lobby');
  h.leave();
  assert(g.closed && g.phase === 'left');
}

// A waiting phone stays in the waiting lobby even if the host is racing.
// A finisher reconnecting after results must get the results back.
{
  const clock = makeClock(), setup = makeHost(clock), h = setup.host;
  const g = player(setup, clock);
  g.guestPick({ ready: true });
  assert(h.hostStart());
  const waiting = player(setup, clock, 'Next');
  const old = goSilent(waiting);
  for (let i = 0; i < 12; i++) {
    clock.t += 1000;
    h.update(); g.update(); waiting.update();
  }
  assert(old.closed && waiting.waiting && waiting.selfNum === 2 && h.phase === 'race');
  h._finishRace();
  const previous = goSilent(g);
  clock.t += 15000;
  h.update(); g.update();
  assert(g.awaySince != null && !h.hostRematch());
  advanceTo(g, clock, clock.t + 1500);
  assert(previous.closed && g.phase === 'results' && g.selfNum === 1);
  assert(h.hostRematch());
}

// A silent racer or host still times out during countdown/racing.
for (const phase of ['countdown', 'race']) {
  const clock = makeClock(), setup = makeHost(clock), h = setup.host;
  const g = player(setup, clock);
  g.guestPick({ ready: true });
  assert(h.hostStart());
  if (phase === 'race') { clock.t = 4000; h.update(); g.update(); }
  assert.equal(h.phase, phase);
  goSilent(g);
  clock.t += 10001;
  g.onVisible();
  h.update(); g.update();
  assert(!h.info(1) && !h.closed && g.closed);
  assert.equal(g.net.attempts.length, 1);
}

// Drive the real signalling wrapper with fake PeerJS and a manual clock.
{
  const clock = makeClock(), peers = [];
  class Peer extends EventEmitter {
    constructor(id) { super(); this.id = id; peers.push(this); this.calls = 0; }
    disconnect() { this.disconnected = true; this.emit('disconnected'); }
    reconnect() { assert(this.disconnected); this.disconnected = false; this.calls++; }
    destroy() { this.destroyed = true; this.emit('close'); }
  }
  const net = new Net({ peerClass: Peer });
  const h = new MpSession({ net, now: clock.now });
  h.onError = err => assert.fail(err.code);
  h.host('ABCD');
  const first = peers[0];
  first.emit('open');
  const g = player({ handlers: () => ({ onGuest: link => h._onGuestLink(link) }) }, clock);
  first.disconnect();
  h.update();
  assert(h.reconnecting && !first.calls && g.link && !g.link.closed);
  h.onVisible(); h.onVisible();
  assert.equal(first.calls, 1);
  first.emit('open');
  assert(!h.reconnecting);
  // A stalled registration must also retry, without parallel attempts.
  first.disconnect();
  h.onVisible();
  clock.t += 20001;
  h.update();
  h.onVisible();
  assert.equal(first.calls, 3);
  first.emit('open');
  g.update();
  g.guestPick({ ready: true });
  assert(h.hostStart());
  clock.t += 4000; h.update(); g.update();
  first.emit('error', { type: 'network' });
  first.disconnect();
  clock.t += 1000; h.update();
  assert.equal(first.calls, 4);
  first.destroy();
  clock.t += 2000; h.update();
  peers[1].emit('error', { type: 'unavailable-id' });
  peers[1].destroy();
  clock.t += 4000; h.update();
  assert(h.reconnecting && peers.length === 3);
  peers[2].emit('open');
  assert(peers.every(p => p.id === 'wreckrush-neon-ABCD'));
  assert(!h.reconnecting && h.phase === 'race' && g.phase === 'race');
  // Visibility refreshes even a nominally healthy registration.
  const healthy = g.link;
  h.onVisible(); h.onVisible();
  assert.equal(peers[2].calls, 1);
  assert(h.reconnecting && !healthy.closed && g.link === healthy);
  peers[2].emit('open');
  assert(!h.reconnecting && h.phase === 'race' && g.phase === 'race');
  h.leave();
  assert(g.closed);
}
function racePair(start = true) {
  const clock = makeClock(), setup = makeHost(clock), h = setup.host, g = player(setup, clock);
  g.guestPick({ ready: true });
  assert(h.hostStart());
  clock.t = start ? 4000 : 500;
  h.update(); g.update();
  return { clock, h, g };
}

for (const start of [false, true]) {
  const { clock, h, g } = racePair(start);
  const id = h.race.startAt;
  h.ticks = () => 81;
  g.ticks = () => 83;
  if (start) h.localFinished(60, [60]);
  const end = h.race.endAt;
  h.setUnavailable(true);
  assert(h.hold && g.hold);
  clock.t += 4000;
  h.update(); g.update();
  assert.equal(g.phase, start ? 'race' : 'countdown');
  h.setUnavailable(false);
  h.update();
  assert.equal(h.hold.resumeAt, g.hold.resumeAt);
  assert(h.hold.committed && g.hold.committed);
  clock.t = h.hold.resumeAt;
  h.update(); g.update();
  assert(!h.hold && !g.hold);
  assert.equal(h.race.startAt, id);
  assert.equal(h.race.pausedMs, 5500);
  assert.equal(g.race.pausedMs, 5500);
  if (!start) {
    assert.equal(g.race.atLocal, id + 5500);
    clock.t = g.race.atLocal;
    h.update(); g.update();
    assert(h.phase === 'race' && g.phase === 'race');
  } else assert.equal(h.race.endAt, end + 5500);
  g.link.send({ t: 'finished', race: id - 1, totalTime: 1 });
  assert.equal(h.race.finishers.length, start ? 1 : 0);
  let results = 0;
  g.onResults = () => results++;
  h._finishRace();
  g._onGuestMessage({ t: 'results', race: id, results: [] });
  assert.equal(results, 1);
  assert(h.hostRematch());
  assert.equal(g.phase, 'lobby');
}
for (const event of ['skew', 'expiry', 'stall', 'missing ack', 'guest', 'heartbeat']) {
  const { clock, h, g } = racePair();
  g.onResults = h.onResults = () => assert.fail('interrupted result');
  if (event === 'skew') g.ticks = () => 3;
  if (event === 'guest') g.setUnavailable(true);
  else if (event === 'stall') h.checkContinuity(2000);
  else if (event === 'heartbeat') {
    clock.t += 1900;
    h.checkContinuity(16);
  } else {
    h.setUnavailable(true);
    if (event === 'missing ack') {
      g.link.send = () => true;
      h.setUnavailable(false);
      h.update();
      assert(!g.hold.committed);
      clock.t = h.hold.resumeAt;
    } else clock.t += 10001;
    h.update();
  }
  assert(!h.hold && !h.race && h.phase === 'lobby', event);
  assert(g.closed || (!g.race && g.phase === 'lobby'));
}

// Check the actual PeerJS wrapper without sending diagnostics to a server.
for (const failure of ['peer-unavailable', 'webrtc', 'ice-failed', 'network', 'browser-incompatible']) {
  const conn = new EventEmitter(), pc = conn.peerConnection = new EventTarget();
  class Peer extends EventEmitter {
    constructor(opts) {
      super();
      assert.deepEqual(opts.config.iceServers, [{ urls: 'stun:stun.l.google.com:19302' }]);
    }
    connect() { return conn; }
  }
  const net = new Net({ peerClass: Peer });
  let error, stage;
  net.join('ABCD', { onStage: s => { stage = s; }, onError: e => { error = e; } });
  assert.equal(stage, 'signalling');
  net.peer.emit('open');
  assert.equal(stage, 'direct');
  if (failure === 'ice-failed') {
    pc.iceConnectionState = 'failed';
    pc.dispatchEvent(new Event('iceconnectionstatechange'));
  } else net.peer.emit('error', { type: failure });
  assert.equal(error.code, ({ 'peer-unavailable': 'not-found', 'browser-incompatible': 'unsupported',
    network: 'server' })[failure] || 'direct');
  net.closeAll();
}
for (const stage of ['signalling', 'direct', 'welcome']) {
  const clock = makeClock(), net = new AttemptNet(r => r.handlers.onStage(stage));
  const g = new MpSession({ role: 'guest', net, now: clock.now });
  let error;
  g.onError = e => { error = e; };
  g.join('ABCD');
  advanceTo(g, clock, 60000);
  assert.equal(error.code, stage === 'signalling' ? 'server' : stage);
  assert.equal(error.type, 'timeout');
}
console.log('Joins, signalling, ICE, Away, resume barrier, interruption, rematch and timeouts passed.');
