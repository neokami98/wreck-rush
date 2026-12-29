// Local, opt-in measurement. No per-frame DOM writes, sorting or history growth.
import { CONFIG, VERSION } from './config.js';

export class FrameStats {
  constructor() {
    this.samples = new Float32Array(CONFIG.monitor.capacity);
    this.reset();
  }

  reset() {
    this.n = this.ms = this.peak = this.long = this.severe = 0;
    this.calls = this.maxCalls = this.triangles = this.maxRender = this.render = 0;
    this.breakSample();
  }

  breakSample() {
    this.last = null;
    this.windowMs = this.windowFrames = 0;
  }

  record(now, calls, triangles, renderMs) {
    const last = this.last;
    this.last = now;
    if (last == null || now <= last) return false;
    const dt = now - last;
    this.samples[this.n++ % this.samples.length] = dt;
    this.ms += dt;
    this.peak = Math.max(dt, this.peak);
    this.long += dt > CONFIG.monitor.longMs;
    this.severe += dt > CONFIG.monitor.severeMs;
    this.calls += calls;
    this.maxCalls = Math.max(this.maxCalls, calls);
    this.triangles += triangles;
    this.render += renderMs;
    this.maxRender = Math.max(renderMs, this.maxRender);
    this.windowMs += dt;
    this.windowFrames++;
    if (this.windowMs < CONFIG.monitor.refreshMs) return false;
    this.fps = this.windowFrames * 1000 / this.windowMs;
    this.windowMs = this.windowFrames = 0;
    return true;
  }

  percentiles() {
    const a = this.samples.slice(0, this.n).sort();
    return [50, 95, 99].map(p => a[Math.ceil(p * a.length / 100) - 1]);
  }
}

export class PerformanceMonitor {
  constructor(renderer) {
    this.renderer = renderer;
    this.live = document.getElementById('perf-live');
    this.toggle = document.getElementById('perf-toggle');
    this.summary = document.getElementById('perf-summary');
    this.open = document.getElementById('perf-open');
    this.open.onclick = () => this.summary.showModal();
    this.toggle.onclick = () => {
      this.stats = this.stats ? null : new FrameStats();
      this.toggle.textContent = this.stats ? 'ON' : 'OFF';
      this.toggle.setAttribute('aria-pressed', String(!!this.stats));
      this.toggle.classList.toggle('selected', !!this.stats);
      this.reset();
    };
  }

  reset() {
    this.stats?.reset();
    this.breakSample();
    this.open.classList.add('hidden');
    if (this.summary.open) this.summary.close();
    this.quality = this.network = '';
    this.heap = null;
    this.racers = 0;
  }

  breakSample() {
    if (this.stats?.last != null) this.stats.breakSample();
    if (this.live.textContent) this.live.textContent = '';
  }

  sample(now, renderStart, session, practice) {
    const s = this.stats, r = this.renderer, gl = r.gl, info = gl.info.render;
    const refresh = s.record(now, info.calls, info.triangles, performance.now() - renderStart);
    if (!refresh && s.n !== 1) return;
    this.racers = session?.race?.nums.length ?? (practice ? 1 + CONFIG.combat.targets.length : 1);
    this.online = session && !session.solo;
    this.quality = r.quality.toUpperCase() + ' · ' + gl.domElement.width + '×' + gl.domElement.height;
    this.viewport = innerWidth + '×' + innerHeight;
    this.heap = performance.memory?.usedJSHeapSize;
    if (this.online) {
      let link = session.link;
      for (const p of session.players) {
        if (!p.waiting && p.link && (!link || link.ping < p.link.ping)) link = p.link;
      }
      this.network = 'RTT ' + (link?.ping ? Math.round(link.ping) + ' ms' : 'unavailable')
        + ' · ' + (link?.route || 'route unavailable');
    }
    if (refresh) this.live.textContent = Math.round(s.fps) + ' FPS · ' +
      (1000 * s.n / s.ms).toFixed(1) + ' avg · ' + info.calls + ' draws';
  }

  finish() {
    const s = this.stats;
    if (!s?.n || !this.open.classList.contains('hidden')) return;
    const cfg = CONFIG.monitor;
    const browser = navigator.userAgent.match(/(?:EdgA?|Firefox|FxiOS|CriOS|Chrome|Version)\/\d+/g)?.at(-1);
    const ms = s.percentiles().map(x => x.toFixed(1)).join(' / ');
    const quality = this.quality;
    document.getElementById('perf-data').textContent = [
      'v' + VERSION + ' · ' + (browser?.replace('Version/', 'Safari/') || 'Browser unavailable') + ' · viewport ' + this.viewport,
      quality + ' · ' + this.racers + ' racer(s) · ' + (this.network || 'Offline'),
      (s.ms/1000).toFixed(1) + ' s active · ' + s.n + ' frames · ' + (1000*s.n/s.ms).toFixed(1) + ' FPS avg',
      'Median / p95 / p99   ' + ms + ' ms' + (s.n > cfg.capacity ? ' (last ' + cfg.capacity + ')' : ''),
      'Max ' + s.peak.toFixed(1) + ' ms · >' + cfg.longMs + ' ms ' + s.long + ' · >' + cfg.severeMs + ' ms ' + s.severe,
      'Draws avg / max   ' + Math.round(s.calls/s.n) + ' / ' + s.maxCalls + ' · ' + Math.round(s.triangles/s.n) + ' triangles avg',
      'Render CPU wall avg / max   ' + (s.render/s.n).toFixed(2) + ' / ' + s.maxRender.toFixed(1) + ' ms',
      'JS heap ' + (this.heap ? (this.heap/1e6).toFixed(1) + ' MB' : 'unavailable') + ' · GPU time unavailable',
      'Graphics, grid, heap and link show the last sample.',
    ].join('\n');
    this.open.classList.remove('hidden');
  }
}
