import assert from 'node:assert/strict';
import {straight} from '../../tests/body-fixture.mjs';
import {Car} from '../../js/car.js';
import {course,start,angle} from './course.js';
import {createDrive,dynamics,h} from './drive.js';
import {hash,audit,add,maximum} from './verify.mjs';

const flat=createDrive(straight()), glass=createDrive(course());
const stations={flat:flat.world.road.column(175,-5).hits[0].s,curve:5.04,slope:4.16,upper:1.86,lower:7.86};
// Exact straight centre z=-5, right is +Z. Extend tangent for Car only.
// Compare only while both paths are inside this straight interval.
const track={projectInto(x,z,p){
  return Object.assign(p,{cx:x,cz:-5,tx:1,tz:0,segTx:1,segTz:0,nx:0,nz:1,lateral:z+5,halfWidth:4,s:x});
}};
function run(name,degrees,speed,side,mode,repeat) {
  const d=name==='flat'?flat:glass,w=d.world,road=w.road;
  const s=d===flat?stations.flat:road.distanceAt(stations[name]);
  const theta=degrees*Math.PI/180;
  const reach=2.06*Math.abs(Math.sin(theta))+1.04*Math.abs(Math.cos(theta));
  const g=road.guideAt(road.sample(s).u);
  const lane=side*(1-(reach+.30)/(g.halfWidth*Math.cos(g.bank)));
  const init=start(road,s,lane,-side*theta);
  const car=new Car();
  car.x=init.x; car.z=init.z; car.yaw=car.travel=init.yaw; car.speed=speed;
  if(speed>36) car.applyNitro();
  if(speed<0) car.reverseHeld=true;
  const row={name,degrees,speed,side,mode,init,lane,grade:g.grade,bank:g.bank,status:{},work:{},
    first:null,last:null,contacts:0,slide:0,slideSpeed:0,events:{},ticks:0,samples:[]};
  let actor;
  try { actor=d.spawn(init,dynamics(car)); }
  catch(e) {return {...row,unavailable:e.message}}
  const entry=d.read(actor);
  const digest=hash();
  let at120, legacy=d===flat, afterLegacy=0;
  if(legacy) row.legacy={ticks:0,contacts:0,maxSpeedDelta:0,maxYawDelta:0};
  for(let i=0;i<180;i++){
    const p=d.read(actor);
    if(i===120) at120=p.station;
    const input={steer:mode==='held'||(mode==='release'&&i<30)?side:0,
      brake:(mode==='brake'&&i>=24)||mode==='reverse'};
    const r=d.step(actor,p,input);
    add(row.status,r.error??r.status);
    if(r.error){row.failure={p,input,r}; break}
    if(!repeat) audit(w,p,r,d===flat);
    const q=r.next;
    maximum(row.work,r.work);
    for(const event of r.events) add(row.events,event);
    if(q.side){
      if(!row.contacts){
        const v=r.request;
        const ref=w.move(p.x,p.y,p.z,p.yaw,p.owner,p.x+v.vx*h,p.z+v.vz*h,angle(p.yaw+v.delta));
        row.rawFirst=ref.status;
        row.first=i;
        row.impact=r.motion.impact;
        row.contactDeck=q.owner.deck;
      }
      row.contacts++; row.last=i;
      row.slide+=Math.abs(q.station-p.station);
      row.slideSpeed+=Math.abs(q.state.speed);
    }
    if(legacy){
      const events=[];
      car.step(h,input,track,events);
      if(car.x<164 || car.x>236 || q.x<164 || q.x>236) legacy=false;
      else {
        const a=row.legacy;
        a.ticks++;
        a.contacts+=car.wallContact;
        a.maxSpeedDelta=Math.max(a.maxSpeedDelta,Math.abs(car.speed-q.state.speed));
        a.maxYawDelta=Math.max(a.maxYawDelta,Math.abs(angle(car.yaw-q.yaw)));
        if(!a.contacts&&!row.contacts) {
          assert(Math.hypot(car.x-q.x,car.z-q.z)<1e-9);
          assert.deepEqual(dynamics(car),q.state);
        }
        if(i===119) afterLegacy=car.x;
        if(i===179) a.finalSecond=car.x-afterLegacy;
        a.end=[car.x,car.z,car.speed,car.yaw];
      }
    }
    row.ticks++;
    if(i===row.first || (i+1)%30===0) row.samples.push([i,q.station,q.lateral,q.state.speed,q.yaw,q.side]);
    digest.update(JSON.stringify([input,r]));
  }
  const end=d.read(actor);
  d.dispose(actor);
  row.digest=digest.digest('hex');
  row.travel=end.station-entry.station;
  row.finalSecond=at120===undefined?null:end.station-at120;
  row.trigger=row.ticks===180 && Math.abs(row.finalSecond)<.5;
  row.recoveryTicks=row.last===null?null:row.last===179?'ongoing':row.last-row.first+1;
  row.slideSpeed/=row.contacts||1;
  return row;
}
let failures=0;
function test(...args) {
  const a=run(...args,false),b=run(...args,true);
  assert.deepEqual(a,b);
  console.log(JSON.stringify(a));
  if(a.failure||a.unavailable||a.trigger||!a.contacts) failures++;
}
for(const name of Object.keys(stations)) for(const side of [-1,1]){
  for(const deg of [5,15,30,45,60,75,90]) for(const speed of [8,22,35])
    test(name,deg,speed,side,'release');
  for(const mode of ['held','brake','reverse','tangent','burst','opposite']){
    const deg=({reverse:-35,tangent:3,opposite:115})[mode]??45;
    test(name,deg,mode==='reverse'?-9:mode==='burst'?47:22,side,mode);
  }
}
assert.equal(failures,0,'review wall rows');
