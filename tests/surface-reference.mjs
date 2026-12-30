import assert from 'node:assert/strict';
import { createSurface } from '../js/track-surface.js';
import { createGeometry } from '../js/track-geometry.js';
import { circle } from './curve-fixture.mjs';
import { circuit, flat, knot, open } from './surface-fixture.mjs';

const xyz = p => [p.x,p.y,p.z];
const up = p => [p.nx,p.ny,p.nz];
const norm = v => Math.hypot(...v);
const diff = (a,b) => a.map((x,i)=>x-b[i]);
const dot = (a,b) => a.reduce((s,x,i)=>s+x*b[i],0);
const cross = ([x,y,z],[a,b,c]) => [y*c-z*b,z*a-x*c,x*b-y*a];
const near = (x,y,tol=1e-10) => assert(Math.abs(x-y)<=tol,x+' vs '+y);
const same = (a,b,tol) => near(norm(diff(a,b)),0,tol);
const angle = (a,b) => Math.atan2(norm(cross(a,b)),dot(a,b));

// Construct independent cubic Bernstein controls. Derive the frame from
// heading and pitch, and rotate the level section about the forward axis.
function reference({knots,closed}) {
  const spans = knots.slice(0,closed ? knots.length : -1).map((a,i)=>{
    const b = knots[(i+1)%knots.length];
    const controls = a.point.map((x,j)=>[x,x+a.tangent[j]/3,b.point[j]-b.tangent[j]/3,b.point[j]]);
    return t=>{
      const v = 1-t;
      const centre = controls.map(([a,b,c,d])=>v**3*a+3*v*v*t*b+3*v*t*t*c+t**3*d);
      const d = controls.map(([a,b,c,d])=>3*(v*v*(b-a)+2*v*t*(c-b)+t*t*(d-c)));
      const speed = norm(d), forward = d.map(x=>x/speed);
      const yaw = Math.atan2(d[2],d[0]), pitch = Math.asin(forward[1]);
      const level = [-Math.sin(yaw),0,Math.cos(yaw)];
      const vertical = [-Math.cos(yaw)*Math.sin(pitch),Math.cos(pitch),-Math.sin(yaw)*Math.sin(pitch)];
      const profile = key => (v**3+3*v*v*t)*a[key]+(3*v*t*t+t**3)*b[key];
      const bank = profile('bank'), width = profile('halfWidth');
      const right = level.map((r,j)=>r*Math.cos(bank)+vertical[j]*Math.sin(bank));
      return { centre,forward,right,normal:cross(right,forward),speed,grade:Math.tan(pitch),bank,width,
        point:f=>centre.map((x,j)=>x+f*width*right[j]) };
    };
  });
  return u=>{
    const i = Math.min(Math.floor(u),spans.length-1);
    return spans[i](u-i);
  };
}

function errors() {
  let count=0, worst=0, sum=0;
  return {
    add(x) { count++; worst=Math.max(worst,x); sum+=x*x; },
    stats() { return [count,worst,Math.sqrt(sum/count)]; },
  };
}

function verify(data) {
  const r = createSurface(data), copy = createSurface(structuredClone(data)), exact = reference(data);
  const centre = errors(), edges = errors(), inside = errors(), angles = errors();
  const { starts,parameters,columns } = r;
  assert.deepEqual(copy.starts,starts);
  assert.deepEqual(copy.parameters,parameters);
  assert(r.maxError<=r.tolerance);
  let arc=0, coarse=0, mapping=0, frame=0, maxGrade=0, maxBank=0;
  let peak=-Infinity, trough=Infinity;
  for (let i=0; i<r.cells; i++) {
    const a = starts[i], ds = starts[i+1]-a, u = parameters[i], du = parameters[i+1]-u;
    assert(ds>=.1-1e-10 && ds<=12+1e-10 && du>0);
    near(ds,norm(diff(xyz(r.sample(a)),xyz(r.sample(starts[i+1])))));
    near(r.distanceAt(u),a);
    if (i || data.closed) {
      const l = r.guideAt(u-1e-9), h = r.guideAt(u+1e-9);
      for (const key of Object.keys(l)) near(l[key],h[key],1e-6);
      for (const f of [-1,-.37,0,.73,1]) same(xyz(r.sample(a-1e-8,f)),xyz(r.sample(a+1e-8,f)),1e-6);
    }
    const refs = Array.from({length:65},(_,j)=>exact(u+du*j/64));
    for (let j=0; j<64; j+=2) {
      if (!(j%8)) {
        const t = j/64, s = a+ds*t, p = r.sample(s), ref = refs[j], g = r.guideAt(u+du*t);
        near(p.u,u+du*t);
        near(r.distanceAt(p.u),s,1e-9);
        near(g.grade,ref.grade);
        near(g.bank,ref.bank);
        near(g.halfWidth,ref.width);
        same(xyz(g),ref.centre);
        const T = [g.tx,g.ty,g.tz], R = [g.rx,g.ry,g.rz], N = up(g);
        for (const axis of [T,R,N]) near(norm(axis),1);
        near(dot(T,R),0);
        near(dot(R,N),0);
        near(dot(T,N),0);
        same(cross(R,T),N);
        same(T,ref.forward);
        same(R,ref.right);
        frame = Math.max(frame,angle(T,ref.forward),angle(N,ref.normal),angle(R,ref.right));
        peak = Math.max(peak,g.grade);
        trough = Math.min(trough,g.grade);
        maxGrade = Math.max(maxGrade,Math.abs(g.grade));
        maxBank = Math.max(maxBank,Math.abs(g.bank));
        mapping = Math.max(mapping,Math.abs(arc-s));
        centre.add(norm(diff(xyz(p),ref.centre)));
        for (const f of [-1,1]) {
          const edge = xyz(r.sample(s,f));
          edges.add(norm(diff(edge,ref.point(f))));
          if (!j) same(edge,ref.point(f));
        }
      }
      arc += du*(refs[j].speed+4*refs[j+1].speed+refs[j+2].speed)/192;
      if (!(j%4)) coarse += du*(refs[j].speed+4*refs[j+2].speed+refs[j+4].speed)/96;
    }
    // Each triangle centroid is independently known from its three indices.
    // Probe both sides of every diagonal, including the last-to-first row.
    for (let col=0; col<columns-1; col++) {
      const start = i*columns+col, end = ((i+1)*columns+col)%r.vertexCount;
      for (const second of [false,true]) {
        const face = 2*(i*(columns-1)+col)+Number(second);
        const tri = r.triangle(face);
        const ids = second ? [start,end+1,end] : [start,start+1,end+1];
        assert.deepEqual([tri.a,tri.b,tri.c],ids);
        const [v,w,x] = ids.map(id=>xyz(r.vertex(id)));
        const target = v.map((y,k)=>(y+w[k]+x[k])/3);
        const normal = cross(diff(w,v),diff(x,v));
        same(up(tri),normal.map(n=>n/norm(normal)));
        const t = second ? 2/3 : 1/3, f = 2*(col+1-t)/(columns-1)-1;
        const p = r.sample(a+t*ds,f), ref = exact(u+t*du);
        assert.equal(p.face,face);
        assert.equal(p.cell,i);
        same(xyz(p),target);
        same(up(p),up(tri));
        inside.add(norm(diff(target,ref.point(f))));
        angles.add(angle(up(p),ref.normal));
      }
    }
  }
  for (const direction of [1,-1]) {
    for (let j=0; j<=1000; j++) {
      const s = r.length*(direction===1 ? j : 1000-j)/1000;
      const p = r.sample(s,.31);
      assert.deepEqual(p,copy.sample(s,.31));
      near(r.distanceAt(p.u),p.s,1e-9);
      if (r.closed) same(xyz(p),xyz(r.sample(s-3*r.length,.31)),1e-8);
    }
  }
  for (const metric of [centre,edges,inside]) assert(metric.stats()[1]<=r.maxError+1e-9);
  const deficit = arc-r.length;
  near(arc,coarse,1e-8);
  assert(deficit>=-1e-9 && deficit<.1 && mapping<.1 && angles.stats()[1]<=.28);
  console.log(JSON.stringify({knots:data.knots.length,tol:r.tolerance,cells:r.cells,length:r.length,
    bound:r.maxError,centre:centre.stats(),edges:edges.stats(),inside:inside.stats(),angle:angles.stats(),
    deficit,mapping,frame,maxGrade,maxBank},(_,x)=>typeof x==='number' ? +x.toPrecision(8) : x));
  return { deficit,peak,trough,inside:inside.stats()[1],edge:edges.stats()[1] };
}

const rise = open(knot([0,0,0],[100,15,10],6,.26),knot([100,10,0],[100,0,-10],9,0),
  knot([200,0,0],[100,-15,10],7,-.26),knot([300,-10,0],[100,0,-10],8,0),
  knot([400,0,0],[100,15,10],6,.26));
const rolling = flat(circle(100));
rolling.knots.forEach((k,i)=>{
  k.point[1] = [8,15,8,1][i];
  k.tangent[1] = [12,0,-12,0][i];
  k.bank = [.2,0,-.2,0][i];
});
for (const shape of [rise,rolling,circuit(),circuit(128)]) {
  const a = verify(shape), b = verify({...shape,tolerance:.005});
  assert(a.peak>0 && a.trough<0 && b.deficit<a.deficit && b.edge<a.edge && b.inside<a.inside);
}

const planar = circle(), g = createGeometry(planar), route = g.routes[0];
const spatial = createSurface(flat(planar));
let max = 0;
for (let j=0; j<4096; j++) {
  const u = j/1024, i = route.parameters.findLastIndex(v=>v<=u);
  const t = (u-route.parameters[i])/((route.parameters[i+1] ?? 4)-route.parameters[i]);
  const s = route.starts[i]+t*((route.starts[i+1] ?? route.length)-route.starts[i]);
  const p = g.sample('main',s);
  for (const side of [-1,0,1]) {
    const q = spatial.sample(spatial.distanceAt(u),side);
    near(q.y,0);
    same(up(q),[0,1,0]);
    max = Math.max(max,Math.hypot(q.x-p.x-side*p.halfWidth*p.nx,q.z-p.z-side*p.halfWidth*p.nz));
  }
}
assert(max<.05);
near(spatial.length,route.length,.05);
console.log('Matched flat A2B and spatial cells, length delta, worst difference',
  route.starts.length,spatial.cells,spatial.length-route.length,max);

// Vary barycentric weights independently of the centroid probes. On a
// twisted panel the two triangles disagree with bilinear interpolation.
const shape = circuit(), road = createSurface(shape), ref = reference(shape);
let seed = 9017, twist = 0, worst = 0;
const random = ()=> (seed=Math.imul(1664525,seed)+1013904223>>>0)/2**32;
for (let k=0; k<4096; k++) {
  const i = Math.floor(random()*road.cells), col = Math.floor(random()*(road.columns-1));
  const a = i*road.columns+col, c = (a+road.columns)%road.vertexCount;
  const [A,B,C,D] = [a,a+1,c,c+1].map(id=>xyz(road.vertex(id)));
  const t = random(), f = k%4 ? random() : t;
  const lateral = 2*(col+f)/(road.columns-1)-1;
  const s = road.starts[i]+t*(road.starts[i+1]-road.starts[i]);
  const p = road.sample(s,lateral);
  const target = A.map((x,j)=>{
    const bilinear = (1-t)*((1-f)*x+f*B[j])+t*((1-f)*C[j]+f*D[j]);
    const correction = (Math.min(t,f)-t*f)*(x+D[j]-B[j]-C[j]);
    twist = Math.max(twist,Math.abs(correction));
    return bilinear+correction;
  });
  same(xyz(p),target);
  const expected = ref(road.parameters[i]+t*(road.parameters[i+1]-road.parameters[i]));
  worst = Math.max(worst,norm(diff(target,expected.point(lateral))));
}
assert(worst<=road.maxError && twist>.001);
console.log('Seed 9017 4096 interior/diagonal samples, worst m, peak bilinear component difference m',worst,twist);
