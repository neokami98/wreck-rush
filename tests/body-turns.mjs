import assert from 'node:assert/strict';
import { createCollision } from '../js/track-collision.js';
import { straight, ground } from './body-fixture.mjs';
import { eight } from './deck-fixture.mjs';

// A corner on either rail has displacement c + slope*t + R*cos(a+d*t-phi).
// Evaluate both ends and all local maxima (negative second derivative).
const R=Math.hypot(1.04,2.06);
function gap(z,a,d,dz) {
  let far=0;
  for (const sign of [-1,1]) for (const u of [-2.06,2.06]) for (const v of [-1.04,1.04]) {
    const phase=a-Math.atan2(v,u);
    const value=t=>sign*(z+t*dz)+R*Math.cos(phase+d*t);
    far=Math.max(far,value(0),value(1));
    if (!d || Math.abs(dz)>R*Math.abs(d)) continue;
    const angle=Math.asin(sign*dz/(R*d));
    for (let k=-2;k<=2;k++) {
      const t=(angle+2*Math.PI*k-phase)/d;
      if (t>0 && t<1) far=Math.max(far,value(t));
    }
  }
  return 4-far;
}

const out={path:{steps:[]}}, path=out.path, steps=path.steps;
function check(w,args,status) {
  const m=w.move(...args,out);
  assert.equal(m,out);
  assert.equal(m.path,path);
  assert.equal(m.path.steps,steps);
  if (status) assert.equal(m.status,status);
  assert(m.intervals<=31 && m.tests<=8064 && m.visits<=33*64+1);
  if (m.status==='clear') {
    const [,,,,,x,z,a]=args;
    assert.equal(m.safe,1);
    assert.equal(m.owner,path.owner);
    assert.equal(m.y,path.y);
    assert.equal(m.bottom,w.fit(x,m.y,z,a,m.owner).bottom);
  } else {
    assert.equal(m.safe,0);
    assert.equal(m.y,args[1]);
    assert.equal(m.owner,args[4]);
    if (m.intervals && ['possible','budget'].includes(m.status) && args[3]!==args[7]) {
      assert.equal(m.time,null);
      assert.equal(m.feature,'ambiguous');
      assert.deepEqual([m.nx,m.ny,m.nz],[null,null,null]);
    }
  }
  return m;
}

let seed=734021;
const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
let clear=0,blocked=0,accepted=0,peak=0;
const stops={};
for (const [angle,mirror,X,Z] of [[0,1,0,0],[.72,-1,9650,9600],[-1.65,1,-9550,9630],[2.68,-1,-9500,-9600]]) {
  const c=Math.cos(angle), s=Math.sin(angle);
  const rotate=(x,z)=>[mirror*x*c+z*s,-mirror*x*s+z*c];
  const point=(x,z)=>{ const [u,v]=rotate(x,z); return [X+u,Z+v]; };
  const data=straight();
  for (const k of data.knots) {
    const [x,z]=point(k.point[0],k.point[2]), [dx,dz]=rotate(k.tangent[0],k.tangent[2]);
    k.point=[x,0,z]; k.tangent=[dx,0,dz];
  }
  const w=createCollision(data);
  for (let i=0;i<750;i++) {
    const a=(random()-.5)*6, d=i%3 ? .398*(random()-.5) : 0;
    const z=(i%2?1:-1)*(gap(0,a,0,0)+.9*(random()-.85));
    const dz=i%7 ? (random()-.5)*1.6 : 0, dx=i%7 ? (random()-.5)*30 : 0;
    const margin=gap(z,a,d,dz);
    const [x0,z0]=point(200,z-5), [x1,z1]=point(200+dx,z+dz-5);
    const o=w.road.column(x0,z0).hits[0].owner;
    const m=check(w,[x0,0,z0,angle+mirror*a,o,x1,z1,angle+mirror*(a+d)]);
    assert(Math.abs(margin)>1e-7);
    if (margin<0) {
      blocked++;
      assert.notEqual(m.status,'clear');
    } else {
      clear++;
      if (m.status==='clear') {
        accepted++;
        assert.equal(m.owner,w.road.column(x1,z1).hits[0].owner);
      } else {
        assert(d);
        stops[m.status]=(stops[m.status]||0)+1;
        peak=Math.max(peak,margin);
      }
    }
  }
}
console.log('Seed 734021', {clear,blocked,accepted,stops,peak});
assert(clear>1000 && blocked>500 && accepted>=.95*clear);

const w=createCollision(straight()), owner=w.road.column(180,-5).hits[0].owner;
const flat=(z,a,b,dx=0,dz=0)=>[180,0,z,a,owner,180+dx,z+dz,b];
for (const sign of [-1,1]) {
  check(w,flat(-5,0,sign*.2,16*sign),'clear');
  check(w,flat(-5,sign*6.24,-sign*.03,-16*sign),'clear');
  check(w,flat(-5,sign*.04,sign*.04,0,sign*1.7),'clear');
  const yaw=Math.PI/2;
  for (const e of [-1e-6,-1e-9,0,1e-9,1e-6]) {
    check(w,flat(-5,yaw,yaw,1,sign*(2.96+e)),e===-1e-6?'clear':'boundary');
  }
}
for (const bad of [.20001,Infinity,NaN,7]) assert.throws(()=>w.move(...flat(-5,0,bad)),RangeError);
assert.throws(()=>w.move(...flat(-5,0,0,16.001)),RangeError);
assert.throws(()=>w.move(180,0,-5,0,{...owner},181,-5,0),TypeError);
assert.throws(()=>createCollision({...straight(),schemaVersion:4}),TypeError);

// Rotation through maximum reach. Both end poses clear, with and without translation.
const theta=Math.atan2(1.04,2.06);
for (const e of [-1e-9,0,1e-9,.004]) for (const dx of [0,12,-12]) {
  const args=flat(-1-R+e,theta-.09,theta+.09,dx);
  assert.equal(w.fit(...args.slice(0,5)).status,'clear');
  assert.equal(w.road.column(args[5],args[6]).count,1);
  assert.equal(w.fit(args[5],0,args[6],args[7],w.road.column(args[5],args[6]).hits[0].owner).status,'clear');
  assert.notEqual(check(w,args).status,'clear');
}

const dense=createCollision(eight(10,true,128,.005));
function arc(f) {
  const p=ground(dense,60,f), q=ground(dense,69,f);
  return [...p,q[0],q[2],p[3]+.19];
}
const cases=[
  [w,flat(-3.31,.38,.57),'possible',29],
  [w,flat(-3.32,.38,.57),'budget',31],
  [dense,arc(.745),'budget',11]
];
for (const [world,args,status,n] of cases) {
  const first=world.move(...args);
  for (let i=0;i<3;i++) {
    const m=check(world,args,status);
    assert.equal(m.intervals,n);
    for (const k of ['tests','candidates','visits','supportCells','intervals']) assert.equal(m[k],first[k]);
    check(world,world===w?flat(-3.33,.38,.57):arc(.74),'clear');
    check(world,world===w?flat(-2,.38,.57):arc(.76),'boundary');
  }
  console.log(status,n,first.candidates,first.tests,first.visits);
}

const near=(a,b)=>assert(Math.abs(a-b)<1e-9,[a,b].join(' vs '));
for (const bank of [0,.17,-.17]) {
  const d=straight();
  for (const k of d.knots) {
    k.bank=bank;
    if (!bank) {
      k.point[1]=.1*(k.point[0]-180);
      k.tangent[1]=.1*k.tangent[0];
    }
  }
  const hill=createCollision(d);
  for (const sign of [-1,1]) {
    const x=180+sign*7,z=-5+sign*.6, a=Math.PI/2;
    const y=bank ? sign*.6*Math.tan(bank) : sign*.7;
    const p=hill.road.column(x,z).hits[0], q=hill.road.column(360-x,-10-z).hits[0];
    near(p.y,y); near(q.y,-y);
    const m=check(hill,[x,y,z,a,p.owner,q.x,q.z,a],'clear');
    const rise=.14+(bank ? (1.04+1e-8)*Math.abs(Math.tan(bank)) : .1*(2.06+1e-8));
    near(m.bottom,rise-y);
    assert.equal(m.owner,q.owner);
    for (const step of path.steps.slice(0,path.count)) near(step.y,y*(1-2*step.t));
    if (!bank) assert.throws(()=>hill.move(x,y,z,a,p.owner,x+16,z,a),RangeError);
  }
}

// X=160 is a physical row at Y=0. Both fitted bottoms below zero
// put that row inside the box as its centre crosses, independent of yaw.
const crest=straight();
for (const k of crest.knots) k.point[1]=-11;
crest.knots[2].point[1]=0;
const hill=createCollision(crest);
for (const x of [152,167.9]) for (const d of [0,.15]) {
  const a=Math.PI/2, p=hill.road.column(x,-5).hits[0], q=hill.road.column(319.9-x,-5).hits[0];
  for (const g of [p,q]) {
    const fit=hill.fit(g.x,g.y,g.z,g===p?a:a+d,g.owner);
    assert.equal(fit.status,'clear');
    assert(fit.bottom<0 && fit.bottom>-1.3);
  }
  const m=check(hill,[p.x,p.y,p.z,a,p.owner,q.x,q.z,a+d]);
  assert.notEqual(m.status,'clear');
  assert.equal(path.status,'clear');
  if (!d) {
    assert.equal(m.kind,'slab');
    assert.equal(m.status,'hit');
    assert(m.time>0 && m.time<1);
  }
}

for (const height of [1.3,9.5]) {
  const crossing=createCollision(eight(10,false),{height}), r=crossing.road;
  for (const i of [6,18]) for (const sign of [-1,1]) {
    const s=r.distanceAt(i), p=ground(crossing,s-sign*4), q=ground(crossing,s+sign*4);
    const m=check(crossing,[...p,q[0],q[2],q[3]],height>9 && i===18?'overlap':'clear');
    if (m.safe) assert.equal(m.owner,q[4]);
    else assert.equal(m.region.deck,'upper');
    assert.equal(m.owner.deck,i===6?'upper':'lower');
  }
  const [upper,lower]=r.column(0,0).hits;
  assert.throws(()=>crossing.move(0,lower.y,0,0,upper.owner,1,1,0),TypeError);
}
console.log('Incline, banks, interior slab hits and both decks passed');
