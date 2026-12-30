import assert from 'node:assert/strict';
import { createSurface } from '../js/track-surface.js';
import { validateProjection } from '../js/maps/surface-topology.js';
import { createGeometry } from '../js/track-geometry.js';
import { createTrackRegistry } from '../js/maps/registry.js';
import neon from '../js/maps/neon-loop.js';
import { fixture } from './geometry-fixture.mjs';
import { bends, circle } from './curve-fixture.mjs';
import { circuit, flat, knot, open } from './surface-fixture.mjs';

let rejected = 0;
function reject(data,pattern=TypeError) {
  assert.throws(()=>createSurface(data),pattern);
  rejected++;
}
for (const edit of [
  a=>a.schemaVersion=3, a=>a.closed=1, a=>a.knots=[], a=>a.knots.length=129,
  a=>delete a.knots[1], a=>a.knots[1]=null, a=>a.knots[1].point.push(1),
  a=>a.knots[1].tangent=[], a=>a.knots[0].point[1]=Infinity, a=>a.knots[0].tangent[1]=NaN,
  a=>a.knots[0].bank=NaN, a=>a.knots[1].halfWidth=Infinity, a=>a.knots[1].halfWidth=3.49,
  a=>a.knots[1].halfWidth=16.1, a=>a.knots[0].bank=.35, a=>a.knots[0].bank=Math.PI,
  a=>a.knots[0].point[0]=10001, a=>a.knots[0].tangent[2]=-10001, a=>a.knots[0].point[0]=10000,
  a=>a.knots[0].tangent=[.01,30,0], a=>a.knots[0].tangent=[0,0,0],
  a=>a.knots.push(a.knots[0]), a=>a.knots[2].point=a.knots[1].point,
  a=>a.tolerance=.00499, a=>a.tolerance=.041, a=>a.tolerance=NaN,
  a=>a.branches=[], a=>a.layer=1, a=>a.knots[1].jump=true, a=>a.knots[1].point.deck=2,
  a=>Object.defineProperty(a,'hidden',{value:true}),
]) {
  const a = circuit();
  edit(a);
  reject(a);
}
for (const old of [neon,fixture(),circle()]) {
  const changed = structuredClone(old);
  (changed.main ?? changed.track).bank = .1;
  const factory = old===neon ? d=>createTrackRegistry([d]) : createGeometry;
  assert.throws(()=>factory(changed),TypeError);
  assert.throws(()=>factory(circuit()),TypeError);
  reject(old);
}

const line = (length,rise=0,w=7,bank=0) => open(
  knot([0,0,0],[length,0,0]),knot([length,rise,0],[length,0,0],w,bank));
reject(line(100,18),/grade/); // horizontal at both endpoints
reject(line(24,0,7,.30),/bank rate/);
reject(line(50,0,12.1),/taper/);
reject(open(knot([0,0,0],[30,0,0]),knot([10,0,0],[30,0,0])),/horizontal speed/);
reject(open(knot([0,0,0],[100,0,0]),knot([20,0,0],[-100,0,0])));
reject(flat(circle(6,7)),/curvature or offset/);
const many = Array.from({length:128},(_,i)=>knot([i*60,0,0],[60,0,0],12,i%2 ? .29 : -.29));
reject({...open(...many),tolerance:.005},/4096/);
reject(open(knot([-9000,0,-9000],[9000,0,9000]),knot([9000,0,9000],[9000,0,9000])),/20 km/);
createSurface(line(100,16.6));
createSurface(line(26,0,7,.31));
createSurface(line(50,0,11.99));
createSurface(flat(circle(12,3.5)));
createSurface(circuit(128,.005));

for (const h of [0,16]) {
  reject(open(knot([-180,0,-180],[360,0,360]),knot([180,0,180],[360,0,360]),
    knot([-180,h,180],[360,0,-360]),knot([180,h,-180],[360,0,-360])),/touch or overlap/);
}
for (const gap of [.05,1e-7,0,-.5]) {
  const data = flat(bends(gap));
  data.knots[9].tangent[0] = -85;
  if (gap>.001) createSurface(data);
  else reject(data,/touch or overlap/);
}

// Exercise the actual projection guard even for folds caught by earlier bounds.
const section = (x,r=5) => ({centre:[x,0,0],offset:[0,0,r]});
for (const bad of [section(4),section(12,-5),section(10.01)]) {
  assert.throws(()=>validateProjection([section(0),section(10),bad],false),/folded/);
}

const bankRoll = d => open(knot([0,0,0],[d,0,0],16,-.34),knot([d,0,0],[d,0,0],16,.34));
createSurface(bankRoll(59));
reject(bankRoll(57),/facet angle/);
reject(open(knot([0,0,0],[.1,0,0]),knot([.09,0,0],[.1,0,0])),/short knot/);
reject(open(knot([0,0,0],[100,25.000001,0]),knot([100,10,0],[100,0,0])),/depth 14/);
reject(open(knot([0,0,0],[60,0,30]),knot([20,0,0],[60,0,30])),/curvature/);
console.log('Limits, projection, old schema boundaries and',rejected,'invalid surfaces passed');

// Independent interval projection on both polygons' edge normals and X/Z.
// No box culling, directed half-space decisions or production vector helpers.
function intersects(a,b) {
  const axes = [[1,0],[0,1]];
  for (const poly of [a,b]) {
    poly.forEach(([x,z],i)=>{
      const [u,v] = poly[(i+1)%4];
      axes.push([v-z,x-u]);
    });
  }
  return axes.every(([u,v])=>{
    const project = ([x,z])=>x*u+z*v;
    const p = a.map(project), q = b.map(project);
    return Math.max(Math.min(...p)-Math.max(...q),Math.min(...q)-Math.max(...p))<=1e-6*Math.hypot(u,v);
  });
}
let seed = 4613, valid = 0;
const random = () => (seed=Math.imul(1664525,seed)+1013904223>>>0)/2**32;
for (let run=0; run<100; run++) {
  const start = random()*6, radius = 20+random()*80, sweep = 4+random()*4;
  const strip = Array.from({length:25},(_,i)=>{
    const t = start+i*sweep/24, x = Math.cos(t), z = Math.sin(t), w = 4+random()*6;
    return {centre:[x*radius,i,z*radius],offset:[-x*w,0,-z*w]};
  });
  const pairs = strip.map(({centre:c,offset:r})=>[-1,1].map(sign=>[c[0]+sign*r[0],c[2]+sign*r[2]]));
  const cells = pairs.slice(1).map(([l,r],i)=>[pairs[i][0],l,r,pairs[i][1]]);
  const conflict = cells.some((a,i)=>cells.slice(i+2).some(b=>intersects(a,b)));
  if (conflict) assert.throws(()=>validateProjection(strip,false),/touch or overlap/);
  else {
    validateProjection(strip,false);
    valid++;
  }
}
assert(valid>30 && valid<80);
console.log('Seed 4613 exhaustive projection parity',valid,'clear',100-valid,'overlapping');
