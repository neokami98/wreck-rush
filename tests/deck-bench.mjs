import assert from 'node:assert/strict';
import { cpus, release } from 'node:os';
import { createSurface } from '../js/track-surface.js';
import { createDeckSurface } from '../js/track-decks.js';
import { circuit } from './surface-fixture.mjs';
import { crowded, eight } from './deck-fixture.mjs';

if (!global.gc) throw Error('run with node --expose-gc');
console.log(process.version,process.platform,release(),cpus()[0].model);
let checksum = 0;
function measure(n,fn) {
  const times = [];
  for (let batch=-5; batch<21; batch++) {
    const before = performance.now();
    for (let i=0; i<n; i++) checksum += fn(i);
    if (batch>=0) times.push((performance.now()-before)*1000/n);
  }
  times.sort((a,b)=>a-b);
  return [10,19,20].map(i=>+times[i].toFixed(3));
}
function memory(build) {
  global.gc();
  global.gc();
  const before = process.memoryUsage();
  const live = Array.from({length:12},build);
  global.gc();
  const after = process.memoryUsage();
  for (const road of live) checksum += road.length;
  return Math.round((after.heapUsed-before.heapUsed)/1024/live.length);
}

function run(name,d) {
  const build = ()=>d.schemaVersion===4 ? createSurface(d) : createDeckSurface(d);
  const t = performance.now(), road = build();
  console.log(name,road.cells,road.triangleCount,road.stats,'first ms',+(performance.now()-t).toFixed(3));
  // Exact private typed payload: XYZ doubles, indices and normal triples.
  const buffers = (24*road.vertexCount+36*road.triangleCount)/1024;
  console.log('build us',measure(2,()=>build().length),'heap and mesh KiB',memory(build),buffers);
  const out = {};
  const list = fn=>Array.from({length:128},(_,i)=>fn((i*71)%128));
  const ordinary = list(i=>road.sample(road.length*(i+.4)/1024,.37));
  console.log('sample',measure(4096,i=>road.sample(ordinary[i%128].s,.37,out).y));
  if (!road.column) return;
  function probe(label,points,count) {
    const totals = [0,0,0];
    for (const {x,z} of points) {
      const q = road.column(x,z,out);
      assert.equal(q.count,count);
      totals[0] += q.candidates;
      totals[1] += q.cellsTested;
      totals[2] += q.facesTested;
    }
    console.log(label,'mean bucket/cells/faces',totals.map(v=>+(v/128).toFixed(2)),
      'column',measure(2048,i=>{
        const p = points[i%128];
        return road.column(p.x,p.z,out).count;
      }),'acquire',measure(2048,i=>{
        const p = points[i%128];
        return road.acquire(p.x,p.z,p.y,.1,null,out).hit?.y ?? 0;
      }));
  }
  probe('ordinary',ordinary,1);
  // First eighth by station avoids crossing boundaries with a second hit.
  probe('boundary',list(i=>road.vertex(ordinary[i].cell*road.columns)),1);
  probe('off',list(i=>({x:410+i/10,y:0,z:410})),0);
  if (d.crossings.length) {
    const s = road.distanceAt(d.knots.length/4);
    probe('crossing',list(i=>road.sample(s+(i-64)/32,.13)),2);
  }
}
const ring = circuit();
run('strict',ring);
run('matched',{...ring,schemaVersion:5,crossings:[]});
run('eight',eight());
run('dense',eight(10,true,128,.005));
const bad = crowded(.12);
console.log('reject us',measure(1,()=>{
  assert.throws(()=>createDeckSurface(bad),/crossing cell budget/);
  return 1;
}));
console.log('checksum',checksum);
