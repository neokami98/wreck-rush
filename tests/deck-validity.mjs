import assert from 'node:assert/strict';
import { createDeckSurface } from '../js/track-decks.js';
import { createSurface } from '../js/track-surface.js';
import { eight } from './deck-fixture.mjs';
import { circuit } from './surface-fixture.mjs';

const input = eight(), route = createDeckSurface(input), [proof] = route.crossings;
assert.equal(proof.id,'ribbon');
assert(proof.gap>7.5 && proof.gap<7.6 && proof.residual>3.75);
assert(Object.isFrozen(route) && Object.isFrozen(proof) && Object.isFrozen(proof.upper));
input.crossings[0].upper[0] = 0;
assert.equal(proof.upper[0],5);
assert.deepEqual(createDeckSurface(eight()).crossings,route.crossings);
const strict = eight();
delete strict.crossings;
assert.throws(()=>createSurface({...strict,schemaVersion:4}),/touch or overlap/);
assert.throws(()=>createSurface(eight()),/unsupported surface field/);
assert.throws(()=>createDeckSurface(circuit()),/closed schema 5/);

const ring = circuit(), before = createSurface(ring);
const after = createDeckSurface({...ring,schemaVersion:5,crossings:[]});
for (const key of Object.keys(before)) {
  if (typeof before[key]!=='function') assert.deepEqual(after[key],before[key]);
}
for (let i=0; i<before.vertexCount; i++) assert.deepEqual(after.vertex(i),before.vertex(i));
for (let i=0; i<before.triangleCount; i++) assert.deepEqual(after.triangle(i),before.triangle(i));
for (const s of before.starts) assert.deepEqual(after.sample(s,.35),before.sample(s,.35));

let rejects = 0;
function reject(edit,error) {
  const d = eight();
  edit(d.crossings[0],d);
  assert.throws(()=>createDeckSurface(d),error);
  rejects++;
}
reject((r,d)=>d.closed=false,/closed schema 5/);
reject((r,d)=>d.branches=[],/unsupported surface field/);
reject((r,d)=>delete d.crossings,/dense array/);
reject((r,d)=>d.crossings=[],/undeclared/);
reject((r,d)=>d.crossings.length=17,/dense array/);
reject((r,d)=>d.crossings.push(r),/duplicate/);
reject((r,d)=>d.crossings.push({...r,id:'other'}),/conflicting/);
reject((r,d)=>d.crossings.push({...r,id:'unused',upper:[1,2],lower:[10,11]}),/unused/);
reject(r=>r.id='bad id',/invalid or duplicate/);
reject(r=>r.extra=1,/unsupported surface field/);
reject(r=>r.lower=r.upper,/conflicting/);
reject(r=>r.lower=[7,9],/adjacent/);
reject(r=>r.upper=[6,7],/undeclared/);
reject(r=>[r.lower,r.upper]=[r.upper,r.lower],/ordering/);
for (const pair of [[0,7],[18,24],[1.5,4],[7,7],[23,2]]) reject(r=>r.upper=pair,/interval/);
for (const edit of [r=>r.margin=0,r=>r.thickness=NaN,r=>r.headroom=13,r=>delete r.margin]) {
  reject(edit,/envelope/);
}
reject(r=>r.headroom=7,/insufficient clearance/); // central gap 10 still clears 7.75
assert.throws(()=>createDeckSurface(eight(0,false)),/ordering/);

// A separate constant-elevation control isolates representable threshold ties.
for (const delta of [-(2**-50),0,2**-50]) {
  const h = 3.75+delta, d = eight(h,false);
  for (const i of [5,6,7,17,18,19]) {
    d.knots[i].point[1] = (i<10 ? h : -h)/2;
    d.knots[i].tangent[1] = 0;
  }
  if (delta>0) assert.equal(createDeckSurface(d).crossings[0].gap,h);
  else assert.throws(()=>createDeckSurface(d),/insufficient clearance/);
}
console.log('Strict parity, crossing proof,',rejects,'invalid edits, intersection and threshold passed',
  route.cells,route.triangleCount,route.stats,proof);
