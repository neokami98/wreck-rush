import assert from 'node:assert/strict';
import {course,start} from './course.js';
import {createDrive} from './drive.js';

const d=createDrive(course()), road=d.world.road;
assert.equal(road.crossings[0].gap,11);
const a=d.spawn(start(road,road.distanceAt(2)-32));
const initial=d.read(a);
assert.equal(d.step(a,initial,{steer:NaN}).error,'invalid-input');
assert.equal(d.read(a),initial);
let contacts=0;
for(let i=0;i<240;i++){
  const p=d.read(a), r=d.step(a,p,{steer:i<75?-1:0});
  assert(!r.error,JSON.stringify({i,p,r}));
  assert.equal(r.next.tick,i+1);
  assert.equal(d.step(a,p,{}).error,'stale');
  assert.equal(d.read(a),r.next);
  const q=r.next;
  assert.equal(d.world.fit(q.x,q.y,q.z,q.yaw,q.owner).bottom,q.bottom);
  if(q.side) contacts++;
}
assert(contacts>0 && d.read(a).station-initial.station>10);
console.log({cells:road.cells,length:road.length,contacts,tick:d.read(a).tick,travel:d.read(a).station-initial.station});
