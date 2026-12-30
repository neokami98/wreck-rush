import assert from 'node:assert/strict';
import { cpus,release } from 'node:os';
import { createCollision } from '../js/track-collision.js';
import { eight } from './deck-fixture.mjs';
import { ground } from './body-fixture.mjs';

if (!global.gc) throw Error('use node --expose-gc');
console.log(process.version,process.platform,release(),cpus()[0].model);
let sum=0;
function measure(n,fn) {
  const values=[];
  for (let batch=-5; batch<21; batch++) {
    const before=performance.now();
    for (let i=0; i<n; i++) sum+=fn(i);
    if (batch>=0) values.push((performance.now()-before)*1000/n);
  }
  values.sort((a,b)=>a-b);
  return [10,19,20].map(i=>+values[i].toFixed(3)).join('/');
}
function memory(build) {
  global.gc(); global.gc();
  const before=process.memoryUsage();
  const kept=Array.from({length:5},build);
  global.gc();
  const after=process.memoryUsage();
  for (const w of kept) sum+=w.road.cells;
  return ['heapUsed','arrayBuffers'].map(k=>Math.round((after[k]-before[k])/5120));
}

function run(d) {
  const build=()=>createCollision(d), start=performance.now(), w=build(), r=w.road;
  console.log('cells/facets',r.cells,r.triangleCount,'first ms',+(performance.now()-start).toFixed(3),
    'build us',measure(1,()=>build().road.cells),'heap/buffers KiB',memory(build));
  const acquire={}, fit={}, trace={}, sweep={}, move={}, overlap={};
  for (const zone of ['ordinary','lower']) {
    const inputs=Array.from({length:48},(_,i)=>{
      const s=zone==='ordinary' ? (i+.37)*2 : r.distanceAt(.75*d.knots.length)+i*.2-4.8;
      const a=ground(w,s,.09), b=ground(w,s+(i%2 ? .6 : .88),.09);
      const [x,y,z,yaw,o]=a, [X,,Z,Yaw]=b;
      const bottom=w.fit(...a).bottom, dy=w.fit(...b).bottom-bottom;
      const rise=10*Math.tan(r.guideAt(r.sample(s).u).bank);
      return {x,y,z,yaw,o,X,Z,Yaw,bottom,dx:X-x,dy,dz:Z-z,rise};
    });
    function report(name,fn,out,expected='clear') {
      const totals=[0,0,0,0,0];
      for (const a of inputs) {
        const m=fn(a);
        assert.equal(m,out);
        assert.equal(m.status,expected,name);
        if (name==='rail') assert.equal(m.kind,'rail'); // corner normals can be ambiguous
        if (name==='underside') {
          assert.equal(m.kind,'slab');
          assert.equal(m.region.deck,'upper');
          assert(m.feature==='underside' || m.feature==='ambiguous');
        }
        totals[0]+=m.candidates ?? 0;
        totals[1]+=m.supportCells ?? m.cellsTested ?? 0;
        totals[2]+=m.path?.count ?? m.facesTested ?? (name==='trace' ? m.count : 0);
        totals[3]+=m.contacts ?? 0;
        totals[4]+=m.safe ?? 0;
      }
      const time=measure(192,i=>fn(inputs[i%48]).safe ?? out.count);
      console.log(zone,name,time,totals.map(t=>+(t/48).toFixed(3)).join('/'));
    }
    report('acquire',p=>r.acquire(p.x,p.z,p.y,.1,null,acquire),acquire,'acquired');
    report('fit',p=>w.fit(p.x,p.y,p.z,p.yaw,p.o,fit),fit);
    report('static',p=>w.overlap(p.x,p.bottom,p.z,p.yaw,overlap),overlap);
    report('sweep',p=>w.sweep(p.x,p.bottom,p.z,p.yaw,p.dx,p.dy,p.dz,sweep),sweep);
    report('trace',p=>w.trace(p.x,p.y,p.z,p.o,p.X,p.Z,trace),trace);
    const single=p=>w.move(p.x,p.y,p.z,p.yaw,p.o,p.X,p.Z,p.Yaw,move);
    report('move',single,move);
    const steps=move.path.steps;
    console.log(zone,'six',measure(32,i=>{
      let n=0;
      for (let j=0; j<6; j++) n+=single(inputs[(6*i+j)%48]).safe;
      return n;
    }));
    assert.equal(steps,move.path.steps);
    if (zone==='ordinary') {
      report('rail',p=>w.sweep(p.x,p.bottom,p.z,p.yaw,-10*Math.cos(p.yaw),p.rise,10*Math.sin(p.yaw),sweep),sweep,'hit');
    } else {
      report('underside',p=>w.sweep(p.x,p.bottom,p.z,p.yaw,0,12,0,sweep),sweep,'hit');
      report('16m',p=>w.sweep(p.x,p.bottom,p.z,p.yaw,16,0,0,sweep),sweep,'hit');
      report('turn',p=>w.move(p.x,p.y,p.z,p.yaw,p.o,p.X,p.Z,p.yaw+.19,move),move);
    }
  }
  const wide=createCollision(d,{height:12,halfWidth:5,halfLength:3});
  const worst=i=>wide.sweep(-8+i%4,-6,0,0,16,0,0,sweep);
  assert.equal(worst(0).status,'overlap');
  console.log('embedded 16m',measure(32,i=>worst(i).contacts),worst(0).candidates,sweep.contacts,sweep.safe);
}
run(eight());
run(eight(10,true,128,.005));
console.log('checksum',sum);
