// Synthetic planar reference paths only. Derivatives are metres per span.
export const knot = (x,z,dx,dz) => ({ point:[x,z], tangent:[dx,dz] });

export function joined(rise = 23) {
  const d = 4*(Math.SQRT2-1)*60;
  return { schemaVersion:3, main:{
    halfWidth:[7,7,8,8,7,7,7,7,7,7,7,7,7,7],
    knots:[knot(0,0,d,0),knot(120,0,100,0),knot(220,4,100,0),
      knot(320,4,100,0),knot(420,0,100,0),knot(540,0,d,0),
      knot(600,60,0,d),knot(540,120,-d,0),knot(420,120,-100,0),knot(320,120,-100,0),
      knot(220,120,-100,0),knot(120,120,-100,0),knot(0,120,-d,0),knot(-60,60,0,-d)] },
    branches:[{ id:'spur',entry:1,exit:4,reach:110,halfWidth:[4,4.5,4.5,4],
      knots:[knot(120,0,100,rise),knot(220,26,100,0),knot(320,26,100,0),knot(420,0,100,-rise)] }] };
}
export function circle(r = 90, halfWidth = 7) {
  const d = 4*(Math.SQRT2-1)*r;
  return { schemaVersion:3, branches:[], main:{ halfWidth,
    knots:[knot(r,0,0,d),knot(0,r,-d,0),knot(-r,0,0,-d),knot(0,-r,d,0)] } };
}

export function bends(gap = .6) {
  const d = 4*(Math.SQRT2-1)*30, pinch = 4+gap/2;
  return { schemaVersion:3, branches:[], main:{
    halfWidth:[6,7,4,4,6,6,6,7,4,4,6,6],
    knots:[knot(0,-30,d,0),knot(70,-30,70,0),knot(160,-pinch,80,0),
      knot(240,-pinch,80,0),knot(330,-30,d,0),knot(360,0,0,d),
      knot(330,30,-d,0),knot(240,30,-80,0),knot(160,pinch,-80,0),
      knot(100,pinch,-60,0),knot(0,30,-d,0),knot(-30,0,0,-d)] } };
}
