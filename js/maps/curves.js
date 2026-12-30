// Hermite spans converted to cubic Beziers. Only the resulting strip is
// physical. Each leaf carries a bound for both offsets as well as its centre.
const mid = (a, b) => ({ x: (a.x+b.x)/2, z: (a.z+b.z)/2 });
const delta = (a, b) => ({ x: b.x-a.x, z: b.z-a.z });
const norm = v => Math.hypot(v.x, v.z);

function knot(data, path, w) {
  if (!data || Object.getPrototypeOf(data) !== Object.prototype ||
      Object.keys(data).some(k => k !== 'point' && k !== 'tangent')) {
    throw new TypeError(path + ': expected only point and tangent');
  }
  for (const key of ['point','tangent']) {
    const p = data[key];
    if (!Array.isArray(p) || p.length !== 2 ||
        !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || Math.max(Math.abs(p[0]),Math.abs(p[1])) > 10000) {
      throw new TypeError(path + '.' + key + ': expected finite [x,z] within ±10 km');
    }
  }
  const [x,z] = data.point, [dx,dz] = data.tangent;
  if (Math.hypot(dx,dz) < .1) throw new TypeError(path + ': degenerate tangent');
  if (!(Number.isFinite(w) && w >= 3.5 && w <= 16)) throw new TypeError(path + ': invalid halfWidth');
  return { x,z,dx,dz,w };
}

function vertex(p, direction, w, u) {
  const scale = w / norm(direction);
  return { x:p.x, z:p.z, w, u,
    left: { x:p.x + direction.z*scale, z:p.z - direction.x*scale },
    right: { x:p.x - direction.z*scale, z:p.z + direction.x*scale } };
}

export function flatten(data, id, closed, tolerance, budget) {
  const { knots, halfWidth } = data;
  if (!Array.isArray(knots) || knots.length < (closed ? 3 : 2) || knots.length > 128) {
    throw new TypeError(id + '.knots: expected up to 128 knots, at least 3 closed or 2 open');
  }
  const profile = Array.isArray(halfWidth);
  if (profile && halfWidth.length !== knots.length) throw new TypeError(id + '.halfWidth: need one width per knot');
  const controls = Array.from(knots, (k,i) => knot(k, id+'.knots['+i+']', profile ? halfWidth[i] : halfWidth));
  const vertices = [];
  function split(a,b,c,d,w,y,u,end,depth) {
    const ab = delta(a,b), bc = delta(b,c), cd = delta(c,d), chord = delta(a,d);
    const length = norm(chord);
    const path = id + '.knots[' + Math.floor(u) + ']';
    // Derivative control polygon projected onto the chord. Convexity gives
    // a speed floor v. M and J bound the second and third derivatives on [0,1].
    const forward = p => (p.x*chord.x + p.z*chord.z)/length;
    const v = 3 * Math.min(forward(ab),forward(bc),forward(cd));
    const l = delta(ab,bc), r = delta(bc,cd);
    const M = 6*Math.max(norm(l),norm(r)), J = 6*norm(delta(l,r));
    const turn = M/v, width = Math.max(w,y);
    // Unit normal N has |N'| <= M/v, |N''| <= J/v + 3(M/v)^2.
    // Linear interpolation error <= max second derivative / 8.
    const error = (M + 2*Math.abs(y-w)*turn + width*(J/v + 3*turn*turn))/8;
    if (v > 0 && length <= 12 && turn <= .1 && width*turn <= .8*v && error <= tolerance) {
      if (vertices.length >= budget) throw new TypeError(id + ': exceeds 2048 total smooth segments');
      vertices.push(vertex(a,ab,w,u));
      if (!closed && end === controls.length-1) vertices.push(vertex(d,cd,y,end));
      return;
    }
    if (depth >= 14 || Math.max(norm(ab),norm(bc),norm(cd)) < .03) {
      throw new TypeError(path + ': curvature, offset or precision limit');
    }
    const e = mid(a,b), f = mid(b,c), g = mid(c,d);
    const h = mid(e,f), i = mid(f,g), j = mid(h,i);
    const m = (w+y)/2, t = (u+end)/2;
    split(a,e,h,j,w,m,u,t,depth+1);
    split(j,i,g,d,m,y,t,end,depth+1);
  }
  for (let i = 0; i < controls.length - (closed ? 0 : 1); i++) {
    const a = controls[i], d = controls[(i+1)%controls.length];
    const b = { x:a.x+a.dx/3, z:a.z+a.dz/3 }, c = { x:d.x-d.dx/3, z:d.z-d.dz/3 };
    if (Math.max(Math.abs(b.x),Math.abs(b.z),Math.abs(c.x),Math.abs(c.z)) > 10000) {
      throw new TypeError(id + '.knots[' + i + ']: control hull exceeds ±10 km');
    }
    split(a,b,c,d,a.w,d.w,i,i+1,0);
  }
  return vertices;
}
