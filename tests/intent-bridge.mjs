import assert from 'node:assert/strict';
import { Car } from '../js/car.js';
import { loadDefaultTrack } from '../js/maps/registry.js';
import { DrivingIntent } from '../js/driving-intent.js';
import { createGroundedDriving } from '../js/grounded-driving.js';
import { fixtures } from './grounded-stream.mjs';
import { ground } from './body-fixture.mjs';
import { angle, h, stateOf, contextOf, PrefixCar, tick, compare, seed } from './intent-oracle.mjs';
import { digest, groups, increment, stream } from './intent-stream.mjs';

const wrap = v=>v>=Math.PI?v-2*Math.PI:v< -Math.PI?v+2*Math.PI:v;
const held = 'x z yaw groundY bottomY s owner cell face lateral deck crossing'.split(' ');
const work = 'tests endpointTests turnVisits aabbSkips intervals visits'.split(' ');
const stats = ()=>({statuses:{},classes:{},errors:{},work:{},metres:0,maxAngle:0});

function attempt(d,actor,source,start,totals,calc) {
  if (start) assert.equal(d.relocate(actor,...start),'relocated');
  const p = d.snapshot(actor), w = d.world;
  assert(Math.abs(angle(p.yaw-angle(source.state.yaw)))<1e-12);
  const row = {...source,x:p.x,z:p.z};
  const ref = tick(seed(new PrefixCar(),row),row.input);
  const v = compare(row,ref,calc,totals.errors);
  if (source.expected) assert.deepEqual(v,source.expected);
  const status = d.step(actor,v.vx,v.vz,v.yawRate,h), q = d.snapshot(actor);
  increment(totals.statuses,status);
  if (v.domain!=='compatible') {
    assert.equal(status,'invalid-intent');
    assert.deepEqual(q,p);
    return {domain:v.domain,state:row.state,input:row.input,context:row.context,
      intent:structuredClone(v),pose:p,status};
  }
  const yaw = wrap(p.yaw+v.yawRate*h);
  const err = Math.abs(angle(yaw-angle(ref.next.yaw)));
  assert(err<=1e-12);
  totals.maxAngle = Math.max(totals.maxAngle,err);
  const m = w.move(p.x,p.groundY,p.z,p.yaw,p.owner,ref.x,ref.z,yaw);
  assert.equal(status,m.status);
  assert.equal(q.status,status);
  assert.equal(q.tick,p.tick+1);
  assert(!q.relocated);
  for (const k of ['x','z','groundY','bottomY','s','owner','yaw'])
    assert.equal(q['prev'+k[0].toUpperCase()+k.slice(1)],p[k]);
  for (const k of work) {
    assert.equal(q[k],m[k]);
    totals.work[k] = (totals.work[k]||0)+m[k];
  }
  assert.equal(q.traceCount,m.path.count);
  assert(q.tests+q.aabbSkips<=8064 && q.intervals<=31 && q.visits<=2113 &&
    q.turnVisits<=3968 && q.endpointTests<=4096 && q.traceCount<=128);
  assert.equal(q.safe,m.safe);
  if (status==='clear') {
    assert.equal(q.safe,1);
    assert.equal(q.owner,m.owner);
    assert.deepEqual([q.x,q.z,q.yaw,q.groundY,q.bottomY],[ref.x,ref.z,yaw,m.y,m.bottom]);
  } else {
    assert.equal(q.safe,0);
    for (const k of held) assert.equal(q[k],p[k]);
  }
  const hit = w.road.acquire(q.x,q.z,q.groundY,0,q.owner).hit;
  for (const k of ['s','cell','face','owner','lateral']) assert.equal(q[k],hit[k]);
  assert.equal(q.deck,hit.owner.deck);
  assert.equal(q.crossing,hit.owner.crossing);
  const fit = w.fit(q.x,q.groundY,q.z,q.yaw,q.owner);
  assert.equal(fit.status,'clear');
  assert.equal(fit.bottom,q.bottomY);
  assert.deepEqual([q.dx,q.dz,q.vx,q.vz],[q.x-p.x,q.z-p.z,(q.x-p.x)/h,(q.z-p.z)/h]);
  totals.metres += Math.hypot(q.dx,q.dz);
  const n = v.next;
  for (const [key,yes] of Object.entries({forward:n.speed>0,turn:v.yawRate!==0,
    stationary:!v.vx&&!v.vz,drift:n.drifting,boost:n.boostTime>0,nitro:n.nitroTime>0,
    reverse:n.speed<0,coast:n.coasting,kick:!!(n.kickX||n.kickZ),barge:!!(row.state.bargeX||row.state.bargeZ),
    upper:p.deck==='upper',lower:p.deck==='lower',near:Math.abs(p.lateral)>.55,
    grade:Math.abs(q.groundY-p.groundY)>1e-5})) {
    if (yes) increment(totals.classes[key]??={},status);
  }
  return {start,source,status,q};
}

export function bridgeRows(d,mixed) {
  const totals = stats(), rows = [], w = d.world;
  totals.supplement = stats();
  const actors = Array.from({length:6},()=>d.createActor()), calc = new DrivingIntent();
  const crossing = w.road.column(0,0).hits;
  assert.equal(crossing.length,2);
  // Independent trusted poses. Preserve all original world components and
  // headings. Only the starting position changes. No grounded wall feedback.
  for (let t=0;t<groups;t++) for (let i=0;i<6;i++) {
    const source = mixed[6*t+i];
    const hit = crossing[i];
    const start = i<2 ? [0,hit.y,0,0,hit.owner]
      : ground(w,(t*1.31+i*137.1)%w.road.length,i===2 ? .58 : i===4 ? -.58 : .12);
    start[3] = wrap(angle(source.state.yaw));
    const result = attempt(d,actors[i],source,start,totals,calc);
    if (result.domain) {
      // The refusal itself is checked above. For paired timing only, use a
      // separate valid sample from this actor to keep every group six-wide.
      const replacement = mixed[i];
      start[3] = wrap(angle(replacement.state.yaw));
      const separate = attempt(d,actors[i],replacement,start,totals.supplement,calc);
      assert(!separate.domain);
      rows.push(separate);
    } else rows.push(result);
  }
  actors.forEach(a=>d.dispose(a));
  for (const k of ['forward','turn','drift','boost','nitro','coast','reverse','stationary',
    'kick','barge','upper','lower','near','grade']) assert(totals.classes[k].clear,k);
  assert(totals.statuses.clear>1000 && totals.statuses['invalid-intent']>0);
  totals.digest = digest(rows.map(r=>[r.source.t,r.source.i,r.start,r.source.expected,r.q]));
  return {rows,totals};
}

function straightProof(mixed) {
  const d = createGroundedDriving(fixtures.straight()), totals = stats();
  const a = d.createActor(), calc = new DrivingIntent(), yaw = Math.PI/2;
  const start = (z,heading)=>[180,0,z,heading,d.world.road.column(180,z).hits[0].owner];
  function run(car,input,z) {
    return attempt(d,a,{state:stateOf(car),context:contextOf(car),input},
      z===undefined?null:start(z,wrap(angle(car.yaw))),totals,calc);
  }
  const c = new Car();
  c.proj.tz = 1;
  c.yaw = c.travel = yaw;
  c.speed = 35;
  c.applyShove(0,1,18);
  const blocked = run(c,{},-2.1);
  assert.equal(blocked.status,'boundary');
  const inward = new Car();
  inward.proj.tz = 1;
  inward.yaw = inward.travel = yaw;
  inward.speed = -9;
  inward.reverseHeld = true;
  inward.applyShove(0,-1,12);
  const exit = run(inward,{brake:true});
  assert.equal(exit.status,'clear');
  assert(exit.q.dx<0 && exit.q.dz<0);
  const {track} = loadDefaultTrack(), plain = new Car();
  plain.placeOnGrid(track,0);
  for (let t=0;t<51;t++) plain.step(h,{steer:-1},track);
  assert(plain.railRecovery>0);
  const grid = run(plain,{steer:-1},-5);
  assert.equal(grid.domain,'rate');
  const stresses = {};
  for (const offset of [-1e-12,0,1e-12]) {
    const b = new Car();
    b.railRecovery = h;
    const target = (3.124+offset)*h/(1-Math.exp(-b.cfg.wallAlignRate*h));
    b.proj.tx = Math.sin(target);
    b.proj.tz = Math.cos(target);
    const r = run(b,{coast:true},-5);
    assert.equal(r.status,offset>0?'invalid-intent':'clear');
    stresses['rate'+offset] = r.domain?r:r.status;
  }
  // Exact speed edge via legacy cap. Component and recovery seeds are
  // deliberate stress states, not outcomes attributed to a race.
  for (const kick of [-1e-12,0,1e-12,2]) {
    const b = new Car();
    b.proj.tz = 1;
    b.catchUpShare = .1;
    b.applyNitro();
    b.speed = 56.59;
    b.applyShove(0,1);
    b.kickZ = kick;
    b.kickTime = h;
    if (kick===2) { b.railRecovery=h; b.proj.tx=1; b.proj.tz=0; }
    const r = run(b,{},-5);
    if (kick<=0) assert.equal(r.status,'clear');
    else assert.equal(r.domain,kick===2?'both':'velocity');
    stresses[kick] = r.domain?r:r.status;
  }
  // Prefix-only trajectory with real helper calls, no spatial assertion.
  const b = new PrefixCar();
  b.proj.tz = 1;
  b.catchUpShare = .1;
  for (let t=0;t<165;t++) {
    if (t===65) b.applyNitro();
    if (t===156) b.knock(1,0,25,'victim',1);
    tick(b,{});
  }
  const theta = Math.atan2(b.kickX,b.speed);
  b.applyShove(Math.sin(theta),Math.cos(theta));
  const combined = run(b,{},-5);
  assert.equal(combined.domain,'velocity');
  const samples = mixed.filter(r=>r.expected.domain==='rate');
  for (const r of samples)
    assert.equal(attempt(d,a,r,start(-5,wrap(angle(r.state.yaw))),totals,calc).domain,'rate');
  d.dispose(a);
  return {totals,grid,combined,stresses,blocked:blocked.q,exit:exit.q};
}

if (import.meta.main) {
  const {rows} = stream();
  console.log(JSON.stringify({straight:straightProof(rows)}));
  for (const name of ['ordinary','dense']) {
    const d = createGroundedDriving(fixtures[name]());
    console.log(JSON.stringify({name,...bridgeRows(d,rows).totals}));
  }
}
