import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { CONFIG } from '../js/config.js';
import { createGroundedDriving } from '../js/grounded-driving.js';
import { straight, ground } from './body-fixture.mjs';
import { eight } from './deck-fixture.mjs';

const h = CONFIG.physics.step, forward = Math.PI/2;
const d = createGroundedDriving(straight()), other = createGroundedDriving(straight());
const {world:w, step, relocate, snapshot} = d;
const a = d.createActor(), b = d.createActor(), reused = {};
const owner = w.road.column(180,-5).hits[0].owner;
const foreign = other.world.road.column(180,-5).hits[0].owner;
const start = [180,0,-5,forward,owner];
assert.equal(h,1/60);
assert(Object.isFrozen(owner) && Object.isFrozen(w));
assert.throws(()=>createGroundedDriving({...straight(),schemaVersion:4}),TypeError);
assert.equal(step(a,0,0,0,h),'uninitialized');
assert.equal(snapshot(a).owner,null);
assert.equal(relocate(a,180,0,-1.1,forward,owner),'boundary');
assert(!snapshot(a).initialized);
assert.equal(relocate(a,...start),'relocated');
assert.equal(relocate(b,180,0,-5,Math.PI-.01,owner),'relocated');
const initial = snapshot(a);
assert.deepEqual([initial.tick,initial.prevX,initial.safe,initial.s,initial.prevS],
  [0,180,0,initial.s,initial.s]);
assert.equal(initial.bottomY,.14);
assert.equal(snapshot(a,reused),reused);
reused.x = -99;
reused.owner = foreign;
assert.throws(()=>{initial.owner.cell=0;},TypeError);
assert.deepEqual(snapshot(a),initial);
for (const bad of [null,{}, {...a},other.createActor()]) {
  assert.equal(step(bad,0,0,0,h),'invalid-actor');
  assert.equal(relocate(bad,...start),'invalid-actor');
  assert.equal(snapshot(bad,reused).owner,null);
  assert.equal(reused.tests,null);
}
for (const bad of [undefined,null,foreign,{...owner},owner.cell,{},w.road.column(190,-5).hits[0].owner]) {
  assert.match(relocate(a,180,0,-5,0,bad),/invalid-owner|wrong-ground/);
}
for (const bad of [NaN,Infinity,-Infinity,'0',undefined,null,1e6]) {
  for (let i=0;i<4;i++) {
    const args = start.slice();
    args[i] = bad;
    assert.equal(relocate(a,...args),'invalid-pose');
    const intent = [0,0,0,h];
    intent[i] = bad;
    assert.equal(step(a,...intent),'invalid-intent');
  }
}
for (const args of [[0,0,0],[0,0,0,0],[0,0,0,h*2],[0,0,3.125,h],[74,74,0,h],
  [0,-105,0,h],[9/h,0,0,h],[0,0,.19/h,h]]) assert.equal(step(a,...args),'invalid-intent');
assert.equal(relocate(a,180,1.01e-8,-5,0,owner),'wrong-ground');
assert.deepEqual(snapshot(a),initial);

let count=0;
function clear(actor,vx,vz,rate) {
  const p = snapshot(actor);
  assert.equal(step(actor,vx,vz,rate,h),'clear');
  const q = snapshot(actor,reused);
  assert.equal(q.x,p.x+vx*h);
  assert.equal(q.z,p.z+vz*h);
  assert.equal(q.vx,(q.x-p.x)/h);
  assert.equal(q.vz,(q.z-p.z)/h);
  assert.equal(q.prevOwner,p.owner);
  assert.equal(q.tick,p.tick+1);
  assert.equal(q.safe,1);
  assert(!q.relocated);
  assert.equal(q.bottomY,w.fit(q.x,q.groundY,q.z,q.yaw,q.owner).bottom);
  assert(Math.abs(Math.sin(q.yaw-p.yaw)-Math.sin(rate*h))<1e-14);
  assert(q.yaw>=-Math.PI && q.yaw<Math.PI);
  count++;
}
clear(b,0,0,2);
assert(reused.yaw<0);
clear(b,0,0,-2);
assert(reused.yaw>0);
const saved = snapshot(b);
for (const speed of [0,Number.MIN_VALUE,1e-9,-9,36,47.9,53,56.6,104.6]) clear(a,speed,0,0);
assert.deepEqual(snapshot(b),saved);
assert.equal(step(a,0,0,4,h),'invalid-intent');
assert.equal(snapshot(a).tick,9);

const held = ['x','z','yaw','s','groundY','bottomY','owner','cell','face','lateral','deck','crossing'];
function stop(status,vx,vz,rate) {
  const p = snapshot(a);
  for (let i=1;i<=3;i++) {
    assert.equal(step(a,vx,vz,rate,h),status);
    const q = snapshot(a,reused);
    for (const k of held) assert.equal(q[k],p[k]);
    assert.deepEqual([q.safe,q.tick,q.dx,q.dz,q.vx,q.vz,q.prevYaw,q.prevS],
      [0,p.tick+i,0,0,0,0,p.yaw,p.s]);
    assert.equal(q.prevOwner,p.owner);
    if (status==='budget') assert.equal(q.intervals,31);
  }
}

assert.equal(relocate(a,180,0,-2.1,forward,owner),'relocated');
stop('boundary',36,18,0);
clear(a,-9,-12,0);
// Rotate through the maximum corner radius. Both endpoint fits are legal.
const yaw = Math.atan2(1.04,2.06)-.025, radius = Math.hypot(1.04,2.06);
for (const [gap,status] of [[-.0001,'possible'],[.002,'budget']]) {
  const z = -1-radius-gap;
  assert.equal(relocate(a,180,0,z,yaw,owner),'relocated');
  assert.equal(w.fit(180,0,z,yaw+.05,owner).status,'clear');
  stop(status,0,0,3);
  clear(a,0,-18,0);
  assert.equal(relocate(a,180,0,z,yaw,owner),'relocated');
  stop(status,0,0,3);
  const before = snapshot(a);
  assert.equal(relocate(a,180,0,-1.1,yaw,owner),'boundary');
  assert.equal(relocate(a,180,0,z,yaw,foreign),'invalid-owner');
  assert.deepEqual(snapshot(a),before);
  assert.equal(relocate(a,...start),'relocated');
  const reset = snapshot(a);
  assert.equal(reset.tick,before.tick);
  assert.equal(reset.prevOwner,owner);
  assert.deepEqual([reset.relocated,reset.prevS,reset.vx,reset.vz,reset.tests],[true,reset.s,0,0,null]);
}
console.log('straight', {clear:count,boundary:3,possible:6,budget:6,explicitAfterStop:2});

// Same X/Z, two distinct sheets. Midpoint would be ambiguous in a broad window.
const decks = createGroundedDriving(eight()), road = decks.world.road;
const car = decks.createActor(), col = road.column(0,0);
assert.equal(col.count,2);
const [upper,lower] = col.hits;
assert.equal(road.acquire(0,0,0,20).status,'ambiguous');
for (const hit of col.hits) {
  assert.equal(decks.relocate(car,0,hit.y,0,0,hit.owner),'relocated');
  const before = decks.snapshot(car);
  assert.equal(before.owner,hit.owner);
  assert.equal(before.deck,hit.owner.deck);
  for (const y of [0,hit===upper ? lower.y : upper.y,before.bottomY]) {
    assert.equal(decks.relocate(car,0,y,0,0,hit.owner),'wrong-ground');
    assert.deepEqual(decks.snapshot(car),before);
  }
}
for (let i=0;i<100;i++) {
  const actor = decks.createActor();
  assert.equal(decks.relocate(actor,...ground(decks.world,11.25+i)),'relocated');
  assert.equal(decks.step(actor,0,0,0,h),'clear');
  decks.snapshot(actor,reused);
  assert(decks.dispose(actor));
  assert(!decks.dispose(actor));
  assert.equal(decks.step(actor,0,0,0,h),'invalid-actor');
  assert.equal(decks.relocate(actor,...start),'invalid-actor');
  assert.deepEqual(decks.snapshot(actor,reused),snapshot(null));
}

// Translate & mirror near coordinate limits. Positive legacy steer decreases yaw.
const mirrored = straight();
for (const k of mirrored.knots) {
  k.point[0] = 9600-k.point[0];
  k.point[2] -= 9600;
  k.tangent[0] *= -1;
  k.bank *= -1;
}
const far = createGroundedDriving(mirrored), f = far.createActor();
assert.equal(far.relocate(f,...ground(far.world,180.22)),'relocated');
const prev = far.snapshot(f);
assert.equal(far.step(f,-36,0,-2.2,h),'clear');
assert.equal(far.snapshot(f).x,prev.x-.6);
assert(far.snapshot(f).yaw<prev.yaw);

// A test-only import changes the returned height after a real solver clear.
const hooks = registerHooks({load(url,context,next) {
  const loaded = next(url,context);
  if (url.endsWith('grounded-driving.js?fault')) {
    loaded.source = String(loaded.source).replace('status = result.status;', 'result.y += 1; status = result.status;');
  }
  return loaded;
}});
const fault = (await import('../js/grounded-driving.js?fault')).createGroundedDriving(straight());
hooks.deregister();
const e = fault.createActor();
assert.equal(fault.relocate(e,...ground(fault.world,70.25)),'relocated');
const before = fault.snapshot(e);
assert.equal(fault.step(e,36,0,0,h),'invariant');
for (const k of held) assert.equal(fault.snapshot(e)[k],before[k]);
assert.equal(fault.snapshot(e).safe,0);
console.log('crossing, lifecycle x100, mirror, simulated metadata disagreement PASS');
