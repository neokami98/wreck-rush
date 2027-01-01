// Run alone with node --expose-gc. One JSON object per line. All times in ms.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import os from 'node:os';
import { createGroundedDriving } from '../js/grounded-driving.js';
import { ground } from './body-fixture.mjs';
import { fixtures, groups, h, record, spawn } from './grounded-stream.mjs';

const now = ()=>performance.now();
const round = v=>Number(v.toFixed(6));
const write = data=>console.log(JSON.stringify(data));
const reverse = process.argv.includes('--reverse');
const warm = 5*52;
assert(global.gc && groups===21*52);
write({start:new Date(),node:process.version,platform:process.platform,os:os.release(),
  arch:process.arch,cpu:os.cpus()[0].model,threads:os.cpus().length,ram:os.totalmem(),
  reverse,warm,groups,dt:h,unit:'ms'});

function stats(values) {
  const sorted = [...values].sort((a,b)=>a-b);
  const percentile = p=>sorted[Math.ceil(values.length*p)-1];
  return {ms:[.5,.95,.99,1].map(p=>round(percentile(p))),
    over:[2,3,4,1000/60].map(t=>sorted.filter(v=>v>t).length),peak:values.indexOf(percentile(1))};
}

function build(name) {
  const data = fixtures[name]();
  global.gc();
  const before = process.memoryUsage();
  const t = now(), d = createGroundedDriving(data), built = now();
  const starts = Array.from({length:6},(_,i)=>ground(d.world,11.23+8*i));
  const begin = now(), actors = spawn(d,starts), ready = now();
  for (let i=0;i<6;i++) {
    const yaw = starts[i][3];
    assert.equal(d.step(actors[i],36*Math.sin(yaw),36*Math.cos(yaw),.1,h),'clear');
  }
  const first = now();
  actors.forEach(d.dispose);
  global.gc();
  const after = process.memoryUsage();
  const kib = key=>round((after[key]-before[key])/1024);
  write({name,build:round(built-t),spawn:round(ready-begin),firstSix:round(first-ready),
    retainedKiB:[kib('heapUsed'),kib('arrayBuffers')]});
  return d;
}

// Precompute real inputs and direct-solver arguments from the verified run.
// Use the same world and exact tokens in both windows. No fit, controller,
// snapshots, assertions, GC, logging or hashing inside a timed region.
function measure(d,name,near) {
  const {starts,rows,totals} = record(d,0,near);
  const {world,step} = d;
  const out = {};
  function run(single,warming) {
    const n = warming ? warm : single ? 2048 : groups;
    const width = single ? 1 : 6, block = single ? 128 : 52;
    const actors = spawn(d,starts);
    const bridge = new Float64Array(n), solver = new Float64Array(n);
    const actual = new Array(n*width), expected = new Array(n*width);
    for (let b=0;b<n;b+=block) {
      for (let k=0;k<2;k++) {
        const adapt = ((b/block+k)%2===0)!==reverse;
        const times = adapt ? bridge : solver;
        for (let j=b;j<b+block;j++) {
          const start = j*width, end = start+width;
          const t = now();
          if (adapt) {
            for (let i=start;i<end;i++) {
              const v = rows[i].intent;
              actual[i] = step(actors[i%6],v[0],v[1],v[2],h);
            }
          } else {
            for (let i=start;i<end;i++) {
              const a = rows[i].args;
              expected[i] = world.move(a[0],a[1],a[2],a[3],a[4],a[5],a[6],a[7],out).status;
            }
          }
          times[j] = now()-t;
        }
      }
      // At each batch boundary compare the committed pose to the next
      // recorded starting point, including through every held tick.
      for (let i=b*width;i<(b+block)*width;i++) {
        assert.equal(actual[i],rows[i].status);
        assert.equal(expected[i],rows[i].status);
      }
      for (let i=0;i<6;i++) {
        const p = d.snapshot(actors[i]);
        const next = (b+block)*width, row = rows[next+(i-next%6+6)%6];
        if (row) {
          const a = row.args;
          assert.equal(p.owner,a[4]);
          assert.deepEqual([p.x,p.groundY,p.z,p.yaw],a.slice(0,4));
        }
      }
    }
    actors.forEach(d.dispose);
    if (warming) return;
    const summary = {name,near,kind:single?'single':'six',n,bridge:stats(bridge),solver:stats(solver)};
    if (!single) {
      const means = values=>Array.from({length:21},(_,i)=>
        values.subarray(i*block,(i+1)*block).reduce((a,b)=>a+b,0)/block);
      const a = means(bridge), s = means(solver);
      summary.batchBridge = stats(a);
      summary.batchSolver = stats(s);
      summary.pairedDelta = stats(a.map((v,i)=>v-s[i]));
      summary.means = [a.map(round),s.map(round)];
    }
    write(summary);
    write({name,near,raw:summary.kind,bridge:Array.from(bridge,round),solver:Array.from(solver,round)});
  }
  write({name,near,totals});
  global.gc();
  run(false,true);
  run(false,false);
  run(true,false);
}

for (const name of reverse ? ['dense','ordinary'] : ['ordinary','dense']) {
  const d = build(name);
  for (const near of reverse ? [true,false] : [false,true]) measure(d,name,near);
}
write({end:new Date()});
