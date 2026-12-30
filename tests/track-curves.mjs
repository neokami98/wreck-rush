import assert from 'node:assert/strict';
import { createGeometry } from '../js/track-geometry.js';
import { circle, bends } from './curve-fixture.mjs';

const close = (a,b,eps=1e-8) => assert.ok(Math.abs(a-b) <= eps, a+' vs '+b);

// Independent Hermite power basis. Integrate speed with composite Simpson
// quadrature instead of adding chords. Compare at the same authored parameter.
function exact({knots,halfWidth}, u) {
  const i = Math.floor(u), j = (i+1)%knots.length, t = u-i;
  const a = knots[i%knots.length], b = knots[j];
  function axis(k) {
    const p = a.point[k], h = b.point[k]-p, d = a.tangent[k], e = b.tangent[k];
    const c = 3*h-2*d-e, f = d+e-2*h;
    return [p+t*(d+t*(c+t*f)), d+t*(2*c+t*3*f)];
  }
  const [x,dx] = axis(0), [z,dz] = axis(1), v = Math.hypot(dx,dz);
  const w = Array.isArray(halfWidth) ? halfWidth[i%knots.length]*(1-t)+halfWidth[j]*t : halfWidth;
  return { x,z,v,w, tx:dx/v, tz:dz/v };
}

function verify(data) {
  const original = structuredClone(data), g = createGeometry(data), [r] = g.routes;
  const { starts,parameters,length } = r;
  assert.deepEqual(data,original);
  assert.deepEqual(createGeometry(data).walls,g.walls);
  assert.deepEqual(g.sample('main',length),g.sample('main',0));
  assert.deepEqual(g.sample('main',-1),g.sample('main',length-1));
  let arc = 0, centre = 0, edge = 0, angle = 0, mapping = 0;
  for (let i=0; i<starts.length; i++) {
    const s = starts[i], ds = (starts[i+1] ?? length)-s;
    const u = parameters[i], du = (parameters[i+1] ?? data.main.knots.length)-u;
    const at = t => exact(data.main,u+t*du);
    const prev = g.sample('main',s-1e-8), here = g.sample('main',s);
    close(prev.tx,here.tx,1e-7); close(prev.tz,here.tz,1e-7);
    for (let j=0; j<16; j++) {
      const t = j/16, p = g.sample('main',s+t*ds), a = at(t);
      mapping = Math.max(mapping,Math.abs(arc-p.s));
      arc += du*(a.v+4*at(t+1/32).v+at(t+1/16).v)/96;
      centre = Math.max(centre,Math.hypot(a.x-p.x,a.z-p.z));
      angle = Math.max(angle,Math.abs(Math.atan2(p.tx*a.tz-p.tz*a.tx,p.tx*a.tx+p.tz*a.tz)));
      close(Math.hypot(p.tx,p.tz),1);
      for (const sign of [-1,1]) {
        const x = sign<0 ? p.leftX : p.rightX, z = sign<0 ? p.leftZ : p.rightZ;
        close(x,p.x+sign*p.nx*p.halfWidth); close(z,p.z+sign*p.nz*p.halfWidth);
        edge = Math.max(edge,Math.hypot(x-a.x+sign*a.w*a.tz,z-a.z-sign*a.w*a.tx));
        if (j===8) {
          close(g.boundary(x,z).clearance,0);
          const state = g.acquire(x,z);
          close(state.s,p.s);
          const h = g.sweep(p.x,p.z,sign*p.nx*7.99,sign*p.nz*7.99,2.5);
          assert.ok(h.hit && !h.invalidStart && h.time*7.99 <= p.halfWidth-2.5+1e-8);
          close(h.clearance,0);
        }
      }
      if (!j) close(g.nearest(p.x,p.z).distance,0);
    }
  }
  const tolerance = data.tolerance ?? .025;
  assert.ok(Math.max(centre,edge) <= tolerance && angle < .002);
  assert.ok(arc-length >= -1e-9 && mapping < .1 && arc-length < .1);
  for (const dir of [-1,1]) {
    let state;
    const offset = Array.isArray(data.main.halfWidth) ? 1 : 2;
    for (let j=0; j<=Math.ceil(length*3); j++) {
      const p = g.sample('main',dir*j/3), x = p.x+offset*p.nx, z = p.z+offset*p.nz;
      if (state) {
        const full = g.follow({ id:'main', px:state.px, pz:state.pz },x,z);
        assert.ok(!g.sweep(state.px,state.pz,x-state.px,z-state.pz,2.5).hit);
        state = g.follow(state,x,z,state);
        close(state.s,full.s);
      } else state = g.acquire(x,z);
      close(state.s,p.s); close(state.lateral,offset);
    }
  }
  console.log(starts.length,'cells, tolerance/centre/edge/angle(rad)/arc deficit/map max',
    [tolerance,centre,edge,angle,arc-length,mapping].map(n=>+n.toFixed(8)));
  return { centre,edge,loss:arc-length };
}
for (const data of [circle(),circle(12),bends()]) {
  const a = verify(data), b = verify({...data,tolerance:.005});
  assert.ok(b.centre < a.centre && b.edge < a.edge && b.loss < a.loss);
}

const g = createGeometry(bends());
assert.ok(g.sweep(160,-2.3,.1,0,2.5).invalidStart);
assert.equal(g.acquire(160,0),null);
assert.equal(g.follow(g.acquire(160,-.4),160,.4),null);
for (const dir of [-1,1]) {
  const h = g.sweep(160,-dir*3,0,dir*6,2.5);
  assert.ok(h.hit && !h.invalidStart && g.boundary(160,dir*3,2.5).fits);
  close(h.time,.2/6,1e-5);
}
for (const edit of [
  d=>d.tolerance=null, d=>d.tolerance=.001, d=>d.main.points=[], d=>d.main.bank=0,
  d=>d.main.knots[0].height=0, d=>d.main.knots[0].point.push(0),
  d=>d.main.knots[1].tangent=[0,0], d=>d.main.knots[1].tangent[0]=Infinity,
  d=>d.main.knots[1].point[0]=NaN, d=>d.main.knots.length=129,
  d=>d.main.halfWidth=[7,7], d=>d.main.knots[1].point=d.main.knots[0].point,
]) {
  const d = circle(); edit(d); assert.throws(()=>createGeometry(d),TypeError);
}
assert.throws(()=>createGeometry(circle(6)),/curvature/);
assert.throws(()=>createGeometry(bends(-.1)),/overlaps/);
assert.throws(()=>createGeometry({...circle(5000), tolerance:.005}),/2048/);
console.log('Smooth strip convergence, forward/reverse, gap sweeps and rejection passed');
