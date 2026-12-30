// Independent feasibility reference. A point in a prism projects to
// A+u(B-A)+v(C-A), with vertical interval [Y-down,Y+up]. Intersect
// that interval with the moving box and bound its two local coordinates.
// Enumerate vertices of this bounded 3-variable polytope to minimize t.
import assert from 'node:assert/strict';
import { createCollision } from '../js/track-collision.js';
import { obstacles } from '../js/maps/body-obstacles.js';
import { eight } from './deck-fixture.mjs';
import { flat } from './surface-fixture.mjs';
import { circle } from './curve-fixture.mjs';
import { straight,ground } from './body-fixture.mjs';

let seed=38819;
const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
const near=(x,y,tol=1e-8)=>assert(Math.abs(x-y)<tol,x+' vs '+y);
function det(a,b,c) {
  return a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]);
}
function entry({a,b,c,down,up},[x,y,z,yaw,dx,dy,dz]) {
  const sn=Math.sin(yaw), cs=Math.cos(yaw);
  const planes=[[-1,0,0,0],[0,-1,0,0],[1,1,0,1],[0,0,-1,0],[0,0,1,1]];
  function bound(p,q,r,s,lo,hi) {
    planes.push([q-p,r-p,-s,hi-p],[p-q,p-r,s,p-lo]);
  }
  const f=p=>sn*(p.x-x)+cs*(p.z-z), w=p=>cs*(p.x-x)-sn*(p.z-z);
  bound(f(a),f(b),f(c),dx*sn+dz*cs,-2.06,2.06);
  bound(w(a),w(b),w(c),dx*cs-dz*sn,-1.04,1.04);
  bound(a.y-y,b.y-y,c.y-y,dy,-up,1.3+down);
  let first=Infinity;
  for (let i=0; i<planes.length; i++) for (let j=0; j<i; j++) for (let k=0; k<j; k++) {
    const p=planes[i], q=planes[j], r=planes[k], d=det(p,q,r);
    if (Math.abs(d)<1e-13) continue;
    const u=[p[0],q[0],r[0]], v=[p[1],q[1],r[1]], h=[p[3],q[3],r[3]];
    const t=det(u,v,h)/d;
    if (t>=first || t< -1e-10 || t>1+1e-10) continue;
    const w=[p[2],q[2],r[2]], m=det(h,v,w)/d, n=det(u,h,w)/d;
    if (planes.every(p=>p[0]*m+p[1]*n+p[2]*t<=p[3]+1e-10)) first=Math.max(0,t);
  }
  return first;
}

function geometry(road) {
  const shapes=[], points=Array.from({length:road.vertexCount},(_,i)=>road.vertex(i));
  function add(a,b,c,down,up) {
    const x=[a.x,b.x,c.x], y=[a.y,b.y,c.y], z=[a.z,b.z,c.z];
    shapes.push({a,b,c,id:shapes.length,down,up,
      x0:Math.min(...x),x1:Math.max(...x),z0:Math.min(...z),z1:Math.max(...z),
      y0:Math.min(...y)-down,y1:Math.max(...y)+up});
  }
  for (let i=0; i<road.triangleCount; i++) {
    const f=road.triangle(i);
    add(points[f.a],points[f.b],points[f.c],.5,0);
  }
  for (let i=0; i<road.cells; i++) for (const j of [0,road.columns-1]) {
    const a=points[i*road.columns+j], b=points[(i+1)%road.cells*road.columns+j];
    add(a,b,b,0,1.1);
  }
  return shapes;
}

const stats={tests:0,scanned:0,candidates:0,clear:0,embedded:0,hit:0,ambiguous:0,
  worstTime:0,widest:0,valid:0,off:0,intervals:0,worstY:0};
function verify(world,index,shapes,args) {
  const [x,y,z,yaw,dx,dy,dz]=args, cos=Math.cos(yaw), sin=Math.sin(yaw);
  const xs=[], zs=[];
  for (const t of [0,1]) for (const f of [-2.06,2.06]) for (const r of [-1.04,1.04]) {
    xs.push(x+t*dx+f*sin+r*cos); zs.push(z+t*dz+f*cos-r*sin);
  }
  const x0=Math.min(...xs)-1e-8, x1=Math.max(...xs)+1e-8;
  const z0=Math.min(...zs)-1e-8, z1=Math.max(...zs)+1e-8;
  const y0=Math.min(y,y+dy)-1e-8, y1=Math.max(y,y+dy)+1.3+1e-8;
  const all=shapes.filter(p=>p.x0<=x1 && p.x1>=x0 && p.z0<=z1 && p.z1>=z0 && p.y0<=y1 && p.y1>=y0);
  stats.tests++; stats.scanned+=shapes.length; stats.candidates+=all.length;
  const m=world.sweep(...args), out={};
  const ids=index.candidates({x,y,z,cos,sin,w:1.04,l:2.06,h:1.3,dx,dy,dz},out);
  assert.deepEqual(Array.from(ids.slice(0,out.candidates).sort()),all.map(p=>p.id));
  assert.equal(m.candidates,all.length);
  assert.deepEqual(m,world.sweep(...args));
  const times=all.map(p=>entry(p,args)), first=Math.min(...times);
  if (!Number.isFinite(first)) {
    stats.clear++;
    assert.equal(m.status,'clear');
    return;
  }
  assert(m.safe<=first+1e-11);
  near(m.time,first);
  near(times[all.findIndex(p=>p.id===m.id)],first);
  stats.worstTime=Math.max(stats.worstTime,Math.abs(m.time-first));
  stats.widest=Math.max(stats.widest,m.time-m.safe);
  if (!first) {
    stats.embedded++;
    assert.equal(m.status,'overlap');
    return;
  }
  stats.hit++;
  assert.equal(m.status,'hit');
  const stop=[x+dx*m.safe,y+dy*m.safe,z+dz*m.safe,yaw,0,0,0];
  assert(all.every(p=>entry(p,stop)===Infinity));
  if (m.feature==='ambiguous') {
    stats.ambiguous++;
    assert.equal(m.nx,null);
    return;
  }
  const {a,b,c}=shapes[m.id];
  near(Math.hypot(m.nx,m.ny,m.nz),1);
  assert(m.nx*dx+m.ny*dy+m.nz*dz<0);
  if (m.feature==='rail' || m.feature==='side') {
    near(m.ny,0);
    const q=m.feature==='rail' ? a : m.side===1 ? b : a;
    near((c.x-q.x)*m.nx+(c.z-q.z)*m.nz,0);
  } else {
    assert.equal(m.feature,m.ny>0 ? 'top' : 'underside');
    for (const q of [b,c]) near((q.x-a.x)*m.nx+(q.y-a.y)*m.ny+(q.z-a.z)*m.nz,0);
  }
}

// Clip a whole line independently to every projected triangle. Seed
// non-ties, order the intervals, follow matching heights at each break.
function referencePath(world,shapes,[x,y,z,,owner],X,Z) {
  const dx=X-x, dz=Z-z, intervals=[];
  for (const p of shapes) {
    if (p.up || p.x1<Math.min(x,X) || p.x0>Math.max(x,X) || p.z1<Math.min(z,Z) || p.z0>Math.max(z,Z)) continue;
    const {a,b,c}=p, ux=b.x-a.x, uz=b.z-a.z, vx=c.x-a.x, vz=c.z-a.z;
    const d=ux*vz-uz*vx;
    const u=((x-a.x)*vz-(z-a.z)*vx)/d, du=(dx*vz-dz*vx)/d;
    const v=(ux*(z-a.z)-uz*(x-a.x))/d, dv=(ux*dz-uz*dx)/d;
    let lo=0, hi=1;
    for (const [start,rate] of [[u,du],[v,dv],[1-u-v,-du-dv]]) {
      if (rate>0) lo=Math.max(lo,-start/rate);
      else if (rate<0) hi=Math.min(hi,-start/rate);
      else if (start<0) hi=-1;
    }
    if (hi<=lo) continue;
    const height=t=>a.y+(b.y-a.y)*(u+du*t)+(c.y-a.y)*(v+dv*t);
    intervals.push({lo,hi,id:p.id,y0:height(lo),y1:height(hi)});
  }
  const path=world.trace(x,y,z,owner,X,Z);
  let t=0, i=0;
  for (const f of intervals.sort((a,b)=>a.lo-b.lo)) {
    if (Math.abs(f.lo-t)>1e-9 || Math.abs(f.y0-y)>1e-8) continue;
    const step=path.steps[i++];
    assert.equal(step.face,f.id);
    near(step.t,f.hi); near(step.y,f.y1);
    stats.intervals++;
    stats.worstY=Math.max(stats.worstY,Math.abs(step.y-f.y1));
    t=f.hi; y=f.y1;
  }
  assert.equal(i,path.count);
  if (t===1) {
    stats.valid++;
    assert.equal(path.status,'clear');
    assert.equal(path.owner,world.road.acquire(X,Z,y,1e-7).hit.owner);
  } else {
    stats.off++;
    assert.equal(path.status,'off-road');
    assert.equal(path.owner,owner);
    assert.equal(path.safe,0);
  }
}

const mirror=eight();
for (const k of mirror.knots) {
  k.point[0]=9800-k.point[0]; k.point[2]-=9800;
  k.tangent[0]*=-1; k.bank*=-1;
}
for (const d of [straight(),eight(),mirror,eight(10,true,128,.005)]) {
  const w=createCollision(d), r=w.road, shapes=geometry(r), index=obstacles(r,w.config);
  for (let i=0; i<300; i++) {
    const s=i%3 || !r.crossings.length ? rnd()*r.length :
      r.distanceAt(r.parameters.at(-1)*(i%2 ? .25 : .75))+rnd()*18-9;
    const g=ground(w,s,1.999*rnd()-.9995), [x,y,z]=g;
    const args=[x,y+10*rnd()-4,z,6*rnd()-3,12*rnd()-6,16*rnd()-8,12*rnd()-6];
    if (i%5===0) args.fill(0,4);
    verify(w,index,shapes,args);
    referencePath(w,shapes,g,x+20*rnd()-10,z+20*rnd()-10);
  }
}
assert(stats.hit>100 && stats.embedded>50 && stats.valid>500 && stats.off>100);
console.log('Independent feasibility, candidate sets and interval paths, seed 38819',stats);

const dense={...flat(circle(9,4)),schemaVersion:5,crossings:[],tolerance:.005};
const full=createCollision(dense,{halfWidth:5,halfLength:3});
for (let i=0; i<2; i++) {
  const m=full.sweep(9,-.2,-8,0,0,0,16);
  assert.equal(m.status,'budget'); assert.equal(m.candidates,2048); assert.equal(m.safe,0);
  assert.equal(full.sweep(9,1.2,0,0,0,0,1).status,'clear');
  assert.equal(full.sweep(9,1,0,0,0,0,1).status,'overlap');
}
console.log('Candidate saturation and scratch recovery passed');

// Exact support of the rotating rectangle on the straight positive rail.
// Extremum is at an endpoint or the angle of the diagonal.
const turns=createCollision(straight()), token=turns.road.column(180,-5).hits[0].owner;
const theta=Math.atan2(1.04,2.06), reach=a=>2.06*Math.cos(a)+1.04*Math.sin(a);
let trueBlock=0, conservative=0, accepted=0;
for (let i=0; i<400; i++) {
  const a=.2+.4*rnd(), b=a+.19*rnd(), gap=2+.8*rnd(), z=-1-gap;
  const blocked=reach(Math.max(a,Math.min(theta,b)))>=gap;
  const m=turns.move(180,0,z,a,token,180,z,b);
  if (blocked) {
    assert.notEqual(m.status,'clear');
    trueBlock++;
  } else if (m.status!=='clear') conservative++;
  else accepted++;
}
assert(trueBlock && conservative && accepted);
console.log('Yaw true blocked, conservative rejections, accepted',trueBlock,conservative,accepted);

// Near-collinear diagonal crossings still need accurate interval lengths.
// Integer line intersections in a common 2^-100 metre unit on this fixture.
const shallow=createCollision(eight()), road=shallow.road;
const exact=v=>BigInt(v*2**100);
const diff=(p,q)=>[exact(p.x)-exact(q.x),exact(p.z)-exact(q.z)];
const cross=([x,z],[u,v])=>x*v-z*u;
let shallowCount=0, maxFraction=0, maxHeight=0;
for (let i=0; i<road.triangleCount; i+=2) {
  const f=road.triangle(i), a=road.vertex(f.a), b=road.vertex(f.c);
  const point=(t,offset)=>({x:a.x+t*(b.x-a.x)+offset,y:a.y+t*(b.y-a.y),z:a.z+t*(b.z-a.z)});
  const p=point(.2,1e-13), q=point(.8,-1e-13);
  const ab=diff(b,a), pq=diff(q,p), pa=diff(a,p), denominator=cross(pq,ab);
  if (!denominator) continue;
  const t=Number(cross(pa,ab))/Number(denominator);
  if (!(t>0 && t<1)) continue;
  const y=a.y+(b.y-a.y)*Number(cross(pa,pq))/Number(denominator);
  const token=road.acquire(p.x,p.z,p.y,1e-8).hit.owner;
  const path=shallow.trace(p.x,p.y,p.z,token,q.x,q.z);
  assert.equal(path.status,'clear');
  assert.equal(path.count,2);
  maxFraction=Math.max(maxFraction,Math.abs(path.steps[0].t-t));
  maxHeight=Math.max(maxHeight,Math.abs(path.steps[0].y-y));
  shallowCount++;
}
assert(shallowCount>3500 && maxFraction<1e-9 && maxHeight<1e-9);
console.log('Shallow crossings, maximum t and height errors',shallowCount,maxFraction,maxHeight);

// A long chord on this tight, finely tessellated arc stays on the road,
// but exhausts the walk. An initial edge tie may consume one iteration.
for (const x of [5.01,5.5,6,7,8,9]) for (const dir of [1,-1]) {
  const o=full.road.column(x,-8*dir).hits[0].owner;
  const path=full.trace(x,0,-8*dir,o,x,8*dir);
  assert.equal(path.status,'budget');
  assert(path.count<=128 && path.covered>0 && path.covered<1);
  assert.equal(path.safe,0);
  assert.equal(path.owner,o);
  let owner=o;
  for (let k=-8; k<8; k+=4) {
    const segment=full.trace(x,0,k*dir,owner,x,(k+4)*dir);
    assert.equal(segment.status,'clear');
    owner=segment.owner;
  }
  assert.equal(owner,full.road.column(x,8*dir).hits[0].owner);
}
console.log('12 dense walk budget stops and 48 accepted subdivisions');
