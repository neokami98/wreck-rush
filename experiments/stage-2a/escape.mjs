import assert from 'node:assert/strict';
import {Car} from '../../js/car.js';
import {straight} from '../../tests/body-fixture.mjs';
import {course,start,follow,angle} from './course.js';
import {createDrive,dynamics,h} from './drive.js';
import {audit,hash} from './verify.mjs';

const log=o=>console.log(JSON.stringify(o));
const d=createDrive(straight()), w=d.world;
const track={projectInto(x,z,p){
  return Object.assign(p,{cx:x,cz:-5,tx:1,tz:0,segTx:1,segTz:0,nx:0,nz:1,lateral:z+5,halfWidth:4,s:x});
}};
const initial={x:185,y:0,z:-5,owner:w.road.column(185,-5).hits[0].owner,yaw:Math.PI/2};
for(const mode of ['accelerate','reverse','drift','boost']){
  const c=new Car();
  Object.assign(c,{x:185,z:-5,yaw:initial.yaw,travel:initial.yaw});
  if(mode==='reverse') c.speed=15;
  if(mode==='drift') c.speed=23;
  if(mode==='boost') { c.speed=34;c.applyNitro() }
  const actor=d.spawn(initial,dynamics(c)),digest=hash(),events=[];
  const n=mode==='drift'?15:mode==='boost'?55:140;
  let drifts=0;
  for(let i=0;i<n;i++){
    const p=d.read(actor);
    const u=mode==='drift'?{brake:i<12,steer:i<12?.48:0}:{brake:mode==='reverse'};
    const r=d.step(actor,p,u);
    assert.equal(r.status,'clear');
    audit(w,p,r,true);
    const emitted=[];
    c.step(h,u,track,emitted);
    assert(c.x>164&&c.x<236 && !c.wallContact);
    assert.deepEqual(dynamics(c),r.next.state);
    assert.equal(c.x,r.next.x);assert.equal(c.z,r.next.z);
    assert.deepEqual(emitted.map(e=>e.type),r.events);
    if(c.drifting)drifts++;
    events.push(...r.events);
    digest.update(JSON.stringify([u,r]));
  }
  if(mode==='drift')assert(drifts>0);
  if(mode==='reverse')assert(c.speed<0);
  log({mode,n,drifts,events,speed:c.speed,digest:digest.digest('hex')});
}

// Transform the complete road. Match a held strike and prove an active
// steering exit to inside 40% half-width within two seconds of release.
const data=course();
for(const k of data.knots){
  k.point[0]=400-k.point[0];k.point[2]-=300;
  k.tangent[0]*=-1;k.bank*=-1;
}
const worlds=[createDrive(course()),createDrive(data)];
for(const side of [-1,1]) for(const u of [1.45,4.16,7.5]){
  const turns=[];
  for(const [i,drive] of worlds.entries()){
    const road=drive.world.road;
    const actor=drive.spawn(start(road,road.distanceAt(u)+.03));
    let first=null,exit=null,contacts=0;
    const initial=drive.read(actor),sig=hash();
    for(let t=0;t<240;t++){
      const p=drive.read(actor);
      const input=t<110?{steer:i?-side:side}:follow(road,p);
      const r=drive.step(actor,p,input);
      assert(!r.error,JSON.stringify({side,u,t,p,r}));
      audit(drive.world,p,r);
      if(r.next.side){contacts++;first??=t}
      if(t>=110 && exit===null && Math.abs(r.next.lateral)<.4)exit=t-109;
      sig.update(JSON.stringify([input,r]));
    }
    const end=drive.read(actor);
    assert(first!==null && first<110 && exit>0 && exit<=120);
    turns.push({initial,first,contacts,exit,end,digest:sig.digest('hex')});
  }
  const [a,b]=turns;
  const delta=Math.hypot(a.end.x+b.end.x-400,a.end.z-b.end.z-300);
  log({side,u,turns,delta,yaw:angle(a.end.yaw+b.end.yaw)});
}

// Fixed starting state, no settlement. The identical raw request remains
// refused. The response must move on from the same start.
const c=new Car();
c.speed=35;c.yaw=c.travel=Math.PI/4;
const actor=d.spawn({...initial,z:-3.35,yaw:c.yaw,owner:w.road.column(185,-3.35).hits[0].owner},dynamics(c));
const p=d.read(actor), r=d.step(actor,p,{});
assert.equal(r.status,'contact');
const q=r.request, statuses=[];
for(let i=0;i<180;i++)statuses.push(w.move(p.x,p.y,p.z,p.yaw,p.owner,p.x+q.vx*h,p.z+q.vz*h,p.yaw).status);
assert(statuses.every(v=>v==='boundary'));
assert(r.next.station>p.station);
log({mode:'frozen proposal',p,q,status:statuses[0],count:statuses.length,resolved:r});
