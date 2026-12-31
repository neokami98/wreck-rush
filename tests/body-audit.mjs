import assert from 'node:assert/strict';
import {createCollision} from '../js/track-collision.js';
import {straight} from './body-fixture.mjs';
const w=createCollision(straight()), r=w.road, L=w.config.halfLength, W=w.config.halfWidth;
let seed=32891;
const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
const reach=a=>L*Math.abs(Math.cos(a))+W*Math.abs(Math.sin(a));
function maximum(a,d,z,dz,s) {
  const ts=[0,1];
  if (d!==0) {
    for(let k=-8;k<=8;k++) {
      const t=(k*Math.PI/2-a)/d;
      if(t>0&&t<1) ts.push(t);
    }
    ts.sort((x,y)=>x-y);
    const ends=ts.slice();
    for(let i=1;i<ends.length;i++) {
      const lo=ends[i-1],hi=ends[i],c=a+d*(lo+hi)/2;
      const A=L*Math.sign(Math.cos(c)),B=W*Math.sign(Math.sin(c));
      const q=-s*dz/(d*Math.hypot(A,B)),phi=Math.atan2(A,B);
      if(Math.abs(q)>1) continue;
      for(const v of [-Math.acos(q),Math.acos(q)])for(let k=-4;k<=4;k++){
        const t=(v+2*Math.PI*k-phi-a)/d;
        if(t>lo&&t<hi)ts.push(t);
      }
    }
  }
  return Math.max(...ts.map(t=>s*(z+5+t*dz)+reach(a+d*t)));
}
for(const kind of ['central','near-rail','near-rail-fixed']) {
  const stat={attempts:0,blocked:0,clear:0,accepted:0,falseReject:0,falseClear:0,rejectionStatus:{},maxClearanceRejected:0};
  for(let i=0;i<2000;i++) {
    const a=Math.PI/2+(rnd()-.5)*.7, d=kind.endsWith('fixed')?0:(rnd()-.5)*.396;
    const s=rnd()<.5?1:-1;
    const z=kind==='central'?-5+(rnd()-.5)*2:-5+s*(4-reach(a)-(.0001+rnd()*.65));
    const dz=(rnd()-.5)*.7, dx=.6+rnd()*.28;
    const x=180;
    const o=r.column(x,z).hits.find(h=>Math.abs(h.y)<1e-9).owner;
    assert.equal(w.fit(x,0,z,a,o).status,'clear');
    const gap=4-Math.max(maximum(a,d,z,dz,1),maximum(a,d,z,dz,-1));
    if(Math.abs(gap)<1e-7)continue;
    const out=w.move(x,0,z,a,o,x+dx,z+dz,a+d);
    stat.attempts++;
    if(gap<0){
      stat.blocked++;
      if(out.status==='clear')stat.falseClear++;
    }else{
      stat.clear++;
      if(out.status==='clear'){stat.accepted++;assert.equal(out.safe,1);assert.equal(out.owner,r.column(x+dx,z+dz).hits[0].owner);}
      else{
        stat.falseReject++;
        stat.rejectionStatus[out.status]=(stat.rejectionStatus[out.status]||0)+1;
        stat.maxClearanceRejected=Math.max(stat.maxClearanceRejected,gap);
      }
    }
    if(out.status!=='clear'){assert.equal(out.safe,0);assert.equal(out.owner,o)}
  }
  console.log(kind,JSON.stringify(stat));
  assert.equal(stat.falseClear,0);
}
