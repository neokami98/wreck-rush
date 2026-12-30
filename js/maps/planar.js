// Internal planar strips. No registration, rendering or race rules.
import { flatten } from './curves.js';
function check(ok, path, message) {
  if (!ok) throw new TypeError(path + ': ' + message);
}

function fields(obj, path, keys) {
  check(obj && Object.getPrototypeOf(obj) === Object.prototype, path, 'expected plain data');
  for (const key of Object.keys(obj)) check(keys.includes(key), path + '.' + key, 'unsupported planar field');
}

const EPS = 1e-6;
const dot = (a, b) => a.tx * b.tx + a.tz * b.tz;
const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function edge(a, b) {
  const length = distance(a, b);
  const tx = (b.x - a.x) / length, tz = (b.z - a.z) / length;
  return { a, b, length, tx, tz, nx: -tz, nz: tx };
}

function side(e, p) {
  return (p.x - e.a.x) * e.nx + (p.z - e.a.z) * e.nz;
}

function polyline(data, id) {
  const { points, halfWidth } = data;
  check(Array.isArray(points) && points.length >= 4 && points.length <= 512,
    id + '.points', 'expected 4 to 512 distinct planar vertices');
  const n = points.length;
  const profile = Array.isArray(halfWidth);
  if (profile) check(halfWidth.length === n, id + '.halfWidth', 'need one knot per vertex');
  const vertices = [], seen = new Set();
  for (let i = 0; i < n; ++i) {
    const p = points[i], field = id + '.points[' + i + ']';
    check(Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) &&
      Math.abs(p[0]) <= 10000 && Math.abs(p[1]) <= 10000, field, 'expected finite [x,z] within ±10 km');
    check(!seen.has(p.join()), field, 'repeated vertex (closure is implicit)');
    seen.add(p.join());
    const w = profile ? halfWidth[i] : halfWidth;
    check(Number.isFinite(w) && w >= 3.5 && w <= 16, id + '.halfWidth[' + i + ']', 'expected 3.5 to 16 m');
    vertices.push({ x: p[0], z: p[1], w });
  }
  return vertices;
}

function route(data, main, path, tolerance, budget) {
  const key = tolerance ? 'knots' : 'points';
  fields(data, path, main ? ['id',key,'halfWidth','entry','exit'] : [key,'halfWidth']);
  const id = main ? data.id : 'main', closed = !main;
  check(typeof id === 'string' && id.length <= 32 && /^[a-z][a-z0-9-]*$/.test(id), path + '.id', 'invalid ID');
  const vertices = tolerance ? flatten(data,id,closed,tolerance,budget) : polyline(data,id);
  const n = vertices.length, segments = [];
  let length = 0;
  for (let i = 0; i < (closed ? n : n - 1); ++i) {
    const e = edge(vertices[i], vertices[(i + 1) % n]);
    if (tolerance) check(e.length >= .1, id + '.cell[' + i + ']', 'smooth segment below 0.1 m');
    else check(e.length >= 2 && e.length <= 300, id + '.points[' + i + ']', 'segment must be 2 to 300 m');
    check(Math.abs(e.a.w - e.b.w) <= .15 * e.length, id + '.halfWidth[' + i + ']', 'taper exceeds 15%');
    segments.push({ ...e, id, index: i, s: length });
    length += e.length;
  }
  for (let i = 0; !tolerance && i < n; ++i) {
    const a = segments[i - 1] ?? (closed ? segments.at(-1) : segments[0]);
    const b = segments[i] ?? a;
    const cos = dot(a, b);
    check(cos >= .5 - 1e-12, id + '.points[' + i + ']', 'turn exceeds 60 degrees');
    // Offset projects to exactly w on both incident segment normals.
    const v = vertices[i], scale = v.w / (1 + cos);
    const dx = (a.nx + b.nx) * scale, dz = (a.nz + b.nz) * scale;
    v.left = { x: v.x - dx, z: v.z - dz };
    v.right = { x: v.x + dx, z: v.z + dz };
  }
  for (const e of segments) {
    const { a, b } = e;
    const corners = [a.left, b.left, b.right, a.right];
    const faces = corners.map((p, i) => edge(p, corners[(i + 1) % 4]));
    check(faces.every((f, i) => f.length >= (tolerance ? .02 : .5) && side(f, corners[(i + 2) % 4]) > EPS) &&
      dot(faces[0], e) > .9 && dot(faces[2], e) < -.9,
      id + '.' + key + '[' + (a.u ?? e.index) + ']', 'collapsed, folded or steep offset edge');
    e.faces = faces;
    e.minX = Math.min(...corners.map(p => p.x));
    e.maxX = Math.max(...corners.map(p => p.x));
    e.minZ = Math.min(...corners.map(p => p.z));
    e.maxZ = Math.max(...corners.map(p => p.z));
  }
  return { id, length, closed, segments, smooth: !!tolerance };
}

// Separating axes of both convex cells. Even tangency is illegal outside a
// declared connection or the shared section of consecutive cells.
function separated(a, b) {
  for (const f of a.faces) if (b.faces.every(g => side(f, g.a) < -EPS)) return true;
  return false;
}

function overlap(a, b) {
  if (a.maxX + EPS < b.minX || b.maxX + EPS < a.minX ||
      a.maxZ + EPS < b.minZ || b.maxZ + EPS < a.minZ) return false;
  return !separated(a, b) && !separated(b, a);
}

// A mouth fits strictly within one main cell. Both rails must leave through
// the same side. Remove precisely the covered portions of all three rails.
function attach(main, branch, key, s) {
  const path = branch.id + '.' + key;
  const m = main.segments.find(e => s >= e.s && s < e.s + e.length);
  const start = key === 'entry';
  const b = start ? branch.segments[0] : branch.segments.at(-1);
  const tip = start ? b.a : b.b, far = start ? b.b : b.a;
  check(m && distance(tip, mix(m.a, m.b, (s - m.s) / m.length)) <= EPS, path, 'disconnected main anchor');
  check(!m.mouth && dot(m, b) >= .5, path, 'need a separate main cell and a forward heading');
  check(m.faces.every(f => side(f, tip.left) > EPS && side(f, tip.right) > EPS),
    path, 'end section must fit inside the main cell');
  const f = [m.faces[0], m.faces[2]].find(g => side(g, far.left) < -EPS && side(g, far.right) < -EPS);
  check(f, path, 'first/last segment must clear one main rail');
  const cuts = [];
  for (const g of [b.faces[0], b.faces[2]]) {
    const t = side(f, g.a) / (side(f, g.a) - side(f, g.b));
    const p = mix(g.a, g.b, t);
    const d = (p.x - f.a.x) * f.tx + (p.z - f.a.z) * f.tz;
    check(d > EPS && d < f.length - EPS, path, 'mouth crosses a main cell seam');
    cuts.push({ d, p });
    if (side(f, g.a) > 0) g.from = p;
    else g.to = p;
  }
  cuts.sort((a, b) => a.d - b.d);
  f.gap = cuts;
  m.mouth = b;
  branch[key] = s;
}

export function buildPlanar(data) {
  const smooth = data?.schemaVersion === 3;
  fields(data, 'geometry', smooth ? ['schemaVersion','main','branches','tolerance'] : ['schemaVersion','main','branches']);
  check(smooth || data.schemaVersion === 2, 'schemaVersion', 'expected planar geometry 2 or 3');
  const tolerance = smooth && data.tolerance === undefined ? .025 : data.tolerance;
  if (smooth) check(Number.isFinite(tolerance) && tolerance >= .005 && tolerance <= .04,
    'tolerance', 'expected 0.005 to 0.04 m');
  check(Array.isArray(data.branches) && data.branches.length <= 6, 'branches', 'expected up to 6 branches');
  check(!smooth || !data.branches.length, 'branches', 'smooth mouths unsupported');
  const main = route(data.main, null, 'main', tolerance, 2048);
  const routes = new Map([['main', main]]);
  let total = main.length, count = main.segments.length;
  for (const [i, def] of data.branches.entries()) {
    const b = route(def, main, 'branches[' + i + ']');
    check(!routes.has(b.id), b.id + '.id', 'duplicate route');
    total += b.length;
    count += b.segments.length;
    check(count <= 1024, b.id + '.points', 'exceeds 1024 segments total');
    const { entry, exit } = def;
    check(Number.isFinite(entry) && Number.isFinite(exit) && entry > 0 && entry < exit && exit < main.length,
      b.id + '.entry/exit', 'need ordered main distances strictly inside one lap');
    for (const r of routes.values()) {
      if (!r.closed) check(exit < r.entry || entry > r.exit, b.id + '.entry/exit', 'overlapping branch spans');
    }
    attach(main, b, 'entry', entry);
    attach(main, b, 'exit', exit);
    routes.set(b.id, b);
  }
  check(total <= 20000, 'geometry.length', 'exceeds 20 km total');
  const cells = [], walls = [];
  for (const r of routes.values()) {
    for (const e of r.segments) {
      for (const prev of cells) {
        if (prev.id === e.id && (e.index === prev.index + 1 ||
          (r.closed && !prev.index && e.index === r.segments.length - 1))) continue;
        if (prev.mouth !== e && overlap(prev, e)) {
          throw new TypeError(e.id + '[' + e.index + '] overlaps ' + prev.id + '[' + prev.index + ']');
        }
      }
      cells.push(e);
      for (const i of [0, 2]) {
        const f = e.faces[i];
        const add = (a, b) => walls.push({ ...edge(a, b), id: e.id, index: e.index, side: i ? 'right' : 'left' });
        if (f.gap) {
          add(f.a, f.gap[0].p);
          add(f.gap[1].p, f.b);
        } else add(f.from ?? f.a, f.to ?? f.b);
      }
    }
  }
  return { routes, cells, walls };
}
