// Synthetic planar reference paths only. Derivatives are metres per span.
export const knot = (x,z,dx,dz) => ({ point:[x,z], tangent:[dx,dz] });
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
