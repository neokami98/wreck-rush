import assert from 'node:assert/strict';
import { createDeckSurface } from '../js/track-decks.js';
import { intersect } from '../js/maps/deck-clearance.js';
import { buildGuide } from '../js/maps/spatial.js';
import { inspectProjection } from '../js/maps/surface-topology.js';
import { eight, multiple, pinch } from './deck-fixture.mjs';

let seed = 27183;
const random = ()=> (seed = Math.imul(seed,1664525)+1013904223>>>0)/2**32;
const sub = (a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const cross = (a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const normal = ([a,b,c])=>cross(sub(b,a),sub(c,a));
const line = (a,b,p)=>(b.z-a.z)*(p.x-a.x)-(b.x-a.x)*(p.z-a.z);
function height(poly,p) {
  const n = normal(poly), a = poly[0];
  return a.y-((p.x-a.x)*n.x+(p.z-a.z)*n.z)/n.y;
}

// Floating Sutherland-Hodgman, independently intersecting each half-plane.
function clip(subject,mask) {
  for (let j=0; j<mask.length && subject.length; j++) {
    const a = mask[j], b = mask[(j+1)%mask.length], output = [];
    let prev = subject.at(-1), d = line(a,b,prev);
    for (const p of subject) {
      const e = line(a,b,p);
      if ((d<0)!==(e<0)) {
        const t = d/(d-e);
        output.push({x:prev.x+t*(p.x-prev.x),z:prev.z+t*(p.z-prev.z)});
      }
      if (e>=0) output.push(p);
      prev = p;
      d = e;
    }
    subject = output;
  }
  return subject;
}
const minimum = (a,b)=>Math.min(...clip(a,b).map(p=>height(a,p)-height(b,p)));
let maxGap = 0, clear = 0, overlap = 0, negative = 0;
function compare(a,b,expected) {
  const m = minimum(a,b), exact = intersect(a,b)?.gap ?? Infinity;
  if (expected!==undefined) assert.equal(exact,expected);
  if (m===Infinity) {
    assert.equal(exact,Infinity);
    clear++;
  } else {
    assert(Math.abs(m-exact)<1e-8,'gap '+m+' vs '+exact);
    maxGap = Math.max(maxGap,Math.abs(m-exact));
    overlap++;
    if (m<0) negative++;
  }
}

const tri = (xz,y=()=>0)=>xz.map(([x,z])=>({x,z,y:y(x,z)}));
const lower = tri([[0,0],[0,4],[4,0]]);
// Upper y=10-x. The extremum at (3,1) is on two clipped edges.
compare(tri([[-1,1],[-1,2],[6,1]],x=>10-x),lower,7);
compare(tri([[1,1],[1,2],[2,1]],x=>4+x),lower,5);
compare(tri([[4,0],[4,2],[5,0]],()=>6),lower,6);
compare(tri([[0,0],[2,0],[0,-1]],()=>3),lower,3);
compare(tri([[4-1e-8,0],[4,2],[5,0]],()=>4),lower,4);
compare(tri([[4+1e-8,0],[4.1,2],[5,0]]),lower,Infinity);
compare(tri([[-1,1e-10],[-1,2],[6,-1e-10]],(x,z)=>x+z),lower);
for (let i=0; i<2000; i++) {
  function tilted(y) {
    const x = random()*12, z = random()*12, dx = random()*7+1, dz = random()*7+1;
    const sx = random()-.5, sz = random()-.5;
    return tri([[x,z],[x+random(),z+dz],[x+dx,z+random()]],(u,v)=>y+sx*u+sz*v);
  }
  compare(tilted(random()*12-3),tilted(0));
}
console.log('Seed 27183 analytical + random',clear,overlap,negative,'max gap error',maxGap);
assert(negative>50);

let scanned = 0, pairs = 0, tested = 0;
function verifyBuild(data) {
  const road = createDeckSurface(data), {columns,cells} = road;
  const points = Array.from({length:road.vertexCount},(_,i)=>road.vertex(i));
  const faces = Array.from({length:road.triangleCount},(_,i)=>{
    const f = road.triangle(i);
    return [points[f.a],points[f.b],points[f.c]];
  });
  const polygons = Array.from({length:cells},(_,i)=>{
    const a = i*columns, b = (i+1)%cells*columns;
    return [a,a+columns-1,b+columns-1,b].map(j=>points[j]);
  });
  const expected = [], actual = [], minima = road.crossings.map(()=>Infinity);
  let vertexGap = Infinity;
  const stride = (columns-1)*2;
  const inRange = (i,[a,b])=>road.parameters[i]>=a && road.parameters[i+1]<=b;
  // Exhaust every pair, with no boxes, grid, or production overlap predicate.
  for (let j=2; j<cells; j++) for (let i=0; i<j-1; i++) {
    if (!i && j===cells-1) continue;
    scanned++;
    if (!clip(polygons[i],polygons[j]).length) continue;
    expected.push([i,j]);
    const index = road.crossings.findIndex(r=>inRange(i,r.upper) && inRange(j,r.lower) ||
                                              inRange(j,r.upper) && inRange(i,r.lower));
    assert(index>=0);
    const [u,l] = inRange(i,road.crossings[index].upper) ? [i,j] : [j,i];
    for (let a=0; a<stride; a++) for (let b=0; b<stride; b++) {
      const upper = faces[u*stride+a], lower = faces[l*stride+b];
      const gap = minimum(upper,lower);
      if (data.knots.length===24 && gap<Infinity) {
        for (const p of [...upper,...lower]) {
          if (clip([p],upper).length && clip([p],lower).length) {
            vertexGap = Math.min(vertexGap,height(upper,p)-height(lower,p));
          }
        }
      }
      minima[index] = Math.min(minima[index],gap);
      tested++;
    }
  }
  const guide = buildGuide({schemaVersion:4,closed:true,knots:data.knots,tolerance:data.tolerance});
  inspectProjection(guide.sections,true,(i,j)=>actual.push([i,j]));
  assert.deepEqual(actual,expected);
  assert.equal(road.stats.cellPairs,expected.length);
  pairs += expected.length;
  road.crossings.forEach((r,i)=>{
    const error = Math.abs(minima[i]-r.gap);
    assert(error<1e-8);
    maxGap = Math.max(maxGap,error);
    assert(Math.abs(height(faces[r.upperFace],r)-height(faces[r.lowerFace],r)-r.gap)<1e-8);
    if (data.knots.length===24) {
      assert(vertexGap>r.gap+1e-5 && Number.isFinite(vertexGap));
      const unsafe = structuredClone(data);
      unsafe.crossings[i].headroom = (vertexGap+r.gap)/2-r.margin-r.thickness;
      assert.throws(()=>createDeckSurface(unsafe),/insufficient clearance/);
      console.log('Original vertex minimum vs clipped',vertexGap,r.gap);
      for (const p of [...faces[r.upperFace],...faces[r.lowerFace]]) {
        assert(Math.hypot(p.x-r.x,p.z-r.z)>1e-5,'expected a clipped minimum');
      }
    }
  });
  return {road,faces};
}
const translated = eight();
for (const k of translated.knots) {
  k.point = [9600-k.point[0],k.point[1]+9800,k.point[2]-9700];
  k.tangent[0] *= -1;
  k.bank *= -1;
}
const reverse = eight();
reverse.knots = [reverse.knots[0],...reverse.knots.slice(1).reverse()];
for (const k of reverse.knots) {
  k.tangent = k.tangent.map(v=>-v);
  k.bank *= -1;
}
const r = reverse.crossings[0];
[r.upper,r.lower] = [r.lower,r.upper];
const inputs = [eight(),translated,reverse,multiple(),{...pinch(.05),crossings:[]}];
const builds = inputs.map(verifyBuild);
console.log('Exhaustive cells, pairs, facet tests, maximum gap error',scanned,pairs,tested,maxGap);

let worst = [0,0,0,0,0], exhaustive = 0;
for (const {road,faces} of builds) {
  const c = road.columns;
  for (let j=0; j<1024; j++) {
    const index = Math.floor(random()*faces.length), face = faces[index];
    const f = road.triangle(index), ids = [f.a,f.b,f.c], i = Math.floor(f.a/c);
    const weights = ids.map(()=>.01+random()), total = weights.reduce((a,b)=>a+b);
    const mix = fn=>weights.reduce((sum,w,k)=>sum+fn(face[k],ids[k])*w/total,0);
    const x = mix(p=>p.x), z = mix(p=>p.z), y = height(face,{x,z});
    const n = normal(face), size = Math.hypot(n.x,n.y,n.z);
    const row = id=>i+Number(Math.floor(id/c)!==i);
    const s = mix((_,id)=>road.starts[row(id)]), u = mix((_,id)=>road.parameters[row(id)]);
    const lateral = mix((_,id)=>2*(id%c)/(c-1)-1);
    const result = road.acquire(x,z,y,1e-8);
    const p = result.hit;
    assert.equal(p.face,index);
    const q = road.sample(p.s,p.lateral);
    const errors = [Math.max(Math.abs(p.y-y),Math.hypot(q.x-x,q.y-y,q.z-z)),
      Math.abs(p.s-s),Math.abs(p.u-u),Math.abs(p.lateral-lateral),
      Math.hypot(n.x/size-p.nx,n.y/size-p.ny,n.z/size-p.nz)];
    errors.forEach((v,k)=>{assert(v<1e-8); worst[k] = Math.max(worst[k],v);});
    if (j<48) {
      const found = [];
      for (let k=0; k<faces.length; k++) {
        const [a,b,c] = faces[k];
        if (line(a,b,p)>=0 && line(b,c,p)>=0 && line(c,a,p)>=0) found.push(k);
      }
      assert.deepEqual(result.hits.slice(0,result.count).map(h=>h.face),found);
      exhaustive++;
    }
  }
}
console.log('Seed 27183',1024*builds.length,'interiors, exhaustive columns',exhaustive,'max xyz/s/u/lateral/normal',worst);
