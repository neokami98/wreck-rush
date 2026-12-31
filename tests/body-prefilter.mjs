import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { createCollision } from '../js/track-collision.js';
import { sweptBounds, disjoint, separator } from '../js/maps/body-obstacles.js';
import { ground, straight } from './body-fixture.mjs';
import { eight } from './deck-fixture.mjs';

// Load a second instance without skipping any SAT. Audit every proposed
// skip with an independent separator instance, including later siblings.
const hooks=registerHooks({
  load(url,context,next) {
    const m=next(url,context);
    if (!url.endsWith('/track-collision.js?audit')) return m;
    const source=Buffer.from(m.source).toString();
    const skip='if (disjoint(bounds,p)) { out.aabbSkips++; continue; }';
    assert(source.includes(skip));
    return {...m,source:'const audit=separator();\n'+source.replace(skip,
      "if (disjoint(bounds,p) && audit(box,p,{})) throw Error('skipped SAT contact');")};
  }
});
const {createCollision:unfiltered}=await import('../js/track-collision.js?audit');
hooks.deregister();

let comparisons=0, skipped=0;
function pair(data,config) {
  const w=createCollision(data,config), ref=unfiltered(data,config);
  const out={}, control={};
  function compare(args) {
    const other=args.slice();
    other[4]=ref.road.column(args[0],args[2]).hits.find(h=>h.owner.cell===args[4].cell).owner;
    const m=w.move(...args,out), r=ref.move(...other,control);
    assert.equal(m,out);
    assert.equal(r.aabbSkips,0);
    assert.deepEqual({...m,tests:m.tests+m.aabbSkips,aabbSkips:0},r);
    assert(m.tests+m.aabbSkips<=8064 && m.intervals<=31);
    if (m.turnVisits) assert.equal(m.turnVisits,m.tests-m.endpointTests+m.aabbSkips);
    assert.equal(m.owner,m.safe?m.path.owner:args[4]);
    assert.equal(m.y,m.safe?m.path.y:args[1]);
    if (m.safe) assert.equal(m.bottom,w.fit(args[5],m.y,args[6],args[7],m.owner).bottom);
    comparisons++;
    skipped+=m.aabbSkips;
    return m;
  }
  return {w,compare};
}

const dense=pair(eight(10,true,128,.005));
for (let i=0;i<3;i++) for (const f of [.745,.74]) {
  const p=ground(dense.w,60,f), q=ground(dense.w,69,f);
  const m=dense.compare([...p,q[0],q[2],p[3]+.19]);
  assert.deepEqual([m.candidates,m.path.count,m.endpointTests],[163,33,11]);
  assert.deepEqual([m.status,m.safe,m.intervals,m.visits,m.turnVisits,m.aabbSkips],
    f===.74?['clear',1,9,88,1321,1054]:['budget',0,11,83,1579,1316]);
}

for (const [sign,X,Z] of [[1,0,0],[-1,-9500,-9600],[1,9500,9600]]) {
  const d=straight();
  for (const k of d.knots) {
    k.point[0]=X+sign*k.point[0]; k.point[2]+=Z; k.tangent[0]*=sign;
  }
  const {w,compare}=pair(d);
  const x=X+sign*180, o=w.road.column(x,Z-5).hits[0].owner;
  const a=Math.atan2(1.04,2.06);
  for (const e of [-1e-6,-1e-9,0,1e-9,1e-6]) for (const dx of [-12,0,12]) {
    const z=Z-1-Math.hypot(1.04,2.06)+e;
    const m=compare([x,0,z,sign*(a-.09),o,x+dx,z,sign*(a+.09)]);
    if (e>=0) assert.equal(m.safe,0);
  }
  for (const z of [-3.31,-3.32,-3.33]) compare([x,0,Z+z,.38,o,x,Z+z,.57]);
  for (const b of [0,Number.MIN_VALUE,1e-14,-6.24]) compare([x,0,Z-5,0,o,x+1,Z-5,b]);
}

// Exact tangent, opening, pad equality and gaps on a finite rail. Mirror
// vertical motion against a slab underside, including very small speeds.
const test=separator();
for (const x of [-9990,0,9990]) for (const v of [-2,-1e-14,-Number.MIN_VALUE,0,2]) {
  const box={x,y:0,z:0,w:1,l:2,h:1.3,cos:1,sin:0,dx:v,dy:v,dz:0};
  const b=sweptBounds(box,{},1e-8+1e-10);
  for (const e of [-1.01e-8,-1e-8,0,1e-8]) {
    const X=b.x1+e,Y=b.y1+e;
    const a={x:X,y:0,z:-3}, c={x:X,y:0,z:3};
    const rail={a,b:c,c,down:0,up:1,minX:X,maxX:X,minY:0,maxY:1,minZ:-3,maxZ:3};
    const slab={a:{x:x-5,y:Y+.5,z:-5},b:{x:x+5,y:Y+.5,z:-5},c:{x,y:Y+.5,z:5},
      normal:{nx:0,ny:1,nz:0},down:.5,up:0,minX:x-5,maxX:x+5,minY:Y,maxY:Y+.5,minZ:-5,maxZ:5};
    for (const p of [rail,slab]) {
      assert.equal(disjoint(b,p),e>0);
      if (disjoint(b,p)) assert.equal(test(box,p,{}),false);
    }
  }
}
console.log({comparisons,skipped});
