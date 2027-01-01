// Run alone. All timings in ms. No forced GC, observers or logging inside windows.
import assert from 'node:assert/strict';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { DrivingIntent } from '../js/driving-intent.js';
import { createGroundedDriving } from '../js/grounded-driving.js';
import { fixtures } from './grounded-stream.mjs';
import { TimedCar, seed, h, stateOf } from './intent-oracle.mjs';
import { stream, groups, digest } from './intent-stream.mjs';
import { bridgeRows } from './intent-bridge.mjs';

const reverse = process.argv.includes('--reverse'), warm = 260, block = 52;
const now = ()=>performance.now();
const round = v=>+v.toFixed(6);
const write = obj=>console.log(JSON.stringify(obj));
const six = fn=>Array.from({length:6},fn);
const thresholds = [.25,.5,2,4,1000/60];
function summary(raw) {
  const a = [...raw].sort((x,y)=>x-y);
  return {n:a.length,ms:[.5,.95,.99,1].map(p=>round(a[Math.ceil(p*a.length)-1])),
    over:thresholds.map(v=>a.filter(x=>x>v).length),peak:raw.indexOf(a.at(-1))};
}
function means(raw,count) {
  return Array.from({length:raw.length/count},(_,i)=>
    raw.slice(i*count,(i+1)*count).reduce((a,b)=>a+b,0)/count);
}
function describe(raw,width) {
  const result = summary(raw);
  if (width===6) for (const k of [2,8]) result['sum'+k] = summary(means(raw,k).map(v=>v*k));
  return result;
}
function run(name,paths,width,test) {
  const size = 6/width, raw = [[],[]];
  for (let b=-warm;b<groups;b+=block) {
    for (let k=0;k<2;k++) {
      const path = (Math.abs(b/block)+k+Number(reverse))%2;
      const times = raw[path];
      for (let j=0;j<block*size;j++) {
        const offset = (b<0 ? b+warm : b)*6+j*width;
        const elapsed = test(offset,width,path);
        if (b>=0) times.push(elapsed);
      }
    }
  }
  const batches = raw.map(a=>means(a,block*size));
  const delta = batches[0].map((v,i)=>v-batches[1][i]);
  write({name,width,paths,stats:raw.map(a=>describe(a,width)),pairedDelta:summary(delta),
    blockMeans:batches.map(a=>a.map(round))});
  write({name,width,raw:raw.map(a=>a.map(round))});
}

function dynamics(name,rows) {
  const calcs = six(()=>new DrivingIntent()), cars = six(()=>new TimedCar());
  const codes = new Array(6);
  function test(offset,n,path) {
    if (path===1) for (let i=0;i<n;i++) seed(cars[i],rows[offset+i]);
    const begin = now();
    if (path===0) {
      for (let i=0;i<n;i++) {
        const r = rows[offset+i];
        codes[i] = calcs[i].compute(r.state,r.input,h,r.context);
      }
    } else {
      for (let i=0;i<n;i++) cars[i].step(h,rows[offset+i].input);
    }
    const elapsed = now()-begin;
    for (let i=0;i<n;i++) {
      const r = rows[offset+i], v = r.expected;
      if (path===0) {
        assert.equal(codes[i],'staged');
        assert.deepEqual(calcs[i].result,v);
      } else {
        assert.deepEqual(stateOf(cars[i]),v.next);
        assert.equal(cars[i].x,r.x+v.vx*h);
        assert.equal(cars[i].z,r.z+v.vz*h);
      }
    }
    return elapsed;
  }
  write({name,captured:digest(rows)});
  for (const n of [6,1]) run(name,['stage','legacyPrefix'],n,test);
}

function bridge(name,mixed) {
  const data = fixtures[name](), t = now(), d = createGroundedDriving(data);
  const build = now()-t;
  const {rows,totals} = bridgeRows(d,mixed);
  write({name,build,proof:totals.digest,outcomes:totals.statuses,extra:totals.supplement.statuses});
  const calcs = six(()=>new DrivingIntent()), codes = new Array(6);
  const actors = six(()=>d.createActor()), counts = six(()=>0);
  function test(offset,n,path) {
    for (let i=0;i<n;i++) assert.equal(d.relocate(actors[i],...rows[offset+i].start),'relocated');
    const begin = now();
    for (let i=0;i<n;i++) {
      const r = rows[offset+i].source;
      let v = r.expected;
      if (path===0) {
        calcs[i].compute(r.state,r.input,h,r.context);
        v = calcs[i].result;
      }
      codes[i] = d.step(actors[i],v.vx,v.vz,v.yawRate,h);
    }
    const elapsed = now()-begin;
    for (let i=0;i<n;i++) {
      const r = rows[offset+i];
      if (path===0) assert.deepEqual(calcs[i].result,r.source.expected);
      assert.equal(codes[i],r.status);
      const p = d.snapshot(actors[i]);
      assert.equal(p.owner,r.q.owner);
      assert.deepEqual(p,{...r.q,tick:++counts[i]});
    }
    return elapsed;
  }
  run(name,['stage+adapter','adapter'],6,test);
  actors.forEach(a=>d.dispose(a));
}

write({start:new Date(),node:process.version,os:os.release(),arch:process.arch,cpu:os.cpus()[0].model,
  threads:os.cpus().length,ram:os.totalmem(),reverse,warm,groups,block,h,thresholds,unit:'ms'});
const sample = stateOf(new TimedCar()), input = {steer:.5,brake:false};
const t0 = now(), first = six(()=>new DrivingIntent()), t1 = now();
for (let i=0;i<6;i++) first[i].compute(sample,input,h);
const t2 = now();
for (const c of first) assert.equal(c.status,'staged');
const init = [];
for (let j=0;j<groups;j++) {
  const t = now(), buffers = six(()=>new DrivingIntent());
  init.push(now()-t);
  for (const c of buffers) assert.equal(c.status,'empty');
}
write({firstSixInit:t1-t0,firstSixStage:t2-t1,initSix:summary(init),rawInit:init.map(round)});
const captures = {};
for (const mixed of reverse?[true,false]:[false,true]) {
  const {rows,stats} = stream(mixed), name = mixed?'mixed':'ordinary';
  captures[name] = rows;
  write({trace:name,digest:stats.digest,classes:stats.classes.all});
  dynamics(name,rows);
}
for (const name of reverse?['dense','ordinary']:['ordinary','dense']) bridge(name,captures.mixed);
write({end:new Date()});
