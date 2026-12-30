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
async function client(query = '', delayBoot = false) {
  let release;
  const blocked = delayBoot && new Promise(resolve => { release = resolve; });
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
      if (blocked && path === 'js/main.js') await blocked;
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
  p.on('requestfailed', r => {
    if (r.failure()?.errorText !== 'net::ERR_ABORTED') errors.push(r.failure()?.errorText);
  });
  p.on('pageerror', e => { console.error(e.message); errors.push(e.message); });
  p.on('console', e => { if (e.type() === 'error') { console.error(e.text()); errors.push(e.text()); } });
  await p.addInitScript(quality => {
    localStorage.setItem('wr_hint_seen_v1', '1');
    if (!localStorage.getItem('wr_graphics_v1')) localStorage.setItem('wr_graphics_v1', quality);
    Object.defineProperty(navigator, 'share', { value: async x => { window.shared = x; } });
  }, process.env.QUALITY || 'high');
  if (delayBoot) {
    // Let the actual 9 s fallback fire before releasing the module request.
    await p.goto(base + '?debug&' + query, { waitUntil: 'commit' });
    await p.waitForSelector('#error-box:not(.hidden)');
    assert.equal(await p.evaluate(() => !!window.__wrBooted), false);
    release();
    await p.waitForSelector('#error-box.hidden', { state: 'attached' });
    console.log('delayed module recovered');
  } else await p.goto(base + '?debug&' + query);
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
  for (const page of [h, g]) {
    assert.deepEqual(await page.evaluate(async () => {
      const { default: map } = await import('./js/maps/neon-loop.js');
      const { track, session, race, combat } = __wrDebug;
      return [map.id, map.trackVersion, track.cfg === map.track,
        session.track === track && race.track === track && combat.track === track];
    }), ['neon-loop', 4, true, true]);
  }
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

// Keep diagnostic samples out of the matched performance comparisons.
function traceRace() {
  const d=__wrDebug, s=d.session, emit=s.onFinisher;
  const trace=window.finishTrace={events:[],samples:{}};
  s.onFinisher = msg => {
    trace.events.push([msg.num,msg.place,msg.totalTime,d.race.raceTime]);
    emit.call(s,msg);
  };
  const timer=setInterval(()=>{
    if (s.phase==='countdown') return;
    if (s.phase!=='race') return clearInterval(timer);
    const sample=(num,car,race)=>{
      if (race.finished) return;
      (trace.samples[num] ??= []).push([race.raceTime,race.raceStartTime,race.lap,race.nextCp,
        car.s,car.speed,car.health].map(x=>+x.toFixed(2)));
    };
    sample(s.selfNum,d.car,d.race);
    for (const b of s.bots?.list || []) sample(b.num,b.car,b.race);
  },1000);
}

function traceFrames() {
  // Results reset Combat. Retain each racer's ordered health changes so a
  // late movement packet cannot masquerade as a disagreement on damage.
  const c=__wrDebug.combat, health=c._health.bind(c);
  const history=window.hpHistory=c.players.map(()=>[]);
  c._health=(player,hp)=>{
    history[player.num].push(hp);
    health(player,hp);
  };
  if (!PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) return;
  const log=window.longFrames={count:0,worst:[]};
  new PerformanceObserver(list=>{
    for (const entry of list.getEntries()) {
      if (__wrDebug.session?.phase!=='race') continue;
      log.count++;
      const script=entry.scripts.reduce((a,b)=>!a || b.duration>a.duration ? b : a,null);
      log.worst.push({ms:entry.duration, blocking:entry.blockingDuration,
        style:entry.styleAndLayoutStart ? Math.round(entry.startTime+entry.duration-entry.styleAndLayoutStart) : null,
        longestScript:script?.duration, fn:script?.sourceFunctionName, forced:script?.forcedStyleAndLayoutDuration});
      log.worst.sort((a,b)=>b.ms-a.ms);
      log.worst.length=Math.min(log.worst.length,5);
    }
  }).observe({type:'long-animation-frame'});
}

async function profile() {
  const mixed = mode === 'mixed', stress = mode === 'stress';
  const pages = mixed ? await pair(true) : [await client(stress ? 'testmode=1' : '')];
  const h = pages[0];
  const each = fn => Promise.all(pages.map(fn));
  if (!mixed && process.env.DEFAULT_AI) assert.equal(await h.inputValue('#solo-ai'), 'medium');
  else if (!mixed) await h.selectOption('#solo-ai', 'hard');
  if (process.env.MONITOR && !mixed) await enable(h);
  await h.click(mixed ? '#lobby-start-btn' : stress ? '#start-btn' : '#compete-btn');
  if (process.env.FINISH) {
    await h.evaluate(traceRace);
    await each(p=>p.evaluate(traceFrames));
  }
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
    const poses=()=>each(p=>p.evaluate(()=>__wrDebug.combat.players.filter(p=>p.present).map(p=>p.pose?.health)));
    const hp=await poses();
    console.log('HP',hp);
    if (mixed && hp[0].some((v,i)=>v!==hp[1][i])) {
      console.log('reliable HP',await each(p=>p.evaluate(()=>__wrDebug.combat.players.filter(p=>p.present).map(p=>p.health))));
      await h.waitForTimeout(250);
      const later=await poses();
      console.log('HP after 250 ms',later);
      assert.deepEqual(...later);
    }
  }
  if (process.env.FINISH) {
    await each(p => p.waitForFunction(() => __wrDebug.session?.phase !== 'race', null, { timeout: 240000 }));
    for (const p of pages) assert.equal(await p.evaluate(()=>__wrDebug.session?.phase),'results',
      await p.innerText('#menu-msg'));
    const results = await each(p => p.evaluate(() => __wrDebug.session.race.results));
    if (mixed) {
      assert.deepEqual(...results);
      const history=await each(p=>p.evaluate(()=>hpHistory));
      assert.deepEqual(...history);
      console.log('matching health changes',history[0].map(values=>values.length));
    }
    assert.equal(results[0].length, 6);
    const trace=await h.evaluate(()=>finishTrace);
    console.log('long frames',JSON.stringify(await each(p=>p.evaluate(()=>window.longFrames))));
    assert.deepEqual(trace.events.map(e=>e.slice(0,3)),
      results[0].filter(r=>r.finished).map(r=>[r.num,r.place,r.totalTime]));
    console.log('host finish events [id, place, elapsed, host clock]', trace.events);
    for (const r of results[0]) {
      const samples=trace.samples[r.num];
      if (samples) console.log('grid start',r.num,samples.at(-1)[1]);
      if (!r.finished) console.log('DNF',r.num,JSON.stringify(samples));
    }
    console.log('results', results[0].map(x => x.totalTime));
    await toggleScreen(h,'#screen-mode',true);
    await toggleScreen(h,'#screen-mode',false);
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
  if (process.env.SHOTS) await p.screenshot({ path: join(tmpdir(), 'wr65-' + name + '.png') });
}

async function toggleScreen(p, selector, active) {
  await p.click(selector);
  await p.waitForFunction(value => !!document.fullscreenElement === value &&
    document.querySelector('[data-screen]').getAttribute('aria-pressed') === String(value), active);
  assert.equal(await p.getAttribute(selector,'aria-label'),active ? 'Exit fullscreen' : 'Fullscreen');
}

async function feedbackQA() {
  const p = await client('testmode=1', true);
  const read = fn => p.evaluate(fn);
  await p.click('#nickname-input');
  await p.keyboard.type('qweasd');
  assert.equal(await p.inputValue('#nickname-input'),'qweasd');
  await p.click('#menu-settings-btn');
  await p.click('#settings-close-btn');
  await read(()=>{
    const r = __wrDebug.renderer, frame = r.frame.bind(r);
    window.drawn = 0;
    r.frame = (...args) => { drawn++; frame(...args); };
  });
  async function idle(name) {
    await p.waitForTimeout(250);
    await read(()=>{ window.drawn=0; });
    await p.waitForTimeout(2000);
    const data = await read(()=>[drawn,__wrDebug.audio.ctx.state]);
    console.log(name,data);
    assert.equal(data[1],'suspended');
    assert(data[0] <= (name==='menu'?44:1));
  }
  await idle('menu');
  await p.click('#start-btn');
  await p.waitForFunction(()=>__wrDebug.audio.ctx.state==='running');
  for (let i=0;i<3;i++) {
    await read(()=>__wrDebug.audio.onWreck());
    await p.keyboard.press('Escape');
    await p.waitForFunction(()=>__wrDebug.audio.ctx.state==='suspended');
    const pending = await read(()=>__wrDebug.audio.voices);
    assert(pending > 0);
    await p.click('#restart-btn');
    await p.waitForFunction(()=>__wrDebug.audio.ctx.state==='running');
    const after = await read(()=>__wrDebug.audio.voices);
    console.log('restart voices',pending,after);
    assert.equal(after,0);
  }
  await read(()=>{
    const {audio,car,combat:c,renderer:r,track}=__wrDebug;
    const a = track.sampleAt(10,{});
    Object.assign(car,{x:a.x,z:a.z,yaw:a.yaw});
    car._settle(track);
    car.step=()=>{};
    window.log=[];
    const sound=audio.onCombat.bind(audio);
    audio.onCombat=(kind,...args)=>{
      const n=audio.voices;
      sound(kind,...args);
      log.push([kind,audio.voices-n]);
    };
    window.initialPrograms=r.gl.info.programs.length;
  });
  const outcomes=[];
  for (const quality of ['high','low']) {
    await p.evaluate(q=>__wrDebug.setGraphics(q),quality);
    const result=[];
    for (const kind of ['repair','nitro','shield','missile','bolts','mine','shockwave','storm']) {
      await p.evaluate(k=>{
        const {combat:c,car}=__wrDebug;
        c.local.slots.fill(null);
        c.local.slots[0]=k; c.select(0);
        if(k==='repair') car.health=42;
        window.log.length=0;
      },kind);
      await p.click('#fire-button');
      const data=await p.evaluate(k=>{
        const {combat:c,car,renderer:r}=__wrDebug;
        return [log.some(([name,voices])=>name===k && voices>0),
          r.combatView.bursts.some(b=>b.kind===k && b.active),
          c.local.slots[0], c.local.charges[0],car.health];
      },kind);
      assert(data[0]&&data[1],JSON.stringify([kind,data]));
      result.push(data.slice(2));
      await p.waitForTimeout(220);
      if (quality==='high') await shot(p,'feedback-'+kind);
    }
    outcomes.push(result);
    await p.waitForTimeout(1700);
    await p.keyboard.press('Escape');
    await idle('paused');
    await p.click('#restart-btn');
    assert(await read(()=>!__wrDebug.combat.shots.some(s=>s.active) &&
      !__wrDebug.renderer.combatView.bursts.some(b=>b.active)));
    await read(()=>{__wrDebug.car.step=()=>{};});
  }
  assert.deepEqual(...outcomes);
  const levels=await read(()=>{
    const {audio:a}=__wrDebug;
    const defaults=[a.musicVolume,a.soundVolume];
    a.setMusicVolume(0); a.setSoundVolume(0);
    const n=a.voices;
    a.onCombat('missile');
    const muted=a.voices===n;
    a.setSoundVolume(1);
    for(let i=0;i<80;i++) a.onCombat('storm','storm',.5,-1);
    const remote=a.voices;
    for(let i=0;i<80;i++) a.onCombat('storm','storm',1,1);
    return [...defaults,muted,remote,a.voices];
  });
  console.log('item parity',outcomes[0],'defaults, muted, voice caps',levels);
  assert.deepEqual(levels,[1,1,true,14,36]);
  await p.waitForFunction(()=>__wrDebug.audio.voices===0);
  await read(()=>{
    const {car,combat:c}=__wrDebug;
    car.applyDamage(100);
    c.step(0,c.now);
  });
  await p.waitForFunction(()=>__wrDebug.car.wrecked);
  await p.waitForFunction(()=>__wrDebug.car.protectTimer>0);
  assert(await read(()=>__wrDebug.car.health===100 && log.some(([k])=>k==='respawn')));
  const counts=await read(()=>[initialPrograms,__wrDebug.renderer.gl.info.programs.length]);
  console.log('programs before and after',counts);
  await p.keyboard.press('Escape');
  await p.click('#pause-settings-btn');
  for (const id of ['music','sfx']) await p.locator('#'+id+'-volume').fill('0');
  await p.reload();
  await p.waitForFunction(()=>window.__wrDebug);
  assert.deepEqual(await read(()=>[__wrDebug.audio.musicVolume,__wrDebug.audio.soundVolume]),[0,0]);
}

async function layoutQA() {
  const p = await client('testmode=1');
  const cdp = await p.context().newCDPSession(p);
  const touch = (type,touchPoints) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  const point = async selector => {
    const b = await p.locator(selector).boundingBox();
    return {x:b.x+b.width/2,y:b.y+b.height/2};
  };
  const check = async () => {
    await p.waitForFunction(()=>document.body.clientWidth===innerWidth && document.body.clientHeight===innerHeight);
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const bad = await p.evaluate(() => {
      const buttons = [...document.querySelectorAll('.steer-btn,#brake-button,.triggers button,#slots button,.hud-meta button,#minimap,.speedo,#selected-item,#hud-version,#hint-btn')];
      const seen = [], errors = [];
      for (const el of buttons) {
        const r = el.getBoundingClientRect();
        if (!r.width || getComputedStyle(el).visibility==='hidden') continue;
        if (el.id==='hint-btn' && r.left<document.querySelector('.hud-top-left').getBoundingClientRect().right)
          errors.push('hint over timer');
        const id = el.id || el.className || 'slot';
        if (r.left<0 || r.right>innerWidth+1 || r.top<0 || r.bottom>innerHeight+1) errors.push(id+' clipped');
        for (const [other,c] of seen) if (r.x<c.right && r.y<c.bottom && r.right>c.left && r.bottom>c.top)
          errors.push([id,other,r.toJSON(),c.toJSON()]);
        seen.push([id,r]);
        if (el.matches('.speedo,#minimap,#selected-item,#hud-version')) continue;
        if (Math.min(r.width,r.height)<43.9) errors.push(id+' too small');
        for (const f of [.25,.5,.75]) for (const g of [.25,.5,.75]) {
          const hit = document.elementFromPoint(r.x+r.width*f,r.y+r.height*g);
          if (!el.contains(hit)) errors.push([id,hit?.id,hit?.tagName]);
        }
      }
      if (document.body.classList.contains('cam-driver')) {
        const {car,camera} = __wrDebug.renderer;
        const rim = car.wheelSpin.children[0], pos = rim.geometry.attributes.position;
        const v = rim.position.clone(), speed = document.querySelector('.speedo').getBoundingClientRect();
        for (let i=0;i<pos.count;i++) {
          v.fromBufferAttribute(pos,i).applyMatrix4(rim.matrixWorld).project(camera);
          const x=(1+v.x)*innerWidth/2, y=(1-v.y)*innerHeight/2;
          if (x>=speed.left && x<=speed.right && y>=speed.top && y<=speed.bottom) {
            errors.push(['wheel',x,y,speed.toJSON()]);
            break;
          }
        }
      }
      return errors;
    });
    assert.deepEqual(bad.slice(0,3),[]);
  };
  await toggleScreen(p,'#screen-mode',true);
  await p.evaluate(()=>document.exitFullscreen());
  await p.waitForSelector('#screen-mode[aria-pressed=false]');
  await p.setViewportSize({width:667,height:240});
  await p.keyboard.down('ArrowRight');
  await p.focus('#nickname-input');
  assert.equal(await p.evaluate(()=>__wrDebug.input.state.steer),0);
  await p.keyboard.up('ArrowRight');
  await p.keyboard.type('qwe asd');
  assert.equal(await p.inputValue('#nickname-input'),'qwe asd');
  await p.click('#menu-settings-btn');
  await toggleScreen(p,'#screen-mode',true);
  await toggleScreen(p,'#screen-mode',false);
  const panel = p.locator('.settings-panel');
  const box = await panel.boundingBox();
  await panel.evaluate(el=>el.scrollTop=0);
  const finger = { x:box.x+12, y:box.y+box.height-20 };
  await touch('touchStart',[finger]);
  for (let i=1;i<=7;i++) await touch('touchMove',[{...finger,y:finger.y-i*18}]);
  await touch('touchEnd',[]);
  await p.waitForFunction(()=>document.querySelector('.settings-panel').scrollTop>0);
  await p.click('#settings-close-btn');
  await p.click('#start-btn');
  assert(!await p.evaluate(()=>!!document.fullscreenElement));
  await p.waitForTimeout(350);
  await p.evaluate(()=>{
    const {hud,combat:c}=__wrDebug;
    hud.showHint();
    hud._combatHud({...c,warning:{kind:'missile'},ahead:false});
    window.hintHidden=getComputedStyle(hud.elHint).visibility==='hidden' &&
      hud.elThreat.innerText.includes('BEHIND');
  });
  assert(await p.evaluate(()=>hintHidden));
  await p.click('#hint-btn');
  for (const [split,large] of [[false,false],[false,true],[true,false],[true,true]]) {
    if (split || large) {
      await p.click('#pause-btn');
      await toggleScreen(p,'#screen-mode',true);
      await toggleScreen(p,'#screen-mode',false);
      await p.click('#pause-settings-btn');
      if (split && !large) await p.click('#split-fire');
      await p.click('#large-pads');
      await p.locator('#pad-opacity').fill('75');
      await p.click('#settings-close-btn');
      await p.click('#resume-btn');
      await p.waitForTimeout(350);
    }
    await p.evaluate(()=>{
      const c=__wrDebug.combat;
      c.local.slots[0]='shockwave'; c.local.selected=0; c.revision++;
    });
    await p.waitForFunction(()=>document.querySelector('#selected-item').textContent==='SHOCKWAVE');
    for (const [width,height] of [[667,375],[667,240],[844,260],[844,390],[1366,768],[667,326]]) {
      await p.setViewportSize({width,height});
      for (const safe of [false,true]) {
        await p.evaluate(safe=>{
          document.body.style.cssText += safe ? ';--sal:38px;--sar:38px;--sat:8px;--sab:20px' :
            ';--sal:0px;--sar:0px;--sat:0px;--sab:0px';
        },safe);
        for (let i=0;i<4;i++) {
          if (i===3 && safe && split && large && width<=844) {
            await p.evaluate(()=>__wrDebug.hud.showHint());
            await p.waitForSelector('#hint-btn');
            await check();
            await shot(p,'hint-'+height);
            await p.click('#hint-btn');
          }
          await check();
          if (i===3 && safe && split && large) await shot(p,'driver-safe-'+height);
          if (!i && safe && large) await shot(p,'layout-'+height+'-'+split);
          await p.click('#camera-btn');
        }
      }
      console.log(width,height,{split,large},'centres, edges, sizes, safe, cameras');
    }
    await p.setViewportSize({width:667,height:240});
    await p.evaluate(()=>{
      const c = __wrDebug.combat;
      window.shots = [];
      c.fire = back => shots.push(back);
      c.local.slots[0]='missile'; c.local.selected=0; c.revision++;
    });
    await p.waitForTimeout(80);
    const fingers = await Promise.all(['[data-side=right]','#brake-button',split?'#rear-button':'#fire-button'].map(point));
    await touch('touchStart',fingers);
    assert(await p.evaluate(()=>__wrDebug.input.state.steer===1 && __wrDebug.input.state.brake));
    await touch('touchEnd',[]);
    assert.deepEqual(await p.evaluate(()=>shots),[split]);
    const fire = await point('#fire-button');
    await touch('touchStart',[fire]);
    await touch('touchCancel',[]);
    await p.click('#fire-button');
    assert.deepEqual(await p.evaluate(()=>shots),[split,false]);
    await p.keyboard.down('ArrowLeft');
    await touch('touchStart',[fire]);
    await toggleScreen(p,'#fullscreen-btn',true);
    await touch('touchEnd',[]);
    await check();
    await toggleScreen(p,'#fullscreen-btn',false);
    assert.equal(await p.evaluate(()=>__wrDebug.input.state.steer),-1);
    await p.keyboard.up('ArrowLeft');
    assert(await p.evaluate(()=>!__wrDebug.paused && !__wrDebug.input.state.steer &&
      !__wrDebug.input.state.brake && shots.length===2));
  }
  await p.reload();
  await p.waitForFunction(()=>window.__wrDebug);
  assert(await p.evaluate(()=>__wrDebug.input.split && document.body.matches('.large-pads') &&
    document.querySelector('#pad-opacity').value==='75'));
  await p.evaluate(()=>Object.defineProperty(document,'fullscreenEnabled',{configurable:true,value:false}) && true);
  await p.click('#screen-mode');
  assert.match(await p.innerText('#screen-status'),/unavailable/);
  await p.addInitScript(()=>{ Element.prototype.requestFullscreen = async () => { throw Error('fixture'); }; });
  await p.reload();
  await p.waitForFunction(()=>window.__wrDebug);
  await p.click('#screen-mode');
  assert.match(await p.innerText('#screen-status'),/denied/);
  for (const skill of ['easy','medium','hard']) {
    await p.selectOption('#solo-ai',skill);
    await p.click('#compete-btn');
    await p.waitForFunction(()=>__wrDebug.session.phase==='race');
    assert.equal(await p.evaluate(()=>__wrDebug.session.race.nums.length),6);
    await check();
    await p.click('#pause-btn');
    await p.click('#pause-menu-btn');
  }
  console.log('fullscreen API, external exit via document, simulated unavailable/denied, split, triple touch and all difficulties');
}

async function onlineQA() {
  const [h,g] = await pair(false);
  const each = fn => Promise.all([h,g].map(fn));
  const phase = (p, phase) => p.waitForFunction(x => __wrDebug.session?.phase === x, phase);
  await g.waitForFunction(() => __wrDebug.session.link.fastOpen);
  for (const p of [h,g]) {
    await toggleScreen(p,'#screen-mode',true);
    await toggleScreen(p,'#screen-mode',false);
  }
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
  for (const p of [h,g]) {
    const before = await p.evaluate(()=>__wrDebug.session.race.startAt);
    await toggleScreen(p,'#fullscreen-btn',true);
    await p.evaluate(()=>document.exitFullscreen());
    await p.setViewportSize({width:667,height:240});
    await p.waitForSelector('#fullscreen-btn[aria-pressed=false]');
    await p.click('#camera-btn');
    assert.equal(await p.evaluate(()=>!__wrDebug.session.hold && __wrDebug.session.race.startAt),before);
    await p.setViewportSize({width:844,height:390});
  }
  await each(p => p.evaluate(() => {
    const { car, track, session, combat } = __wrDebug;
    const pos = track.sampleAt(10 + 33 * session.selfNum, {});
    Object.assign(car, {x:pos.x,z:pos.z,yaw:pos.yaw});
    car._settle(track);
    car.step = () => {};
    combat.players[0].slots[0] = combat.players[1].slots[0] = 'missile';
    combat.local.selected = 0;
    window.receipts = [];
    const cue = combat.cue;
    combat.cue = (...args) => {
      if (args[3] === combat.self) receipts.push(args[0]);
      cue(...args);
    };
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
  for (const p of [h,g]) {
    assert.deepEqual(await p.evaluate(()=>['confirm','impact'].map(k=>receipts.filter(v=>v===k).length)),[1,1]);
    await p.evaluate(()=>{
      const c = __wrDebug.combat;
      for (const player of c.players.slice(0,2)) player.slots[0] = player.num ? 'shield' : 'missile';
      c.local.selected = 0; c.revision++;
    });
  }
  await g.keyboard.press('e');
  await h.waitForFunction(()=>__wrDebug.combat.players[1].shield>__wrDebug.combat.now);
  await h.keyboard.press('e');
  await h.waitForFunction(()=>receipts.includes('denied'));
  await g.waitForFunction(()=>receipts.includes('block'));
  for (const p of [h,g]) assert.equal(await p.evaluate(()=>__wrDebug.car.health),65);
  console.log('fullscreen retained race, receipts once and Shield blocked');
  await each(p=>p.evaluate(()=>{
    const c=__wrDebug.combat;
    c.players[0].slots[0]='repair';
    c.revision++;
  }));
  await h.keyboard.press('e');
  await each(p=>p.waitForFunction(()=>{
    const racer=__wrDebug.combat.players[0];
    return racer.health===100 && racer.pose.health===100;
  }));
  console.log('repair reached both reliable and movement state');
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

function checkWheels() {
  const {renderer:r}=__wrDebug;
  const cars=[r.car,...r.remoteRigs.filter(rig=>rig?.active).map(rig=>rig.car)];
  for (const car of cars) {
    const matrix=car.tires.instanceMatrix;
    if (car.tires.geometry!==r.car.tires.geometry || (car!==r.car && matrix===r.car.tires.instanceMatrix))
      throw Error('shared wheel geometry or independent transform buffer');
    if (car.exterior.at(-1).instanceMatrix!==matrix) throw Error('rim transform');
    for (let i=0;i<4;i++) {
      // Reference the original nested steering pivot and rolling child.
      const pivot=car.root.clone(false), spin=car.root.clone(false);
      pivot.position.set(i%2 ? -.84 : .84,.37,i<2 ? 1.22 : -1.2);
      pivot.rotation.set(0,i<2 ? car.wheelSpin.rotation.z*.42/2.1 : 0,0);
      spin.position.set(0,0,0);
      spin.rotation.set(car.spinAngle,0,0);
      pivot.updateMatrix(); spin.updateMatrix();
      const ref=pivot.matrix.multiply(spin.matrix).elements;
      if (ref.some((v,j)=>Math.abs(v-matrix.array[i*16+j])>1e-6)) throw Error('wheel '+i);
    }
  }
  return cars.length;
}

function crowdedMap() {
  const {hud,track}=__wrDebug, old=hud.combat, g=hud._mapG;
  const arc=g.arc;
  let dots=0;
  try {
    // Cars on either side of the line have almost identical screen positions.
    const L=track.length;
    const players=[L,L+1,L-1,L+2,L-2,L+3].map((progress,num)=>({
      num,progress,present:true,pose:track.sampleAt(track.wrapS(progress),{})
    }));
    hud.combat={players,local:players[0]};
    g.arc=function(...args){ dots++; return arc.apply(this,args); };
    const {x,z,yaw}=players[0].pose;
    hud._drawMinimap(x,z,yaw);
    const px=x*hud._mapScale+hud._mapOx, py=z*hud._mapScale+hud._mapOy;
    const markers=hud._markers.slice(0,5);
    const spaced=markers.every((m,i)=>Math.hypot(m.x-px,m.y-py)>=25 &&
      markers.slice(0,i).every(n=>Math.hypot(m.x-n.x,m.y-n.y)>=18));
    return [dots,spaced];
  } finally {
    hud.combat=old;
    g.arc=arc;
  }
}

async function trackQA() {
  const p = await client('map=unavailable');
  await p.evaluate(() => localStorage.setItem('wr_best_lap_neon-loop_v4', '61.25'));
  await p.reload();
  await p.waitForFunction(() => window.__wrDebug);
  assert.equal(await p.evaluate(() => __wrDebug.race.bestLap), 61.25);
  await p.click('#start-btn');
  // Position once before the fork. Steer the real fixed-step car from there,
  // targeting the shortcut centreline just like the Node pursuit fixture.
  await p.evaluate(async () => {
    const { sampleBranch } = await import('./js/powerups.js');
    const { track, car, race } = __wrDebug;
    const sc = track.shortcut, start = track.sampleAt(sc.sFrom - 65, {});
    Object.assign(car, { x: start.x, z: start.z, yaw: start.yaw });
    car._settle(track);
    race.started = true;
    race.nextCp = Math.floor(car.s * track.checkpointCount / track.length) + 1;
    const step = car.step.bind(car), target = {};
    window.crossing = { entry: race.nextCp, inside: 0, walls: 0 };
    car.step = (...args) => {
      const offset = car.s - sc.sFrom;
      const d = 20 + (offset < 0 ? offset : offset * sc.length / (sc.sTo - sc.sFrom));
      if (d < 0) track.sampleAt(car.s + 20, target);
      else if (d < sc.length) sampleBranch(sc, d, target);
      else track.sampleAt(sc.sTo + d - sc.length, target);
      const a = car.yaw - Math.atan2(target.x - car.x, target.z - car.z);
      args[1].steer = Math.max(-1, Math.min(1, 3 * Math.atan2(Math.sin(a), Math.cos(a))));
      step(...args);
      if (car.proj.shortcut) crossing.inside++;
      if (car.wallContact) crossing.walls++;
    };
  });
  await p.waitForFunction(() => __wrDebug.car.s > __wrDebug.track.shortcut.sTo + 35);
  const result = await p.evaluate(() => ({ ...crossing, exit: __wrDebug.race.nextCp,
    onMain: !__wrDebug.car.proj.shortcut }));
  console.log('shortcut', result);
  assert(result.onMain && result.inside > 0 && !result.walls && result.entry === 20 && result.exit === 27);
  assert.deepEqual(errors, []);

  // Each intentionally broken response should log exactly the caught boot error.
  for (const [body, field] of [['export default null', 'map: expected a plain object'],
    [(await readFile('js/maps/neon-loop.js', 'utf8')).replace('halfWidth: 9.1', 'halfWidth: 0'),
      'track.halfWidth']]) {
    const url = base + 'js/maps/neon-loop.js';
    await p.route(url, r => r.fulfill({ body, contentType: 'application/javascript' }));
    await p.reload();
    await p.waitForSelector('#error-box:not(.hidden)');
    assert((await p.innerText('#error-text')).includes(field));
    assert.equal(await p.evaluate(() => !!(window.__wrDebug || window.__wrBooted)), false);
    assert.equal(await p.evaluate(() => localStorage.getItem('wr_best_lap_neon-loop_v4')), '61.25');
    assert.equal(errors.length, 1);
    assert(errors[0].includes('[Wreck Rush] boot failed') && errors[0].includes(field));
    errors.pop();
    await p.unroute(url);
  }
  console.log('Missing and invalid definitions stopped boot, preserved record and showed errors');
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
  // AudioContext.resume() completes asynchronously on the audio thread.
  await p.waitForFunction(()=>__wrDebug.audio.ctx.state==='running',null,{timeout:3000});
  assert.deepEqual(await read(crowdedMap),[2,true]);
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
    assert.equal(await read(checkWheels),4);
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
      combat.revision++;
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
  await toggleScreen(p,'#fullscreen-btn',true);
  await toggleScreen(p,'#fullscreen-btn',false);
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
  await toggleScreen(p,'#screen-mode',true);
  await toggleScreen(p,'#screen-mode',false);
  const best = await read(()=>__wrDebug.race.bestLap);
  assert(best>0);
  assert.equal(await read(()=>Number(localStorage.getItem('wr_best_lap_neon-loop_v4'))),best);
  await p.click('#perf-open');
  await shot(p,'summary');
  console.log('record',best,await p.innerText('#perf-data'));
  await p.click('#perf-summary button');
  await p.reload();
  await p.waitForFunction(()=>window.__wrDebug);
  assert.equal(await read(()=>__wrDebug.race.bestLap),best);
}

try {
  if (mode === 'feedback') await feedbackQA();
  else if (mode === 'layout') await layoutQA();
  else if (mode === 'online') await onlineQA();
  else if (mode === 'controls') await controlsQA();
  else if (mode === 'track') await trackQA();
  else await profile();
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
