import assert from 'node:assert/strict';
import { createGeometry } from '../js/track-geometry.js';
import { joined, knot } from './curve-fixture.mjs';

const close = (a,b,t=1e-8) => assert.ok(Math.abs(a-b)<=t, a+' vs '+b);
let seed = 7721;
const random = () => (seed = Math.imul(1664525,seed)+1013904223 >>> 0)/2**32;
const sub = (a,b) => [a[0]-b[0],a[1]-b[1]];
const cross = (a,b) => a[0]*b[1]-a[1]*b[0];
const at = (p,d,t) => [p[0]+t*d[0],p[1]+t*d[1]];
const segment = (a,b) => ({ a,b,d:sub(b,a) });
function distance([x,z],{a,d}) {
  const u = x-a[0], v = z-a[1];
  const t = Math.min(1,Math.max(0,(u*d[0]+v*d[1])/(d[0]**2+d[1]**2)));
  return Math.sqrt((u-d[0]*t)**2+(v-d[1]*t)**2);
}

// Reconstruct whole outlines from public sections only. Ray parity on the
// closed rings or capped branch, independent of convex cell occupancy.
function outline(g,r) {
  const pts = r.starts.map(s=>g.sample(r.id,s));
  if (!r.closed) pts.push(g.sample(r.id,r.length));
  const left = pts.map(p=>[p.leftX,p.leftZ]), right = pts.map(p=>[p.rightX,p.rightZ]);
  const loop = v => v.map((p,i)=>segment(p,v[(i+1)%v.length]));
  return r.closed ? loop(left).concat(loop(right)) : loop(left.concat(right.reverse()));
}
function inside([x,z],lines) {
  let odd = false;
  for (const {a,b,d} of lines) {
    if ((a[1]>z)!==(b[1]>z) && x<a[0]+(z-a[1])*d[0]/d[1]) odd = !odd;
  }
  return odd;
}
// Split at every intersection. Classify each piece by midpoint, without
// knowing the side, attachment range, number or order of crossings.
function exposed(lines,other) {
  const out = [];
  for (const {a,d} of lines) {
    const ts = [0,1];
    for (const e of other) {
      const v = sub(e.a,a), den = cross(d,e.d);
      if (!den) continue;
      const t = cross(v,e.d)/den, u = cross(v,d)/den;
      if (t>0 && t<1 && u>=0 && u<=1) ts.push(t);
    }
    ts.sort((a,b)=>a-b);
    for (let j=1;j<ts.length;j++) {
      if (!inside(at(a,d,(ts[j-1]+ts[j])/2),other)) {
        out.push(segment(at(a,d,ts[j-1]),at(a,d,ts[j])));
      }
    }
  }
  return out;
}

// Distance to a segment is convex along the move. Minimise by ternary
// search then bisect to first penetration. No quadratic or rail normals.
function first(p,d,r,rails) {
  let best = Infinity;
  for (const e of rails) {
    if (distance(p,e)>8+r) continue;
    const gap = t=>distance(at(p,d,t),e)-r;
    let lo=0, hi=1;
    for (let j=0;j<64;j++) {
      const a=(2*lo+hi)/3, b=(lo+2*hi)/3;
      if (gap(a)<gap(b)) hi=b;
      else lo=a;
    }
    if (gap(hi)>=0) continue;
    lo=0;
    for (let j=0;j<40;j++) {
      const mid=(lo+hi)/2;
      if (gap(mid)<0) hi=mid;
      else lo=mid;
    }
    best=Math.min(best,hi);
  }
  return best;
}

let steps=0, hits=0, worst=0, recovered=0, tips=0, maxStep=0;
for (const rise of [0,23,65]) {
  const data=joined(rise), g=createGeometry(data), [main,r]=g.routes;
  assert.deepEqual(createGeometry(data).walls,g.walls);
  close(r.entry,120); close(r.exit,main.starts[main.parameters.indexOf(4)]);
  const a=outline(g,main), b=outline(g,r);
  const rails=exposed(a,b).concat(exposed(b,a));
  assert.equal(g.walls.length,rails.length);
  for (const w of g.walls) {
    const mid=[(w.a.x+w.b.x)/2,(w.a.z+w.b.z)/2];
    assert.ok(rails.some(e=>distance(mid,e)<1e-8));
    const tip = g.walls.find(e=>e.id!==w.id && (e.a===w.b || e.b===w.b));
    if (w.id!=='main' || !tip) continue;
    const dx=w.nx+tip.nx, dz=w.nz+tip.nz, len=Math.hypot(dx,dz);
    const x=w.b.x+3*dx/len, z=w.b.z+3*dz/len;
    const h=g.sweep(x,z,-5*dx/len,-5*dz/len,2.5);
    assert.ok(h.hit && !h.invalidStart);
    close(h.time,.1); close(h.cx,w.b.x); close(h.cz,w.b.z);
    tips++;
  }

  for (const sign of [-1,1]) for (const offset of [-1,0,1]) {
    let state;
    const changes=[];
    for (let t=-12;t<r.length+12;t+=.25) {
      const s=sign===1?t:r.length-t;
      const p=s<0 ? g.sample('main',r.entry+s) : s>r.length ?
        g.sample('main',r.exit+s-r.length) : g.sample(r.id,s);
      const lateral=offset*Math.min(1,Math.abs(s)/4,Math.abs(r.length-s)/4);
      const x=p.x+lateral*p.nx,z=p.z+lateral*p.nz;
      if (!state) { state=g.acquire(x,z); continue; }
      const prev=state;
      state=g.follow(prev,x,z);
      assert.ok(state && !g.sweep(prev.px,prev.pz,x-prev.px,z-prev.pz,2.5).hit);
      const full=g.follow({id:prev.id,px:prev.px,pz:prev.pz},x,z);
      close(state.s,full.s); close(state.anchor,full.anchor);
      const delta=(state.anchor-prev.anchor)*sign;
      assert.ok(delta>0 && delta<.6,[rise,sign,s,offset,delta].join(' '));
      maxStep=Math.max(maxStep,delta);
      if (state.id!==prev.id) changes.push(state.id);
      else assert.ok((state.s-prev.s)*sign>=-1e-8);
      if (inside([x,z],a) && inside([x,z],b)) {
        assert.equal(state.id,prev.id);
        close(state.anchor,g.acquire(x,z).anchor);
      }
      if (state.id===r.id && s>=0 && s<=r.length) close(state.s,s);
      close(g.follow(state,x,z).anchor,state.anchor);
      steps++;
    }
    assert.deepEqual(changes,[r.id,'main']);
  }
  for (let i=0;i<1000;i++) {
    const p=[(i%2?110:310)+random()*125,random()*48-11];
    const on=inside(p,a)||inside(p,b);
    const radius=.25+2.25*random(), c=g.boundary(...p,radius);
    assert.equal(c.inside,on);
    assert.equal(!!g.acquire(...p),on);
    let min=Infinity;
    for (const e of rails) min=Math.min(min,distance(p,e));
    close(c.clearance,(on?min:-min)-radius);
    if (!c.fits) {
      assert.ok(c.corrected && g.boundary(c.x,c.z,radius).fits);
      assert.ok(g.acquire(c.x,c.z) && !('anchor' in c));
      recovered++;
    }
    const q=g.sample(i%3?'spur':'main',i%3 ? (i%2?0:r.length-100)+random()*100 :
      (i%2?r.entry:r.exit-100)+random()*100);
    const angle=random()*Math.PI*2, d=[7.99*Math.sin(angle),7.99*Math.cos(angle)];
    const hit=g.sweep(q.x,q.z,...d,radius), t=first([q.x,q.z],d,radius,rails);
    assert.equal(hit.hit,Number.isFinite(t));
    if (hit.hit) {
      close(hit.time,t); close(hit.clearance,0); hits++;
      worst=Math.max(worst,Math.abs(hit.time-t));
    }
  }
  console.log('rise/main/branch/walls',rise,main.starts.length,r.starts.length,rails.length);
}
assert.ok(hits>500 && recovered>500 && tips>=6);
console.log({steps,maxStep,hits,worst,recovered,tips});

function reject(edit,re) {
  const d=joined(); edit(d.branches[0],d);
  const before=structuredClone(d);
  assert.throws(()=>createGeometry(d),re);
  assert.deepEqual(d,before);
}
reject(b=>b.reach=20,/overlap/);
reject(b=>b.reach=120,/lap/);
reject(b=>b.entry=0,/connected/);
reject(b=>b.exit=1,/connected/);
function reverse(b) {
  for (const k of b.knots.reverse()) k.tangent=k.tangent.map(x=>-x);
}
reject(reverse,/connected/);
reject(b=>{ reverse(b); b.entry=4; b.exit=1; },/ordered/);
reject((b,d)=>{
  d.main.knots.push(d.main.knots.shift());
  d.main.halfWidth.push(d.main.halfWidth.shift());
  b.entry=0; b.exit=3;
},/ordered/);
reject(b=>b.knots[0].tangent=[-100,0],/curvature|backward/);
reject(b=>b.knots[0].tangent=[0,0],/degenerate/);
reject(b=>b.knots[0].point[1]=1,/connected/);
reject(b=>b.halfWidth=9,/cap|touching/);
reject(b=>b.knots[1].layer=1,/point and tangent/);
reject(b=>{ b.knots.splice(2,0,knot(270,4,50,0)); b.halfWidth=4; },/overlap/);
reject((b,d)=>d.branches.push({...b,id:'extra'}),/spans/);
assert.throws(()=>createGeometry({...joined(0),branches:[{...joined(0).branches[0],halfWidth:7}]}),/touching/);
console.log('Disconnected, seam, reversed, degenerate, touching and undeclared joins rejected');
