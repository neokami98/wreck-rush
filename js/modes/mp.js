// Wreck Rush — online multiplayer session (v0.5).
//
// Host star: up to 4 phones; the host decides the lobby, countdown, positions
// and results, and relays car states. Each phone decides its own car's
// movement and health. The host deduplicates hits. Guests keep a clock estimate of
// the host for the synced countdown. Pure logic: the transport is injected
// (js/net.js on phones, a fake network in the Node simulation test).

import { CONFIG, VERSION, RACER_IDS } from '../config.js';
import { RemoteTrack, decodeState, encodeState, packFlags, FLAG } from './mp-rules.js';

function clonePlayer(p) {
  return {
    num: p.num, name: p.name, colour: p.colour, ready: !!p.ready, away: !!p.away,
    ping: Math.round(p.ping), route: p.link?.route || p.route || '', isHost: !!p.isHost, waiting: !!p.waiting,
  };
}

export function sanitizeCode(raw) {
  return String(raw == null ? '' : raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// Shared links must contain one complete room code. Do not silently strip
// punctuation or truncate a malformed invitation into a different room.
export function consumeRoomCode(url) {
  const values = url.searchParams.getAll('room');
  const { codeLength, codeAlphabet } = CONFIG.multiplayer;
  if (values.length !== 1 || values[0].length !== codeLength || /[^a-z0-9]/i.test(values[0])) return '';
  const code = values[0].toUpperCase();
  for (const ch of code) if (!codeAlphabet.includes(ch)) return '';
  url.searchParams.delete('room');
  return code;
}

export function sanitizeName(raw, fallback = '') {
  const s = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim().slice(0, 10).trim();
  return s || fallback;
}

export function sanitizeColour(v, count = CONFIG.carColors.length) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n < count ? n : 0;
}

export function generateCode(len, alphabet, rand) {
  const cfg = CONFIG.multiplayer;
  const n = len || cfg.codeLength;
  const chars = alphabet || cfg.codeAlphabet;
  const r = rand || Math.random;
  let code = '';
  for (let i = 0; i < n; i++) code += chars[Math.floor(r() * chars.length) % chars.length];
  return code;
}

function updatePing(link, sample) {
  if (!Number.isFinite(sample) || sample < 0) return;
  link.ping = link.ping ? link.ping + (sample - link.ping) * CONFIG.multiplayer.pingWeight : sample;
}

function validState(arr, race) {
  if (!Array.isArray(arr) || (arr.length !== 26 && arr.length !== 28) || arr[13] !== race.startAt) return false;
  if (arr[12] < race.ignoreBefore) return false;
  for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) return false;
  return true;
}

export class MpSession {
  constructor(opts = {}) {
    this.role = opts.role === 'guest' ? 'guest' : 'host';
    this.net = opts.net || null;
    this.now = opts.now || (() => performance.now());
    this.cfg = opts.cfg || CONFIG.multiplayer;
    this.version = opts.version || VERSION;
    this.colourCount = opts.colourCount || CONFIG.carColors.length;
    this.track = opts.track || null;

    this.selfNum = this.role === 'host' ? 0 : -1;
    this.solo = !!opts.solo;
    this.ai = null;
    this.bots = null;
    this.code = '';
    this.phase = this.role === 'host' ? 'lobby' : 'joining';
    this.players = [];
    this.race = null;
    this.link = null;          // guest: link to host
    this.pending = new Set();  // host: connections that have not said hello yet
    this.waiting = false;      // guest: joined mid-race, waiting in the lobby
    this.closed = false;
    this.tracks = new Map();   // remote num -> RemoteTrack
    this.standings = null;
    this.place = 0;
    this.clockOffset = 0;      // guest: hostTime ~= localTime + clockOffset
    this._seq = 0;
    this._remoteNums = [];
    this._lastRoute = -Infinity;
    this._outState = {};
    this._hits = new Map();
    this._finishSent = false;
    this._hostSeen = this.now();
    this._lastPing = 0;
    this._lastRoster = 0;
    this._lastStandings = 0;
    this._nextSync = 0;
    this._syncBurst = 3;
    this._clockAt = -1e9;
    this._joinStart = 0;
    this._joinDeadline = 0;
    this._joinAttempt = 0;
    this._joinToken = 0;
    this._hostPhase = 'lobby';
    this.reconnecting = false;
    this.awaySince = null;
    this._retryAt = Infinity;
    this._retryDelay = this.cfg.retryMs;
    this._removed = new Set();
    this.hold = null;
    this.unavailable = false;
    this.notice = '';
    this.ticks = () => 0;

    // Callbacks (assigned by main.js / the simulation):
    this.onHostReady = null;
    this.onError = null;
    this.onLobby = null;
    this.onStart = null;
    this.onStandings = null;
    this.onFinisher = null;
    this.onRemovePlayer = null;
    this.onRemoteBump = null;
    this.onResults = null;
    this.onResultsPresence = null;
    this.onClosed = null;
  }

  _emit(name, a, b) {
    const fn = this[name];
    if (fn) fn(a, b);
  }

  _player(num) {
    for (let i = 0; i < this.players.length; i++) {
      if (this.players[i].num === num) return this.players[i];
    }
    return null;
  }

  _mkPlayer(num, name, colour, isHost) {
    return {
      num, name: name || 'Racer ' + (num + 1), colour, ready: false, ping: 0, isHost: !!isHost, waiting: false,
      link: null, lastSeen: this.now(), state: null, track: null,
    };
  }

  _colourFree(colour, exceptNum) {
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (p.num !== exceptNum && p.colour === colour) return false;
    }
    return true;
  }

  // =================================================================== host

  host(code, profile = {}) {
    this.role = 'host';
    this.selfNum = 0;
    this.code = code;
    this.phase = 'lobby';
    this.closed = false;
    this.profile = { name: sanitizeName(profile.name), colour: sanitizeColour(profile.colour) };
    const me = this._mkPlayer(0, this.profile.name, this.profile.colour, true);
    me.lastSeen = this.now();
    this.players = [me];
    this.race = null;
    this._lastPing = this.now();
    this._lastRoster = this.now();

    if (this.solo) return this;
    const onError = (err) => this._emit('onError', err);
    this._room = this.net.host(code, {
      now: this.now,
      onReconnecting: () => { this.reconnecting = true; },
      onReady: () => {
        if (this.closed) return;
        this.reconnecting = false;
        this._emit('onHostReady', { code: this.code, state: this._lobbyState() });
        this._broadcastRoster();
      },
      onGuest: (link) => this._onGuestLink(link),
      onError,
    });
    return this;
  }

  onVisible() {
    if (this.closed) return;
    if (this.role === 'host') return this._room?.poll?.(true);
    if (this._racing()) return;
    const now = this.now();
    if (this._welcomed) this._checkHostSilence(now);
    else if (this._resuming && this._retryAt === Infinity && now >= this._joinDeadline) {
      this._attemptFailed({ code: 'timeout' });
    }
    // Bypass a pending backoff on foregrounding, never an in-flight join.
    if (this._resuming && this._retryAt !== Infinity) this._startJoinAttempt();
  }

  _racing() {
    return this.phase === 'race' || this.phase === 'countdown';
  }

  // Reliable pause barrier. Each owner stops at its last simulated tick.
  // Never rewind combat or replay traffic to repair a divergent race.
  setUnavailable(value) {
    if (this.closed || this.solo) return;
    this.unavailable = value;
    if (!value || !this._racing()) return;
    if (this.role === 'guest') {
      this.link?.send({ t: 'away', race: this.race.startAt });
      this._hostLost('You left the race while away. Rejoin for the next race.', 'interrupted');
    } else if (this.hold?.resumeAt) this._voidRace();
    else if (!this.hold) {
      const now = this.now();
      const guests = this._guests(), race = this.race.startAt;
      this.hold = { since: now, ticks: this.ticks(), pending: new Set(guests.map(p => p.num)) };
      for (const p of guests) p.link.send({ t: 'hold', race, since: now });
    }
  }

  _guests() {
    return this.players.filter(p => !p.isHost && !p.waiting && p.link);
  }

  _voidRace() {
    if (!this._racing()) return;
    if (this.role === 'guest') {
      this.link?.send({ t: 'desync', race: this.race.startAt });
      this._hostLost('Race interrupted. Host sync lost. Rejoin the room.', 'interrupted');
      return;
    }
    this.notice = 'Race interrupted — no result. Ready up again.';
    this._resetLobby();
  }

  // Check from the real game loop, including the first frame after sleep.
  checkContinuity(gapMs) {
    if (this.solo || this.closed || !this._racing() || this.hold) return;
    const cutoff = this.now() - this.cfg.stallMs;
    if (gapMs > this.cfg.stallMs) return this._voidRace();
    if (this.role === 'guest') {
      if (this._hostSeen < cutoff) this._voidRace();
    } else {
      let active = false;
      for (const p of this.players) {
        if (p.isHost || p.waiting) continue;
        if (p.lastSeen >= cutoff) return;
        active = true;
      }
      if (active) this._voidRace();
    }
  }

  _updateHold(now) {
    const h = this.hold, hostTime = now + this.clockOffset;
    if (!h.resumeAt && hostTime - h.since >= this.cfg.silentMs) return this._voidRace();
    if (this.role === 'host' && !this.unavailable && !h.pending.size && !h.resumeAt) {
      h.resumeAt = now + this.cfg.resumeLeadMs;
      h.pending = new Set(this._guests().map(p => p.num));
      for (const p of this._guests()) p.link.send({
        t: 'resume', race: this.race.startAt, since: h.since, at: h.resumeAt,
      });
    }
    if (!h.resumeAt) return;
    // A proposed time alone never releases a guest. Require every owner to
    // acknowledge it while there is still time to deliver the decision.
    if (this.role === 'host' && !h.committed) {
      if (now > h.resumeAt - this.cfg.countdownLeadMs) return this._voidRace();
      if (h.pending.size) return;
      h.committed = true;
      for (const p of this._guests()) p.link.send({
        t: 'release', race: this.race.startAt, since: h.since, at: h.resumeAt,
      });
    }
    if (hostTime < h.resumeAt) return;
    if (!h.committed || hostTime - h.resumeAt > this.cfg.maxHoldSkew * CONFIG.physics.step * 1000 ||
        (this.role === 'guest' && now - this._hostSeen > this.cfg.stallMs)) return this._voidRace();
    const elapsed = h.resumeAt - h.since;
    const race = this.race;
    race.pausedMs = (race.pausedMs || 0) + elapsed;
    if (race.endAt != null) race.endAt += elapsed;
    if (race.atLocal != null) race.atLocal += elapsed;
    race.ignoreBefore = h.resumeAt;
    for (const p of this.players) p.track?.reset();
    this.tracks.clear();
    this.hold = null;
  }

  _isAway(p) {
    return !p.isHost && (!p.link || p.away || this.now() - p.lastSeen > this.cfg.silentMs);
  }

  removeAway(num) {
    const p = this._player(num);
    if (this.role !== 'host' || this.closed || !p || !this._isAway(p)
        || (this._racing() && !p.waiting)) return;
    this._removed.add(p.token);
    this._removePlayer(num, 'removed');
  }

  _presenceChanged() {
    if (this.phase === 'results') this._emit('onResultsPresence', this.players.map(clonePlayer));
    this._broadcastRoster();
  }

  _seen(p, now) {
    p.lastSeen = now;
    if (p.away) {
      p.away = false;
      this._presenceChanged();
    }
  }

  _canStart() {
    if (this.unavailable || this.phase !== 'lobby' || (this.solo ? !this.ai : this.players.length < 2)) return false;
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (p.isHost) continue; // the host starts the race; every guest must be ready
      if (p.waiting || !p.ready || this._isAway(p)) return false;
    }
    return true;
  }

  _lobbyState() {
    return {
      code: this.code,
      notice: this.notice,
      phase: this.phase,
      selfNum: this.role === 'host' ? 0 : this.selfNum,
      isHost: this.role === 'host',
      waiting: false,
      players: this.players.map(clonePlayer),
      canStart: this._canStart(),
      minPlayers: 2,
      ai: this.ai,
      maxPlayers: this.cfg.maxPlayers,
    };
  }

  _onGuestLink(link) {
    if (this.closed) { link.close(); return; }
    link.num = null;
    link.lastSeen = this.now();
    this.pending.add(link);
    link.onMessage = (msg) => this._onHostMessage(link, msg);
    link.onFast = (msg) => this._onHostFast(link, msg);
    link.onClose = () => {
      this.pending.delete(link);
      const p = this._player(link.num);
      if (this.closed || !p || p.link !== link) return;
      if (!p.confirmed || (this._racing() && !p.waiting)) {
        this._removePlayer(p.num, 'silent');
      } else {
        p.link = null;
        p.away = true;
        this._presenceChanged();
      }
    };
  }

  _acceptGuest(link, msg) {
    const now = this.now();
    if (msg.version !== this.version) {
      link.send({ t: 'reject', reason: 'version', hostVersion: this.version, yourVersion: msg.version || '?' });
      this.pending.delete(link);
      this._closeSoon(link);
      return;
    }
    // Only this guest and the host see the random session token. Never
    // serialize it in a roster or identify a returning player by name.
    const token = msg.token;
    let p = this.players.find(q => !q.isHost && q.token === token);
    if (typeof token !== 'string' || !token || !Number.isSafeInteger(msg.attempt)
        || this._removed.has(token) || (msg.resume && !p)) {
      this.pending.delete(link);
      link.send({ t: 'reject', reason: 'removed' });
      this._closeSoon(link);
      return;
    }
    if (p && (msg.attempt <= p.attempt || (this._racing() && !p.waiting))) {
      this.pending.delete(link);
      this._closeSoon(link);
      return;
    }
    this.pending.delete(link);
    if (!p) {
      if (this.players.length >= this.cfg.maxPlayers) {
        link.send({ t: 'reject', reason: 'full', max: this.cfg.maxPlayers });
        this._closeSoon(link);
        return;
      }
      let num = 1;
      while (this._player(num)) num++;
      let colour = sanitizeColour(msg.colour, this.colourCount);
      if (!this._colourFree(colour, num)) {
        colour = 0;
        while (!this._colourFree(colour, num)) colour++;
      }
      p = this._mkPlayer(num, sanitizeName(msg.name), colour, false);
      p.token = token;
      p.waiting = this.phase !== 'lobby';
      p.track = new RemoteTrack();
      this.players.push(p);
      this.players.sort((a, b) => a.num - b.num);
    }
    const old = p.link;
    p.link = link;
    p.attempt = msg.attempt;
    p.lastSeen = now;
    // A reconnecting guest must receive the welcome before it can unblock
    // Start or Rematch, even when its previous READY flag is still set.
    p.away = !!msg.resume;
    p.awaitingWelcome = true;
    link.num = p.num;
    link.refreshRoute?.();
    if (old && old !== link) old.close();
    link.send({
      t: 'welcome', th: now, num: p.num, code: this.code, hostNum: 0, version: this.version,
      waiting: p.waiting, state: this._lobbyState(),
      results: this.phase === 'results' && !p.waiting ? this.race.results : null,
    });
    this._presenceChanged();
  }

  _onHostMessage(link, msg) {
    if (this.closed || !msg || typeof msg !== 'object') return;
    const now = this.now();
    link.lastSeen = now;
    if (link.num == null) {
      if (this.pending.has(link) && msg.t === 'hello') this._acceptGuest(link, msg);
      return;
    }
    const p = this._player(link.num);
    if (!p || p.link !== link) return;
    if (p.awaitingWelcome && msg.t !== 'joined' && msg.t !== 'leave') return;
    this._seen(p, now);
    switch (msg.t) {
      case 'joined':
        p.confirmed = true;
        p.awaitingWelcome = false;
        break;
      case 'pick': {
        if (msg.name != null) p.name = sanitizeName(msg.name, p.name);
        if (msg.colour != null) {
          const c = sanitizeColour(msg.colour, this.colourCount);
          if (this._colourFree(c, p.num)) p.colour = c;
        }
        if (this.phase === 'lobby') {
          if (msg.ready != null) p.ready = !!msg.ready;
          this._broadcastRoster();
        } else {
          p.ready = false;
          if (p.waiting) this._sendLobbyToWaiting();
        }
        break;
      }
      case 'sync':
        link.send({ t: 'syncAck', t0: msg.t0, th: this.now() });
        break;
      case 'finished':
        if (this.phase === 'race' && this.race && msg.race === this.race.startAt) {
          this._recordFinish(p.num, Number(msg.totalTime) || 0, Array.isArray(msg.lapTimes) ? msg.lapTimes : []);
        }
        break;
      case 'away':
      case 'desync':
      case 'resumeAck':
      case 'held':
        if (!this._racing() || p.waiting || msg.race !== this.race.startAt) break;
        if (msg.t === 'away') this._removePlayer(p.num, 'silent');
        else if (msg.t === 'desync') this._voidRace();
        else if (this.hold && this.hold.since === msg.since && msg.t === 'resumeAck') {
          if (this.hold.resumeAt === msg.at) this.hold.pending.delete(p.num);
        } else if (this.hold && !this.hold.resumeAt && this.hold.since === msg.since && this.hold.pending.delete(p.num)) {
          if (msg.phase !== this.phase || !Number.isSafeInteger(msg.ticks) ||
              Math.abs(msg.ticks - this.hold.ticks) > this.cfg.maxHoldSkew) this._voidRace();
        }
        break;
      case 'leave':
        this._removePlayer(p.num, 'left', 'left');
        break;
      case 'combat':
        if (this.phase === 'race' && this.race && msg.race === this.race.startAt
            && this.race.nums.includes(p.num)) this._emit('onCombat', msg.data, p.num);
        break;
      case 'bump':
        this._acceptBump(p.num, msg);
        break;
      default:
        break;
    }
  }

  _onHostFast(link, msg) {
    if (this.closed || link.num == null) return;
    const now = this.now();
    link.lastSeen = now;
    const num = link.num;
    const p = this._player(num);
    if (!p || p.link !== link) return;
    if (p.awaitingWelcome) return;
    this._seen(p, now);
    if (msg.t === 'ping') {
      link.sendFast({ t: 'pong', ts: msg.ts, th: now });
      return;
    }
    if (msg.t === 'pong') {
      updatePing(link, now - msg.ts);
      p.ping = link.ping;
      p.lastSeen = now;
      return;
    }
    if (this.hold || !this.race || (this.phase !== 'race' && this.phase !== 'countdown')
        || !validState(msg, this.race) || !this.race.nums.includes(num)) return;
    msg[0] = num;
    const snap = decodeState(msg);
    if (!p.track.push(snap, now)) return;
    p.lastSeen = now;
    p.state = snap;
    this._relayState(msg, num); // immediately, preserving the sender's host time
  }

  hostPick(pick = {}) {
    if (this.role !== 'host' || this.closed) return;
    const p = this._player(0);
    if (!p) return;
    if (pick.name != null) p.name = sanitizeName(pick.name, p.name);
    if (pick.colour != null) {
      const c = sanitizeColour(pick.colour, this.colourCount);
      if (this._colourFree(c, 0)) p.colour = c;
    }
    if (this.phase === 'lobby') {
      if (pick.ready != null) p.ready = !!pick.ready;
      this._broadcastRoster();
    }
  }

  setAI(level) {
    if (this.role !== 'host' || this.phase !== 'lobby') return;
    this.ai = ['easy', 'medium', 'hard'].includes(level) ? level : null;
    if (!this.solo) this._broadcastRoster();
  }

  // Room membership remains human-only, even when a waiting guest joins.
  _racer(num) {
    return num < this.cfg.maxPlayers ? this._player(num) : this.race?.drivers.get(num);
  }

  hostStart() {
    if (this.role !== 'host' || this.closed || !this._canStart()) return false;
    const active = this.players.slice().sort((a, b) => a.num - b.num);
    const lead = this.cfg.countdownLeadMs || 0;
    const startAt = this.now() + lead + this.cfg.countdown * 1000;
    const players = active.map((p, i) => ({ num: p.num, name: p.name, colour: p.colour, grid: i }));
    const drivers = new Map();
    if (this.ai) {
      for (let i = 0; players.length < CONFIG.racing.target; i++) {
        const num = this.cfg.maxPlayers + i;
        const name = 'AI ' + (CONFIG.racing.names[i] || (i + 1));
        const colour = CONFIG.carColors.length + i;
        players.push({ num, name, colour, ai: this.ai, grid: players.length });
        drivers.set(num, { num, name, colour, state: null });
      }
    }
    this.phase = 'countdown';
    this.notice = '';
    this.race = {
      drivers,
      nums: players.map((p) => p.num),
      players,
      startAt,
      endAt: null,
      finishers: [],
      over: false,
      results: null,
    };
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      p.ready = false;
      if (p.track) p.track.reset();
      p.state = null;
    }
    this._hits.clear();
    const msg = { t: 'start', at: startAt, players };
    for (let i = 0; i < active.length; i++) {
      const link = active[i].link;
      if (link) link.send(msg);
    }
    this._lastStandings = 0;
    this._emit('onStart', { atLocal: startAt, players, selfNum: 0 });
    return true;
  }

  _broadcastRoster() {
    if (this.role !== 'host' || this.closed) return;
    if (this.phase === 'lobby') {
      const state = this._lobbyState();
      const msg = { t: 'lobby', state };
      for (let i = 0; i < this.players.length; i++) {
        const link = this.players[i].link;
        if (link) link.send(msg);
      }
      this._lastRoster = this.now();
      this._emit('onLobby', state);
    } else {
      this._sendLobbyToWaiting();
    }
  }

  _sendLobbyToWaiting() {
    if (this.role !== 'host' || this.closed) return;
    let sent = false;
    let state = null;
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (!p.waiting || !p.link) continue;
      if (!state) state = this._lobbyState();
      p.link.send({ t: 'lobby', state });
      sent = true;
    }
    return sent;
  }

  _relayState(arr, exceptNum) {
    const race = this.race;
    if (!race) return;
    for (let i = 0; i < race.nums.length; i++) {
      const n = race.nums[i];
      if (n === 0 || n === exceptNum) continue;
      const p = this._player(n);
      if (p && p.link) p.link.sendFast(arr);
    }
  }

  // Called by the local game loop at stateHz with local car state fields.
  sendLocalState(st, localTime = this.now(), num = this.selfNum) {
    if (this.closed || this.hold || (this.phase !== 'race' && this.phase !== 'countdown')) return;
    const bot = this.race.drivers?.get(num);
    const snap = bot ? st : Object.assign(this._outState, st);
    snap.flags = packFlags(st);
    if (this.role === 'host') this._racer(num).state = snap;
    if (this.solo) return;
    const arr = encodeState(num, ++this._seq, snap,
      localTime + this.clockOffset, this.race.startAt);
    if (this.role === 'host') {
      this._relayState(arr, 0);
    } else if (this.link) {
      this.link.sendFast(arr);
    }
  }

  sendCombat(data, except = -1) {
    if (this.closed || this.phase !== 'race' || !this.race) return;
    const msg = { t: 'combat', race: this.race.startAt, data };
    if (this.role === 'guest') this.link?.send(msg);
    else for (const n of this.race.nums) {
      if (n && n !== except) this._player(n)?.link?.send(msg);
    }
  }

  sendBump(target, info, from = this.selfNum) {
    if (this.closed || this.phase !== 'race') return;
    const msg = { ...info, t: 'bump', target, race: this.race.startAt, at: this.now() + this.clockOffset };
    if (this.role === 'host') this._acceptBump(from, msg);
    else this.link.send(msg);
  }

  // First observation wins. The other observation of this contact references
  // the same previous id and is obsolete even if delayed by retransmission.
  _acceptBump(from, msg) {
    const race = this.race, B = this.cfg.bump;
    const { target, previous, closing, role, nx, nz, at } = msg;
    if (!race || msg.race !== race.startAt || this.phase !== 'race'
        || !race.nums.includes(from) || !race.nums.includes(target) || from === target
        || !Number.isFinite(at) || !Number.isFinite(closing) || closing < B.fxSpeed
        || !Number.isFinite(nx) || !Number.isFinite(nz) || Math.abs(Math.hypot(nx, nz) - 1) > 0.01
        || !['rammer', 'victim', 'headon'].includes(role)) return;
    const key = Math.min(from, target) * RACER_IDS + Math.max(from, target);
    const last = this._hits.get(key);
    if (previous !== (last?.id || 0)) return;
    const elapsed = (Math.min(at, this.now()) - race.startAt - (race.pausedMs || 0)) / 1000;
    const damageAt = last?.damageAt ?? -Infinity;
    const blocked = FLAG.wrecked | FLAG.protected;
    const damage = msg.vulnerable === true && closing >= B.solidSpeed
      && elapsed >= B.noDamageSeconds && elapsed - damageAt >= B.pairCooldown
      && !(this._racer(from).state?.flags & blocked) && !(this._racer(target).state?.flags & blocked);
    const id = previous + 1;
    this._hits.set(key, { id, damageAt: damage ? elapsed : damageAt });
    const hit = { t: 'hit', race: race.startAt, id, elapsed, damage, closing, num: target, role, nx, nz };
    const mirror = role === 'rammer' ? 'victim' : role === 'victim' ? 'rammer' : 'headon';
    this._deliverHit(from, hit);
    this._deliverHit(target, { ...hit, num: from, role: mirror, nx: -nx, nz: -nz });
  }

  _deliverHit(owner, hit) {
    if (owner === 0) this._emit('onRemoteBump', hit);
    else if (this.race.drivers?.has(owner)) this.bots.confirm(owner, hit);
    else this._player(owner).link.send(hit);
  }

  localFinished(totalTime, lapTimes) {
    if (this.closed) return;
    if (this.role === 'host') {
      this._recordFinish(0, totalTime, lapTimes || []);
    } else if (this.phase === 'race' && !this._finishSent && this.link) {
      this._finishSent = true;
      this.link.send({ t: 'finished', race: this.race.startAt, totalTime, lapTimes: lapTimes || [] });
    }
  }

  _recordFinish(num, totalTime, lapTimes) {
    const race = this.race;
    if (!race || race.over || race.nums.indexOf(num) < 0) return;
    const p = this._racer(num);
    if (!p) return;
    for (let i = 0; i < race.finishers.length; i++) {
      if (race.finishers[i].num === num) return;
    }
    const place = race.finishers.length + 1;
    race.finishers.push({ num, place, totalTime, lapTimes });
    const now = this.now();
    if (place === 1) race.endAt = now + this.cfg.finishGrace * 1000;
    // Everyone still in the race has finished: wrap up shortly.
    let allDone = true;
    for (let i = 0; i < race.nums.length; i++) {
      const n = race.nums[i];
      if (!race.finishers.some((f) => f.num === n)) { allDone = false; break; }
    }
    if (allDone) {
      const soon = now + 1500;
      race.endAt = race.endAt == null ? soon : Math.min(race.endAt, soon);
    }
    const msg = { t: 'finisher', race: race.startAt, num, place, totalTime, name: p.name };
    for (let i = 0; i < race.nums.length; i++) {
      const n = race.nums[i];
      if (n === 0) continue;
      const q = this._player(n);
      if (q && q.link) q.link.send(msg);
    }
    this._emit('onFinisher', msg);
    this._lastStandings = 0;
    this._broadcastStandings();
  }

  _standings() {
    const race = this.race;
    if (!race) return { order: [], total: 0, finishers: [] };
    const finishers = race.finishers.filter((f) => race.nums.indexOf(f.num) >= 0);
    const rows = [];
    for (let i = 0; i < race.nums.length; i++) {
      const n = race.nums[i];
      const p = this._racer(n);
      if (!p) continue;
      const f = finishers.find((fi) => fi.num === n);
      let key;
      if (f) key = 1e12 - f.place;
      else if (p.state) {
        // Before crossing the start line a car's s is near the end of the lap;
        // treat that as negative progress so it ranks behind cars that started.
        const L = this.track ? this.track.length : 1;
        const started = (p.state.flags & FLAG.started) !== 0 || p.state.lapsDone > 0;
        key = p.state.lapsDone * 1e7 + (started ? p.state.s : p.state.s - L);
      } else key = -1e9;
      rows.push({ num: n, key });
    }
    rows.sort((a, b) => b.key - a.key);
    return {
      order: rows.map((r) => r.num),
      total: rows.length,
      finishers: finishers.map((f) => ({ num: f.num, place: f.place, totalTime: f.totalTime })),
    };
  }

  _broadcastStandings() {
    if (this.role !== 'host' || !this.race || this.closed) return;
    if (this.phase !== 'race' && this.phase !== 'countdown') return;
    const s = this._standings();
    this.standings = s;
    this._lastStandings = this.now();
    const msg = { t: 'standings', order: s.order, total: s.total, finishers: s.finishers };
    for (let i = 0; i < this.race.nums.length; i++) {
      const n = this.race.nums[i];
      if (n === 0) continue;
      const p = this._player(n);
      if (p && p.link) p.link.send(msg);
    }
    const place = s.order.indexOf(0) + 1;
    this.place = place;
    this._emit('onStandings', { order: s.order, total: s.total, place, finishers: s.finishers });
  }

  _finishRace() {
    const race = this.race;
    if (!race || race.over || this.hold) return;
    race.over = true;
    this.phase = 'results';
    const s = this._standings();
    const results = [];
    for (let i = 0; i < s.order.length; i++) {
      const num = s.order[i];
      const p = this._racer(num);
      const f = race.finishers.find((fi) => fi.num === num);
      results.push({
        num,
        name: p ? p.name : 'Racer',
        colour: p ? p.colour : 0,
        place: i + 1,
        finished: !!f,
        totalTime: f ? f.totalTime : null,
        lapTimes: f ? f.lapTimes : [],
      });
    }
    race.results = results;
    const msg = { t: 'results', race: race.startAt, results };
    for (let i = 0; i < race.nums.length; i++) {
      const n = race.nums[i];
      if (n === 0) continue;
      const p = this._player(n);
      if (p && p.link) p.link.send(msg);
    }
    this._emit('onResults', { results, isHost: true });
    this._presenceChanged();
  }

  hostRematch() {
    if (this.role !== 'host' || this.closed || this.phase !== 'results') return false;
    if (this.players.some(p => this._isAway(p))) return false;
    return this._resetLobby();
  }

  _resetLobby() {
    this.hold = null;
    this.phase = 'lobby';
    this.race = null;
    this.bots = null;
    this.standings = null;
    this._finishSent = false;
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      p.ready = false;
      p.waiting = false;
      p.state = null;
      if (p.track) p.track.reset();
    }
    this._lastRoster = this.now();
    this._broadcastRoster();
    return true;
  }

  _removePlayer(num, reason) {
    const p = this._player(num);
    if (!p || p.isHost) return;
    this.players = this.players.filter((q) => q.num !== num);
    const link = p.link;
    p.link = null;
    if (link) {
      if (reason === 'removed') {
        link.send({ t: 'closed', reason, message: 'Removed from the room by the host.' });
      } else if (reason === 'silent') {
        try { link.send({ t: 'closed', reason: 'removed', message: 'Removed from the race (connection lost).' }); } catch (err) { /* ignore */ }
      }
      this._closeSoon(link);
    }
    const race = this.race;
    const inRace = !!race && race.nums.indexOf(num) >= 0;
    if (inRace) {
      race.nums = race.nums.filter((n) => n !== num);
      const msg = { t: 'left', num, name: p.name, reason };
      for (let i = 0; i < race.nums.length; i++) {
        const n = race.nums[i];
        if (n === 0) continue;
        const q = this._player(n);
        if (q && q.link) q.link.send(msg);
      }
      // If everyone left in the race has already finished, wrap up soon.
      if ((this.phase === 'race' || this.phase === 'countdown') && race.finishers.length) {
        let allDone = race.nums.length > 0;
        for (let i = 0; i < race.nums.length; i++) {
          const n = race.nums[i];
          if (!race.finishers.some((f) => f.num === n)) { allDone = false; break; }
        }
        if (allDone) {
          const soon = this.now() + 1200;
          race.endAt = race.endAt == null ? soon : Math.min(race.endAt, soon);
        }
      }
    }
    this._presenceChanged();
    this._emit('onRemovePlayer', { num, name: p.name, reason, waiting: !inRace });
    if (inRace && (this.hold || (!race.drivers.size && !this._guests().length))) this._voidRace();
  }

  _closeSoon(link, ms = 160) {
    if (!link) return;
    // Give the last reliable message (reject / closed) time to flush.
    setTimeout(() => {
      try { link.close(); } catch (err) { /* ignore */ }
    }, ms);
  }

  // ================================================================== guest

  join(code, profile = {}) {
    this.role = 'guest';
    this.selfNum = -1;
    this.code = code;
    this.phase = 'joining';
    this.closed = false;
    this.players = [];
    this.race = null;
    this.link = null;
    this.waiting = false;
    this.tracks.clear();
    this._welcomed = false;
    this._finishSent = false;
    this._clockAt = -1e9;
    this.clockOffset = 0;
    this._hostPhase = 'lobby';
    this.profile = {
      name: sanitizeName(profile.name),
      colour: sanitizeColour(profile.colour, this.colourCount),
    };
    this._token = crypto.getRandomValues(new Uint32Array(4)).join('-');
    this._resuming = false;
    this._serviceError = null;
    this._joinStart = this.now();
    this._joinAttempt = 0;
    this._joinToken = 0;
    this._startJoinAttempt();
    return this;
  }

  // Total wait and attempt count for the menu's "Connecting..." line.
  joinProgress() {
    if (this.role !== 'guest' || this.phase !== 'joining' || this._resuming) return null;
    const attempts = this._joinAttempts();
    const total = Math.round((this.cfg.joinTimeoutMs * attempts) / 1000);
    const elapsed = Math.min(total, Math.max(0, Math.floor((this.now() - this._joinStart) / 1000)));
    return { attempt: this._joinAttempt, attempts: this._serviceError ? null : attempts, elapsed, total };
  }

  _joinAttempts() {
    return Math.max(1, this.cfg.joinAttempts || 1);
  }

  _retryLater() {
    this._joinToken++;
    this._teardownNet();
    this._retryAt = this.now() + this._retryDelay;
    this._retryDelay = Math.min(this.cfg.retryMaxMs, this._retryDelay * 2);
  }

  _guestLinkClosed() {
    if (this.closed) return;
    if (this.phase === 'joining') return this._attemptFailed({ code: 'host-closed' });
    if (this._racing()) return this._hostLost('Host connection lost.', 'host-silent');
    this.awaySince ??= this.now();
    this._resuming = true;
    this._welcomed = false;
    this.phase = 'joining';
    this._retryLater();
  }

  _checkHostSilence(now) {
    if (now - this._hostSeen < this.cfg.silentMs) return false;
    // WebRTC may accept sends indefinitely on a suspended connection.
    // Preserve the last receive time across every attempt for the Away UI.
    this.awaySince = this._hostSeen;
    this._guestLinkClosed();
    return true;
  }

  _startJoinAttempt() {
    if (this.closed || this.phase !== 'joining') return;
    const attempts = this._joinAttempts();
    this._joinAttempt++;
    const token = ++this._joinToken;
    const now = this.now();
    const totalEnd = this._joinStart + this.cfg.joinTimeoutMs * attempts;
    this._retryAt = Infinity;
    this._joinDeadline = Math.min(now + this.cfg.joinTimeoutMs, this._resuming ? Infinity : totalEnd);
    this._hostSeen = now;
    this._welcomed = false;
    this.link = null;
    this._room = null;
    const current = () => !this.closed && this.phase === 'joining' && this._joinToken === token;
    let room = null;
    try {
      room = this.net.join(this.code, {
        onStage: stage => { if (current()) this.joinStage = stage; },
        onOpen: (link) => {
          if (this.closed || this._joinToken !== token) {
            try { link.close(); } catch (err) { /* ignore */ }
            return;
          }
          if (this.phase !== 'joining') return;
          this.link = link;
          link.lastSeen = this.now();
          link.onMessage = (msg) => { if (this._joinToken === token) this._onGuestMessage(msg); };
          link.onFast = (msg) => { if (this._joinToken === token) this._onGuestFast(msg); };
          link.onClose = () => {
            if (this.closed || this._joinToken !== token) return;
            this._guestLinkClosed();
          };
          this._helloAt = this.now();
          link.send({ t: 'hello', version: this.version, name: this.profile.name, colour: this.profile.colour,
            token: this._token, attempt: this._joinAttempt, resume: this._resuming });
        },
        onError: (err) => {
          if (current()) this._attemptFailed(err);
        },
        onClose: () => {
          if (this._joinToken === token) this._guestLinkClosed();
        },
      });
    } catch (err) {
      if (current()) this._attemptFailed({ code: 'server', type: err.type || err.name || 'network' });
      return;
    }
    // A synchronous failure/retry inside net.join() already tore down the net.
    if (!this.closed && this._joinToken === token) this._room = room;
  }

  _attemptFailed(err) {
    if (this.closed || this.phase !== 'joining') return;
    if (err?.code === 'timeout' && this.joinStage) err = {
      code: this.joinStage === 'signalling' ? 'server' : this.joinStage === 'direct' ? 'direct' : 'welcome',
      type: 'timeout',
    };
    const code = err?.code;
    const totalEnd = this._joinStart + this.cfg.joinTimeoutMs * this._joinAttempts();
    const service = code === 'server' || code === 'network' || code === 'socket-error'
      || code === 'socket-closed' || code === 'server-error' || code === 'disconnected';
    const transport = service || code === 'direct' || code === 'welcome';
    if (transport) this._serviceError = { code: service ? 'server' : code, type: err.type || code };
    if (this._resuming) {
      // The host may still be reclaiming its signalling id.
      this._retryLater();
    } else if (this._serviceError && (transport || code === 'timeout' || code === 'host-closed')) {
      if (this.now() < totalEnd) this._retryLater();
      else this._failJoin(this._serviceError);
    } else if ((code === 'timeout' || code === 'host-closed')
        && this._joinAttempt < this._joinAttempts() && this.now() < totalEnd) {
      this._joinToken++;
      this._teardownNet();
      this._startJoinAttempt();
    } else this._failJoin(err);
  }

  _teardownNet() {
    const link = this.link;
    this.link = null;
    if (link) {
      link.onMessage = null;
      link.onFast = null;
      link.onClose = null;
      try { link.close(); } catch (err) { /* ignore */ }
    }
    const room = this._room;
    this._room = null;
    if (room && room.close) { try { room.close(); } catch (err) { /* ignore */ } }
    if (this.net && this.net.closeAll) { try { this.net.closeAll(); } catch (err) { /* ignore */ } }
  }

  _failJoin(err) {
    if (this.closed) return;
    this.closed = true;
    this.phase = 'left';
    this._teardownNet();
    this._emit('onError', err || { code: 'unknown' });
  }

  _hostLost(message, reason = 'host-left') {
    if (this.closed) return;
    this.closed = true;
    this.phase = 'left';
    this._teardownNet();
    this._emit('onClosed', { reason, message });
  }

  _emitLobby() {
    // Rows show the measured host link for each opponent.
    const host = this._player(0);
    if (host && this.link) {
      host.ping = this.link.ping || 0;
      host.route = this.link.route || '';
    }
    const state = {
      code: this.code,
      phase: this._hostPhase || 'lobby',
      hostPhase: this._hostPhase || 'lobby',
      selfNum: this.selfNum,
      isHost: false,
      waiting: !!this.waiting,
      players: this.players.map(clonePlayer),
      canStart: false,
      minPlayers: 2,
      ai: this.ai,
      maxPlayers: this.cfg.maxPlayers,
    };
    this._emit('onLobby', state);
  }

  _onWelcome(msg) {
    const now = this.now();
    this._welcomed = true;
    this._resuming = false;
    this._retryDelay = this.cfg.retryMs;
    this.awaySince = null;
    this.link.send({ t: 'joined' });
    this.link.refreshRoute?.();
    this._observeClock(this._helloAt, msg.th, now);
    this.selfNum = msg.num;
    if (msg.code) this.code = msg.code;
    this.hostNum = msg.hostNum != null ? msg.hostNum : 0;
    const st = msg.state;
    this.ai = st.ai || null;
    this.players = st.players.map(clonePlayer);
    this._hostPhase = st.phase || 'lobby';
    const self = this._player(this.selfNum);
    this.waiting = !!(self && self.waiting) || !!msg.waiting;
    this.phase = 'lobby';
    this._hostSeen = now;
    this._nextSync = now;
    this._syncBurst = 3;
    if (self) {
      const sp = this._player(this.selfNum);
      if (sp) this.profile.colour = sp.colour;
    }
    if (Array.isArray(msg.results)) {
      this.phase = 'results';
      this._emit('onResults', { results: msg.results, isHost: false });
    } else this._emitLobby();
  }

  _applyLobby(state) {
    if (!state || !Array.isArray(state.players)) return;
    this.hold = null;
    this.notice = state.notice || '';
    this.ai = state.ai || null;
    this.players = state.players.map(clonePlayer);
    this._hostPhase = state.phase || 'lobby';
    const self = this._player(this.selfNum);
    this.waiting = !!(self && self.waiting);
    this.phase = 'lobby';
    if (this.race) {
      this.race = null;
      this.tracks.clear();
      this._finishSent = false;
      this.place = 0;
    }
    this._emitLobby();
  }

  guestPick(pick = {}) {
    if (this.role !== 'guest' || this.closed || !this.link || !this._welcomed) return;
    const self = this._player(this.selfNum);
    if (!self) return;
    if (pick.name != null) {
      this.profile.name = sanitizeName(pick.name, self.name);
      self.name = this.profile.name;
    }
    if (pick.colour != null) {
      const c = sanitizeColour(pick.colour, this.colourCount);
      let taken = false;
      for (let i = 0; i < this.players.length; i++) {
        const p = this.players[i];
        if (p.num !== this.selfNum && p.colour === c) { taken = true; break; }
      }
      if (!taken) {
        this.profile.colour = c;
        self.colour = c;
      }
    }
    let ready = !!self.ready;
    if (pick.ready != null && !this.waiting) {
      ready = !!pick.ready;
      self.ready = ready;
    }
    this.link.send({ t: 'pick', name: this.profile.name, colour: this.profile.colour, ready });
    this._emitLobby();
  }

  _sendSync(now) {
    if (this.link) this.link.send({ t: 'sync', t0: now });
  }

  // Each exchange bounds the offset between send and receive. Intersect
  // bounds across samples so independent uplink/downlink spikes cancel.
  _observeClock(sent, host, now) {
    if (!Number.isFinite(host) || !Number.isFinite(sent) || sent > now) return;
    const lo = host - now, hi = host - sent;
    if (now - this._clockAt > 12000 || lo > this._clockHi || hi < this._clockLo) {
      this._clockLo = lo;
      this._clockHi = hi;
      this._clockAt = now;
    } else {
      this._clockLo = Math.max(this._clockLo, lo);
      this._clockHi = Math.min(this._clockHi, hi);
    }
    const offset = (this._clockLo + this._clockHi) / 2;
    if (this.phase === 'lobby' || this.phase === 'joining') this.clockOffset = offset;
    else this.clockOffset += Math.max(-this.cfg.clockSlewMs,
      Math.min(this.cfg.clockSlewMs, (offset - this.clockOffset) * 0.25));
  }

  _onGuestMessage(msg) {
    if (this.closed || !msg || typeof msg !== 'object') return;
    const now = this.now();
    this._hostSeen = now;
    if (this.link) this.link.lastSeen = now;

    if (msg.t === 'closed') {
      this._hostLost(msg.message || 'Host left the room.', msg.reason || 'host-left');
      return;
    }
    if (msg.t === 'reject') {
      if (this._resuming) {
        if (msg.reason !== 'removed' && msg.reason !== 'version') {
          this._attemptFailed({ code: msg.reason });
          return;
        }
        this._hostLost('Your reserved slot is no longer available.', 'removed');
        return;
      }
      this._failJoin({
        code: msg.reason || 'rejected',
        hostVersion: msg.hostVersion,
        yourVersion: msg.yourVersion,
        max: msg.max,
      });
      return;
    }
    if (this.phase === 'joining') {
      if (msg.t === 'welcome') this._onWelcome(msg);
      return;
    }
    switch (msg.t) {
      case 'lobby':
        this._applyLobby(msg.state);
        break;
      case 'start': {
        if (this.phase !== 'lobby') break;
        this.notice = '';
        const players = (msg.players || []).map((p) => ({
          num: p.num, name: p.name, colour: p.colour, grid: p.grid, ai: p.ai,
        }));
        this.race = {
          nums: players.map((p) => p.num),
          players,
          startAt: msg.at,
          atLocal: msg.at - this.clockOffset,
          finishers: [],
          over: false,
          results: null,
        };
        this.phase = 'countdown';
        this.waiting = false;
        this.tracks.clear();
        this._finishSent = false;
        this.place = 0;
        this.standings = null;
        this._emit('onStart', { atLocal: this.race.atLocal, players, selfNum: this.selfNum });
        if (this.unavailable) this.setUnavailable(true);
        break;
      }
      case 'hold': {
        if (!this._racing() || msg.race !== this.race.startAt || this.hold || msg.since <= this.race.ignoreBefore) break;
        this.hold = { since: msg.since };
        this.link.send({ t: 'held', race: msg.race, since: msg.since, ticks: this.ticks(), phase: this.phase });
        break;
      }
      case 'resume': {
        if (this.hold && !this.hold.resumeAt && this.race.startAt === msg.race && this.hold.since === msg.since) {
          this.hold.resumeAt = msg.at;
          this.link.send({ t: 'resumeAck', race: msg.race, since: msg.since, at: msg.at });
        }
        break;
      }
      case 'release':
        if (this.hold && this.race.startAt === msg.race && this.hold.since === msg.since &&
            this.hold.resumeAt === msg.at) this.hold.committed = true;
        break;
      case 'standings': {
        if (!Array.isArray(msg.order)) break;
        this.standings = msg;
        const place = msg.order.indexOf(this.selfNum) + 1;
        this.place = place;
        this._emit('onStandings', {
          order: msg.order, total: msg.total | 0, place,
          finishers: msg.finishers || [],
        });
        break;
      }
      case 'finisher': {
        if (!this.race || this.race.startAt !== msg.race || this.race.over) break;
        if (!this.race.finishers.some((f) => f.num === msg.num)) {
          this.race.finishers.push({ num: msg.num, place: msg.place, totalTime: msg.totalTime });
        }
        this._emit('onFinisher', {
          num: msg.num, place: msg.place, totalTime: msg.totalTime, name: msg.name,
        });
        break;
      }
      case 'results': {
        if (!Array.isArray(msg.results) || !this.race || msg.race !== this.race.startAt || this.race.over) break;
        if (this.race) {
          this.race.over = true;
          this.race.results = msg.results;
        }
        this.phase = 'results';
        this._emit('onResults', { results: msg.results, isHost: false });
        break;
      }
      case 'left': {
        const before = this._player(msg.num);
        const inRace = !!(this.race && this.race.nums.indexOf(msg.num) >= 0);
        this.players = this.players.filter((p) => p.num !== msg.num);
        this.tracks.delete(msg.num);
        if (this.race) this.race.nums = this.race.nums.filter((n) => n !== msg.num);
        this._emit('onRemovePlayer', {
          num: msg.num, name: msg.name || (before && before.name) || 'Racer',
          reason: msg.reason || 'left', waiting: !inRace,
        });
        break;
      }
      case 'syncAck':
        this._observeClock(msg.t0, msg.th, now);
        break;
      case 'combat':
        if (this.phase === 'race' && this.race && msg.race === this.race.startAt)
          this._emit('onCombat', msg.data, 0);
        break;
      case 'hit':
        if (this.phase === 'race' && this.race && msg.race === this.race.startAt
            && this.race.nums.includes(msg.num)) this._emit('onRemoteBump', msg);
        break;
      default:
        break;
    }
  }

  _onGuestFast(arr) {
    if (this.closed) return;
    const now = this.now();
    this._hostSeen = now;
    if (this.link) this.link.lastSeen = now;
    if (arr.t === 'ping' && this.link) {
      this.link.sendFast({ t: 'pong', ts: arr.ts });
      return;
    }
    if (arr.t === 'pong' && this.link) {
      updatePing(this.link, now - arr.ts);
      this._observeClock(arr.ts, arr.th, now);
      return;
    }
    if (this.hold || !this.race || !validState(arr, this.race)) return;
    if (this.phase !== 'race' && this.phase !== 'countdown') return;
    const num = arr[0];
    if (num === this.selfNum) return;
    if (this.race && this.race.nums.indexOf(num) < 0) return;
    let tr = this.tracks.get(num);
    if (!tr) {
      tr = new RemoteTrack();
      this.tracks.set(num, tr);
    }
    tr.push(decodeState(arr), now + this.clockOffset);
  }

  update() {
    if (this.closed) return;
    const now = this.now();
    if (this.hold) this._updateHold(now);
    this.frameTime = this.hold ? this.hold.since - this.clockOffset : now;
    if (this.closed) return;
    if (now - this._lastRoute >= this.cfg.routeMs) {
      this._lastRoute = now;
      if (this.link) this.link.refreshRoute?.();
      for (const p of this.players) p.link?.refreshRoute?.();
    }
    if (this.role === 'host') this._hostUpdate(now);
    else this._guestUpdate(now);
  }

  _hostUpdate(now) {
    this._room?.poll?.();
    if (this.pending.size) {
      for (const link of Array.from(this.pending)) {
        if (now - link.lastSeen > this.cfg.silentMs) {
          this.pending.delete(link);
          this._closeSoon(link);
        }
      }
    }
    for (let i = this.players.length - 1; i > 0; i--) {
      const p = this.players[i];
      if (p.away || now - p.lastSeen <= this.cfg.silentMs) continue;
      if (!p.confirmed || (this._racing() && !p.waiting)) this._removePlayer(p.num, 'silent');
      else {
        p.away = true;
        this._presenceChanged();
      }
    }
    if (now - this._lastPing >= this.cfg.pingMs) {
      this._lastPing = now;
      for (let i = 0; i < this.players.length; i++) {
        const link = this.players[i].link;
        if (link) link.sendFast({ t: 'ping', ts: now });
      }
      if (this.phase !== 'lobby') this._sendLobbyToWaiting();
    }
    if (this.phase === 'lobby') {
      if (now - this._lastRoster >= this.cfg.rosterMs) this._broadcastRoster();
    } else if (this.race && !this.hold) {
      if (this.phase === 'countdown' && now >= this.race.startAt + (this.race.pausedMs || 0)) this.phase = 'race';
      if (this.phase === 'race' && !this.race.over) {
        if (now - this._lastStandings >= this.cfg.standingsMs) this._broadcastStandings();
        if (this.race.endAt != null && now >= this.race.endAt) this._finishRace();
      }
    }
  }

  _guestUpdate(now) {
    if (this.phase === 'joining') {
      if (this._retryAt !== Infinity) {
        if (!this._resuming && now >= this._joinStart + this.cfg.joinTimeoutMs * this._joinAttempts()) {
          this._failJoin(this._serviceError);
        } else if (now >= this._retryAt) this._startJoinAttempt();
      } else if (now >= this._joinDeadline) this._attemptFailed({ code: 'timeout' });
      return;
    }
    if (!this._welcomed) return;
    if (!this._racing() && this._checkHostSilence(now)) return;
    if (now - this._lastPing >= this.cfg.pingMs) {
      this._lastPing = now;
      this.link.sendFast({ t: 'ping', ts: now });
    }
    if (this._racing() && now - this._hostSeen > this.cfg.silentMs) {
      return this._hostLost('Host connection lost.', 'host-silent');
    }
    if (now >= this._nextSync) {
      this._sendSync(now);
      if (this._syncBurst > 0) {
        this._syncBurst--;
        this._nextSync = now + 180;
      } else {
        this._nextSync = now + 4000;
      }
    }
    if (this.phase === 'countdown' && !this.hold && this.race && now >= this.race.atLocal) {
      this.phase = 'race';
    }
  }

  // ------------------------------------------------------------- sampling

  remoteNums() {
    const out = this._remoteNums;
    out.length = 0;
    if (!this.race) return out;
    for (let i = 0; i < this.race.nums.length; i++) {
      const n = this.race.nums[i];
      if (n !== this.selfNum) out.push(n);
    }
    return out;
  }

  sampleRemote(num, nowMs, out, forCollision = false) {
    if (this.bots?.byNum[num]) return this.bots.sample(num, out);
    const tr = this.tracks.get(num) || this._player(num)?.track;
    if (!tr || !tr.last) return false;
    const now = nowMs + this.clockOffset;
    if (forCollision && now - tr.last.t > this.cfg.maxExtrapolation * 1000) return false;
    return tr.sample(now, this.track, out);
  }

  // Called only when the optional HUD is visible, at statsMs intervals.
  netStats() {
    let worst = this.link, jitter = 0, correction = 0;
    for (const num of this.remoteNums()) {
      const p = this._player(num);
      if (p?.link && (!worst || p.link.ping > worst.ping)) worst = p.link;
      const tr = this.tracks.get(num) || p?.track;
      if (!tr) continue;
      jitter = Math.max(jitter, tr.jitter);
      correction = Math.max(correction, tr.correction);
    }
    const ping = worst?.ping ? Math.round(worst.ping) + ' ms' : '—';
    return 'Ping ' + ping + ' ' + (worst?.route || '') + '\nJitter ' + Math.round(jitter)
      + ' ms · Correction ' + correction.toFixed(2) + ' m';
  }

  info(num) {
    return this._player(num);
  }

  leave() {
    if (this.closed) return;
    const wasJoining = this.role === 'guest' && (this.phase === 'joining' || !this._welcomed);
    this.closed = true;
    this.phase = 'left';
    if (this.role === 'host') {
      const msg = { t: 'closed', reason: 'host-left', message: 'Host left the room.' };
      const links = [];
      for (let i = 0; i < this.players.length; i++) {
        const link = this.players[i].link;
        if (link) { link.send(msg); links.push(link); }
      }
      for (const link of this.pending) { link.send(msg); links.push(link); }
      this.pending.clear();
      const room = this._room;
      this._room = null;
      const net = this.net;
      this._closeSoon({
        close: () => {
          for (let i = 0; i < links.length; i++) {
            try { links[i].close(); } catch (err) { /* ignore */ }
          }
          if (room && room.close) { try { room.close(); } catch (err) { /* ignore */ } }
          if (net && net.closeAll) { try { net.closeAll(); } catch (err) { /* ignore */ } }
        },
      }, 200);
    } else if (!wasJoining && this.link) {
      const link = this.link;
      this.link = null;
      link.send({ t: 'leave' });
      const room = this._room;
      this._room = null;
      const net = this.net;
      setTimeout(() => {
        try { link.close(); } catch (err) { /* ignore */ }
        if (room && room.close) { try { room.close(); } catch (err) { /* ignore */ } }
        if (net && net.closeAll) { try { net.closeAll(); } catch (err) { /* ignore */ } }
      }, 140);
    } else {
      // A cancelled handshake might already have reached the host.
      this.link?.send({ t: 'leave' });
      this._teardownNet();
    }
  }
}

export default MpSession;

