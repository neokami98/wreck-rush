// Compare the support pass alone, even where a rail would mask it in move.
// Construct the eight corners, monotone-chain hull, then clip each outer
// segment on the entire single-sheet road independently of row traversal.
import assert from 'node:assert/strict';
import { createCollision } from '../js/track-collision.js';
import { support } from '../js/maps/body-support.js';
import { obstacles } from '../js/maps/body-obstacles.js';
import { straight } from './body-fixture.mjs';
import { flat } from './surface-fixture.mjs';
import { circle } from './curve-fixture.mjs';

const side=(a,b,p)=>(b.x-a.x)*(p.z-a.z)-(b.z-a.z)*(p.x-a.x);
function hull({x,z,sin,cos,dx,dz,w,l}) {
  const points=[];
  for (const t of [0,1]) for (const u of [-w,w]) for (const v of [-l,l]) {
    points.push({x:x+t*dx+u*cos+v*sin,z:z+t*dz-u*sin+v*cos});
  }
  function half(ps) {
    const chain=[];
    for (const p of ps) {
      while (chain.length>1 && side(chain.at(-2),chain.at(-1),p)<=0) chain.pop();
      chain.push(p);
    }
    chain.pop();
    return chain;
  }
  points.sort((a,b)=>a.x-b.x || a.z-b.z);
  return [...half(points),...half(points.reverse())];
}
function clips(poly,a,b) {
  let lo=0, hi=1, u=poly.at(-1);
  for (const v of poly) {
    const p=side(u,v,a), q=side(u,v,b);
    if (p<0 && q<0) return false;
    if (p<0) lo=Math.max(lo,p/(p-q));
    if (q<0) hi=Math.min(hi,p/(p-q));
    u=v;
  }
  return lo<=hi;
}

const bend={...flat(circle(38,5)),schemaVersion:5,crossings:[]};
bend.knots[1].halfWidth=8;
bend.knots[3].halfWidth=4;
let clear=0,blocked=0,seams=0,interior=0;
for (const data of [straight(),bend]) {
  const w=createCollision(data), r=w.road, mesh=obstacles(r,w.config);
  const check=support(r,mesh), out={}, rails=mesh.shapes.slice(r.triangleCount);
  const outside=poly=>rails.some(e=>clips(poly,e.a,e.b));
  function verify(x,z,a,dx,dz) {
    const start=r.column(x,z).hits[0].cell;
    const box={x,z,cos:Math.cos(a),sin:Math.sin(a),w:1.04,l:2.06,dx,dz};
    const expected=outside(hull(box));
    const status=check(box,start,out,false);
    assert.equal(status,expected?'boundary':null,JSON.stringify(box));
    if (expected) {
      blocked++;
      if (!outside(hull({...box,dx:0,dz:0})) &&
          !outside(hull({...box,x:x+dx,z:z+dz,dx:0,dz:0}))) interior++;
    } else {
      clear++;
      if (!start && out.supportCells>1) seams++;
    }
  }
  for (let i=0;i<r.cells;i+=3) for (const dir of [-1,1]) {
    const p=r.vertex(i*r.columns+Math.floor(r.columns/2));
    const q=r.sample(r.starts[i]+dir*12,.43*Math.sin(i));
    const a=Math.atan2(q.x-p.x,q.z-p.z);
    verify(p.x,p.z,a,q.x-p.x,q.z-p.z);
    verify(p.x,p.z,a+.27,dir*7,-dir*4);
    verify(p.x,p.z,a,0,0);
    verify(p.x,p.z,a,Number.MIN_VALUE,-1e-13);
  }
  if (data===bend) {
    for (const dir of [-1,1]) for (const f of [-.74,-.67,-.6,-.55,-.5,-.45]) {
      const p=r.sample(-dir*7,f), q=r.sample(dir*7,f);
      verify(p.x,p.z,0,q.x-p.x,q.z-p.z);
    }
  } else {
    for (const dx of [0,Number.MIN_VALUE,1e-12,16,-16]) {
      for (const dz of [0,2.96,2.960001,2.959999]) if (Math.hypot(dx,dz)<=16) {
        verify(180,-5,Math.PI/2,dx,dz);
      }
    }
  }
}
console.log('Hull clear, boundary, seam starts, interior only',clear,blocked,seams,interior);
assert(clear>1000 && blocked>100 && seams && interior);
