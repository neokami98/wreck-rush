// Experimental planar queries. Kept outside the schema 1 import graph.
import { buildPlanar } from './maps/planar.js';

const EPS = 1e-8;
const clamp = (x, end) => Math.max(0, Math.min(end, x));

function inputs(x, z, radius) {
  if (!(Number.isFinite(x) && Number.isFinite(z) && Math.abs(x) <= 20000 && Math.abs(z) <= 20000 &&
        Number.isFinite(radius) && radius >= 0 && radius <= 2.5)) {
    throw new RangeError('expected planar metres within ±20 km and radius 0 to 2.5 m');
  }
}

function contains(e, x, z) {
  if (x < e.minX - EPS || x > e.maxX + EPS || z < e.minZ - EPS || z > e.maxZ + EPS) return false;
  for (const f of e.faces) if ((x - f.a.x) * f.nx + (z - f.a.z) * f.nz < -EPS) return false;
  return true;
}

function pose(r, e, d, out, px, pz) {
  const t = d / e.length, { a, b } = e;
  out.id = r.id;
  out.index = e.index;
  out.s = e.s + d;
  out.anchor = r.closed ? out.s : r.entry + (r.exit - r.entry) * (out.s / r.length);
  out.x = t === 1 ? b.x : a.x + (b.x - a.x) * t;
  out.z = t === 1 ? b.z : a.z + (b.z - a.z) * t;
  out.tx = e.tx;
  out.tz = e.tz;
  out.nx = e.nx;
  out.nz = e.nz;
  out.halfWidth = a.w + (b.w - a.w) * t;
  out.leftX = a.left.x + (b.left.x - a.left.x) * t;
  out.leftZ = a.left.z + (b.left.z - a.left.z) * t;
  out.rightX = a.right.x + (b.right.x - a.right.x) * t;
  out.rightZ = a.right.z + (b.right.z - a.right.z) * t;
  if (r.smooth) {
    // The interpolated physical section defines the continuous driving frame.
    const x = out.rightX - out.leftX, z = out.rightZ - out.leftZ;
    const width = Math.sqrt(x*x + z*z);
    out.halfWidth = width/2;
    out.nx = x/width;
    out.nz = z/width;
    out.tx = out.nz;
    out.tz = -out.nx;
    if (e.chart) {
      const x = px ?? out.x, z = pz ?? out.z;
      for (const m of e.chart) {
        if (!contains(m,x,z)) continue;
        const u = section(m,x,z), t = u/m.length;
        const cx = m.a.x + t*(m.b.x-m.a.x), cz = m.a.z + t*(m.b.z-m.a.z);
        const rx = m.a.right.x + t*(m.b.right.x-m.a.right.x) - cx;
        const rz = m.a.right.z + t*(m.b.right.z-m.a.right.z) - cz;
        const fraction = Math.abs(((x-cx)*rx+(z-cz)*rz)/(rx*rx+rz*rz));
        out.anchor += clamp(2-2*fraction,1)*(m.s+u-out.anchor);
        break;
      }
    }
  }
  return out;
}

function along(e, x, z) {
  return clamp((x - e.a.x) * e.tx + (z - e.a.z) * e.tz, e.length);
}

// Invert the ruled quad. The point lies on the section where
// cross(P - centre(t), right(t) - centre(t)) vanishes. Convexity gives
// opposite endpoint signs and the decreasing root. Rationalise near t=0.
function section(e, x, z) {
  const { a,b } = e;
  const px = x-a.x, pz = z-a.z, dx = b.x-a.x, dz = b.z-a.z;
  const rx = a.right.x-a.x, rz = a.right.z-a.z;
  const ux = b.right.x-b.x-rx, uz = b.right.z-b.z-rz;
  const A = dz*ux-dx*uz, B = px*uz-pz*ux-dx*rz+dz*rx, C = px*rz-pz*rx;
  if (C <= 0) return 0;
  if (A+B+C >= 0) return e.length;
  const root = Math.sqrt(Math.max(0,B*B-4*A*C));
  return clamp((B <= 0 ? 2*C/(root-B) : (-B-root)/(2*A))*e.length,e.length);
}

// First entry into the circular cap. Reject receding and tangent motion.
function cap(p, x, z, dx, dz, speed2, radius) {
  const u = x - p.x, v = z - p.z;
  const dot = u * dx + v * dz;
  if (dot >= 0) return Infinity;
  const cross = u * dz - v * dx;
  const disc = radius * radius * speed2 - cross * cross;
  // Treat tangency within 1e-10 m as grazing, including roundoff at seams.
  if (disc <= 2e-10 * radius * speed2) return Infinity;
  return Math.max(0, (-dot - Math.sqrt(disc)) / speed2);
}

// Finite rail expanded by a disc = strip plus two circular caps.
// The directed rail normal points into the road.
function impact(w, x, z, dx, dz, speed2, radius) {
  const vx = x - w.a.x, vz = z - w.a.z;
  const speed = dx * w.nx + dz * w.nz;
  const h = vx * w.nx + vz * w.nz;
  let t = Infinity;
  const sign = radius && h < 0 ? -1 : 1;
  if (sign * speed < -1e-12 && sign * h >= radius - EPS && sign * (h + speed) <= radius) {
    const u = Math.max(0, (sign * radius - h) / speed);
    const d = (vx + u * dx) * w.tx + (vz + u * dz) * w.tz;
    if (d >= -EPS && d <= w.length + EPS) t = u;
  }
  if (!radius) return t;
  return Math.min(t, cap(w.a, x, z, dx, dz, speed2, radius), cap(w.b, x, z, dx, dz, speed2, radius));
}

export function createGeometry(definition) {
  const { routes, cells, walls } = buildPlanar(definition);
  const names = Object.freeze(Array.from(routes.values(), r => Object.freeze({
    id: r.id, length: r.length, closed: r.closed, starts: Object.freeze(r.segments.map(e => e.s)),
    entry: r.entry, exit: r.exit,
    ...(r.smooth && { parameters: Object.freeze(r.segments.map(e => e.a.u)) }),
  })));
  for (const w of walls) {
    Object.freeze(w.a);
    Object.freeze(w.b);
    Object.freeze(w);
  }
  Object.freeze(walls);

  // Consecutive walls usually follow the same short piece of road. Skip
  // only whole groups that provably cannot improve the result. Padding
  // includes the face and endpoint tolerances. Keep original tie order.
  const groups = [];
  for (let start = 0; start < walls.length; start += 16) {
    const end = Math.min(start+16,walls.length);
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let j=start; j<end; j++) {
      const { a,b } = walls[j];
      minX = Math.min(minX,a.x,b.x);
      minZ = Math.min(minZ,a.z,b.z);
      maxX = Math.max(maxX,a.x,b.x);
      maxZ = Math.max(maxZ,a.z,b.z);
    }
    groups.push({ start,end,minX:minX-3*EPS,minZ:minZ-3*EPS,maxX:maxX+3*EPS,maxZ:maxZ+3*EPS });
  }

  function firstImpact(x,z,dx,dz,speed2,radius) {
    const left = Math.min(x,x+dx)-radius, right = Math.max(x,x+dx)+radius;
    const top = Math.min(z,z+dz)-radius, bottom = Math.max(z,z+dz)+radius;
    let first = Infinity;
    for (const g of groups) {
      if (g.minX>right || g.maxX<left || g.minZ>bottom || g.maxZ<top) continue;
      for (let i=g.start; i<g.end; i++) {
        first = Math.min(first,impact(walls[i],x,z,dx,dz,speed2,radius));
      }
    }
    return first;
  }

  function sample(id, s, out = {}) {
    const r = routes.get(id);
    if (!r || !Number.isFinite(s)) throw new RangeError('expected a route ID and finite distance');
    if (r.closed) {
      s %= r.length;
      if (s < 0) s += r.length;
      if (s === r.length) s = 0;
    } else s = clamp(s, r.length);
    let lo = 0, hi = r.segments.length;
    while (hi > lo + 1) {
      const mid = (lo + hi) >> 1;
      if (r.segments[mid].s > s) hi = mid;
      else lo = mid;
    }
    const e = r.segments[lo];
    return pose(r, e, s === r.length ? e.length : s - e.s, out);
  }

  function inside(x, z, id) {
    for (const e of cells) if ((!id || id === e.id) && contains(e, x, z)) return e;
    return null;
  }

  // Global recovery scans every segment. Continuous projection only considers
  // the occupied cell and its neighbours, even on a folded-back route.
  function project(x, z, cell, out) {
    const local = cell && routes.get(cell.id);
    let best = Infinity, selected, d;
    const list = local ? local.segments : cells;
    const n = list.length;
    const span = local?.smooth ? 0 : 1;
    for (let i = local ? cell.index - span : 0; i < (local ? cell.index + span + 1 : n); i++) {
      if (local && !local.closed && (i < 0 || i >= n)) continue;
      const e = list[(i + n) % n];
      const u = local?.smooth ? section(e,x,z) : along(e, x, z);
      const a = x - e.a.x - u * e.tx, b = z - e.a.z - u * e.tz;
      const dist = a * a + b * b;
      if (dist < best - 1e-18) {
        best = dist;
        selected = e;
        d = u;
      }
    }
    const r = routes.get(selected.id);
    // Use the outgoing frame at a vertex, including main zero.
    if (d >= selected.length - 1e-10 && (r.closed || selected.index + 1 < r.segments.length)) {
      selected = r.segments[(selected.index + 1) % r.segments.length];
      d = 0;
    }
    if (local) pose(r, selected, d, out, x, z);
    else pose(r, selected, d, out);
    out.px = x;
    out.pz = z;
    out.distance = Math.sqrt(best);
    out.lateral = (x - out.x) * out.nx + (z - out.z) * out.nz;
    out.margin = out.halfWidth - out.distance;
    return out;
  }

  function nearest(x, z, out = {}) {
    inputs(x, z, 0);
    return project(x, z, null, out);
  }

  function acquire(x, z, out = {}) {
    inputs(x, z, 0);
    const cell = inside(x, z);
    return cell ? project(x, z, cell, out) : null;
  }

  function clearance(x, z, radius, out) {
    const onRoad = !!inside(x, z);
    let best = Infinity, wall;
    for (const g of groups) {
      const dx = Math.max(0,g.minX-x,x-g.maxX), dz = Math.max(0,g.minZ-z,z-g.maxZ);
      if (dx*dx+dz*dz > best) continue;
      for (let i=g.start; i<g.end; i++) {
        const e = walls[i], u = along(e, x, z);
        const cx = e.a.x + e.tx * u, cz = e.a.z + e.tz * u;
        const d2 = (x - cx) ** 2 + (z - cz) ** 2;
        if (d2 < best) {
          best = d2;
          wall = e;
          out.cx = cx;
          out.cz = cz;
        }
      }
    }
    const d = Math.sqrt(best) * (onRoad ? 1 : -1);
    out.wall = wall;
    out.inside = onRoad;
    out.nx = Math.abs(d) > EPS ? (x - out.cx) / d : wall.nx;
    out.nz = Math.abs(d) > EPS ? (z - out.cz) / d : wall.nz;
    out.clearance = d - radius;
    out.fits = out.clearance >= -EPS;
    out.penetration = Math.max(0, -out.clearance);
    return out;
  }

  function boundary(x, z, radius = 0, out = {}) {
    inputs(x, z, radius);
    clearance(x, z, radius, out);
    out.x = x;
    out.z = z;
    out.corrected = false;
    if (!out.fits) {
      // Corners can have two active constraints. Recheck each proposed
      // position and report failure explicitly if the budget runs out.
      const scratch = {};
      let a = x, b = z, c = out;
      for (let i = 0; i < 12; i++) {
        a += c.nx * (c.penetration + 1e-6);
        b += c.nz * (c.penetration + 1e-6);
        c = clearance(a, b, radius, scratch);
        if (c.fits) {
          out.x = a;
          out.z = b;
          out.corrected = true;
          break;
        }
      }
    }
    return out;
  }

  function sweep(x, z, dx, dz, radius = 0, out = {}) {
    inputs(x, z, radius);
    if (!Number.isFinite(dx) || !Number.isFinite(dz) || dx * dx + dz * dz > 64) {
      throw new RangeError('sweep displacement exceeds 8 m');
    }
    clearance(x, z, radius, out);
    const speed2 = dx * dx + dz * dz;
    out.invalidStart = !out.fits;
    let first = out.invalidStart ? 0 : Infinity;
    if (!out.invalidStart && speed2 > 0) {
      first = firstImpact(x,z,dx,dz,speed2,radius);
    }
    out.hit = first <= 1;
    out.time = Math.min(1, first);
    out.x = x + dx * out.time;
    out.z = z + dz * out.time;
    if (out.time > 0 && speed2 > 0) clearance(out.x, out.z, radius, out);
    return out;
  }

  function follow(previous, x, z, out = {}) {
    const { id, px, pz, index } = previous;
    inputs(x, z, 0);
    inputs(px, pz, 0);
    const route = routes.get(id);
    if (!route || Math.hypot(x - px, z - pz) > 1) return null;
    // A previous projection is a hint only. Validate both positions against
    // the actual convex cell before skipping the two occupancy scans.
    const list = route.segments;
    if (Number.isInteger(index) && index >= 0 && index < list.length) {
      // Near a mitre the projected segment can differ from the occupied
      // cell. Try its neighbours too, wrapping only on the closed route.
      for (let k = 0; k < 3; k++) {
        const i = index + (k === 2 ? -1 : k);
        const hint = list[route.closed ? (i + list.length) % list.length : i];
        if (hint && contains(hint, px, pz) && contains(hint, x, z)) {
          return project(x, z, hint, out);
        }
      }
    }
    if (!inside(px, pz, id)) return null;
    const cell = inside(x, z, id) || inside(x, z);
    if (!cell) return null;
    // A change of occupied strip is legal only via a real opening. A straight
    // step within one convex cell cannot cross an external wall.
    if (!contains(cell, px, pz)) {
      if (firstImpact(px,pz,x-px,z-pz,0,0) < 1 - EPS) return null;
    }
    return project(x, z, cell, out);
  }

  return Object.freeze({ routes: names, walls, sample, nearest, acquire, follow, boundary, sweep });
}
