// Node CPU microbenchmark. Keep the browser closed while measuring.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fixture, ring } from './geometry-fixture.mjs';
import { circle, bends, joined } from './curve-fixture.mjs';

// Optional path to an unmodified A2 git archive. Same probes for both
// implementations on schema 2. Only the candidate accepts schema 3.
const baseline = process.argv[2];
const { createGeometry } = await import(baseline ?
  pathToFileURL(resolve(baseline,'js/track-geometry.js')).href : '../js/track-geometry.js');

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
const cases = [fixture(), ring()];
if (!baseline) cases.push(circle(12),joined(),{...bends(),tolerance:.005});
for (const data of cases) {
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
    const w = g.walls[(i*137)%g.walls.length];
    const rx = (w.a.x+w.b.x)/2, rz = (w.a.z+w.b.z)/2;
    if (!g.boundary(rx,rz,2.5).corrected) throw new Error('invalid recovery probe');
    return { x, z, rx, rz, dx: .85*p.tx, dz: .85*p.tz, p, state, unhinted: { id: state.id, px:x, pz:z } };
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
  measure('recovery', 512, i => g.boundary(probes[i].rx,probes[i].rz,2.5,out).x);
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
    copies.length = 0; // Release before the next fixture's pre-build GC.
  }
}
console.log('checksum',checksum.toFixed(3));
