// Run unchanged in both trees. Independent corner extrema, also used for
// extra probes. Each signed corner has projection A cos(a)+B sin(a).
import assert from 'node:assert/strict';
import { createCollision } from '../js/track-collision.js';
import { straight } from './body-fixture.mjs';

function clearance(z,a,d,dz) {
  let far=0;
  for (const u of [-2.06,2.06]) for (const v of [-1.04,1.04]) {
    function visit(t) {
      if (t>=0 && t<=1) far=Math.max(far,Math.abs(z+5+t*dz+u*Math.cos(a+t*d)+v*Math.sin(a+t*d)));
    }
    visit(0); visit(1);
    if (!d) continue;
    const q=dz/(d*Math.hypot(u,v));
    if (Math.abs(q)>1) continue;
    const phase=Math.atan2(v,u), s=Math.asin(q);
    for (let k=-2;k<=2;k++) {
      visit((phase+s+k*2*Math.PI-a)/d);
      visit((phase+Math.PI-s+k*2*Math.PI-a)/d);
    }
  }
  return 4-far;
}

function dense() {
  const d=straight(), rows=[];
  d.tolerance=.005;
  let x=5, v=.5;
  for (let i=0;i<11;i++) rows.push([i*.5,.5]);
  while (v<80) {
    const next=Math.min(80,v+.14*v*v);
    x+=(v+next)/2;
    v=next;
    rows.push([x,v]);
  }
  for (const k of d.knots) if (k.point[0]>=240) k.point[0]+=2*x-80;
  const mid=160+x, inner=rows.slice(0,-1);
  const all=[...inner.slice(1).reverse().map(([u,s])=>[-u,s]),...inner];
  d.knots.splice(8,0,...all.map(([u,s])=>({...d.knots[8],point:[mid-u,0,5],tangent:[-s,0,0]})));
  d.knots.splice(3,0,...all.map(([u,s])=>({...d.knots[2],point:[mid+u,0,-5],tangent:[s,0,0]})));
  return [d,mid];
}

let seed=32891;
const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
const reach=a=>2.06*Math.abs(Math.cos(a))+1.04*Math.abs(Math.sin(a));
const groups={central:[],steer:[],fixed:[],stationary:[]};
for (const kind of ['central','steer','fixed']) for (let i=0;i<2000;i++) {
  const a=Math.PI/2+(rnd()-.5)*.7, d=kind==='fixed'?0:(rnd()-.5)*.396;
  const s=rnd()<.5?1:-1;
  const z=kind==='central'?-5+(rnd()-.5)*2:-5+s*(4-reach(a)-(.0001+rnd()*.65));
  const dz=(rnd()-.5)*.7, dx=.6+rnd()*.28;
  groups[kind].push({i,z,a,d,dz,dx,gap:clearance(z,a,d,dz)});
}
seed=38819;
for (let i=0;i<1200*9;i++) rnd(); // nine draws per original feasibility/path pair
for (let i=0;i<400;i++) {
  const a=.2+.4*rnd(), b=a+.19*rnd(), z=-1-(2+.8*rnd());
  groups.stationary.push({i,z,a,d:b-a,dz:0,dx:0,gap:clearance(z,a,b-a,0)});
}
const expected={central:[2000,2000],steer:[1596,1517],fixed:[1754,1754],stationary:[265,252]};
let sum=0;
function quantiles(values,ranks) {
  values.sort((a,b)=>a-b);
  return ranks.map(p=>+values[Math.ceil(p*values.length)-1].toFixed(3));
}
function run(name,d,x) {
  const w=createCollision(d), r=w.road, out={};
  console.log(name,r.cells,r.columns);
  const move=p=>w.move(x,0,p.z,p.a,p.owner,x+p.dx,p.z+p.dz,p.a+p.d,out);
  for (const [kind,rows] of Object.entries(groups)) {
    if (name==='dense' && !['steer','fixed'].includes(kind)) continue;
    const clear=[],blocked=[],stops=[],hist={},work={};
    let refined=0;
    for (const p of rows) {
      p.owner=r.column(x,p.z).hits[0].owner;
      const m=move(p), ok=m.status==='clear';
      assert(Math.abs(p.gap)>1e-7);
      (p.gap>0?clear:blocked).push(p);
      if (ok) {
        assert(p.gap>0);
        assert.equal(m.owner,r.column(x+p.dx,p.z+p.dz).hits[0].owner);
        assert.equal(m.bottom,.14);
      } else {
        if (p.gap>0) stops.push([p.i,p.gap,m.status]);
        assert.equal(m.owner,p.owner);
      }
      assert.equal(m.y,0);
      assert.equal(m.safe,+ok);
      const key=(p.gap>0?'free-':'blocked-')+m.status;
      hist[key]=(hist[key]||0)+1;
      refined+=+(m.intervals>1);
      for (const [k,v] of Object.entries({intervals:m.intervals,tests:m.tests,cells:m.visits,
        candidates:m.candidates,support:m.supportCells,trace:m.path.count})) {
        if (v!==undefined) (work[k]??=[]).push(v);
      }
    }
    for (const k in work) work[k]=quantiles(work[k],[.5,.95,1]);
    console.log(kind,JSON.stringify({hist,refined,work,maxGap:Math.max(0,...stops.map(p=>p[1])),
      stops:stops.length<=79?stops:stops.length}));
    assert.equal(clear.length,expected[kind][0]);
    if (process.argv.includes('--gate') && (kind==='fixed'||!process.argv.includes('--fixed'))) {
      assert(clear.length-stops.length>=expected[kind][1]);
    }
    if (process.argv.includes('--gate') || kind==='central') continue;
    for (const [label,set] of [['free',clear],['blocked',blocked],['closest',
      clear.slice().sort((a,b)=>a.gap-b.gap).slice(0,24)]]) {
      const times=[],single=[];
      global.gc();
      for (let batch=-5;batch<21;batch++) {
        const start=performance.now();
        for (let i=0;i<192;i++) sum+=move(set[i%set.length]).safe;
        if (batch>=0) times.push((performance.now()-start)*1000/32);
      }
      for (let i=0;i<2048;i++) {
        const p=set[i%set.length], start=performance.now();
        sum+=move(p).safe;
        single.push((performance.now()-start)*1000);
      }
      console.log(kind,label,quantiles(times,[.5,.95,1]).join('/'),quantiles(single,[.95,.99,1]).join('/'));
    }
  }
}
run('standard',straight(),180);
run('dense',...dense());
console.log('checksum',sum);
