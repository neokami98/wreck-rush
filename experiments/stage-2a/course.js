// Switchglass. Two straight diagonals and unequal returning lobes.
// x, y, z, dx/du, dy/du, dz/du, half-width, bank radians.
export function course() {
  const rows = [
    [-78,6,-108, 0,5,86, 8,-.13],
    [-55,11,-55, 55,0,55, 8,0],
    [0,11,0, 55,0,55, 8,0],
    [55,11,55, 55,0,55, 8,0],
    [78,8,108, 0,-6,88, 7,.09],
    [0,3,186, -124,-3,0, 6,.16],
    [-78,0,108, 0,0,-88, 7,.11],
    [-55,0,55, 55,0,-55, 7,0],
    [0,0,0, 55,0,-55, 7,0],
    [55,0,-55, 55,0,-55, 7,0],
    [84,-2,-124, 0,0,-101, 8,-.08],
    [0,0,-205, -128,5,0, 9,-.17]
  ];
  return {schemaVersion:5,closed:true,tolerance:.025,
    knots:rows.map(([x,y,z,a,b,c,halfWidth,bank])=>
      ({point:[x,y,z],tangent:[a,b,c],halfWidth,bank})),
    crossings:[{id:'glass',upper:[1,3],lower:[7,9],thickness:.5,headroom:3,margin:.25}]};
}

export const angle = a=>Math.atan2(Math.sin(a),Math.cos(a));
export function start(road,s,lane=0,offset=0) {
  const p=road.sample(s,lane), g=road.guideAt(p.u);
  const hit=road.acquire(p.x,p.z,p.y,1e-8).hit;
  if (!hit || hit.cell!==p.cell) throw Error('start cell mismatch');
  return {x:p.x,y:hit.y,z:p.z,owner:hit.owner,yaw:Math.atan2(g.tx,g.tz)+offset};
}

// Deterministic test controls, always steering from the last committed pose.
export function follow(road,p,reverse=false,lane=0) {
  const dir=reverse?-1:1, look=reverse?5:Math.max(9,p.state.speed*.46);
  const goal=road.sample(p.s+dir*look,lane);
  const error=angle(Math.atan2(dir*(goal.x-p.x),dir*(goal.z-p.z))-p.yaw);
  return {steer:Math.max(-1,Math.min(1,-dir*error*4)),brake:reverse};
}
