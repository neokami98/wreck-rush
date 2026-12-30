import { flat } from './surface-fixture.mjs';
import { bends } from './curve-fixture.mjs';

export function straight() {
  const d=flat(bends(2));
  d.knots[9].tangent[0]=-85;
  return {...d,schemaVersion:5,crossings:[]};
}

export function ground(world,s,lateral=0) {
  const p=world.road.sample(s,lateral), g=world.road.guideAt(p.u);
  const {hit}=world.road.acquire(p.x,p.z,p.y,1e-8);
  return [p.x,p.y,p.z,Math.atan2(g.tx,g.tz),hit.owner];
}
