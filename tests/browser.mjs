// Run from repo root. See tests/README.md. Hooks exist only in intercepted test responses.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const mode = process.argv[2] || 'solo';
const seconds = Number(process.argv[3] || 36);
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-precise-memory-info'] });
const base = 'http://127.0.0.1:8852/';
const sockets = new Map(), errors = [];
let nextId = 0;
console.log(browser.version(), mode, seconds);

// Intercept signalling only. PeerJS and both RTC data channels are real.
async function client(query = '') {
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 },
    deviceScaleFactor: Number(process.env.DPR || 1), hasTouch: true });
  await ctx.routeWebSocket(/peerjs\.com/, ws => {
    const id = new URL(ws.url()).searchParams.get('id');
    sockets.set(id, ws);
    ws.onClose(() => { if (sockets.get(id) === ws) sockets.delete(id); });
    ws.onMessage(data => {
      const m = JSON.parse(data);
      if (process.env.TRACE) console.log(m.type, !!sockets.get(m.dst));
      if (m.dst) sockets.get(m.dst)?.send(JSON.stringify({ ...m, src: id }));
    });
    ws.send(JSON.stringify({ type: 'OPEN' }));
  });
  await ctx.route('**/*', async r => {
    const url = r.request().url();
    if (url.startsWith(base)) {
      const path = new URL(url).pathname.slice(1) || 'index.html';
      if (!/^(index\.html|style\.css|js\/[\w/-]+\.js)$/.test(path)) return r.fulfill({ status: 204 });
      let body = await readFile(path, 'utf8');
      if (path === 'js/main.js') body = body.replace('new Fleet(s)', 'new Fleet(s, 537)')
        .replace('{ car, track, input, renderer }', '{ car, track, input, renderer, combat, race, audio, hud, setGraphics, get session(){return activeSession}, get paused(){return paused} }');
      return r.fulfill({ body, contentType: path.endsWith('.js') ? 'application/javascript' :
        path.endsWith('css') ? 'text/css' : 'text/html' });
    }
    const headers = { 'access-control-allow-origin': '*' };
    if (url.includes('peerjs.com/')) return r.fulfill({ body: 'test' + ++nextId, headers });
    const path = url.includes('three@') ? process.env.WR_THREE : process.env.WR_PEER;
    if (path) return r.fulfill({ path, headers, contentType: 'application/javascript' });
    return r.continue();
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(12000);
  p.on('pageerror', e => { console.error(e.message); errors.push(e.message); });
  p.on('console', e => { if (e.type() === 'error') { console.error(e.text()); errors.push(e.text()); } });
  await p.addInitScript(quality => {
    localStorage.setItem('wr_hint_seen_v1', '1');
    localStorage.setItem('wr_graphics_v1', quality);
    Object.defineProperty(navigator, 'share', { value: async x => { window.shared = x; } });
  }, process.env.QUALITY || 'high');
  await p.goto(base + '?debug&' + query);
  await p.waitForFunction(() => window.__wrDebug);
  return p;
}

async function pair(ai) {
  const h = await client();
  await h.click('#host-btn');
  await h.waitForFunction(() => __wrDebug.session.net.peer.open);
  await h.click('#share-code');
  const code = await h.evaluate(() => new URL(shared.url).searchParams.get('room'));
  assert.match(code, /^[A-Z2-9]{4}$/);
  const g = await client('room=' + code);
  await g.waitForFunction(() => __wrDebug.session?.phase === 'lobby').catch(async e => {
    console.log(await g.evaluate(() => [__wrDebug.session?.phase, document.querySelector('#join-status')?.textContent,
      [...(__wrDebug.session?.net.links || [])].map(l => l.conn.peerConnection?.connectionState)]));
    throw e;
  });
  assert(!g.url().includes('room='));
  if (ai) await h.selectOption('#lobby-ai', 'hard');
  await g.click('#lobby-ready-btn');
  await h.waitForFunction(() => __wrDebug.session._canStart());
  return [h, g];
}

function instrument(stress) {
  const { car, track, input, renderer: r, combat: c } = __wrDebug;
  const info = r.gl.info, target = {};
  const rows = window.rows = [];
  let prev = 0, lastFire = 0, impacts = 0, render = 0, work = 0;
  const cue = c.cue;
  c.cue = (...args) => { if (args[0] === 'impact') impacts++; cue(...args); };
  const frame = r.frame.bind(r);
  r.frame = (...args) => {
    const start = performance.now();
    frame(...args);
    render = performance.now() - start;
  };
  const measure = (object, method) => {
    const fn = object[method].bind(object);
    object[method] = (...args) => {
      const start = performance.now();
      const result = fn(...args);
      work += performance.now() - start;
      return result;
    };
  };
  for (const [obj, method] of [[car,'step'], [c,'step'], [__wrDebug.audio,'update'],
    [__wrDebug.session,'update'], [__wrDebug.session?.bots,'step']]) if (obj) measure(obj, method);
  function tick(t) {
    requestAnimationFrame(tick);
    if (!stress && __wrDebug.session?.phase !== 'race') return;
    if (prev) rows.push([t - prev, render, info.render.calls, info.render.triangles, work,
      info.programs.length, info.memory.geometries, info.memory.textures, impacts,
      performance.memory?.usedJSHeapSize / 1e6, r.gl.domElement.width]);
    prev = t;
    work = 0;
    track.sampleAt(car.s + 20, target);
    const a = car.yaw - Math.atan2(target.x - car.x, target.z - car.z);
    input.state.steer = Math.max(-1, Math.min(1, 3 * Math.atan2(Math.sin(a), Math.cos(a))));
    if (t - lastFire > 500 && c.active) {
      lastFire = t;
      if (!c.local.slots[c.local.selected]) c.select(-1);
      c.fire(false);
    }
    if (stress) for (let i = 0; i < 3; i++) r.combatView.impact(car.x + i, car.z, false, false, { kind: 'missile' }, 0);
  }
  requestAnimationFrame(tick);
}

function report(rows) {
  assert(rows.length);
  const sorted = i => rows.map(row => row[i]).sort((a,b) => a-b);
  const stats = i => {
    const a = sorted(i);
    return [a.reduce((x,y) => x+y)/a.length, ...[.5,.95,.99,1].map(q => a[Math.ceil(a.length*q)-1])]
      .map(x => +x.toFixed(2));
  };
  console.log(JSON.stringify({ n: rows.length, ms: stats(0), spikes: [25,50,100].map(t => rows.filter(x => x[0]>t).length),
    render: stats(1), draws: stats(2), steps: stats(4), heap: stats(9), impacts: rows.at(-1)[8] }));
  const peak = sorted(0).at(-1);
  if (peak > 25) {
    const i = rows.findIndex(x => x[0] === peak);
    console.log('peak vicinity', i, JSON.stringify(rows.slice(Math.max(0,i-2),i+2), (_,v) => typeof v === 'number' ? +v.toFixed(2) : v));
  }
}

async function profile() {
  const mixed = mode === 'mixed', stress = mode === 'stress';
  const pages = mixed ? await pair(true) : [await client(stress ? 'testmode=1' : '')];
  const h = pages[0];
  const each = fn => Promise.all(pages.map(fn));
  if (!mixed) await h.selectOption('#solo-ai', 'hard');
  if (process.env.MONITOR) await each(async p => {
    if (!mixed) {
      await p.click('#menu-settings-btn');
      await p.click('#perf-toggle');
      await p.click('#settings-close-btn');
    }
  });
  await h.click(mixed ? '#lobby-start-btn' : stress ? '#start-btn' : '#compete-btn');
  await each(p => p.evaluate(instrument, stress));
  await each(p => p.waitForFunction(() => rows.length > 0));
  for (const quality of (process.env.WINDOWS || 'high,low,high,low').split(',')) {
    await each(p => p.evaluate(q => __wrDebug.setGraphics(q), quality));
    await h.waitForTimeout(seconds * 1000);
    console.log(quality);
    for (const rows of await each(p => p.evaluate(() => rows.splice(0)))) report(rows);
    console.log('HP', await each(p => p.evaluate(() => __wrDebug.combat.players.filter(p=>p.present).map(p=>p.pose?.health))));
  }
  if (process.env.FINISH) {
    await each(p => p.waitForFunction(() => __wrDebug.session.phase === 'results', null, { timeout: 240000 }));
    const results = await each(p => p.evaluate(() => __wrDebug.session.race.results));
    if (mixed) assert.deepEqual(...results);
    assert.equal(results[0].length, 6);
    console.log('results', results[0].map(x => x.totalTime));
    await h.click('#mp-rematch-btn');
    await each(p => p.waitForFunction(phase => __wrDebug.session.phase === phase, mixed ? 'lobby' : 'countdown'));
    console.log('rematch ok');
  }
}
try {
  await profile();
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
