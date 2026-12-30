// Standalone Node microbenchmark, outside any race or browser run.
import { cpus } from 'node:os';
import { createSurface } from '../js/track-surface.js';
import { createGeometry } from '../js/track-geometry.js';
import { circle } from './curve-fixture.mjs';
import { circuit, flat } from './surface-fixture.mjs';

if (!global.gc) throw Error('run with node --expose-gc');
console.log(process.version,process.platform,cpus()[0].model);
let checksum = 0;

function time(name,count,fn) {
  const times = [];
  for (let b=-5; b<21; b++) {
    const begin = performance.now();
    for (let i=0; i<count; i++) checksum += fn(i);
    const us = 1000*(performance.now()-begin)/count;
    if (b>=0) times.push(us);
  }
  times.sort((a,b)=>a-b);
  console.log(name,21*count,[times[10],times[19],times[20]].map(t=>+t.toFixed(4)));
}

function retained(build) {
  const live = [];
  global.gc();
  const before = process.memoryUsage();
  for (let i=0; i<12; i++) live.push(build());
  global.gc();
  const after = process.memoryUsage();
  console.log('KiB heap / array buffers',...['heapUsed','arrayBuffers'].map(key=>
    Math.round((after[key]-before[key])/live.length/1024)));
  for (const r of live) checksum += r.length ?? r.routes[0].length;
  live.length = 0;
  global.gc();
}

function run(name,data,legacy=false) {
  const build = () => legacy ? createGeometry(data) : createSurface(data);
  const r = build(), info = legacy ? r.routes[0] : r;
  const probes = Array.from({length:512},(_,i)=>info.length*((i*317)%512)/512);
  const out = {};
  console.log(name,info.starts.length-Number(!legacy),r.triangleCount ?? 0,data.tolerance ?? .025);
  time('build',2,()=>legacy ? build().routes[0].length : build().length);
  if (legacy) time('centre',8192,i=>r.sample('main',probes[i%512],out).x);
  else {
    const parameters = probes.map(s=>r.sample(s).u);
    time('centre',8192,i=>r.sample(probes[i%512],0,out).x);
    time('lateral',8192,i=>r.sample(probes[i%512],i%2 ? -.47 : .81,out).y);
    time('guide',8192,i=>r.guideAt(parameters[i%512],out).rx);
    time('station',8192,i=>r.distanceAt(parameters[i%512]));
    time('triangle',8192,i=>r.triangle((i*317)%r.triangleCount,out).ny);
  }
  retained(build);
}
run('A2B flat',circle(),true);
run('spatial flat',flat(circle()));
run('technical',circuit());
run('dense',circuit(128,.005));
console.log('checksum',checksum);
