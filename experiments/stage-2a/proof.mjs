import assert from 'node:assert/strict';
import {Car} from '../../js/car.js';
import {CONFIG} from '../../js/config.js';
import {loadDefaultTrack} from '../../js/maps/registry.js';
import {straight} from '../../tests/body-fixture.mjs';
import {eight} from '../../tests/deck-fixture.mjs';
import {stream} from '../../tests/intent-stream.mjs';
import {stateOf,contextOf,PrefixCar,tick,check} from '../../tests/intent-oracle.mjs';
import {createDrive,h,dynamics} from './drive.js';
import {course,start,angle,follow} from './course.js';
import {audit,flatGuard,hash} from './verify.mjs';

const log=value=>console.log(JSON.stringify(value));
const d=createDrive(straight()), g=createDrive(course()), road=g.world.road;
const at=(yaw,z=-5)=>({x:180,y:0,z,yaw:angle(yaw),owner:d.world.road.column(180,z).hits[0].owner});
for(const [name,make,message] of [
  ['undeclared',()=>({...course(),crossings:[]}),/undeclared/],
  ['invalid knot',()=>{const c=course(); c.knots[0].bank=NaN;return c},/bank|finite|range/],
  ['seam',()=>{const c=course(); c.crossings[0].upper=[0,3];return c},/seam/],
  ['conflict',()=>{const c=course(); c.crossings[0].lower=[3,8];return c},/conflicting/],
  ['branch',()=>({...course(),branches:[]}),/field/],
  ['low',()=>eight(3.75-1e-9,false),/clearance/],
  ['equal',()=>eight(3.75,false),/clearance/],
  ['tilt',()=>{const c=eight();c.crossings[0].headroom=7;return c},/clearance/]
]) {
  assert.throws(()=>createDrive(make()),e=>{log({name,reason:e.message});return message.test(e.message)});
}
assert.throws(()=>createDrive(eight(3.75+1e-9,false)),e=>{
  log({name:'centre-only trap',reason:e.message});return /clearance/.test(e.message);
});
for(const gap of [3.75-1e-9,3.75,3.75+1e-9]){
  const data=eight(gap,false);
  for(const i of [5,6,7,17,18,19]){
    data.knots[i].point[1]=(i<10?gap:-gap)/2;
    data.knots[i].tangent[1]=0;
  }
  if(gap>3.75) assert.equal(createDrive(data).world.road.crossings[0].gap,gap);
  else assert.throws(()=>createDrive(data),/clearance/);
}
log({geometry:road.crossings,cells:road.cells,length:road.length,triangles:road.triangleCount,stats:road.stats});
const [up,down]=road.column(0,0).hits;
assert.equal(road.acquire(0,0,5.5,6).status,'ambiguous');
assert.equal(road.acquire(0,0,down.y,1e-8,up.owner).hit,null);
const bridge={x:0,z:0,y:up.y,yaw:Math.PI/4,owner:up.owner};
assert.throws(()=>g.spawn({...bridge,y:down.y}),/wrong-ground/);
assert.throws(()=>g.spawn({...bridge,owner:{...up.owner}}),/owner/);
assert.throws(()=>d.spawn({...at(0),owner:up.owner}),/owner/);
assert.throws(()=>d.spawn(at(Math.PI/2,-1-1.04+1e-5)),/boundary/);
d.spawn(at(Math.PI/2,-1-1.04-1e-5));
assert.throws(()=>flatGuard({z:-2,yaw:Math.PI/2,bottom:.14},{z:-2,yaw:Math.PI/2,bottom:.14}));
const upper=g.spawn(bridge),lower=g.spawn({...bridge,y:down.y,owner:down.owner,yaw:3*Math.PI/4});
const before=g.read(upper);
function denied(actor,p,input,error,dt=h) {
  const saved=g.read(actor), r=g.step(actor,p,input,dt);
  assert.deepEqual(r,{error});assert.equal(g.read(actor),saved);
}
denied(upper,g.read(lower),{},'stale');
denied(upper,{...before,owner:down.owner},{},'stale');
denied(upper,before,{},'invalid-step',h*2);
for(const u of [null,[],{steer:NaN},{steer:2},{coast:0},{owner:down.owner},{get brake(){throw Error()}}])
  denied(upper,before,u,'invalid-input');
const first=g.step(upper,before,{});
audit(g.world,before,first);
assert.throws(()=>{first.next.state.speed=10});
denied(upper,before,{},'stale');
denied(upper,first.next,{brake:1},'invalid-input');
assert(g.dispose(upper));
denied(upper,first.next,{},'invalid-actor');
assert.equal(g.read(lower).tick,0);
assert.deepEqual(g.read(g.spawn(bridge)),before);

function probe(label,row,z=-5) {
  const q=check(row);
  if(row.expected) assert.deepEqual(q,row.expected);
  const actor=d.spawn(at(row.state.yaw,z),row.state,row.context);
  const p=d.read(actor),r=d.step(actor,p,row.input);
  assert.deepEqual(r.request,{vx:q.vx,vz:q.vz,delta:q.delta,rate:q.yawRate,domain:q.domain});
  if(r.error) assert.equal(d.read(actor),p);
  else {
    audit(d.world,p,r,true);
    if(r.status==='clear') assert.deepEqual(r.next.state,q.next);
    assert.equal(r.events.includes('driftBoost'),q.driftBoost);
  }
  log({label,i:row.i,t:row.t,legacyXZ:[row.x,row.z],input:row.input,p,r});
  d.dispose(actor);
  return r;
}
const {rows,stats}=stream();
const recovery=rows.filter(v=>v.state.railRecovery>0);
assert.equal(recovery.length,140);
assert.equal(recovery.filter(v=>v.expected.domain==='rate').length,119);
assert.equal(recovery.filter(v=>Math.abs(v.expected.delta)>.2).length,2);
for(const row of recovery) assert.equal(probe('recovery',row).status,'clear');
const {track}=loadDefaultTrack(), car=new Car();
car.placeOnGrid(track,0);
for(let i=0;i<51;i++) car.step(h,{steer:-1},track);
const from=(c,input={})=>({x:c.x,z:c.z,state:stateOf(c),context:contextOf(c),input});
const grid=probe('grid52',from(car,{steer:-1}));
assert.equal(grid.request.rate,-8.699514114863982);
assert.equal(grid.status,'clear');
const helper=new PrefixCar();
helper.proj.tz=1; helper.catchUpShare=.1;
for(let t=0;t<165;t++){
  if(t===65) helper.applyNitro();
  if(t===156) helper.knock(1,0,25,'victim',1);
  tick(helper,{});
}
const theta=Math.atan2(helper.kickX,helper.speed);
helper.applyShove(Math.sin(theta),Math.cos(theta));
assert.equal(probe('helper-only',from(helper)).error,'velocity');
const effects=new Car(), shock=CONFIG.combat.shockwave;
effects.proj.tx=1;effects.yaw=effects.travel=Math.PI/2;effects.speed=35;
effects.applyNitro(); effects.knock(0,1,20,'victim',1);
effects.applyHit(shock.slow,shock.hold,shock.protect);
effects.reactToAttack('shockwave',1,0);
assert.equal(probe('combined',from(effects)).status,'clear');
const drift=new Car();
drift.proj.tx=1;drift.yaw=drift.travel=Math.PI/4;drift.drifting=true;
drift.driftTime=1;drift.speed=30;drift.applyNitro();
const both=probe('release-impact',from(drift),-3.35);
assert.deepEqual(both.events,['driftBoost','wallHit']);
assert.equal(both.next.state.nitroTime,drift.nitroTime-h);
assert.equal(both.next.state.boostTime,CONFIG.car.driftBoostTime-h);

function rotation(yaw,delta,z){
  const c=new Car();
  c.yaw=c.travel=yaw; c.railRecovery=h;
  const target=yaw+delta/(1-Math.exp(-CONFIG.car.wallAlignRate*h));
  c.proj.tx=Math.sin(target); c.proj.tz=Math.cos(target);
  return probe('rotation',from(c,{coast:true}),z);
}
for(const limit of [3.124*h,.19,.2]) for(const e of [-1e-10,0,1e-10])
  assert.equal(rotation(0,limit+e).status,'clear');
assert.equal(rotation(Math.PI/2,.05,-2.1).status,'held');
// Maximum corner radius at mid-turn. Slightly opening final pose avoids
// triggering the predictive plane, leaving the real solver to refuse.
for(const [gap,reason] of [[-.0001,'possible'],[.002,'budget']]){
  const r=rotation(Math.atan2(1.04,2.06)-.025,.05000001,-1-Math.hypot(1.04,2.06)-gap);
  assert.equal(r.error,reason);
}

function group(size,reverse) {
  const actors=Array.from({length:6},(_,i)=>g.spawn(start(road,50+i*173.1)));
  const sig=hash(),order=actors.map((_,i)=>i);
  if(reverse) order.reverse();
  for(let f=0;f<512;f+=size) for(let t=f;t<f+size;t++){
    const results=[];
    for(const i of order){
      const a=actors[i],p=g.read(a);
      const input=i===0&&t<85?{steer:1}:follow(road,p,i===5);
      const r=g.step(a,p,input);
      assert(!r.error,JSON.stringify({p,input,r}));
      results[i]=[input,r];
    }
    sig.update(JSON.stringify(results));
  }
  actors.forEach(g.dispose);
  return sig.digest('hex');
}
const groups=[group(1,false),group(2,true),group(8,false),group(1,true)];
assert.equal(new Set(groups).size,1);
log({groups,mixed:stats.digest,recovery:recovery.length,excess:119,overPointTwo:2,grid:grid.request});
