import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {angle} from './course.js';
import {interpolate,h} from './drive.js';

export const hash=()=>createHash('sha256');
export const add=(obj,k)=>obj[k]=(obj[k]??0)+1;
export const check=(cond,row)=>{if (!cond) throw Error(JSON.stringify(row))};
export const maximum=(a,b)=>{for(const k in b) a[k]=Math.max(a[k]??0,b[k])};

// Independent continuous X/Z rail test on the straight. Bound every corner
// between its endpoint heights by the linear interpolation error |f''|/8.
export function flatGuard(a,b) {
  const d=angle(b.yaw-a.yaw);
  for(const l of [-2.06,2.06]) for(const w of [-1.04,1.04]) {
    for(const p of [a,b]) {
      const z=p.z+5+l*Math.cos(p.yaw)+w*Math.sin(p.yaw);
      assert(Math.abs(z)+Math.hypot(l,w)*d*d/8<4);
      assert.equal(p.bottom,.14);
    }
  }
}

// Fresh direct solver outputs, including original trace, independently of
// response planning. Check chained token identity and interpolation.
export function audit(w,p,r,flat=false){
  const q=r.next, road=w.road;
  assert.equal(q.tick,p.tick+1);
  assert.equal(r.path[0].owner,p.owner);
  assert.equal(r.path.at(-1).owner,q.owner);
  assert(r.work.pieces<=4);
  for(const x of [...Object.values(q),...Object.values(q.state)])
    if(typeof x==='number') assert(Number.isFinite(x));
  assert(Math.abs(angle(q.state.yaw-q.yaw))<1e-10);
  assert(Math.hypot(q.vx,q.vz)<=Math.hypot(r.request.vx,r.request.vz)+1e-9);
  assert(Math.abs(q.station-p.station)<4);
  for(let j=1;j<r.path.length;j++){
    const a=r.path[j-1], b=r.path[j];
    assert(Math.abs(angle(b.yaw-a.yaw))<=.2);
    const m=w.move(a.x,a.y,a.z,a.yaw,a.owner,b.x,b.z,b.yaw);
    assert.equal(m.status,'clear');
    assert(m.safe===1 && m.owner===b.owner && m.y===b.y && m.bottom===b.bottom);
    assert(m.intervals<=31 && m.visits<=2113 && m.tests+m.aabbSkips<=8064 && m.path.count<=128);
    let c=a.owner.cell;
    for(let i=0;i<=m.path.count;i++) {
      const t=i===m.path.count?b.owner:m.path.steps[i];
      const dc=Math.abs(t.cell-c);
      assert(dc<=1 || dc===road.cells-1);
      c=t.cell;
    }
    const sample=road.sample(b.s,b.lateral);
    assert(Math.hypot(sample.x-b.x,sample.y-b.y,sample.z-b.z)<1e-8);
    const fit=w.fit(b.x,b.y,b.z,b.yaw,b.owner);
    assert(fit.status==='clear' && fit.bottom===b.bottom);
    if(flat && a.x>164 && b.x<236 && b.x>164 && a.x<236) flatGuard(a,b);
    if(b.owner.crossing==='glass' && a.owner.deck===b.owner.deck){
      // Entire diagnostic overlap lies inside |x|,|z|<12. Both rises
      // constant out to ±55. Linear bottom extrema are at segment ends.
      if(Math.hypot(a.x,a.z)<22 || Math.hypot(b.x,b.z)<22)
        for(const v of [a,b]){
          const y=b.owner.deck==='upper'?11:0;
          assert.equal(v.y,y);
          assert(Math.abs(v.bottom-y-.14)<1e-12 && (y || v.bottom+1.3<10.5));
          const sign=y?-1:1, d=angle(b.yaw-a.yaw);
          for(const l of [-2.06,2.06]) for(const w of [-1.04,1.04]){
            const x=v.x+l*Math.sin(v.yaw)-w*Math.cos(v.yaw);
            const z=v.z+l*Math.cos(v.yaw)+w*Math.sin(v.yaw);
            assert(Math.abs(z+sign*x)/Math.SQRT2+Math.hypot(l,w)*d*d/8<(y?8:7));
          }
        }
    }
    const display=interpolate(r.path,j/(r.path.length-1));
    assert(Math.abs(display.bottom-b.bottom)<1e-10);
  }
  assert.equal(new Set(r.events).size,r.events.length);
  assert(!r.events.includes('wallHit')||(!p.side && q.side && p.latched!==q.side));
  assert(!r.events.includes('driftBoost')||r.events[0]==='driftBoost');
  if(r.status==='clear') {
    assert(Math.abs(p.x+r.request.vx*h-q.x)<1e-12);
    assert(Math.abs(p.z+r.request.vz*h-q.z)<1e-12);
    assert(Math.abs(angle(q.yaw-p.yaw-r.request.delta))<1e-12);
  }
}
