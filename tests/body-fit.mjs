import assert from 'node:assert/strict';
import { createCollision } from '../js/track-collision.js';
import { eight } from './deck-fixture.mjs';
import { ground, straight } from './body-fixture.mjs';

const world=createCollision(straight()), {road,overlap,fit}=world;
const owner=road.column(165,-5).hits[0].owner;
const yaw=Math.PI/2, out={};
assert(Object.isFrozen(world) && Object.isFrozen(world.config));
assert.equal(fit(165,0,-5,yaw,owner,out),out);
assert.equal(out.bottom,.14);
assert.equal(out.status,'clear');
for (const [y,status,feature] of [[0,'touch','top'],[-.01,'overlap','top'],
  [.000001,'clear',null],[-1.8,'touch','underside'],[-1.81,'clear',null]]) {
  assert.equal(overlap(165,y,-5,yaw,out),out);
  assert.equal(out.status,status);
  assert.equal(out.feature,feature);
}
for (const sign of [-1,1]) {
  const z=-5+sign*2.96;
  const r=overlap(165,.1,z,yaw);
  assert.equal(r.status,'touch');
  assert.equal(r.feature,'rail');
  assert.equal(r.nz,-sign);
  assert.equal(r.side,sign);
  assert.equal(overlap(165,1.11,z,yaw).status,'clear');
  assert.equal(fit(165,0,z,yaw,owner).status,'boundary');
  assert.equal(overlap(165,.1,-5+sign*2,0).status,'overlap');
  assert.equal(overlap(165,.1,-5+sign*2,yaw).status,'clear');
}
assert.equal(overlap(165,-.2,.04,yaw).feature,'side');
const wide=createCollision(straight(),{halfWidth:4.1});
assert.equal(wide.fit(165,0,-5,yaw,wide.road.column(165,-5).hits[0].owner).status,'boundary');
for (const bad of [null,{...owner},wide.road.column(165,-5).hits[0].owner]) {
  assert.throws(()=>fit(165,0,-5,yaw,bad),TypeError);
}
assert.throws(()=>fit(165,.01,-5,yaw,owner),TypeError);
for (const bad of [null,NaN,Infinity,'1',1e6]) {
  assert.throws(()=>overlap(bad,0,0,0),RangeError);
  assert.throws(()=>overlap(0,0,0,bad),RangeError);
}
for (const cfg of [{halfWidth:.4},{halfLength:0},{height:13},{rail:NaN},{pitch:.03},{thickness:.49}]) {
  assert.throws(()=>createCollision(eight(),cfg));
}
const d=eight();
d.crossings[0].headroom=1;
assert.throws(()=>createCollision(d),/envelope/);
const ribbon=createCollision(eight());
let peak=0;
for (let i=0; i<ribbon.road.cells; i++) for (const f of [-.42,0,.38]) {
  const p=ground(ribbon,ribbon.road.starts[i],f);
  const r=ribbon.fit(...p);
  assert.equal(r.status,'clear');
  peak=Math.max(peak,r.highest-p[1]);
  assert(Math.abs(r.bottom-ribbon.fit(...p.slice(0,3),p[3]+Math.PI,p[4]).bottom)<1e-9);
}
assert(peak>.25);
for (const {x,y,z,owner:o} of ribbon.road.column(0,0).hits) {
  assert.equal(ribbon.fit(x,y,z,0,o).status,'clear');
  assert.throws(()=>ribbon.fit(x,-y,z,0,o));
}
const tall=createCollision(eight(),{height:9.2});
const low=tall.road.acquire(0,0,-5,.01).hit;
const blocked=tall.fit(0,-5,0,0,low.owner);
assert.equal(blocked.status,'overlap');
assert.equal(blocked.region.deck,'upper');
assert.equal(low.owner.deck,'lower');
console.log('Flat, rails, deck ownership, overhead and 1623 varied fits, peak rise',peak);

// A level row inside the rectangle is higher than the centre and every
// corner. All top vertices are at or below zero, and knot 2 attains it.
const crest=straight();
for (const k of crest.knots) k.point[1]=-6;
crest.knots[2].point[1]=0;
const hill=createCollision(crest), centre=hill.road.column(159,-5).hits[0];
assert(centre.y<0);
for (const x of [156.94,161.06]) for (const z of [-6.04,-3.96]) {
  assert(hill.road.column(x,z).hits[0].y<centre.y);
}
const top=hill.fit(159,centre.y,-5,yaw,centre.owner);
assert.equal(top.status,'clear');
assert.equal(top.highest,0);
assert.equal(top.bottom,.14);
console.log('Interior crest above all four corners and centre passed');
