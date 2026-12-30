import assert from 'node:assert/strict';
import { createCollision } from '../js/track-collision.js';
import { eight } from './deck-fixture.mjs';
import { straight, ground } from './body-fixture.mjs';

const world=createCollision(straight()), {road,sweep,trace,move}=world;
const yaw=Math.PI/2, owner=road.column(165,-5).hits[0].owner;
const near=(a,b)=>assert(Math.abs(a-b)<1e-10,a+' vs '+b);
const out={};
for (const [y,z,dy,dz,feature,t,ny,nz] of [
  [.2,-5,0,8,'rail',2.96/8,0,-1],
  [.2,-5,0,-8,'rail',2.96/8,0,1],
  [.2,-13,0,8,'rail',2.96/8,0,-1],
  [3,-5,-6,0,'top',.5,1,0],
  [-4,-5,8,0,'underside',2.2/8,-1,0],
  [-.45,-13,0,8,'side',2.96/8,0,-1],
]) {
  assert.equal(world.overlap(165,y,z,yaw).status,'clear');
  assert.equal(sweep(165,y,z,yaw,0,dy,dz,out),out);
  assert.equal(out.status,'hit');
  assert.equal(out.feature,feature);
  near(out.time,t); near(out.ny,ny); near(out.nz,nz);
  assert(out.safe<t && t-out.safe<1e-7);
  assert.notEqual(world.overlap(165,y+dy*out.safe,z+dz*out.safe,yaw).status,'overlap');
}
assert.equal(sweep(165,.2,-5,yaw,0,0,2.96-1e-6).status,'clear');
near(sweep(165,.2,-5,yaw,0,0,2.96).time,1);
assert.equal(sweep(165,.2,-5,yaw,0,0,2.96+1e-6).status,'hit');
assert.equal(sweep(165,.2,-2.04,yaw,0,0,0).status,'touch');
assert.equal(sweep(165,.2,-2.04,yaw,0,0,.1).safe,0);
assert.equal(sweep(165,.2,-2.04,yaw,0,0,-.1).status,'clear');
assert.equal(sweep(165,.2,-2.04,yaw,16,0,0).status,'clear');
assert.equal(sweep(165,0,-5,yaw,16,0,0).status,'clear');
assert.equal(sweep(165,0,-5,yaw,0,1,0).initial,'touch');
assert.equal(sweep(165,-.1,-5,yaw,0,1,0).status,'overlap');
assert.equal(sweep(165,.2,-2.04001,yaw,12,0,2e-5).status,'hit');
assert.equal(sweep(165,.2,-2.04001,yaw,12,0,1e-6).status,'clear');
for (const x of [NaN,16.001,'1',Infinity]) {
  assert.throws(()=>sweep(165,.2,-5,yaw,x,0,0),RangeError);
}
assert.throws(()=>move(165,0,-5,0,owner,166,-5,.21),RangeError);
assert.throws(()=>trace(165,0,-5,owner,182,-5),RangeError);
assert.throws(()=>trace(165,0,-5,{...owner},165,-5),TypeError);
for (const z of [-9,-8.5,-5,-1]) {
  const token=road.column(165,z).hits[0].owner;
  for (const x of [165,160,181]) assert.equal(trace(165,0,z,token,x,z).status,'clear');
}
assert.equal(trace(165,0,-5,owner,166,-1+2e-15).status,'off-road');
assert.equal(move(165,0,-5,yaw,owner,176,-2.1,yaw).status,'clear');
const stop=move(165,0,-5,yaw,owner,176,-2,yaw);
assert.equal(stop.status,'boundary');
assert.equal(stop.safe,0); assert.equal(stop.owner,owner);
assert.equal(move(165,0,-5,yaw,stop.owner,176,-3,yaw).status,'clear');

// Both ends clear, maximum rotated corner projection at the midpoint.
const angle=Math.atan2(1.04,2.06), z=-1-Math.hypot(1.04,2.06)+.004;
for (const sign of [-1,1]) assert.equal(world.fit(165,0,z,angle+sign*.09,owner).status,'clear');
assert.equal(world.overlap(165,.14,z,angle).status,'overlap');
assert.equal(move(165,0,z,angle-.09,owner,165,z,angle+.09).status,'possible');

const w=createCollision(eight()), r=w.road;
const count=Math.ceil(r.length/2.5);
let steps=0, ties=0;
for (const dir of [1,-1]) {
  const p=ground(w,0);
  let token=p[4], [x,y,z,a]=p;
  for (let j=1; j<=count; j++) {
    const [u,v,b,angle,expected]=ground(w,dir*r.length*(j/count),.3*Math.sin(4*Math.PI*j/count));
    const m=w.move(x,y,z,a,token,u,b,angle,out);
    assert.equal(m.status,'clear');
    assert.equal(m.owner,expected); near(m.y,v);
    assert.equal(m.safe,1);
    steps+=m.path.count;
    x=u; y=m.y; z=b; a=angle; token=m.owner;
  }
  for (const j of [0,4,8]) for (let i=0; i<r.cells; i++) {
    const a=r.vertex(i*9+j), b=r.vertex((i+r.cells+dir)%r.cells*9+j);
    const token=r.acquire(a.x,a.z,a.y,1e-8).hit.owner;
    const m=w.trace(a.x,a.y,a.z,token,b.x,b.z);
    assert.equal(m.status,'clear');
    assert.equal(m.owner.cell,(i+r.cells+dir)%r.cells);
    ties++;
  }
}
const p=ground(w,-4,.999), q=ground(w,4,.999);
const invalid=w.trace(...p.slice(0,3),p[4],q[0],q[2]);
assert.equal(invalid.status,'off-road');
assert(invalid.covered<.1 && invalid.covered>0 && invalid.owner===p[4]);
for (const hit of r.column(0,0).hits) {
  const m=w.move(0,hit.y,0,0,hit.owner,3,0,0);
  assert.equal(m.status,'clear');
  assert.equal(m.owner.deck,hit.owner.deck);
}
const ceiling=w.sweep(0,-4,0,0,0,10,0);
assert.equal(ceiling.feature,'underside');
assert.equal(ceiling.region.deck,'upper');
console.log('Sweeps, atomic turns, two laps',2*count,'segments',steps,'facet intervals',ties,'exact edge traces');

const incline=straight();
for (const k of incline.knots) {
  k.point[1]=.1*(k.point[0]-180);
  k.tangent[1]=.1*k.tangent[0];
}
const hill=createCollision(incline);
const slope=hill.sweep(180,3,-5,yaw,0,-6,0);
near(slope.time,(3-.206)/6);
near(slope.nx,-.1/Math.sqrt(1.01));
near(slope.ny,1/Math.sqrt(1.01));
assert.equal(hill.overlap(180,.206,-5,yaw).status,'touch');
near(hill.fit(180,0,-5,yaw,hill.road.column(180,-5).hits[0].owner).bottom,.14+.1*(2.06+1e-8));
const opposed=createCollision(straight(),{halfWidth:4}).overlap(165,.2,-5,yaw);
assert.equal(opposed.contacts,2);
assert.equal(opposed.side,-1);
assert.equal(sweep(165,.2,-2.04,yaw,0,0,.2).entering,true);
assert.equal(sweep(165,.2,-2.04,yaw,0,0,-.2).entering,false);
assert.equal(sweep(165,.2,-5,yaw,0,0,2.96-1e-9).status,'possible');
assert.equal(sweep(165,.2,-5,yaw,0,0,2.96+1e-9).status,'hit');
assert.equal(sweep(165,1.1,-5,yaw,0,0,-8).status,'clear');
assert.equal(sweep(165,1.1-1e-6,-5,yaw,0,0,-8).status,'hit');
console.log('Analytical incline, opposing rails and tolerance controls passed');

for (const tiny of [Number.MIN_VALUE,1e-320,1e-20]) {
  for (const sign of [-1,1]) {
    const m=sweep(165,.2,-2.040000001,yaw,0,0,tiny*sign);
    assert.equal(m.status,'touch');
    assert.equal(m.safe,0);
    assert.equal(m.entering,false);
  }
}
const tall=createCollision(eight(),{height:9.2});
const lower=tall.road.acquire(0,0,-5,.01).hit.owner;
const embedded=tall.move(0,-5,0,0,lower,1,0,0);
assert.equal(embedded.owner,lower);
assert.equal(embedded.status,'overlap');
assert.equal(embedded.initial,'overlap');
assert.equal(embedded.region.deck,'upper');
assert.equal(embedded.time,0);
assert.equal(embedded.safe,0);
console.log('Subnormal displacements and embedded move diagnostics passed');
