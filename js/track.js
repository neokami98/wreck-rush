// Wreck Rush — builds a track from map data: centreline, shortcut, walls, lap progress.
// Pure math (no rendering, no DOM).

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Centripetal Catmull-Rom through the control points (closed loop).
function sampleClosedSpline(points, perSegment) {
  const n = points.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    const d01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const d12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const d23 = Math.hypot(p3[0] - p2[0], p3[1] - p2[1]);
    const t0 = 0;
    const t1 = t0 + Math.sqrt(d01);
    const t2 = t1 + Math.sqrt(d12);
    const t3 = t2 + Math.sqrt(d23);
    for (let k = 0; k < perSegment; k++) {
      const t = t1 + ((t2 - t1) * k) / perSegment;
      out.push(catmullPoint(p0, p1, p2, p3, t0, t1, t2, t3, t));
    }
  }
  return out;
}

// Centripetal Catmull-Rom along an open polyline (clamped endpoints).
function sampleOpenSpline(points, perSegment) {
  const n = points.length;
  const out = [];
  for (let i = 0; i < n - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const p0 = i === 0 ? [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]] : points[i - 1];
    const p3 = i + 2 >= n ? [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]] : points[i + 2];
    const d01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const d12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const d23 = Math.hypot(p3[0] - p2[0], p3[1] - p2[1]);
    const t0 = 0;
    const t1 = t0 + Math.sqrt(d01);
    const t2 = t1 + Math.sqrt(d12);
    const t3 = t2 + Math.sqrt(d23);
    for (let k = 0; k < perSegment; k++) {
      const t = t1 + ((t2 - t1) * k) / perSegment;
      out.push(catmullPoint(p0, p1, p2, p3, t0, t1, t2, t3, t));
    }
  }
  const last = points[n - 1];
  out.push([last[0], last[1]]);
  return out;
}

function catmullPoint(p0, p1, p2, p3, t0, t1, t2, t3, t) {
  const w01 = (t - t0) / (t1 - t0);
  const w12 = (t - t1) / (t2 - t1);
  const w23 = (t - t2) / (t3 - t2);
  const a1x = p0[0] + (p1[0] - p0[0]) * w01;
  const a1z = p0[1] + (p1[1] - p0[1]) * w01;
  const a2x = p1[0] + (p2[0] - p1[0]) * w12;
  const a2z = p1[1] + (p2[1] - p1[1]) * w12;
  const a3x = p2[0] + (p3[0] - p2[0]) * w23;
  const a3z = p2[1] + (p3[1] - p2[1]) * w23;
  const wb1 = (t - t0) / (t2 - t0);
  const wb2 = (t - t1) / (t3 - t1);
  const b1x = a1x + (a2x - a1x) * wb1;
  const b1z = a1z + (a2z - a1z) * wb1;
  const b2x = a2x + (a3x - a2x) * wb2;
  const b2z = a2z + (a3z - a2z) * wb2;
  const wc = (t - t1) / (t2 - t1);
  return [b1x + (b2x - b1x) * wc, b1z + (b2z - b1z) * wc];
}

// Resample a dense polyline at uniform arc length.
function resamplePath(dense, closed, spacingTarget) {
  const m = dense.length;
  const edges = closed ? m : m - 1;
  const cum = new Float64Array(edges + 1);
  for (let i = 0; i < edges; i++) {
    const a = dense[i];
    const b = dense[(i + 1) % m];
    cum[i + 1] = cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const total = cum[edges];
  const count = closed
    ? Math.max(16, Math.round(total / spacingTarget))
    : Math.max(2, Math.round(total / spacingTarget) + 1);
  // The actual arc length is only known here. Bound allocations before creating
  // the route buffers, even for finite but impractically small sampleSpacing.
  if (!(total > 0 && total <= 100000 && count <= 65536)) {
    throw new RangeError((closed ? 'track' : 'track.shortcut') +
      ': check controlPoints and sampleSpacing (max 100 km and 65536 samples per route)');
  }
  const spacing = closed ? total / count : total / (count - 1);
  const x = new Float64Array(count);
  const z = new Float64Array(count);
  let seg = 0;
  for (let i = 0; i < count; i++) {
    const s = i * spacing;
    while (seg < edges - 1 && cum[seg + 1] < s - 1e-9) seg++;
    const a = dense[seg];
    const b = dense[(seg + 1) % m];
    const span = cum[seg + 1] - cum[seg];
    const w = span > 1e-9 ? clamp((s - cum[seg]) / span, 0, 1) : 0;
    x[i] = a[0] + (b[0] - a[0]) * w;
    z[i] = a[1] + (b[1] - a[1]) * w;
  }
  return { count, spacing, length: total, x, z, closed };
}

function computeTangents(route) {
  const n = route.count;
  const { x, z, closed } = route;
  route.tx = new Float64Array(n);
  route.tz = new Float64Array(n);
  route.nx = new Float64Array(n);
  route.nz = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let a, b;
    if (closed) {
      a = (i - 1 + n) % n;
      b = (i + 1) % n;
    } else {
      a = Math.max(0, i - 1);
      b = Math.min(n - 1, i + 1);
    }
    let dx = x[b] - x[a];
    let dz = z[b] - z[a];
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    route.tx[i] = dx;
    route.tz[i] = dz;
    route.nx[i] = -dz; // right of the travel direction
    route.nz[i] = dx;
  }
}

// Nearest point on one route. Writes into out:
// { index, u, s (progress along the lap), cx, cz, tx, tz, nx, nz, lateral, dist2, halfWidth, shortcut }
function projectPath(route, px, pz, out) {
  const n = route.count;
  const xs = route.x;
  const zs = route.z;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < n; i++) {
    const dx = px - xs[i];
    const dz = pz - zs[i];
    const d = dx * dx + dz * dz;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  const closed = route.closed !== false;
  let bestDist = Infinity;
  let bestI0 = best;
  let bestU = 0;
  let bestCx = xs[best];
  let bestCz = zs[best];
  for (let k = 0; k < 2; k++) {
    let i0 = best - 1 + k;
    let i1 = i0 + 1;
    if (closed) {
      i0 = ((i0 % n) + n) % n;
      i1 = (i0 + 1) % n;
    } else if (i0 < 0 || i1 >= n) {
      continue;
    }
    const ax = xs[i0];
    const az = zs[i0];
    const bx = xs[i1] - ax;
    const bz = zs[i1] - az;
    const len2 = bx * bx + bz * bz || 1;
    let u = ((px - ax) * bx + (pz - az) * bz) / len2;
    u = clamp(u, 0, 1);
    const cx = ax + bx * u;
    const cz = az + bz * u;
    const dx = px - cx;
    const dz = pz - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDist) {
      bestDist = d2;
      bestI0 = i0;
      bestU = u;
      bestCx = cx;
      bestCz = cz;
    }
  }
  const i1 = closed ? (bestI0 + 1) % n : bestI0 + 1;
  let tx = route.tx[bestI0] + (route.tx[i1] - route.tx[bestI0]) * bestU;
  let tz = route.tz[bestI0] + (route.tz[i1] - route.tz[bestI0]) * bestU;
  const len = Math.hypot(tx, tz) || 1;
  tx /= len;
  tz /= len;
  const nx = -tz;
  const nz = tx;
  // Forward tangent along the actual wall polyline. When pinned at the end
  // of a segment (a tight corner), this points along the next segment so a
  // sliding car rounds the corner instead of wedging on the apex.
  let segI0 = bestI0;
  let segI1 = i1;
  if (bestU > 0.999) {
    if (closed) {
      segI0 = (bestI0 + 1) % n;
      segI1 = (segI0 + 1) % n;
    } else if (bestI0 + 2 < n) {
      segI0 = bestI0 + 1;
      segI1 = segI0 + 1;
    }
  }
  let stx = xs[segI1] - xs[segI0];
  let stz = zs[segI1] - zs[segI0];
  const slen = Math.hypot(stx, stz) || 1;
  out.index = bestI0;
  out.u = bestU;
  out.cx = bestCx;
  out.cz = bestCz;
  out.tx = tx;
  out.tz = tz;
  out.nx = nx;
  out.nz = nz;
  const nDot = (px - bestCx) * nx + (pz - bestCz) * nz;
  out.segTx = stx / slen;
  out.segTz = stz / slen;
  out.lateral = (nDot >= 0 ? 1 : -1) * Math.sqrt(bestDist);
  out.dist2 = bestDist;
  return out;
}

export class Track {
  constructor(cfg) {
    this.cfg = cfg;
    this.halfWidth = cfg.halfWidth;
    this.lapCount = cfg.laps;
    this.checkpointCount = cfg.checkpoints;
    this.gridBack = cfg.gridBack;

    // 1. Main loop from its control points.
    const dense = sampleClosedSpline(cfg.controlPoints, 160);
    const main = resamplePath(dense, true, cfg.sampleSpacing);
    this.count = main.count;
    this.spacing = main.spacing;
    this.length = main.length;
    this.closed = true;

    // Rotate so sample 0 sits on the start/finish line.
    let startIdx = 0;
    let bestD = Infinity;
    const sp = cfg.startPoint;
    for (let i = 0; i < main.count; i++) {
      const dx = main.x[i] - sp[0];
      const dz = main.z[i] - sp[1];
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        startIdx = i;
      }
    }
    this.x = new Float64Array(main.count);
    this.z = new Float64Array(main.count);
    for (let i = 0; i < main.count; i++) {
      const j = (startIdx + i) % main.count;
      this.x[i] = main.x[j];
      this.z[i] = main.z[j];
    }
    computeTangents(this);

    // 2. Optional shortcut: an open, narrower route between two main-loop points.
    this.shortcut = null;
    const sc = cfg.shortcut;
    if (sc && sc.controlPoints && sc.controlPoints.length >= 2) {
      const denseSc = sampleOpenSpline(sc.controlPoints, 120);
      const route = resamplePath(denseSc, false, cfg.sampleSpacing);
      computeTangents(route);
      route.halfWidth = sc.halfWidth != null ? sc.halfWidth : cfg.halfWidth * 0.65;

      // Progress along the lap is mapped from where it leaves the main loop to
      // where it rejoins, so ordered checkpoints work on the shortcut too.
      const scratch = {};
      projectPath(this, route.x[0], route.z[0], scratch);
      route.sFrom = clamp(scratch.index + scratch.u, 0, this.count) * this.spacing;
      if (route.sFrom >= this.length - 1e-6) route.sFrom = 0;
      projectPath(this, route.x[route.count - 1], route.z[route.count - 1], scratch);
      route.sTo = clamp(scratch.index + scratch.u, 0, this.count) * this.spacing;
      if (route.sTo >= this.length - 1e-6) route.sTo = 0;
      if (route.sTo <= route.sFrom) route.sTo += this.length;
      this.shortcut = route;
    }

    // Scratch projections reused by projectInto.
    this._pm = { index: 0, u: 0, s: 0, cx: 0, cz: 0, tx: 0, tz: 0, nx: 0, nz: 0, segTx: 0, segTz: 0, lateral: 0, dist2: 0, halfWidth: 0, shortcut: false };
    this._ps = { index: 0, u: 0, s: 0, cx: 0, cz: 0, tx: 0, tz: 0, nx: 0, nz: 0, segTx: 0, segTz: 0, lateral: 0, dist2: 0, halfWidth: 0, shortcut: true };

    // Bounding box covering both routes (useful for scenery and minimap).
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const add = (route) => {
      for (let i = 0; i < route.count; i++) {
        minX = Math.min(minX, route.x[i]);
        maxX = Math.max(maxX, route.x[i]);
        minZ = Math.min(minZ, route.z[i]);
        maxZ = Math.max(maxZ, route.z[i]);
      }
    };
    add(this);
    if (this.shortcut) add(this.shortcut);
    this.bounds = { minX, maxX, minZ, maxZ };
    this.center = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
  }

  wrapS(s) {
    const L = this.length;
    s %= L;
    return s < 0 ? s + L : s;
  }

  // Shortest signed arc from a to b (positive = forward along the track).
  deltaS(a, b) {
    const L = this.length;
    let d = b - a;
    if (d > L / 2) d -= L;
    else if (d < -L / 2) d += L;
    return d;
  }

  // True when moving from sPrev to sCur crosses `target` going forward.
  crossedForward(sPrev, sCur, target) {
    const L = this.length;
    const d = this.deltaS(sPrev, sCur);
    if (d <= 0) return false;
    let rel = (sPrev - target) % L;
    if (rel < 0) rel += L;
    return rel + d >= L - 1e-9;
  }

  // Pose at arc length s along the main loop. Writes into out {x,z,tx,tz,nx,nz,yaw}.
  sampleAt(s, out) {
    const n = this.count;
    s = this.wrapS(s);
    const f = s / this.spacing;
    const i0 = Math.floor(f) % n;
    const i1 = (i0 + 1) % n;
    const u = f - Math.floor(f);
    let tx = this.tx[i0] + (this.tx[i1] - this.tx[i0]) * u;
    let tz = this.tz[i0] + (this.tz[i1] - this.tz[i0]) * u;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    out.x = this.x[i0] + (this.x[i1] - this.x[i0]) * u;
    out.z = this.z[i0] + (this.z[i1] - this.z[i0]) * u;
    out.tx = tx;
    out.tz = tz;
    out.nx = -tz;
    out.nz = tx;
    out.yaw = Math.atan2(tx, tz);
    return out;
  }

  // Starting grid pose (a little before the start line).
  gridPose(out) {
    return this.sampleAt(this.length - this.gridBack, out);
  }

  _copyProjection(src, dst) {
    dst.s = src.s;
    dst.cx = src.cx;
    dst.cz = src.cz;
    dst.tx = src.tx;
    dst.tz = src.tz;
    dst.nx = src.nx;
    dst.nz = src.nz;
    dst.segTx = src.segTx;
    dst.segTz = src.segTz;
    dst.lateral = src.lateral;
    dst.index = src.index;
    dst.u = src.u;
    dst.dist2 = src.dist2;
    dst.halfWidth = src.halfWidth;
    dst.shortcut = src.shortcut;
  }

  // Closest point on whichever route the car is on. Writes into out:
  // {s, cx, cz, tx, tz, nx, nz, lateral, index, u, dist2, halfWidth, shortcut}.
  // s is lap progress (metres); lateral > 0 means right of travel.
  projectInto(px, pz, out) {
    const main = this._pm;
    projectPath(this, px, pz, main);
    let sMain = (main.index + main.u) * this.spacing;
    if (sMain >= this.length - 1e-6) sMain = 0;
    main.s = sMain;
    main.halfWidth = this.halfWidth;
    main.shortcut = false;

    const sc = this.shortcut;
    if (sc) {
      const short = this._ps;
      projectPath(sc, px, pz, short);
      const frac = (short.index + short.u) / (sc.count - 1);
      short.s = this.wrapS(sc.sFrom + (sc.sTo - sc.sFrom) * frac);
      short.halfWidth = sc.halfWidth;
      short.shortcut = true;
      const mhw = this.halfWidth;
      const shw = sc.halfWidth;
      // Pick the route whose corridor the point sits deeper inside. Using the
      // road margin (half-width minus distance to centreline) keeps the wide
      // main road authoritative at the fork/merge mouths, so a car on the
      // main road's edge cannot snap onto the narrower shortcut.
      const mainMargin = mhw - Math.sqrt(main.dist2);
      const shortMargin = shw - Math.sqrt(short.dist2);
      if (shortMargin > mainMargin) {
        this._copyProjection(short, out);
        return out;
      }
    }
    this._copyProjection(main, out);
    return out;
  }

  // Shortest distance from a point to one route's centreline.
  distanceToRoute(route, px, pz) {
    let best = Infinity;
    const n = route.count;
    for (let i = 0; i < n; i++) {
      const dx = px - route.x[i];
      const dz = pz - route.z[i];
      const d = dx * dx + dz * dz;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  // Shortest distance from any point to either route (scenery placement).
  distanceTo(px, pz) {
    let best = this.distanceToRoute(this, px, pz);
    if (this.shortcut) best = Math.min(best, this.distanceToRoute(this.shortcut, px, pz));
    return best;
  }
}

export default Track;
