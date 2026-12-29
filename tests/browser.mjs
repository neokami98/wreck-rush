// Run from repo root. See tests/README.md. Hooks exist only in intercepted test responses.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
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
        .replace('{ car, track, input, renderer }', '{ car, track, input, renderer, combat, race, audio, hud, setGraphics, get monitor(){return monitor}, get session(){return activeSession}, get paused(){return paused} }');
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
  p.setDefaultTimeout(30000);
  p.setDefaultNavigationTimeout(30000);
  p.on('pageerror', e => { console.error(e.message); errors.push(e.message); });
  p.on('console', e => { if (e.type() === 'error') { console.error(e.text()); errors.push(e.text()); } });
  await p.addInitScript(quality => {
    localStorage.setItem('wr_hint_seen_v1', '1');
    if (!localStorage.getItem('wr_graphics_v1')) localStorage.setItem('wr_graphics_v1', quality);
    Object.defineProperty(navigator, 'share', { value: async x => { window.shared = x; } });
  }, process.env.QUALITY || 'high');
  await p.goto(base + '?debug&' + query);
  await p.waitForFunction(() => window.__wrDebug);
  return p;
}

async function enable(p) {
  await p.click('#menu-settings-btn');
  await p.click('#perf-toggle');
  await p.click('#settings-close-btn');
}

async function pair(ai) {
  const h = await client();
  if (process.env.MONITOR) await enable(h);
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
  const programs = window.programs = [];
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
    if (info.programs.length !== programs.at(-1)?.[1]) programs.push([t,info.programs.length]);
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
  if (process.env.MONITOR && !mixed) await enable(h);
  await h.click(mixed ? '#lobby-start-btn' : stress ? '#start-btn' : '#compete-btn');
  await each(p => p.evaluate(instrument, stress));
  await each(p => p.waitForFunction(() => rows.length > 0));
  console.log('first active programs', await each(p => p.evaluate(() => programs[0][1])));
  for (const quality of (process.env.WINDOWS || 'high,low,high,low').split(',')) {
    await each(p => p.evaluate(q => __wrDebug.setGraphics(q), quality));
    await h.waitForTimeout(seconds * 1000);
    console.log(quality);
    const logs = await each(p => p.evaluate(() => rows.splice(0)));
    for (const rows of logs) report(rows);
    if (process.env.MONITOR) console.log('monitor', await h.evaluate(() => {
      const s = __wrDebug.monitor.stats;
      return [s.n, s.ms, s.peak, s.long, s.severe, ...s.percentiles()];
    }));
    console.log('HP', await each(p => p.evaluate(() => __wrDebug.combat.players.filter(p=>p.present).map(p=>p.pose?.health))));
  }
  if (process.env.FINISH) {
    await each(p => p.waitForFunction(() => __wrDebug.session.phase === 'results', null, { timeout: 240000 }));
    const results = await each(p => p.evaluate(() => __wrDebug.session.race.results));
    if (mixed) assert.deepEqual(...results);
    assert.equal(results[0].length, 6);
    console.log('results', results[0].map(x => x.totalTime));
    if (process.env.MONITOR) {
      await h.click('#perf-open');
      console.log(await h.innerText('#perf-data'));
      await h.click('#perf-summary button');
    }
    await h.click('#mp-rematch-btn');
    await each(p => p.waitForFunction(phase => __wrDebug.session.phase === phase, mixed ? 'lobby' : 'countdown'));
    console.log('rematch ok');
    if (process.env.REPEAT && !mixed) {
      await h.waitForFunction(() => __wrDebug.session.phase === 'race');
      assert.equal(await h.isVisible('#perf-open'),false);
      await h.evaluate(() => rows.length = 0);
      await h.waitForTimeout(seconds*1000);
      report(await h.evaluate(()=>rows.splice(0)));
      console.log('second race',await h.evaluate(()=>[__wrDebug.session.race.nums.length,
        __wrDebug.monitor.stats?.n,__wrDebug.renderer.gl.info.memory]));
    }
  }
  console.log('program counts by first use', await each(p=>p.evaluate(()=>programs.map(([t,n])=>[Math.round(t-programs[0][0]),n]))));
}
async function shot(p, name) {
  if (process.env.SHOTS) await p.screenshot({ path: join(tmpdir(), 'wr64-' + name + '.png') });
}

async function onlineQA() {
  const [h,g] = await pair(false);
  const each = fn => Promise.all([h,g].map(fn));
  const phase = (p, phase) => p.waitForFunction(x => __wrDebug.session?.phase === x, phase);
  await g.waitForFunction(() => __wrDebug.session.link.fastOpen);
  console.log('route', await g.evaluate(() => __wrDebug.session.link.route));
  await g.evaluate(() => {
    const link = __wrDebug.session.link;
    link.send = link.sendFast = () => true;
    link.onMessage = link.onFast = () => {};
  });
  await h.waitForFunction(() => __wrDebug.session.info(1)?.away, null, {timeout: 15000});
  await h.waitForFunction(() => __wrDebug.session._canStart());
  assert.equal(await g.evaluate(() => __wrDebug.session.selfNum), 1);
  console.log('silent rejoin ok');
  await h.click('#lobby-start-btn');
  await phase(g,'countdown');
  await h.setViewportSize({ width:390, height:844 });
  await g.waitForFunction(() => __wrDebug.session.hold);
  await h.waitForTimeout(800);
  await h.setViewportSize({width:844,height:390});
  await each(p => phase(p,'race'));
  await each(p => p.evaluate(() => {
    const { car, track, session, combat } = __wrDebug;
    const pos = track.sampleAt(10 + 33 * session.selfNum, {});
    Object.assign(car, {x:pos.x,z:pos.z,yaw:pos.yaw});
    car._settle(track);
    car.step = () => {};
    combat.players[0].slots[0] = combat.players[1].slots[0] = 'missile';
    combat.local.selected = 0;
    window.warnings = [];
    new MutationObserver(() => warnings.push(document.querySelector('#threat').textContent))
      .observe(document.querySelector('#threat'), {childList:true});
  }));
  await h.waitForTimeout(600);
  for (const [from,to,key,side] of [[h,g,'e','BEHIND'],[g,h,'q','AHEAD']]) {
    await from.keyboard.press(key);
    await to.waitForFunction(side => warnings.some(w => w.includes('MISSILE ' + side)), side);
    await to.waitForFunction(() => __wrDebug.car.health === 65);
    console.log(key,side,'65');
  }
  await h.waitForTimeout(500);
  for (const hp of await each(p => p.evaluate(() => __wrDebug.combat.players.slice(0,2).map(p => p.health))))
    assert.deepEqual(hp,[65,65]);
  await g.keyboard.press('Escape');
  const clock = await g.evaluate(() => __wrDebug.race.raceTime);
  await g.click('#pause-settings-btn');
  assert(await g.evaluate(() => __wrDebug.race.raceTime) > clock);
  await g.keyboard.press('Escape');
  await g.keyboard.press('Escape');
  const hide = (p,hidden) => p.evaluate(hidden => {
    Object.defineProperty(document,'hidden',{value:hidden,configurable:true});
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
  await hide(h,true);
  await g.waitForFunction(() => __wrDebug.session.hold || __wrDebug.session.phase === 'lobby');
  if (await g.evaluate(() => !!__wrDebug.session.hold)) {
    const times = () => each(p => p.evaluate(() => [__wrDebug.race.raceTime, __wrDebug.combat.now]));
    const before = await times();
    await h.waitForTimeout(800);
    assert.deepEqual(await times(),before);
    await hide(h,false);
    await each(p => p.waitForFunction(() => !__wrDebug.session.hold));
    await h.waitForTimeout(400);
    console.log('race recovery',before,await times());
    await each(p => phase(p,'race'));
  } else {
    await hide(h,false);
    console.log('race skew, void');
    return;
  }
  await hide(g,true);
  await phase(h,'lobby');
  assert.equal(await h.evaluate(() => __wrDebug.session.race),null);
  console.log('guest departure, no result');
}

async function controlsQA() {
  const p = await client('testmode=1');
  const read = fn => p.evaluate(fn);
  const cdp = await p.context().newCDPSession(p);
  const touches = async (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', {type,touchPoints});
  const point = async selector => {
    const b = await p.locator(selector).boundingBox();
    return {x:b.x+b.width/2,y:b.y+b.height/2};
  };
  assert.equal(await p.getAttribute('#perf-toggle','aria-pressed'),'false');
  await enable(p);
  await p.click('#start-btn');
  await p.waitForFunction(() => __wrDebug.monitor.stats.n > 5);
  assert.equal(await read(() => __wrDebug.combat.players.filter(p=>p.present).length),4);
  assert.equal(await read(() => __wrDebug.audio.ctx.state),'running');
  for (const [width,height] of [[667,375],[844,390],[1366,768]]) {
    await p.setViewportSize({width,height});
    for (const effects of [true,false]) {
      await read(() => {
        const {car, track} = __wrDebug;
        const pose = track.sampleAt(83,{});
        Object.assign(car,{x:pose.x,z:pose.z,yaw:pose.yaw});
        car._settle(track);
        car.savedStep ??= car.step;
        car.step = () => {};
      });
      await p.keyboard.press('Escape');
      const before = await read(() => [__wrDebug.race.time,__wrDebug.monitor.stats.n]);
      await p.click('#pause-settings-btn');
      for (const key of ['motion','shake']) {
        const button = '#' + key + '-toggle';
        if ((await p.getAttribute(button,'aria-pressed')) !== String(effects)) await p.click(button);
      }
      await p.click(effects ? '[data-graphics=high]' : '[data-graphics=low]');
      await p.keyboard.press('Enter');
      assert(await p.isVisible('#settings-overlay'));
      await p.keyboard.press('Escape');
      assert.deepEqual(await read(() => [__wrDebug.race.time,__wrDebug.monitor.stats.n]),before);
      await p.keyboard.press('Escape');
      for (const view of ['far','near','wide','driver']) {
        await p.waitForFunction(v=>__wrDebug.renderer.view===v,view);
        await p.waitForTimeout(350);
        const issues = await read(() => {
          const list = [...document.querySelectorAll('.steer-btn,#brake-button,#fire-button,#slots button,#minimap,.hud-meta button,#speed-value')]
            .map(el => el.getBoundingClientRect()).filter(b => b.width);
          const bad = list.filter((b,i)=> b.x < 0 || b.y < 0 || b.right > innerWidth+1 || b.bottom > innerHeight+1 ||
            list.slice(0,i).some(c=> b.x<c.right && b.y<c.bottom && b.right>c.left && b.bottom>c.top));
          return [list.length,bad.length];
        });
        assert(issues[0]>=11 && !issues[1],JSON.stringify({width,view,issues}));
        await shot(p,[width,view,effects?'on':'off'].join('-'));
        await p.keyboard.press('c');
      }
    }
    await read(() => { const c = __wrDebug.car; c.step=c.savedStep; c.speed=32; });
    await touches('touchStart',[await point('[data-side=left]'),await point('#brake-button')]);
    await p.waitForFunction(()=>__wrDebug.input.state.steer<0 && __wrDebug.input.state.brake && __wrDebug.car.drifting);
    await p.waitForTimeout(650);
    await touches('touchEnd',[]);
    await p.waitForFunction(()=>__wrDebug.car.boostTime>0);
    console.log(width,'bounds, cameras, comfort, simultaneous drift and boost');
  }
  await p.click('#slots button:nth-child(2)');
  assert.equal(await read(()=>__wrDebug.combat.local.selected),1);
  await read(()=> {
    const c=__wrDebug.combat;
    c.local.slots[1]='mine';
    window.fires=[];
    const fire=c.fire.bind(c);
    c.fire=(back,...args)=>{fires.push(back);return fire(back,...args);};
  });
  const fire = await point('#fire-button');
  await touches('touchStart',[fire]);
  await touches('touchMove',[{...fire,y:fire.y+35}]);
  assert.deepEqual(await read(()=>fires),[true]);
  await touches('touchEnd',[]);
  for (const kind of ['repair','nitro','shield','missile','bolts','mine','shockwave','storm']) {
    await p.evaluate(k=>{
      const {combat,car}=__wrDebug;
      combat.local.slots[combat.local.selected]=k;
      if(k==='repair') car.health=42;
    },kind);
    await p.click('#fire-button');
    if(kind==='repair') assert.equal(await read(()=>__wrDebug.car.health),92);
    assert(await read(()=>__wrDebug.combat.local.slots[__wrDebug.combat.local.selected]===null || __wrDebug.combat.local.charges.includes(2)));
  }
  assert.deepEqual(await read(()=>fires),[true,...Array(8).fill(false)]);
  await p.keyboard.press('Escape');
  await p.click('#restart-btn');
  assert(await read(()=>!__wrDebug.combat.shots.some(s=>s.active) && !__wrDebug.renderer.combatView.bursts.some(b=>b.active)));
  await p.keyboard.press('c');
  await p.reload();
  await p.waitForFunction(()=>window.__wrDebug);
  assert.deepEqual(await read(()=>{const r=__wrDebug.renderer;return [r.view,r.motionEnabled,r.shakeEnabled,r.quality];}),['near',false,false,'low']);
  console.log('all items, rear swipe, effects reset, preferences');
  await p.goto(base+'?debug');
  await p.waitForFunction(()=>window.__wrDebug);
  await enable(p);
  await p.click('#start-btn');
  await p.waitForTimeout(1500);
  assert(!await read(()=>__wrDebug.combat.active));
  await read(()=>{
    const {track,car}=__wrDebug;
    let n=0;
    car.step=()=>{
      car.s=((n++%track.checkpointCount)*track.length/track.checkpointCount+.25);
      car.prevS=track.wrapS(car.s-.5);
    };
  });
  await p.waitForSelector('#finish-overlay:not(.hidden)');
  const best = await read(()=>__wrDebug.race.bestLap);
  assert(best>0);
  await p.click('#perf-open');
  await shot(p,'summary');
  console.log('record',best,await p.innerText('#perf-data'));
  await p.click('#perf-summary button');
  await p.reload();
  await p.waitForFunction(()=>window.__wrDebug);
  assert.equal(await read(()=>__wrDebug.race.bestLap),best);
}

try {
  if (mode === 'online') await onlineQA();
  else if (mode === 'controls') await controlsQA();
  else await profile();
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
