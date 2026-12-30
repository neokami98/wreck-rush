import assert from 'node:assert/strict';
import { createGeometry } from '../js/track-geometry.js';
import { fixture, ring } from './geometry-fixture.mjs';

const close = (a, b, tol = 1e-8) => assert.ok(Math.abs(a - b) <= tol, a + ' vs ' + b);
const data = fixture(), g = createGeometry(data);
const [main, reed, cove] = g.routes;
assert.deepEqual(g.routes.map(r => r.id), ['main','reed','cove']);
close(main.length, 800 + 120 * Math.SQRT2);
close(reed.length, 140 + 2 * Math.hypot(30, 10.6));
assert.equal(g.walls.length, 38);
assert.deepEqual(g.sample('main', main.length), g.sample('main', 0));
assert.deepEqual(g.sample('main', -2), g.sample('main', main.length - 2));
assert.equal(g.nearest(0,0).s, 0);
assert.equal(g.nearest(60,0).id, 'main');
for (const [r, p] of [[reed, [60,0,260,0]], [cove,[260,140,60,140]]]) {
  const start = g.sample(r.id,-1), end = g.sample(r.id,1e9);
  close(start.x,p[0]); close(start.z,p[1]); close(end.x,p[2]); close(end.z,p[3]);
  close(start.anchor,r.entry); close(end.anchor,r.exit);
  close(g.sample(r.id, r.length / 4).anchor, r.entry + 50);
  assert.notEqual(r.length, r.exit - r.entry);
}
const straight = g.nearest(123,-2);
close(straight.s,123); close(straight.lateral,-2); close(straight.margin,4);
close(straight.leftZ,-6); close(straight.rightZ,6);
const taper = g.sample('main', main.starts[5] + 80);
close(taper.halfWidth, 7.5); close(taper.rightZ, 132.5);
close(g.sample('cove', (cove.starts[1] + cove.starts[2]) / 2).halfWidth, 5.5);
for (const r of g.routes) {
  for (const s of [...r.starts, ...Array.from({length:101}, (_,i) => r.length * i / 100)]) {
    const p = g.sample(r.id,s);
    close(Math.hypot(p.tx,p.tz),1); close(p.tx*p.nx + p.tz*p.nz,0);
    close(p.tx*p.nz - p.tz*p.nx,1);
    close((p.rightX-p.x)*p.nx + (p.rightZ-p.z)*p.nz,p.halfWidth);
    close((p.x-p.leftX)*p.nx + (p.z-p.leftZ)*p.nz,p.halfWidth);
    assert.ok(g.boundary(p.x,p.z,2.5).fits);
  }
}
console.log('Planar lengths, frames, signed offsets, anchors, taper, wrap and endpoints passed');

// Exhaustive direct minimisation against authored pairs, independent of built cells.
let seed = 537;
const random = () => (seed = Math.imul(1664525,seed) + 1013904223 >>> 0) / 2**32;
function dist2(x,z,ax,az,bx,bz) {
  const u = bx-ax, v = bz-az;
  const t = Math.min(1,Math.max(0,((x-ax)*u + (z-az)*v)/(u*u+v*v)));
  return (x-(ax+t*u))**2 + (z-(az+t*v))**2;
}
for (const source of [data, ring(128)]) {
  const map = createGeometry(source);
  for (let i = 0; i < 2000; ++i) {
    const x = (random()-.2)*500, z = (random()-.25)*300;
    let best = Infinity;
    for (const r of [source.main,...source.branches]) {
      const pts = r.id ? r.points : [...r.points,r.points[0]];
      for (let j = 1; j < pts.length; j++) best = Math.min(best,dist2(x,z,...pts[j-1],...pts[j]));
    }
    const p = map.nearest(x,z);
    close(p.distance,Math.sqrt(best)); close(Math.hypot(x-p.x,z-p.z),Math.sqrt(best));
  }
}
console.log('4000 exhaustive nearest comparisons passed, seed 537');

// Drive main and both alternatives in both directions, offset and oscillating
// within the joined road. Reuse state in place and reproject at rest.
const paths = new Map([['main', [...data.main.points, data.main.points[0]]],
  ...data.branches.map(b => [b.id,b.points])]);
let steps = 0;
for (const r of [main,reed,cove]) for (const sign of [1,-1]) for (const offset of [-1,0,1]) {
  let state;
  const changes = [];
  for (let j = -40; j <= Math.ceil(r.length*4)+40; ++j) {
    const s = sign === 1 ? j/4 : r.length-j/4;
    const p = r.closed ? g.sample('main',s) : s < 0 ? g.sample('main',r.entry+s) :
      s > r.length ? g.sample('main',r.exit+s-r.length) : g.sample(r.id,s);
    const lateral = offset * (.7 + .3*Math.cos(s/4));
    const x = p.x + (p.rightX-p.x)*lateral/p.halfWidth;
    const z = p.z + (p.rightZ-p.z)*lateral/p.halfWidth;
    if (!state) state = g.nearest(x,z);
    const prev = state.id;
    const fullScan = g.follow({id:prev,px:state.px,pz:state.pz},x,z);
    const hit = g.sweep(state.px,state.pz,x-state.px,z-state.pz,2.5);
    assert.ok(!hit.hit, [r.id,s,x,z,hit.clearance].join(' '));
    assert.equal(g.follow(state,x,z,state),state, r.id + ' ' + s);
    assert.deepEqual(state,fullScan);
    const pts = paths.get(state.id);
    let best = Infinity;
    for (let i = 1; i < pts.length; i++) best = Math.min(best,dist2(x,z,...pts[i-1],...pts[i]));
    close(state.distance,Math.sqrt(best));
    steps++;
    if (state.id !== prev) changes.push(state.id);
    assert.deepEqual(g.follow(state,x,z),state);
  }
  assert.deepEqual(changes,r.closed ? [] : [r.id,'main']);
}
for (const x of [77,243]) {
  let state = g.nearest(x,0);
  for (let i = 1; i <= 36; i++) {
    const z = i*.2;
    assert.ok(!g.sweep(x,z-.2,0,.2,2.5).hit);
    state = g.follow(state,x,z);
  }
  assert.equal(state.id,'reed');
  for (let i = 35; i >= 0; --i) state = g.follow(state,x,i*.2);
  assert.equal(state.id,'main');
}
const car = g.nearest(125,5), other = g.nearest(125,10);
assert.equal(g.nearest(125,5.9).id,'reed');
assert.equal(g.acquire(125,5.9).id,'main');
assert.equal(g.acquire(125,6.3),null);
assert.equal(g.acquire(125,6.7).id,'reed');
assert.equal(g.follow(car,125,5.9).id,'main');
assert.deepEqual(g.follow({...car,index:8},125,5.9),g.follow(car,125,5.9));
assert.equal(g.follow({...car,index:999},125,7),null);
assert.equal(g.follow(other,125,9.5).id,'reed');
assert.equal(g.follow(car,125,7),null);
assert.equal(g.follow(car,125,5.99).id,'main');
assert.equal(g.follow(g.follow(car,125,5.99),125,6.7),null);
assert.equal(g.follow(car,125,6.2),null);
assert.equal(g.follow(car,250,0),null);
assert.equal(g.nearest(250,0).id,'main');
assert.equal(g.follow(g.nearest(100,-20),100,-19.5),null);
console.log(steps, 'bidirectional steps vs exhaustive route distance, lateral sweeps, stops, gap and independent states passed');

for (const sign of [1,-1]) {
  const out = g.boundary(140,sign*5,2.5);
  assert.ok(out.inside && !out.fits && out.corrected);
  close(out.penetration,1.5); close(out.nz,-sign); close(out.cz,sign*6);
  assert.ok(g.boundary(out.x,out.z,2.5).fits);
  for (const speed of [12,36,53,60]) {
    const h = g.sweep(140,sign*3.4,0,sign*speed/60,2.5);
    close(h.time,6/speed); close(h.z,sign*3.5); close(h.clearance,0);
    assert.ok(h.hit && !h.invalidStart);
  }
  for (let x = 105; x < 205; x+=.5) {
    assert.ok(!g.sweep(x,sign*3.5,.5,0,2.5).hit);
    assert.equal(g.sweep(x,sign*3.5,.5,.2*sign,2.5).time,0);
  }
}
assert.ok(!g.sweep(150,3.5,0,0,2.5).hit);
assert.ok(g.sweep(150,6.3,0,0).invalidStart);
assert.ok(g.sweep(150,-5,0,1,2.5).invalidStart);
assert.ok(!g.boundary(150,6.3).inside);
for (const radius of [0,1,2.5]) {
  const lo = 5.9-radius, hi = 6.7+radius;
  for (const [a,b] of [[lo,hi],[hi,lo]]) {
    assert.ok(g.boundary(150,b,radius).fits);
    const h = g.sweep(150,a,0,b-a,radius);
    assert.ok(h.hit && !h.invalidStart);
    close(h.time,.1/Math.abs(b-a)); close(h.clearance,0);
  }
}
const point = g.sweep(150,5.9,0,53/60);
assert.ok(point.hit && g.boundary(150,5.9+53/60).inside);
const gapTip = g.walls.find(w => w.id === 'main' && w.index === 0 && w.side === 'right').b;
const corner = g.sweep(gapTip.x-4,6,5,0,2.5);
close(corner.time,.3); close(corner.nx,-1);
assert.ok(!g.sweep(corner.x,corner.z,-.5,0,2.5).hit);
assert.ok(!g.sweep(gapTip.x-4,3.5,6,0,2.5).hit);
for (const w of g.walls) {
  const x = (w.a.x+w.b.x)/2 + 2.5*w.nx, z = (w.a.z+w.b.z)/2 + 2.5*w.nz;
  if (w.length < 12) continue;
  const s = g.sweep(x,z,w.tx,w.tz,2.5);
  assert.ok(!s.hit);
  close(s.clearance,0);
  const repaired = g.boundary(w.a.x,w.a.z,2.5);
  assert.ok(repaired.corrected && g.boundary(repaired.x,repaired.z,2.5).fits);
}
for (const bad of [NaN,Infinity,-1,2.51]) assert.throws(()=>g.boundary(0,0,bad),RangeError);
assert.throws(()=>g.sweep(0,0,8.01,0),RangeError);
assert.throws(()=>g.sample('unknown',0),RangeError);
assert.throws(()=>g.sample('main',NaN),RangeError);
assert.throws(()=>g.nearest(0,Infinity),RangeError);
console.log('Both rails, footprint correction, 400 slides, 60 Hz impacts, grazing, outside starts and gap CCD passed');

// Independent swept reference: minimise distance between the swept prefix
// and each finite rail, then bisect the first penetrating prefix. Radii > 0.
function crosses(x,z,u,v,r) {
  for (const {a,b} of g.walls) {
    const det = u*(b.z-a.z)-v*(b.x-a.x);
    const t = ((a.x-x)*(b.z-a.z)-(a.z-z)*(b.x-a.x))/det;
    const k = ((a.x-x)*v-(a.z-z)*u)/det;
    if (t>=0 && t<=1 && k>=0 && k<=1) return true;
    if (Math.min(dist2(x,z,a.x,a.z,b.x,b.z),dist2(x+u,z+v,a.x,a.z,b.x,b.z),
      dist2(a.x,a.z,x,z,x+u,z+v),dist2(b.x,b.z,x,z,x+u,z+v)) < r*r) return true;
  }
  return false;
}
let impacts = 0;
for (let i = 0; i < 1500; i++) {
  const r = g.routes[i%3];
  const s = i%4 ? random()*r.length : r.starts[i%r.starts.length];
  const p = g.sample(r.id,s);
  const x = p.x, z = p.z, angle = random()*2*Math.PI;
  const dx = 7.99*Math.cos(angle), dz = 7.99*Math.sin(angle), radius = .25+random()*2.25;
  const h = g.sweep(x,z,dx,dz,radius);
  assert.equal(h.hit,crosses(x,z,dx,dz,radius),'sweep '+i);
  if (!h.hit) continue;
  impacts++;
  let a = 0, b = 1;
  for (let j = 0; j < 32; j++) {
    const t = (a+b)/2;
    if (crosses(x,z,dx*t,dz*t,radius)) b = t;
    else a = t;
  }
  close(h.time,b); close(h.clearance,0); close(Math.hypot(h.nx,h.nz),1);
}
assert.ok(impacts > 500);
console.log('1500 swept reference comparisons passed, impacts', impacts);

function reject(edit, field) {
  const d = fixture();
  edit(d, d.branches[0]);
  const copy = structuredClone(d);
  assert.throws(()=>createGeometry(d),field);
  assert.deepEqual(d,copy);
}
reject(d=>d.schemaVersion=1,/schemaVersion/);
reject(d=>d.height=0,/height/);
reject(d=>d.main.bank=1,/bank/);
reject((d,b)=>b.layer=2,/layer/);
reject((d,b)=>b.points[1].push(1),/reed.points/);
reject((d,b)=>b.points[1][1]=NaN,/reed.points/);
reject((d,b)=>b.points[1]=b.points[2],/repeated/);
reject(d=>d.main.points[9]=[0,0],/repeated/);
reject(d=>d.main.points=Array(513),/main.points/);
reject(d=>d.branches=Array(7),/branches/);
reject(d=>d.main.points[1]=[1,0],/segment/);
reject(d=>d.main.points[1]=[301,0],/segment/);
reject(d=>d.main.points[1]=[160,160],/turn/);
reject(d=>d.main.halfWidth[0]=Infinity,/halfWidth/);
reject(d=>d.main.halfWidth[2]=16,/taper/);
reject((d,b)=>b.halfWidth=3,/halfWidth/);
reject((d,b)=>b.halfWidth=Array(513),/halfWidth/);
reject((d,b)=>b.id='main',/duplicate/);
reject((d,b)=>b.id='cove',/duplicate/);
reject((d,b)=>b.entry='other',/entry/);
reject((d,b)=>b.exit=10,/entry/);
reject((d,b)=>b.entry=0,/entry/);
reject((d,b)=>b.exit=main.length,/exit/);
reject((d,b)=>b.entry=61,/disconnected/);
reject((d,b)=>b.exit=259,/disconnected/);
reject((d,b)=>b.points[1]=[40,10],/turn|heading/);
reject((d,b)=>b.points[1]=[90,9],/clear/);
reject((d,b)=>b.halfWidth=8,/section/);
reject(d=>d.branches[1].entry=100,/spans/);
reject((d,b)=>b.points.splice(2,0,[160,9]),/overlaps/);
reject((d,b)=>b.points.splice(2,0,[160,-5]),/overlaps/);
reject(d=>d.branches[1].points[2]=[160,139],/overlaps/);
assert.throws(()=>createGeometry(ring(12,5)),/offset/);
const star = ring(13,80);
star.main.points = star.main.points.map((_,i,pts)=>pts[2*i%13]);
assert.throws(()=>createGeometry(star),/overlaps/);
const tight = createGeometry(ring(12,10));
for (const s of tight.routes[0].starts) {
  const p = tight.sample('main',s);
  const h = tight.sweep(p.x,p.z,7.9*p.nx,7.9*p.nz,2.5);
  assert.ok(h.hit && !h.invalidStart);
  close(h.clearance,0);
  const q = tight.sample('main',s+.7);
  assert.ok(!tight.sweep(p.x,p.z,q.x-p.x,q.z-p.z,2.5).hit);
}
assert.equal(createGeometry(ring()).routes[0].starts.length,512);
const many = fixture();
// Leave the main attachment cells long and split the distant straights.
// The combined limit is reached even with legal individual array sizes.
const long = ring(512,600).main.points;
many.main.points = [[0,0],[160,0],[320,0],[350,30],[350,780],[320,810],[160,810],[0,810],[-30,780],[-30,30]];
for (const i of [8,3]) {
  const [x,z] = many.main.points[i];
  many.main.points.splice(i+1,0,...Array.from({length:249},(_,j)=>[x,z+(i===3?3:-3)*(j+1)]));
}
many.main.halfWidth = 4.5;
many.branches[0].points.splice(2,0,[120,10.6],[160,10.6],[200,10.6]);
many.branches[1] = { id:'extra', entry:600, exit:800, points:long, halfWidth:5 };
assert.throws(()=>createGeometry(many),/1024 segments/);
assert.throws(()=>createGeometry(ring(512,4000)),/20 km/);
const separate = createGeometry(data);
data.main.points[1][0] = 1;
assert.deepEqual(separate.sample('main',160),g.sample('main',160));
assert.throws(()=>g.walls[0].a.x=42,TypeError);
assert.deepEqual(createGeometry(fixture()).walls,g.walls);
console.log('Invalid topology, seam, 3D, bounds, atomic construction and independent data passed');
