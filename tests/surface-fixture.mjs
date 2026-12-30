// Technical inputs only. The elevated seam is mid-climb.
export const knot = (point,tangent,halfWidth=7,bank=0) => ({point,tangent,halfWidth,bank});
export const open = (...knots) => ({ schemaVersion:4, closed:false, knots });

export function flat({ main:{knots,halfWidth} }) {
  const xyz = ([x,z]) => [x,0,z];
  return {schemaVersion:4, closed:true, knots:knots.map(({point,tangent},i) =>
    knot(xyz(point),xyz(tangent),Array.isArray(halfWidth) ? halfWidth[i] : halfWidth))};
}

export function circuit(n=24,tolerance=.025) {
  const step = 2*Math.PI/n;
  const knots = Array.from({length:n},(_,i) => {
    const t = i*step, c = Math.cos, s = Math.sin;
    return knot([320*c(t)+35*s(3*t),30+14*s(2*t),245*s(t)+24*s(4*t)],
      [step*(-320*s(t)+105*c(3*t)),step*28*c(2*t),step*(245*c(t)+96*c(4*t))],
      8+1.5*s(3*t),.27*c(2*t+.2));
  });
  return { schemaVersion:4, closed:true, knots, tolerance };
}
