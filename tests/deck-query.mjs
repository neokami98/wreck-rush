import assert from 'node:assert/strict';
import { createDeckSurface } from '../js/track-decks.js';
import { eight } from './deck-fixture.mjs';
import { flat } from './surface-fixture.mjs';
import { bends } from './curve-fixture.mjs';

const road = createDeckSurface(eight());
const both = road.column(0,0), [u,l] = both.hits;
assert.equal(both.count,2);
assert.deepEqual(both.hits.map(p=>[p.y,p.owner.crossing,p.owner.deck]),[[5,'ribbon','upper'],[-5,'ribbon','lower']]);
assert.deepEqual(road.column(0,0),both);
for (const [a,b] of [[u,l],[l,u]]) {
  assert.equal(road.acquire(0,0,a.y,0).hit.owner,a.owner);
  assert.equal(road.acquire(0,0,b.y,.01,a.owner).status,'no-match');
  assert.equal(road.acquire(0,0,0,5,a.owner).hit.owner,a.owner);
  assert.equal(road.acquire(0,0,b.y,.01).hit.owner,b.owner);
  assert.throws(()=>a.owner.cell=10,TypeError);
}
assert.equal(road.acquire(0,0,0,5).status,'ambiguous');
assert.equal(road.acquire(0,0,4,10).hit,null);
for (const y of [100,-100,0]) assert.equal(road.acquire(0,0,y,1).status,'no-match');
assert.equal(road.acquire(500,500,5,20).status,'no-match');
for (const bad of [NaN,Infinity,null,'0']) {
  assert.throws(()=>road.column(bad,1),RangeError);
  assert.throws(()=>road.column(0,bad),RangeError);
  assert.throws(()=>road.acquire(0,0,bad,1),RangeError);
  assert.throws(()=>road.acquire(0,0,0,bad),RangeError);
}
for (const w of [-1,20.1]) assert.throws(()=>road.acquire(0,0,0,w),RangeError);
const other = createDeckSurface(eight()).column(0,0).hits[0];
for (const bad of [0,false,{},u,{...u.owner},other.owner]) {
  assert.throws(()=>road.acquire(0,0,5,1,bad),/invalid surface owner/);
}

const out = {}, hits = road.column(0,0,out).hits;
assert.equal(road.acquire(0,0,5,0,null,out),out);
assert.equal(out.hit,hits[0]);
assert.equal(road.column(1e20,1e20,out),out);
assert.equal(out.count,0);
assert.equal(out.hit,null);
assert.equal(out.hits,hits);

// All indexed vertices, including the final column and seam. Check the
// outgoing/right-hand convention against the actual forward sampler.
for (let i=0; i<road.vertexCount; i++) {
  const p = road.vertex(i), row = Math.floor(i/road.columns);
  const lateral = 2*(i%road.columns)/(road.columns-1)-1;
  const ref = road.sample(road.starts[row],lateral);
  const {hit,count} = road.acquire(p.x,p.z,p.y,1e-9,null,out);
  assert(hit && hit.face===ref.face && hit.s===ref.s && hit.lateral===lateral,'vertex '+i);
  assert(count===1 || out.hits[0].cell<out.hits[1].cell);
}
for (const direction of [-1,1]) for (const col of [0,4,8]) {
  let previous = null;
  for (let j=0; j<=road.cells; j++) {
    const i = (road.cells+direction*j)%road.cells;
    const p = road.vertex(i*road.columns+col);
    const {hit} = road.acquire(p.x,p.z,p.y,1e-8,previous,out);
    assert.equal(hit.cell,i);
    previous = hit.owner;
  }
  const p = road.vertex(2*road.columns+col);
  assert.equal(road.acquire(p.x,p.z,p.y,.1,previous).status,'no-match');
}

// Exactly representable, axis-aligned cell with dx=10, dz=1 per panel.
const d = flat(bends(2));
d.knots[9].tangent[0] = -85;
const straight = createDeckSurface({...d,schemaVersion:5,crossings:[]});
const start = straight.parameters.indexOf(2)*16;
for (const [x,z,face] of [[165,-8.5,0],[165,-8,3],[165,-9,1],[165,-1,14],[170,-9,16]]) {
  const result = straight.column(x,z);
  assert.equal(result.count,1);
  assert.equal(result.hits[0].face,start+face);
}
for (const z of [-9-2e-15,-1+1e-15]) assert.equal(straight.column(165,z).count,0);
console.log('Acquisition, strict edge ties, invalid tokens and six bidirectional traversals passed',road.vertexCount,'vertices');
