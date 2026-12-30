// Node CPU microbenchmark. Keep the browser closed while measuring.
import { createGeometry } from '../js/track-geometry.js';
import { fixture, ring } from './geometry-fixture.mjs';

let checksum = 0;
function measure(name, count, run) {
  const times = [];
  for (let batch = -5; batch < 21; batch++) {
    const start = performance.now();
    for (let i = 0; i < count; i++) checksum += run(i & 255);
    if (batch >= 0) times.push((performance.now() - start) * 1000 / count);
  }
  times.sort((a,b) => a-b);
  console.log(name, count * times.length, [0,10,19,20].map(i => +times[i].toFixed(3)));
}

console.log(process.version, 'measured calls, min/median/p95/max batch mean in us per call');
for (const data of [fixture(), ring(160,350), ring()]) {
  const g = createGeometry(data);
  console.log(g.routes.length, 'routes', g.routes.reduce((sum,r)=>sum+r.starts.length,0),
    'segments', g.walls.length, 'walls', Math.round(g.routes.reduce((sum,r)=>sum+r.length,0)), 'm');
  measure('build', 3, () => createGeometry(data).walls.length);
  const probes = Array.from({length:256}, (_,i) => {
    const r = g.routes[i%g.routes.length];
    // Interleave exact vertices and interior samples, including on rings
    // where the vertex count is a multiple of the probe count.
    const s = i%4 ? r.length * (((i*137)%256)+.25)/256 : r.starts[(i*137)%r.starts.length];
    const p = g.sample(r.id,s);
    const x = p.x + p.nx*(i%3-1), z = p.z + p.nz*(i%3-1);
    const state = g.acquire(x,z);
    return { x, z, dx: .85*p.tx, dz: .85*p.tz, p, state, unhinted: { id: state.id, px:x, pz:z } };
  });
  const out = {};
  measure('sample', 2048, i => g.sample(probes[i].p.id, probes[i].p.s, out).x);
  measure('nearest', 1024, i => g.nearest(probes[i].x, probes[i].z, out).distance);
  measure('follow without index', 1024, i => {
    const q = probes[i];
    return g.follow(q.unhinted,q.x+q.dx,q.z+q.dz,out).s;
  });
  measure('follow', 1024, i => {
    const q = probes[i];
    return g.follow(q.state,q.x+q.dx,q.z+q.dz,out).s;
  });
  measure('boundary', 512, i => g.boundary(probes[i].x,probes[i].z,2.5,out).clearance);
  measure('sweep', 512, i => {
    const q = probes[i];
    return g.sweep(q.x,q.z,q.dx,q.dz,2.5,out).time;
  });
  measure('cross-rail sweep', 512, i => {
    const q = probes[i];
    return g.sweep(q.x,q.z,7.9*q.p.nx,7.9*q.p.nz,2.5,out).time;
  });
  if (global.gc) {
    global.gc();
    const base = process.memoryUsage().heapUsed;
    const copies = Array.from({length:16}, () => createGeometry(data));
    global.gc();
    console.log('approx retained KiB per build', Math.round((process.memoryUsage().heapUsed-base)/copies.length/1024));
    checksum += copies[0].walls.length;
  }
}
console.log('checksum',checksum.toFixed(3));
