import assert from 'node:assert/strict';
import { createSurface } from '../js/track-surface.js';
import { circuit, knot, open } from './surface-fixture.mjs';

const near = (a,b,eps=1e-10) => assert(Math.abs(a-b)<=eps, a+' vs '+b);
const xyz = p => [p.x,p.y,p.z];
const delta = (a,b) => a.map((x,i) => x-b[i]);
const dot = (a,b) => a.reduce((s,x,i) => s+x*b[i],0);
const cross = ([x,y,z],[a,b,c]) => [y*c-z*b,z*a-x*c,x*b-y*a];

for (const grade of [0,.15,-.15]) {
  for (const bank of [0,Math.PI/12,-Math.PI/12]) {
    const d = [100,100*grade,0];
    const road = createSurface(open(knot([0,0,0],d,6,bank),knot(d,d,6,bank)));
    near(road.length,Math.hypot(...d));
    const g = road.guideAt(.5);
    near(g.grade,grade);
    near(g.bank,bank);
    near(g.ry,Math.sin(bank)/Math.hypot(1,grade));
    near(g.rz,Math.cos(bank));
    near(g.rx,-grade*g.ry);
    near(road.sample(-1).x,0);
    near(road.sample(road.length+1).x,100);
    near(road.distanceAt(2),road.length);
    near(road.guideAt(-1).x,0);
    for (const side of [-1,0,1]) {
      const p = road.sample(road.length/2,side);
      near(p.z,side*6*g.rz);
      near(p.y,50*grade+side*6*g.ry);
      near(p.x,50+side*6*g.rx);
    }
  }
}

const data = circuit(), road = createSurface(data);
assert.equal(road.vertexCount,road.cells*road.columns);
assert.equal(road.triangleCount,road.cells*4*(road.columns-1)/2);
for (const turns of [-9,-3,-1,0,1,3,9]) {
  assert.deepEqual(road.sample(road.length*turns),road.sample(0));
  assert.deepEqual(road.guideAt(data.knots.length*turns),road.guideAt(0));
  near(road.distanceAt(data.knots.length*turns),0);
}
near(road.sample(-.25).s,road.length-.25);
const out = {};
for (const method of ['vertex','triangle','guideAt']) assert.equal(road[method](0,out),out);
assert.equal(road.sample(0,0,out),out);
for (const value of [NaN,Infinity,'0',null]) {
  for (const method of ['sample','guideAt','vertex','triangle','distanceAt']) {
    assert.throws(()=>road[method](value),RangeError);
  }
}
for (const value of [-1.01,1.01,NaN]) assert.throws(()=>road.sample(0,value),RangeError);
assert.throws(()=>road.vertex(road.vertexCount),RangeError);
assert.throws(()=>road.triangle(-1),RangeError);
const before = road.guideAt(.2);
data.knots[0].point[0] = 999;
assert.deepEqual(road.guideAt(.2),before);
assert.throws(()=>road.starts[0]=1,TypeError);

for (let i=0; i<road.triangleCount; i++) {
  const f = road.triangle(i);
  const [a,b,c] = [f.a,f.b,f.c].map(j=>xyz(road.vertex(j)));
  const n = cross(delta(b,a),delta(c,a));
  assert(n[1]>0);
  near(dot(n,[f.nx,f.ny,f.nz])/Math.hypot(...n),1);
}
console.log('Spatial guide, open endpoints, wraps, reuse and winding passed',
  road.length,road.cells,road.triangleCount,road.maxError);
