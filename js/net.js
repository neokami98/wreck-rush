// Wreck Rush — online transport (v0.5). PeerJS 1.5.5 is loaded from the CDN via
// a plain script tag (window.Peer) and is only used for signalling and the
// reliable lobby/event channel. Car states go phone-to-phone on a second
// WebRTC data channel created on PeerJS's underlying peer connection, with
// negotiated: true, ordered: false, maxRetransmits: 0.

import { CONFIG } from './config.js';

const FAST_LABEL = 'wr-fast';
const FAST_ID = 7; // explicit negotiated id, clear of PeerJS's in-band channel

function parseJson(data) {
  if (typeof data !== 'string') return null;
  try {
    return JSON.parse(data);
  } catch (err) {
    return null;
  }
}

class Link {
  constructor(conn) {
    this.conn = conn;
    this.num = null;
    this.closed = false;
    this.lastSeen = 0;
    this.dc = null;
    this.fastOpen = false;
    this.route = '';
    this.ping = 0;
    this.onMessage = null;
    this.onFast = null;
    this.onClose = null;

    conn.on('data', (data) => {
      if (this.onMessage && data && typeof data === 'object') this.onMessage(data);
    });
    conn.on('close', () => this._closed());
    conn.on('error', () => { /* close follows */ });
    conn.on('open', () => this._setupFast());
    if (conn.open) this._setupFast();
    // Some PeerJS builds expose peerConnection a tick after the open event.
    setTimeout(() => this._setupFast(), 80);
  }

  _setupFast() {
    if (this.dc || this.closed) return;
    const pc = this.conn && this.conn.peerConnection;
    if (!pc || typeof pc.createDataChannel !== 'function') return;
    let dc;
    try {
      dc = pc.createDataChannel(FAST_LABEL, {
        negotiated: true,
        id: FAST_ID,
        ordered: false,
        maxRetransmits: 0,
      });
    } catch (err) {
      this.dc = null;
      return;
    }
    // Check the negotiated channel itself before allowing any state traffic.
    if (dc.ordered !== false || dc.maxRetransmits !== 0 || dc.negotiated !== true) {
      console.warn('Wreck Rush: incompatible fast channel');
      dc.close();
      return;
    }
    this.dc = dc;
    dc.onopen = () => { this.fastOpen = true; };
    dc.onclose = () => { this.fastOpen = false; };
    dc.onerror = () => { /* sendFast checks readyState */ };
    dc.onmessage = (e) => {
      const msg = parseJson(e && e.data);
      if (msg && this.onFast) this.onFast(msg);
    };
  }

  async refreshRoute() {
    const pc = this.conn?.peerConnection;
    if (!pc || this.closed || !pc.getStats) return;
    try {
      const stats = await pc.getStats();
      let selected, nominated;
      stats.forEach((s) => {
        if (s.type === 'transport' && s.selectedCandidatePairId) selected = stats.get(s.selectedCandidatePairId);
        if (s.type === 'candidate-pair' && s.state === 'succeeded' && (s.selected || s.nominated)) nominated = s;
      });
      const pair = selected || nominated;
      const local = stats.get(pair?.localCandidateId)?.candidateType;
      const remote = stats.get(pair?.remoteCandidateId)?.candidateType;
      this.route = local === 'relay' || remote === 'relay' ? 'Relay' : local && remote ? 'Direct' : '';
    } catch { this.route = ''; }
  }

  // Reliable, ordered channel (lobby, events).
  send(obj) {
    if (this.closed || !this.conn) return false;
    try {
      if (this.conn.open) {
        this.conn.send(obj);
        return true;
      }
    } catch (err) { /* ignore */ }
    return false;
  }

  // Unordered, no-retransmit fast channel (car states). Drops if backed up.
  sendFast(obj) {
    const dc = this.dc;
    if (!dc || dc.readyState !== 'open' || dc.bufferedAmount > 16384) return false;
    try {
      dc.send(JSON.stringify(obj));
      return true;
    } catch (err) {
      return false;
    }
  }

  _closed() {
    if (this.closed) return;
    this.closed = true;
    this.fastOpen = false;
    if (this.dc) {
      try { this.dc.close(); } catch (err) { /* ignore */ }
    }
    if (this.onClose) this.onClose();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.fastOpen = false;
    if (this.dc) {
      try { this.dc.close(); } catch (err) { /* ignore */ }
    }
    if (this.conn) {
      try { this.conn.close(); } catch (err) { /* ignore */ }
    }
    if (this.onClose) this.onClose();
  }
}

export class Net {
  constructor(opts = {}) {
    this.peerClass = opts.peerClass || (typeof window !== 'undefined' ? window.Peer : undefined) || globalThis.Peer;
    this.peer = null;
    this.links = new Set();
    this.closed = false;
  }

  _makePeer(id) {
    const PeerCtor = this.peerClass;
    if (typeof PeerCtor !== 'function') {
      const err = new Error('PeerJS is not loaded');
      err.code = 'nolib';
      throw err;
    }
    const options = { debug: 0, config: CONFIG.multiplayer.ice };
    return id ? new PeerCtor(id, options) : new PeerCtor(options);
  }

  _friendly(err) {
    const type = err && err.type;
    if (type === 'browser-incompatible') return 'unsupported';
    return 'server';
  }

  // Host a room. handlers: { onReady(id), onGuest(link), onError(err) }
  host(code, handlers = {}) {
    this.closed = false;
    this.role = 'host';
    const id = CONFIG.multiplayer.peerPrefix + code;
    let peer;
    try {
      peer = this._makePeer(id);
    } catch (err) {
      const e = { code: err.code || 'nolib' };
      if (handlers.onError) setTimeout(() => handlers.onError(e), 0);
      return { close: () => {} };
    }
    this.peer = peer;
    let opened = false;
    peer.on('open', () => {
      if (this.closed) return;
      opened = true;
      if (handlers.onReady) handlers.onReady(id);
    });
    peer.on('connection', (conn) => {
      if (this.closed) {
        try { conn.close(); } catch (err) { /* ignore */ }
        return;
      }
      const link = new Link(conn);
      this.links.add(link);
      link.onClose = () => {
        this.links.delete(link);
        if (handlers.onGuestClose) handlers.onGuestClose(link);
      };
      if (handlers.onGuest) handlers.onGuest(link);
    });
    peer.on('error', (err) => {
      if (this.closed) return;
      const type = err && err.type;
      if (!opened) {
        const e = { code: type === 'unavailable-id' ? 'id-taken' : this._friendly(err), type };
        if (handlers.onError) handlers.onError(e);
      }
    });
    return { close: () => this.closeAll() };
  }

  // Join a room. handlers: { onOpen(link), onError(err), onClose() }
  join(code, handlers = {}) {
    this.closed = false;
    this.role = 'guest';
    const target = CONFIG.multiplayer.peerPrefix + code;
    let peer;
    try {
      peer = this._makePeer(null);
    } catch (err) {
      const e = { code: err.code || 'nolib' };
      if (handlers.onError) setTimeout(() => handlers.onError(e), 0);
      return { close: () => {} };
    }
    this.peer = peer;
    let opened = false;
    let failed = false;
    const fail = (err) => {
      if (failed || opened) return;
      failed = true;
      if (handlers.onError) handlers.onError(err);
    };
    peer.on('open', () => {
      if (this.closed) return;
      let conn;
      try {
        conn = peer.connect(target, { reliable: true, serialization: 'json' });
      } catch (err) {
        fail({ code: 'not-found' });
        return;
      }
      if (!conn) {
        fail({ code: 'not-found' });
        return;
      }
      const link = new Link(conn);
      this.links.add(link);
      link.onClose = () => {
        this.links.delete(link);
        if (!opened) fail({ code: 'host-closed' });
        else if (!this.closed && handlers.onClose) handlers.onClose();
      };
      conn.on('open', () => {
        if (this.closed) return;
        opened = true;
        if (handlers.onOpen) handlers.onOpen(link);
      });
    });
    peer.on('error', (err) => {
      if (this.closed) return;
      const type = err && err.type;
      if (!opened) {
        if (type === 'peer-unavailable') fail({ code: 'not-found', type });
        else if (type === 'server-error' || type === 'socket-error' || type === 'network'
          || type === 'socket-closed' || type === 'browser-incompatible') {
          fail({ code: this._friendly(err), type });
        }
      }
    });
    return { close: () => this.closeAll() };
  }

  closeAll() {
    this.closed = true;
    for (const link of Array.from(this.links)) {
      link.onClose = null;
      try { link.close(); } catch (err) { /* ignore */ }
    }
    this.links.clear();
    const peer = this.peer;
    this.peer = null;
    if (peer) {
      try { peer.destroy(); } catch (err) { /* ignore */ }
    }
  }
}

export default Net;
