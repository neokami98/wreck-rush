// Wreck Rush — track shape, walls, lap logic. Pure math (no rendering, no DOM).

import { CONFIG } from './config.js';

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
      out.push([b1x + (b2x - b1x) * wc, b1z + (b2z - b1z) * wc]);
    }
  }
  return out;
}

export class Track {
  constructor(cfg = CONFIG.track) {
    this.cfg = cfg;
    this.halfWidth = cfg.halfWidth;
    this.lapCount = cfg.laps;
    this.checkpointCount = cfg.checkpoints;
    this.gridBack = cfg.gridBack;

    // 1. Dense spline sampling.
    const dense = sampleClosedSpline(cfg.controlPoints, 160);
    const m = dense.length;
    const cum = new Float64Array(m + 1);
    for (let i = 0; i < m; i++) {
      const a = dense[i];
      const b = dense[(i + 1) % m];
      cum[i + 1] = cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    const total = cum[m];

    // 2. Uniform arc-length resampling.
    const count = Math.max(16, Math.round(total / cfg.sampleSpacing));
    const spacing = total / count;
    const rx = new Float64Array(count);
    const rz = new Float64Array(count);
    let seg = 0;
    for (let i = 0; i < count; i++) {
      const s = i * spacing;
      while (seg < m - 1 && cum[seg + 1] < s) seg++;
      const a = dense[seg];
      const b = dense[(seg + 1) % m];
      const span = cum[seg + 1] - cum[seg];
      const w = span > 1e-9 ? (s - cum[seg]) / span : 0;
      rx[i] = a[0] + (b[0] - a[0]) * w;
      rz[i] = a[1] + (b[1] - a[1]) * w;
    }

    // 3. Rotate so sample 0 sits on the start/finish line.
    let startIdx = 0;
    let bestD = Infinity;
    const sp = cfg.startPoint;
    for (let i = 0; i < count; i++) {
      const dx = rx[i] - sp[0];
      const dz = rz[i] - sp[1];
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        startIdx = i;
      }
    }

    this.count = count;
    this.spacing = spacing;
    this.length = spacing * count;
    this.x = new Float64Array(count);
    this.z = new Float64Array(count);
    this.tx = new Float64Array(count);
    this.tz = new Float64Array(count);
    this.nx = new Float64Array(count);
    this.nz = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const j = (startIdx + i) % count;
      this.x[i] = rx[j];
      this.z[i] = rz[j];
    }
    // Tangents (central difference) and right-hand normals.
    for (let i = 0; i < count; i++) {
      const a = (i - 1 + count) % count;
      const b = (i + 1) % count;
      let dx = this.x[b] - this.x[a];
      let dz = this.z[b] - this.z[a];
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      this.tx[i] = dx;
      this.tz[i] = dz;
      this.nx[i] = -dz; // right of the travel direction
      this.nz[i] = dx;
    }

    // Bounding box (useful for scenery placement).
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < count; i++) {
      minX = Math.min(minX, this.x[i]);
      maxX = Math.max(maxX, this.x[i]);
      minZ = Math.min(minZ, this.z[i]);
      maxZ = Math.max(maxZ, this.z[i]);
    }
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

  // Pose at arc length s. Writes into out {x,z,tx,tz,nx,nz,yaw}.
  sampleAt(s, out) {
    const L = this.length;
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

  // Closest point on the centreline. Writes into out:
  // {s, cx, cz, tx, tz, nx, nz, lateral, index}. lateral > 0 means right of travel.
  projectInto(px, pz, out) {
    const n = this.count;
    const xs = this.x;
    const zs = this.z;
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
    let bestDist = Infinity;
    let bestI0 = best;
    let bestU = 0;
    let bestCx = xs[best];
    let bestCz = zs[best];
    for (let k = 0; k < 2; k++) {
      const i0 = (best - 1 + k + n) % n;
      const i1 = (i0 + 1) % n;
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
    const i1 = (bestI0 + 1) % n;
    let tx = this.tx[bestI0] + (this.tx[i1] - this.tx[bestI0]) * bestU;
    let tz = this.tz[bestI0] + (this.tz[i1] - this.tz[bestI0]) * bestU;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    const nx = -tz;
    const nz = tx;
    let s = (bestI0 + bestU) * this.spacing;
    if (s >= this.length - 1e-6) s = 0;
    out.s = s;
    out.cx = bestCx;
    out.cz = bestCz;
    out.tx = tx;
    out.tz = tz;
    out.nx = nx;
    out.nz = nz;
    out.lateral = (px - bestCx) * nx + (pz - bestCz) * nz;
    out.index = bestI0;
    return out;
  }

  // Shortest distance from any point to the centreline (scenery placement).
  distanceTo(px, pz) {
    let best = Infinity;
    for (let i = 0; i < this.count; i++) {
      const dx = px - this.x[i];
      const dz = pz - this.z[i];
      const d = dx * dx + dz * dz;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }
}

export default Track;
