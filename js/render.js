// Wreck Rush — scene, neon track visuals, low-poly car, chase camera and effects.

import * as THREE from 'three';
import { CONFIG, RACER_IDS, racerColour } from './config.js';
import { CombatView } from './combat-view.js';

const TAU = Math.PI * 2;
const C = CONFIG.colors;
const R = CONFIG.render;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function angleDelta(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d < -Math.PI) d += TAU;
  return d;
}

function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function canvasTexture(canvas, opts = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (opts.repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.anisotropy = opts.anisotropy || 4;
  return tex;
}

function css(hex) {
  return '#' + hex.toString(16).padStart(6, '0');
}

// Extrude a convex [[z, y], ...] profile (CCW in z/y) sideways across X.
function extrudeProfileX(profile, hw) {
  const pos = [];
  const n = profile.length;
  for (let side = 0; side < 2; side++) {
    const x = side === 0 ? hw : -hw;
    for (let i = 1; i < n - 1; i++) {
      const a = profile[0], b = profile[i], c = profile[i + 1];
      if (side === 0) pos.push(x, a[1], a[0], x, c[1], c[0], x, b[1], b[0]);
      else pos.push(x, a[1], a[0], x, b[1], b[0], x, c[1], c[0]);
    }
  }
  for (let i = 0; i < n; i++) {
    const p = profile[i], q = profile[(i + 1) % n];
    pos.push(hw, p[1], p[0], hw, q[1], q[0], -hw, p[1], p[0]);
    pos.push(-hw, p[1], p[0], hw, q[1], q[0], -hw, q[1], q[0]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ textures

function makeSkyTexture() {
  const t = makeCanvas(8, 512);
  const g = t.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, css(C.skyTop));
  grad.addColorStop(0.27, '#1b0a40');
  grad.addColorStop(0.41, css(C.skyMid));
  grad.addColorStop(0.475, '#a2337f');
  grad.addColorStop(0.497, '#ff7d72');
  grad.addColorStop(0.515, css(C.skyHorizonWarm));
  grad.addColorStop(0.545, '#6a1f6f');
  grad.addColorStop(0.62, css(C.skyGround));
  grad.addColorStop(1.0, '#05020f');
  g.fillStyle = grad;
  g.fillRect(0, 0, 8, 512);
  return canvasTexture(t, { anisotropy: 1 });
}

function makeSunTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const cx = S / 2, cy = S / 2, rad = S * 0.43;
  const grad = g.createLinearGradient(0, cy - rad, 0, cy + rad);
  grad.addColorStop(0, '#fff5c4');
  grad.addColorStop(0.4, '#ffd86b');
  grad.addColorStop(0.66, '#ff8f6b');
  grad.addColorStop(1, '#ff3d9a');
  g.save();
  g.beginPath();
  g.arc(cx, cy, rad, 0, TAU);
  g.clip();
  g.fillStyle = grad;
  g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  // Retro stripe cuts, thicker toward the bottom.
  g.globalCompositeOperation = 'destination-out';
  const bands = 6;
  for (let i = 0; i < bands; i++) {
    const t = i / (bands - 1);
    const y = cy + rad * (0.16 + t * 0.74);
    const h = rad * (0.04 + t * 0.1);
    g.fillRect(cx - rad, y, rad * 2, h);
  }
  g.restore();
  return canvasTexture(c, { anisotropy: 1 });
}

function makeHaloTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0, 'rgba(255,235,180,0.9)');
  grad.addColorStop(0.22, 'rgba(255,150,120,0.5)');
  grad.addColorStop(0.5, 'rgba(255,70,150,0.2)');
  grad.addColorStop(1, 'rgba(255,60,160,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  return canvasTexture(c, { anisotropy: 1 });
}

function makeGlowDotTexture() {
  const S = 64;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.65)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  return canvasTexture(c, { anisotropy: 1 });
}

function makeUnderglowTexture() {
  const S = 128;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.4)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  return canvasTexture(c, { anisotropy: 1 });
}

function makeRoadTexture() {
  const W = 256, H = 512;
  const c = makeCanvas(W * 2, H * 2);
  const g = c.getContext('2d');
  g.scale(2, 2);
  g.fillStyle = css(C.road);
  g.fillRect(0, 0, W, H);
  const rand = mulberry32(1337);
  for (let i = 0; i < 2400; i++) {
    const v = rand();
    g.fillStyle = v > 0.5 ? 'rgba(140,120,220,0.06)' : 'rgba(0,0,0,0.15)';
    g.fillRect(rand() * W, rand() * H, 1 + rand() * 3, 1 + rand() * 2);
  }
  // Slightly darker tyre lanes.
  for (const l of [0.27, 0.4, 0.6, 0.73]) {
    const grad = g.createLinearGradient((l - 0.06) * W, 0, (l + 0.06) * W, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.5, 'rgba(0,0,0,0.28)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect((l - 0.06) * W, 0, 0.12 * W, H);
  }
  // Edge paint lines.
  g.fillStyle = 'rgba(150,235,255,0.5)';
  g.fillRect(11, 0, 3, H);
  g.fillStyle = 'rgba(255,150,235,0.5)';
  g.fillRect(W - 14, 0, 3, H);
  // Centre dashes: 3 m on, 3 m off; the tile covers 12 m.
  g.fillStyle = 'rgba(228,218,255,0.72)';
  const seg = H / 4;
  for (let i = 0; i < 4; i++) {
    g.fillRect(W / 2 - 3, i * seg + seg * 0.14, 6, seg * 0.48);
  }
  // Faint lane dashes.
  g.fillStyle = 'rgba(150,130,230,0.22)';
  for (const l of [0.335, 0.665]) {
    for (let i = 0; i < 4; i++) {
      g.fillRect(l * W - 1.5, i * seg + seg * 0.2, 3, seg * 0.34);
    }
  }
  return canvasTexture(c, { repeat: true, anisotropy: 8 });
}

function makeCheckerTexture() {
  const cols = 14, rows = 3, cell = 32;
  const c = makeCanvas(cols * cell, rows * cell);
  const g = c.getContext('2d');
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      g.fillStyle = (r + k) % 2 ? '#f3f5ff' : '#130828';
      g.fillRect(k * cell, r * cell, cell, cell);
    }
  }
  return canvasTexture(c, { anisotropy: 8 });
}

function makeSignTexture() {
  const W = 1024, H = 176;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0b0522');
  bg.addColorStop(0.55, '#1b0b40');
  bg.addColorStop(1, '#0d0526');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Checker ends.
  const cs = 26;
  for (let side = 0; side < 2; side++) {
    const x0 = side === 0 ? 18 : W - 18 - cs * 3;
    for (let r = 0; r < H / cs; r++) {
      for (let k = 0; k < 3; k++) {
        g.fillStyle = (r + k + side) % 2 ? '#eef2ff' : '#0f0726';
        g.fillRect(x0 + k * cs, 16 + r * cs, cs, cs);
      }
    }
  }
  // Neon frame.
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(25,244,255,0.95)';
  g.lineWidth = 5;
  g.strokeRect(6, 6, W - 12, H - 12);

  // Title with fake glow.
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'italic 900 104px system-ui, "Segoe UI", Arial, sans-serif';
  const title = 'WRECK RUSH';
  g.shadowColor = 'rgba(255,43,214,0.95)';
  g.shadowBlur = 30;
  g.fillStyle = '#ff2bd6';
  g.fillText(title, W / 2, H / 2 + 6);
  g.shadowColor = 'rgba(25,244,255,0.9)';
  g.shadowBlur = 16;
  const grad = g.createLinearGradient(W * 0.22, 0, W * 0.78, 0);
  grad.addColorStop(0, '#19f4ff');
  grad.addColorStop(0.5, '#ffffff');
  grad.addColorStop(1, '#ff9cf0');
  g.fillStyle = grad;
  g.fillText(title, W / 2, H / 2 + 6);
  g.shadowBlur = 0;
  g.lineWidth = 2;
  g.strokeStyle = 'rgba(255,255,255,0.85)';
  g.strokeText(title, W / 2, H / 2 + 6);
  return canvasTexture(c, { anisotropy: 8 });
}

// Amber warning board: left chevrons + SHORTCUT. Aspect 1024:176 (~5.82:1).
function makeShortcutSignTexture() {
  const W = 1024, H = 176;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#1a0c05');
  bg.addColorStop(0.5, '#2c1606');
  bg.addColorStop(1, '#160a04');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Diagonal hazard stripes at both ends.
  for (const x0 of [0, W - 74]) {
    g.save();
    g.beginPath();
    g.rect(x0, 0, 74, H);
    g.clip();
    g.fillStyle = '#ffd23d';
    for (let k = -H; k < 74 + H; k += 44) {
      g.beginPath();
      g.moveTo(x0 + k, 0);
      g.lineTo(x0 + k + 22, 0);
      g.lineTo(x0 + k + 22 + H, H);
      g.lineTo(x0 + k + H, H);
      g.closePath();
      g.fill();
    }
    g.restore();
  }

  // Neon amber frame.
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(255, 210, 61, 0.95)';
  g.lineWidth = 5;
  g.strokeRect(8, 8, W - 16, H - 16);

  // Left-pointing chevrons.
  g.lineCap = 'round';
  g.shadowColor = 'rgba(255, 170, 40, 0.95)';
  g.shadowBlur = 22;
  g.strokeStyle = '#ffb02e';
  g.lineWidth = 20;
  for (let i = 0; i < 3; i++) {
    const cx = 168 + i * 52;
    g.beginPath();
    g.moveTo(cx + 24, 42);
    g.lineTo(cx - 24, H / 2);
    g.lineTo(cx + 24, H - 42);
    g.stroke();
  }

  // Main title.
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'italic 900 96px system-ui, "Segoe UI", Arial, sans-serif';
  g.shadowColor = 'rgba(255, 150, 30, 0.95)';
  g.shadowBlur = 26;
  g.fillStyle = '#ffd23d';
  g.fillText('SHORTCUT', 640, H / 2 + 6);
  g.shadowBlur = 0;
  g.lineWidth = 2;
  g.strokeStyle = 'rgba(255, 250, 220, 0.85)';
  g.strokeText('SHORTCUT', 640, H / 2 + 6);
  return canvasTexture(c, { anisotropy: 8 });
}

// Two stacked forward chevrons, drawn once and reused by every road arrow.
function makeArrowTexture() {
  const W = 128, H = 256;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const chevron = (cy, h, lw) => {
    g.lineJoin = 'miter';
    g.lineCap = 'butt';
    g.lineWidth = lw;
    g.strokeStyle = '#ffd23d';
    g.shadowColor = 'rgba(255, 160, 40, 0.95)';
    g.shadowBlur = 18;
    g.beginPath();
    g.moveTo(W / 2 - 44, cy + h * 0.5);
    g.lineTo(W / 2, cy - h * 0.5);
    g.lineTo(W / 2 + 44, cy + h * 0.5);
    g.stroke();
    g.shadowBlur = 0;
    g.lineWidth = lw * 0.34;
    g.strokeStyle = 'rgba(255, 248, 210, 0.95)';
    g.stroke();
  };
  chevron(88, 112, 34);
  chevron(182, 112, 34);
  return canvasTexture(c, { anisotropy: 4 });
}

function makeWindowTexture() {
  const W = 64, H = 128;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  g.fillStyle = '#100923';
  g.fillRect(0, 0, W, H);
  const rand = mulberry32(4242);
  const lit = ['#19f4ff', '#ff2bd6', '#ffd23d', '#9d8cff', '#ff8a4a'];
  const cols = 5, rows = 14;
  const cw = W / cols, rh = H / rows;
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const v = rand();
      if (v < 0.3) {
        g.fillStyle = lit[Math.floor(rand() * lit.length)];
        g.globalAlpha = 0.55 + rand() * 0.4;
      } else {
        g.fillStyle = '#1c1238';
        g.globalAlpha = 0.9;
      }
      g.fillRect(k * cw + 3, r * rh + 3, cw - 6, rh - 7);
    }
  }
  g.globalAlpha = 1;
  return canvasTexture(c, { anisotropy: 1 });
}

// ------------------------------------------------------------- track ribbons

// Ribbon that follows a route between two lateral/height edges.
function ribbonGeometry(route, latA, yA, latB, yB, opts = {}) {
  const n = route.count;
  const closed = opts.closed != null ? opts.closed : route.closed !== false;
  const step = opts.step || 1;
  const rows = closed ? Math.floor(n / step) : Math.floor((n - 1) / step);
  const totalRows = rows + 1;
  const pos = new Float32Array(totalRows * 2 * 3);
  const uv = new Float32Array(totalRows * 2 * 2);
  const hasAlpha = !!opts.alphaColors;
  const colComps = hasAlpha ? 4 : 3;
  const col = opts.colors || opts.colorsAt ? new Float32Array(totalRows * 2 * colComps) : null;
  const vScale = opts.vScale || 1;
  const rowJ = (r) => {
    const j = r * step;
    return closed ? j % n : Math.min(n - 1, j);
  };
  for (let r = 0; r < totalRows; r++) {
    const j = rowJ(r);
    const cx = route.x[j], cz = route.z[j], nx = route.nx[j], nz = route.nz[j];
    const o = r * 6;
    pos[o] = cx + nx * latA; pos[o + 1] = yA; pos[o + 2] = cz + nz * latA;
    pos[o + 3] = cx + nx * latB; pos[o + 4] = yB; pos[o + 5] = cz + nz * latB;
    const v = (r * step * route.spacing) / vScale;
    const uo = r * 4;
    uv[uo] = 0; uv[uo + 1] = v; uv[uo + 2] = 1; uv[uo + 3] = v;
    if (col) {
      const c = opts.colorsAt ? opts.colorsAt(j, r * step * route.spacing) : opts.colors;
      const co = r * 2 * colComps;
      col[co] = c.a.r; col[co + 1] = c.a.g; col[co + 2] = c.a.b;
      const bo = co + colComps;
      col[bo] = c.b.r; col[bo + 1] = c.b.g; col[bo + 2] = c.b.b;
      if (hasAlpha) {
        const al = c.alpha != null ? c.alpha : 1;
        col[co + 3] = al;
        col[bo + 3] = al;
      }
    }
  }
  const keep = opts.skip ? new Uint8Array(totalRows) : null;
  if (keep) {
    for (let r = 0; r < totalRows; r++) keep[r] = opts.skip(rowJ(r), r) ? 0 : 1;
  }
  const idx = [];
  for (let r = 0; r < rows; r++) {
    // Skip any quad that touches a skipped row (wall openings).
    if (keep && (!keep[r] || !keep[r + 1])) continue;
    const a = r * 2, b = a + 1, c = a + 2, d = a + 3;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) g.setAttribute('color', new THREE.BufferAttribute(col, colComps));
  g.setIndex(idx);
  return g;
}

function scaledColor(hex, mul) {
  return new THREE.Color(hex).multiplyScalar(mul);
}

function additiveMat(extra) {
  return new THREE.MeshBasicMaterial(Object.assign({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    toneMapped: false,
  }, extra));
}

function buildTrackVisuals(scene, track, tex) {
  const hw = track.halfWidth;
  const wallLat = hw + R.wallOffset;
  const sc = track.shortcut;
  const scHw = sc ? sc.halfWidth : 0;
  const scWallLat = sc ? scHw + R.wallOffset : 0;

  // Main-loop edge/wall quads are skipped where the shortcut mouth cuts
  // through them, leaving clean openings onto the shortcut.
  const skipMainAt = (side, lat, margin) => {
    if (!sc) return undefined;
    const off = side * lat;
    return (j) => track.distanceToRoute(
      sc, track.x[j] + track.nx[j] * off, track.z[j] + track.nz[j] * off
    ) < scHw + margin;
  };

  // Road surface.
  const road = new THREE.Mesh(
    ribbonGeometry(track, -hw, 0.05, hw, 0.05, { vScale: 12 }),
    new THREE.MeshBasicMaterial({ map: tex.road, side: THREE.DoubleSide })
  );
  road.renderOrder = 0;
  scene.add(road);

  // Neon edges, walls and glowing top rails.
  for (const side of [-1, 1]) {
    const color = side < 0 ? C.roadEdgeLeft : C.roadEdgeRight;
    const skipEdge = skipMainAt(side, hw, 0.25);
    const skipWall = skipMainAt(side, wallLat, 0.35);

    // Soft glow spilling over the shoulder.
    const edgeGlow = new THREE.Mesh(
      ribbonGeometry(track, side * (hw - 0.06), 0.062, side * (wallLat + 0.02), 0.062, {
        colors: { a: scaledColor(color, 1.35), b: scaledColor(color, 0.06) },
        skip: skipEdge,
      }),
      additiveMat()
    );
    edgeGlow.renderOrder = 1;
    scene.add(edgeGlow);

    // Crisp neon line at the road edge.
    const edgeLine = new THREE.Mesh(
      ribbonGeometry(track, side * (hw - 0.2), 0.064, side * (hw + 0.04), 0.064, {
        colors: { a: scaledColor(color, 0.3), b: scaledColor(color, 2.0) },
        skip: skipEdge,
      }),
      additiveMat()
    );
    edgeLine.renderOrder = 1;
    scene.add(edgeLine);

    // Barrier face.
    const wall = new THREE.Mesh(
      ribbonGeometry(track, side * wallLat, 0.0, side * wallLat, R.wallHeight, {
        colors: { a: scaledColor(C.wall, 0.5), b: scaledColor(C.wall, 1.5) },
        skip: skipWall,
      }),
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })
    );
    scene.add(wall);

    // Glow climbing the barrier toward the rail.
    const wallGlow = new THREE.Mesh(
      ribbonGeometry(track, side * (wallLat - 0.025), R.wallHeight - 0.62, side * (wallLat - 0.025), R.wallHeight - 0.04, {
        colors: { a: scaledColor(color, 0.0), b: scaledColor(color, 0.62) },
        skip: skipWall,
      }),
      additiveMat()
    );
    wallGlow.renderOrder = 1;
    scene.add(wallGlow);

    // Bright rail cap.
    const rail = new THREE.Mesh(
      ribbonGeometry(track, side * (wallLat - 0.15), R.wallHeight + 0.03, side * (wallLat + 0.24), R.wallHeight + 0.03, {
        colors: { a: scaledColor(color, 1.9), b: scaledColor(color, 0.75) },
        skip: skipWall,
      }),
      additiveMat()
    );
    rail.renderOrder = 2;
    scene.add(rail);
  }

  // Shortcut: narrower amber road with its own edges, walls and rails.
  if (sc) {
    const scColor = C.shortcutEdge;
    // The shortcut road starts and ends as a soft overlay on the main road:
    // its alpha fades in/out over the first/last metres (so its own paint
    // lines and surface never begin at a hard cut), and its amber tint blends
    // in from the main road's white tint only once it has begun to separate.
    const white = new THREE.Color(1, 1, 1);
    const amber = new THREE.Color(0xffe2a0);
    const mix = new THREE.Color();
    const fade = R.shortcutRoadFade;
    const tintSpan = 30;
    const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
    const roadSc = new THREE.Mesh(
      ribbonGeometry(sc, -scHw, 0.058, scHw, 0.058, {
        closed: false, vScale: 12, alphaColors: true,
        colorsAt: (j, s) => {
          const edge = Math.min(s, sc.length - s);
          mix.copy(white).lerp(amber, smooth((edge - 3) / tintSpan));
          return { a: mix, b: mix, alpha: smooth(edge / fade) };
        },
      }),
      new THREE.MeshBasicMaterial({
        map: tex.road, vertexColors: true, transparent: true, side: THREE.DoubleSide,
      })
    );
    roadSc.renderOrder = -1;
    scene.add(roadSc);

    for (const side of [-1, 1]) {
      const skipEdge = (j) => track.distanceToRoute(
        track, sc.x[j] + sc.nx[j] * side * scHw, sc.z[j] + sc.nz[j] * side * scHw
      ) < hw + 0.25;
      const skipWall = (j) => track.distanceToRoute(
        track, sc.x[j] + sc.nx[j] * side * scWallLat, sc.z[j] + sc.nz[j] * side * scWallLat
      ) < hw + 0.35;

      const edgeGlow = new THREE.Mesh(
        ribbonGeometry(sc, side * (scHw - 0.06), 0.066, side * (scWallLat + 0.02), 0.066, {
          closed: false,
          colors: { a: scaledColor(scColor, 1.25), b: scaledColor(scColor, 0.06) },
          skip: skipEdge,
        }),
        additiveMat()
      );
      edgeGlow.renderOrder = 1;
      scene.add(edgeGlow);

      const edgeLine = new THREE.Mesh(
        ribbonGeometry(sc, side * (scHw - 0.18), 0.068, side * (scHw + 0.04), 0.068, {
          closed: false,
          colors: { a: scaledColor(scColor, 0.3), b: scaledColor(scColor, 1.9) },
          skip: skipEdge,
        }),
        additiveMat()
      );
      edgeLine.renderOrder = 1;
      scene.add(edgeLine);

      const wall = new THREE.Mesh(
        ribbonGeometry(sc, side * scWallLat, 0.0, side * scWallLat, R.wallHeight, {
          closed: false,
          colors: { a: scaledColor(C.wall, 0.55), b: scaledColor(C.wall, 1.5) },
          skip: skipWall,
        }),
        new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })
      );
      scene.add(wall);

      const wallGlow = new THREE.Mesh(
        ribbonGeometry(sc, side * (scWallLat - 0.025), R.wallHeight - 0.62, side * (scWallLat - 0.025), R.wallHeight - 0.04, {
          closed: false,
          colors: { a: scaledColor(scColor, 0.0), b: scaledColor(scColor, 0.58) },
          skip: skipWall,
        }),
        additiveMat()
      );
      wallGlow.renderOrder = 1;
      scene.add(wallGlow);

      const rail = new THREE.Mesh(
        ribbonGeometry(sc, side * (scWallLat - 0.15), R.wallHeight + 0.03, side * (scWallLat + 0.24), R.wallHeight + 0.03, {
          closed: false,
          colors: { a: scaledColor(scColor, 1.8), b: scaledColor(scColor, 0.72) },
          skip: skipWall,
        }),
        additiveMat()
      );
      rail.renderOrder = 2;
      scene.add(rail);
    }
  }

  // Checkered start / finish strip.
  {
    const p = track.sampleAt(0, {});
    const halfA = 1.35;
    const pos = new Float32Array([
      p.x - p.tx * halfA - p.nx * hw, 0.072, p.z - p.tz * halfA - p.nz * hw,
      p.x - p.tx * halfA + p.nx * hw, 0.072, p.z - p.tz * halfA + p.nz * hw,
      p.x + p.tx * halfA - p.nx * hw, 0.072, p.z + p.tz * halfA - p.nz * hw,
      p.x + p.tx * halfA + p.nx * hw, 0.072, p.z + p.tz * halfA + p.nz * hw,
    ]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    const strip = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex.checker, side: THREE.DoubleSide }));
    scene.add(strip);
  }

  // Start gantry ("WRECK RUSH").
  {
    const p = track.sampleAt(0, {});
    const grp = new THREE.Group();
    grp.position.set(p.x, 0, p.z);
    grp.rotation.y = p.yaw;
    const dark = new THREE.MeshStandardMaterial({ color: C.gantry, roughness: 0.5, metalness: 0.4 });
    const pillarLat = hw + 1.15; // local x = -lat
    const pillarGeo = new THREE.BoxGeometry(0.56, 6.5, 0.56);
    for (const s of [-1, 1]) {
      const pillar = new THREE.Mesh(pillarGeo, dark);
      pillar.position.set(-s * pillarLat, 3.25, 0);
      grp.add(pillar);
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 5.5, 0.09),
        new THREE.MeshBasicMaterial({ color: s < 0 ? C.postA : C.postB, fog: false, toneMapped: false, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })
      );
      trim.position.set(-s * (pillarLat - 0.33), 2.95, -0.3);
      grp.add(trim);
    }
    const beamW = pillarLat * 2 + 0.56;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(beamW, 0.56, 0.62), dark);
    beam.position.set(0, 6.35, 0);
    grp.add(beam);
    const beamTrim = new THREE.Mesh(
      new THREE.BoxGeometry(beamW - 1.6, 0.1, 0.1),
      new THREE.MeshBasicMaterial({ color: C.postA, fog: false, toneMapped: false, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })
    );
    beamTrim.position.set(0, 6.68, 0);
    grp.add(beamTrim);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(11.6, 1.98),
      new THREE.MeshBasicMaterial({ map: tex.sign, fog: false, side: THREE.DoubleSide })
    );
    sign.position.set(0, 5.12, -0.38);
    sign.rotation.y = Math.PI;
    grp.add(sign);
    scene.add(grp);
  }
}

// Sample a shortcut (open route) at arc length s. Writes into out like Track.sampleAt.
function sampleRouteAt(route, s, out) {
  const n = route.count;
  const f = clamp(s / route.spacing, 0, n - 1 - 1e-6);
  const i0 = Math.floor(f);
  const i1 = Math.min(n - 1, i0 + 1);
  const u = f - i0;
  let tx = route.tx[i0] + (route.tx[i1] - route.tx[i0]) * u;
  let tz = route.tz[i0] + (route.tz[i1] - route.tz[i0]) * u;
  const len = Math.hypot(tx, tz) || 1;
  tx /= len;
  tz /= len;
  out.x = route.x[i0] + (route.x[i1] - route.x[i0]) * u;
  out.z = route.z[i0] + (route.z[i1] - route.z[i0]) * u;
  out.tx = tx;
  out.tz = tz;
  out.nx = -tz;
  out.nz = tx;
  out.yaw = Math.atan2(tx, tz);
  return out;
}

// Shortcut guidance: glowing chevrons on the road, an amber warning gantry
// well before the turn, and a lit gate across the shortcut entrance.
function buildShortcutGuides(scene, track, tex) {
  const sc = track.shortcut;
  if (!sc) return;
  const hw = track.halfWidth;
  const scHw = sc.halfWidth;
  const pose = {};

  // Which side of the main road the shortcut leaves on (+1 right, -1 left).
  track.sampleAt(sc.sFrom, pose);
  const probe = sampleRouteAt(sc, Math.min(24, sc.length * 0.25), {});
  const side = (probe.x - pose.x) * pose.nx + (probe.z - pose.z) * pose.nz >= 0 ? 1 : -1;
  const aim = -side * 0.1; // turns the chevrons slightly toward the mouth

  // 1. Road arrows: a run of chevrons leading up to the fork, then two inside.
  const arrows = [];
  for (let s = sc.sFrom - R.shortcutArrowLead; s < sc.sFrom - 3; s += R.shortcutArrowEvery) {
    track.sampleAt(s, pose);
    const lat = side * hw * 0.56;
    arrows.push({
      x: pose.x + pose.nx * lat, z: pose.z + pose.nz * lat,
      yaw: pose.yaw + aim, width: 3.1, length: 4.6,
    });
  }
  for (const s of [4, 9.5]) {
    if (s > sc.length - 8) continue;
    sampleRouteAt(sc, s, pose);
    arrows.push({ x: pose.x, z: pose.z, yaw: pose.yaw + aim * 0.4, width: 2.4, length: 3.5 });
  }
  {
    const n = arrows.length;
    const pos = new Float32Array(n * 4 * 3);
    const uv = new Float32Array(n * 4 * 2);
    const idx = [];
    for (let i = 0; i < n; i++) {
      const a = arrows[i];
      const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
      const lx = fz, lz = -fx; // left of travel
      const w = a.width * 0.5, l = a.length * 0.5;
      const corners = [
        [a.x - fx * l + lx * w, a.z - fz * l + lz * w],
        [a.x - fx * l - lx * w, a.z - fz * l - lz * w],
        [a.x + fx * l - lx * w, a.z + fz * l - lz * w],
        [a.x + fx * l + lx * w, a.z + fz * l + lz * w],
      ];
      for (let k = 0; k < 4; k++) {
        const o = i * 4 + k;
        pos[o * 3] = corners[k][0];
        pos[o * 3 + 1] = 0.078;
        pos[o * 3 + 2] = corners[k][1];
        uv[o * 2] = k === 0 || k === 3 ? 0 : 1;
        uv[o * 2 + 1] = k < 2 ? 0 : 1;
      }
      const b = i * 4;
      idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      map: tex.arrow, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      fog: false, toneMapped: false,
    }));
    mesh.renderOrder = 3;
    scene.add(mesh);
  }

  const darkMat = new THREE.MeshStandardMaterial({ color: C.gantry, roughness: 0.5, metalness: 0.4 });
  const glowMat = new THREE.MeshBasicMaterial({
    color: C.shortcutEdge, fog: false, toneMapped: false,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  });

  // 2. Amber warning gantry a few seconds before the fork.
  {
    track.sampleAt(sc.sFrom - R.shortcutSignLead, pose);
    const grp = new THREE.Group();
    grp.position.set(pose.x, 0, pose.z);
    grp.rotation.y = pose.yaw;
    const pillarLat = hw + 1.15;
    const pillarGeo = new THREE.BoxGeometry(0.56, 6.5, 0.56);
    for (const s of [-1, 1]) {
      const pillar = new THREE.Mesh(pillarGeo, darkMat);
      pillar.position.set(-s * pillarLat, 3.25, 0);
      grp.add(pillar);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.09, 5.5, 0.09), glowMat);
      trim.position.set(-s * (pillarLat - 0.33), 2.95, -0.3);
      grp.add(trim);
    }
    const beamW = pillarLat * 2 + 0.56;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(beamW, 0.56, 0.62), darkMat);
    beam.position.set(0, 6.35, 0);
    grp.add(beam);
    const beamTrim = new THREE.Mesh(new THREE.BoxGeometry(beamW - 1.6, 0.1, 0.1), glowMat);
    beamTrim.position.set(0, 6.68, 0);
    grp.add(beamTrim);
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(11.0, 1.89),
      new THREE.MeshBasicMaterial({ map: tex.shortcutSign, fog: false, side: THREE.DoubleSide })
    );
    board.position.set(0, 5.12, -0.38);
    board.rotation.y = Math.PI;
    grp.add(board);
    scene.add(grp);
  }

  // 3. Lit entrance gate across the shortcut itself.
  {
    sampleRouteAt(sc, R.shortcutGateInset, pose);
    const grp = new THREE.Group();
    grp.position.set(pose.x, 0, pose.z);
    grp.rotation.y = pose.yaw;
    const pillarLat = scHw + 1.08;
    const H = 5.25;
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.44, H + 0.42, 0.44), darkMat);
      post.position.set(-s * pillarLat, (H + 0.42) / 2, 0);
      grp.add(post);
      for (const off of [-0.24, 0.24]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.09, H, 0.09), glowMat);
        strip.position.set(-s * pillarLat + off, H / 2 + 0.2, -0.27);
        grp.add(strip);
      }
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(pillarLat * 2 + 0.44, 0.5, 0.5), darkMat);
    beam.position.set(0, H + 0.25, 0);
    grp.add(beam);
    const beamGlow = new THREE.Mesh(new THREE.BoxGeometry(pillarLat * 2 + 0.5, 0.11, 0.12), glowMat);
    beamGlow.position.set(0, H + 0.55, -0.27);
    grp.add(beamGlow);
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(8.4, 1.44),
      new THREE.MeshBasicMaterial({ map: tex.shortcutSign, fog: false, side: THREE.DoubleSide })
    );
    board.position.set(0, H - 0.63, -0.28);
    board.rotation.y = Math.PI;
    grp.add(board);
    scene.add(grp);
  }
}

function buildArches(scene, track) {
  const rr = track.halfWidth + 1.35;
  const palette = [C.postA, C.postB, 0xffd23d, C.postC, 0x9d7bff];
  const profile = [
    [-rr, 0.02], [-rr, 3.4], [-rr * 0.95, 5.05], [-rr * 0.66, 6.3],
    [-rr * 0.24, 6.78], [rr * 0.24, 6.78], [rr * 0.66, 6.3],
    [rr * 0.95, 5.05], [rr, 3.4], [rr, 0.02],
  ];
  const sc = track.shortcut;
  const signS = sc ? sc.sFrom - R.shortcutSignLead : 0;
  let ai = 0;
  for (let s = 34; s < track.length - 22; s += 68) {
    if (sc) {
      // Keep the fork/merge mouths and the shortcut sign clear of arches.
      if (Math.abs(track.deltaS(s, sc.sFrom)) < 24) continue;
      if (Math.abs(track.deltaS(s, sc.sTo)) < 24) continue;
      if (Math.abs(track.deltaS(s, signS)) < 12) continue;
    }
    const p = track.sampleAt(s, {});
    const pts = profile.map(([lat, y]) => new THREE.Vector3(p.x + p.nx * lat, y, p.z + p.nz * lat));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const col = palette[ai % palette.length];
    const core = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 56, 0.13, 6, false),
      new THREE.MeshBasicMaterial({
        color: col, fog: false, toneMapped: false,
        blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
      })
    );
    core.renderOrder = 2;
    const halo = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 40, 0.48, 6, false),
      new THREE.MeshBasicMaterial({
        color: col, fog: false, toneMapped: false, opacity: 0.14,
        blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
      })
    );
    halo.renderOrder = 1;
    scene.add(core, halo);
    ai++;
  }
}

function buildPosts(scene, track) {
  const step = 8; // 12 m
  const rows = Math.floor(track.count / step);
  const geo = new THREE.BoxGeometry(0.17, 1.25, 0.17);
  geo.translate(0, 0.625, 0);
  const mat = new THREE.MeshBasicMaterial({ toneMapped: false });
  const posts = new THREE.InstancedMesh(geo, mat, rows * 2);
  const dummy = new THREE.Object3D();
  const tmp = new THREE.Color();
  const sc = track.shortcut;
  let i = 0;
  for (let r = 0; r < rows; r++) {
    const j = (r * step) % track.count;
    const yaw = Math.atan2(track.tx[j], track.tz[j]);
    for (const side of [-1, 1]) {
      const lat = side * (track.halfWidth + R.postOffset);
      const px = track.x[j] + track.nx[j] * lat;
      const pz = track.z[j] + track.nz[j] * lat;
      // Keep posts out of the shortcut mouth.
      if (sc && track.distanceToRoute(sc, px, pz) < sc.halfWidth + 0.7) continue;
      dummy.position.set(px, 0, pz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);
      let col = side < 0 ? C.postA : C.postB;
      if (r % 4 === 2) col = C.postC;
      else if (r % 4 === 0) col = 0xffd23d;
      tmp.setHex(col).multiplyScalar(r % 2 ? 1.0 : 0.72);
      posts.setColorAt(i, tmp);
      i++;
    }
  }
  posts.count = i;
  posts.instanceMatrix.needsUpdate = true;
  if (posts.instanceColor) posts.instanceColor.needsUpdate = true;
  scene.add(posts);
}

// ------------------------------------------------------- world and scenery

function makeGridTexture() {
  const S = 128;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  g.fillStyle = css(C.ground);
  g.fillRect(0, 0, S, S);
  g.strokeStyle = 'rgba(80,42,140,0.85)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, 1.5); g.lineTo(S, 1.5);
  g.moveTo(1.5, 0); g.lineTo(1.5, S);
  g.stroke();
  g.strokeStyle = 'rgba(120,70,200,0.3)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(0, 5); g.lineTo(S, 5);
  g.moveTo(5, 0); g.lineTo(5, S);
  g.stroke();
  return canvasTexture(c, { repeat: true, anisotropy: 8 });
}

function buildGround(scene, track, tex) {
  const size = 2800;
  tex.repeat.set(size / 20, size / 20);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({ map: tex })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(track.center.x, 0, track.center.z);
  scene.add(ground);
}

function buildSky(scene, tex) {
  const group = new THREE.Group();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(R.skyRadius, 32, 20),
    new THREE.MeshBasicMaterial({ map: tex.sky, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false })
  );
  sky.renderOrder = -20;
  group.add(sky);

  // Stars.
  const rand = mulberry32(99);
  const N = 260;
  const pos = new Float32Array(N * 3);
  const col = new Float32Array(N * 3);
  const palette = [[1, 1, 1], [0.72, 0.86, 1], [1, 0.8, 0.95], [0.85, 0.78, 1], [1, 0.92, 0.75]];
  for (let i = 0; i < N; i++) {
    const y = 0.05 + Math.pow(rand(), 1.5) * 0.93;
    const a = rand() * TAU;
    const r = Math.sqrt(Math.max(0, 1 - y * y)) * (R.skyRadius - 30);
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = y * (R.skyRadius - 30);
    pos[i * 3 + 2] = Math.sin(a) * r;
    const c = palette[Math.floor(rand() * palette.length)];
    const b = (0.3 + rand() * 0.7) * clamp((y - 0.04) * 5, 0, 1);
    col[i * 3] = c[0] * b;
    col[i * 3 + 1] = c[1] * b;
    col[i * 3 + 2] = c[2] * b;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    map: tex.dot, size: 3.0, sizeAttenuation: false, transparent: true, opacity: 0.9,
    vertexColors: true, depthWrite: false, fog: false, toneMapped: false,
    blending: THREE.AdditiveBlending,
  }));
  stars.renderOrder = -18;
  stars.frustumCulled = false;
  group.add(stars);

  // Low sun with halo (billboard, parented to the camera-following sky group).
  const sunDir = new THREE.Vector3(R.sunAzimuth[0], R.sunElevation, R.sunAzimuth[1]).normalize();
  const sunGroup = new THREE.Group();
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(620, 620),
    new THREE.MeshBasicMaterial({ map: tex.halo, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false })
  );
  halo.renderOrder = -17;
  const disc = new THREE.Mesh(
    new THREE.PlaneGeometry(128, 128),
    new THREE.MeshBasicMaterial({ map: tex.sun, transparent: true, depthWrite: false, fog: false, toneMapped: false })
  );
  disc.renderOrder = -16;
  sunGroup.add(halo, disc);
  group.add(sunGroup);
  scene.add(group);
  return { group, sunDir, sunGroup };
}

function buildMountains(scene, track) {
  const rand = mulberry32(2025);
  const pos = [];
  const col = [];
  const base = new THREE.Color(C.mountain);
  const peak = new THREE.Color(0x562686);
  const warm = new THREE.Color(C.skyHorizonWarm);
  const cool = new THREE.Color(0x3b35a0);
  const src = new THREE.ConeGeometry(1, 1, 5, 1, true).toNonIndexed().attributes.position;
  const sunAng = Math.atan2(R.sunAzimuth[1], R.sunAzimuth[0]);
  const count = 46;
  const tmp = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * TAU + (rand() - 0.5) * 0.1;
    const rad = 690 + rand() * 110;
    const w = 120 + rand() * 130;
    const h = 60 + rand() * 120;
    const cx = track.center.x + Math.cos(ang) * rad;
    const cz = track.center.z + Math.sin(ang) * rad;
    const rot = rand() * TAU;
    const sunDot = Math.max(0, Math.cos(ang - sunAng));
    const cr = Math.cos(rot), sr = Math.sin(rot);
    for (let v = 0; v < src.count; v++) {
      const px = src.getX(v);
      const py = src.getY(v) + 0.5;
      const pz = src.getZ(v);
      pos.push(
        cx + (px * cr - pz * sr) * w,
        py * py * h - 3,
        cz + (px * sr + pz * cr) * w
      );
      tmp.copy(base).lerp(peak, Math.pow(py, 1.3) * 0.9);
      if (sunDot > 0) tmp.lerp(warm, py * py * sunDot * 0.42);
      else tmp.lerp(cool, py * py * sunDot * -0.3);
      col.push(tmp.r, tmp.g, tmp.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
    vertexColors: true, fog: false, side: THREE.DoubleSide, toneMapped: false,
  }));
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}

function buildSkyline(scene, track, tex) {
  const rand = mulberry32(777);
  const count = 54;
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ map: tex, fog: false, toneMapped: false }),
    count
  );
  const dummy = new THREE.Object3D();
  const tmp = new THREE.Color();
  const sunAng = Math.atan2(R.sunAzimuth[1], R.sunAzimuth[0]);
  const tints = [0xffffff, 0xd9c8ff, 0xffd9ee, 0xbfe9ff];
  for (let i = 0; i < count; i++) {
    let ang, rad, h;
    if (i < 40) {
      ang = sunAng + (rand() - 0.5) * 1.7;
      rad = 500 + rand() * 120;
      const cBias = Math.max(0.35, 1 - Math.abs(ang - sunAng) / 0.85);
      h = 24 + Math.pow(rand(), 1.7) * 105 * cBias;
    } else {
      ang = rand() * TAU;
      rad = 610 + rand() * 80;
      h = 30 + rand() * 60;
    }
    const w = 13 + rand() * 15;
    const d = 13 + rand() * 13;
    dummy.position.set(track.center.x + Math.cos(ang) * rad, h / 2 - 4, track.center.z + Math.sin(ang) * rad);
    dummy.rotation.set(0, -ang + (rand() - 0.5) * 0.5, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    tmp.setHex(tints[Math.floor(rand() * tints.length)]);
    mesh.setColorAt(i, tmp);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}

function buildScenery(scene, track) {
  const rand = mulberry32(31337);
  const dummy = new THREE.Object3D();
  const tmp = new THREE.Color();
  const hw = track.halfWidth;
  const palette = [C.crystalA, C.crystalB, C.postC, 0xffd23d, 0x9d7bff, 0x4f9dff];

  // Neon crystal clusters.
  const COUNT = 104;
  const crystals = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({
      roughness: 0.25, metalness: 0.15, flatShading: true,
      emissive: 0x2a1052, emissiveIntensity: 1.0,
    }),
    COUNT
  );
  let placed = 0, guard = 0;
  while (placed < COUNT && guard < 5000) {
    guard++;
    const bx = track.bounds.minX - 120 + rand() * (track.bounds.maxX - track.bounds.minX + 240);
    const bz = track.bounds.minZ - 80 + rand() * (track.bounds.maxZ - track.bounds.minZ + 170);
    const dTrack = track.distanceTo(bx, bz);
    if (dTrack < hw + 8.6 || dTrack > 95) continue;
    if (Math.hypot(bx - track.center.x, bz - track.center.z) < 19) continue;
    const col = palette[Math.floor(rand() * palette.length)];
    const shards = Math.min(1 + Math.floor(rand() * 3), COUNT - placed);
    const big = rand() < 0.3;
    for (let k = 0; k < shards; k++) {
      const sx = (big ? 1.0 : 0.62) + rand() * 0.72;
      const sy = sx * (1.6 + rand() * 1.4);
      const ox = k === 0 ? 0 : (rand() - 0.5) * 3.8;
      const oz = k === 0 ? 0 : (rand() - 0.5) * 3.8;
      const s = k === 0 ? 1 : 0.42 + rand() * 0.3;
      dummy.position.set(bx + ox, sy * s * 0.84, bz + oz);
      dummy.rotation.set((rand() - 0.5) * 0.24, rand() * TAU, (rand() - 0.5) * 0.24);
      dummy.scale.set(sx * s, sy * s, sx * s);
      dummy.updateMatrix();
      crystals.setMatrixAt(placed, dummy.matrix);
      tmp.setHex(col).multiplyScalar(0.85 + rand() * 0.45);
      crystals.setColorAt(placed, tmp);
      placed++;
    }
  }
  crystals.count = placed;
  crystals.instanceMatrix.needsUpdate = true;
  if (crystals.instanceColor) crystals.instanceColor.needsUpdate = true;
  scene.add(crystals);

  // Dark rocks.
  const RCOUNT = 56;
  const rocks = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ color: 0x1b1038, roughness: 0.92, metalness: 0.05, flatShading: true }),
    RCOUNT
  );
  let rp = 0;
  guard = 0;
  while (rp < RCOUNT && guard < 5000) {
    guard++;
    const bx = track.bounds.minX - 90 + rand() * (track.bounds.maxX - track.bounds.minX + 180);
    const bz = track.bounds.minZ - 60 + rand() * (track.bounds.maxZ - track.bounds.minZ + 130);
    const dTrack = track.distanceTo(bx, bz);
    if (dTrack < hw + 10.5 || dTrack > 90) continue;
    const s = 0.8 + rand() * 2.1;
    dummy.position.set(bx, s * 0.42, bz);
    dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
    dummy.scale.set(s * (0.8 + rand() * 0.5), s * (0.55 + rand() * 0.4), s * (0.8 + rand() * 0.5));
    dummy.updateMatrix();
    rocks.setMatrixAt(rp++, dummy.matrix);
  }
  rocks.count = rp;
  rocks.instanceMatrix.needsUpdate = true;
  scene.add(rocks);

  // Centre landmark: floating crystals over a neon plinth.
  const lm = new THREE.Group();
  lm.position.set(track.center.x, 0, track.center.z);
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(5.6, 7.2, 1.0, 8),
    new THREE.MeshStandardMaterial({ color: 0x1e123f, roughness: 0.55, metalness: 0.35, flatShading: true })
  );
  plinth.position.y = 0.5;
  lm.add(plinth);

  const glow = (hex, opacity) => new THREE.MeshBasicMaterial({
    color: hex, fog: false, toneMapped: false, opacity,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const baseRing = new THREE.Mesh(new THREE.TorusGeometry(5.1, 0.14, 6, 44), glow(C.crystalA, 1));
  baseRing.rotation.x = Math.PI / 2;
  baseRing.position.y = 1.06;
  lm.add(baseRing);

  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 3.4, 13, 14, 1, true), glow(C.crystalA, 0.085));
  beam.position.y = 7.4;
  lm.add(beam);

  const crystalMat = (hex) => new THREE.MeshStandardMaterial({
    color: hex, emissive: hex, emissiveIntensity: 0.8,
    roughness: 0.22, metalness: 0.2, flatShading: true,
  });
  const main = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), crystalMat(C.crystalA));
  main.scale.set(2.2, 4.6, 2.2);
  main.position.y = 9.6;
  lm.add(main);
  const left = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), crystalMat(C.crystalB));
  left.scale.set(1.15, 2.4, 1.15);
  left.position.set(-4.1, 6.7, 0.6);
  lm.add(left);
  const right = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), crystalMat(0xc6ff3d));
  right.scale.set(0.95, 1.9, 0.95);
  right.position.set(3.9, 7.2, -0.8);
  lm.add(right);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(8.4, 0.075, 6, 56), glow(C.crystalB, 0.55));
  halo.rotation.x = Math.PI / 2;
  halo.position.y = 9.4;
  lm.add(halo);
  scene.add(lm);

  return { lm, lmCrystals: [main, left, right], lmHalo: halo, lmBeam: beam, crystals, rocks };
}

// ------------------------------------------------------------ car and FX

// All rigid exterior pieces share the body transform. Bake opaque pieces
// once per material, leaving animated exhausts, wheels and cockpit separate.
function batchBody(body) {
  const groups = new Map();
  for (const part of body.children) {
    const mat = part.material;
    if (mat.transparent) continue;
    if (!groups.has(mat)) groups.set(mat, []);
    groups.get(mat).push(part);
  }
  for (const [material, parts] of groups) {
    if (parts.length < 2) continue;
    const positions = [], normals = [];
    for (const part of parts) {
      part.updateMatrix();
      const src = part.geometry;
      const geo = src.index ? src.toNonIndexed() : src.clone();
      geo.applyMatrix4(part.matrix);
      positions.push(...geo.attributes.position.array);
      normals.push(...geo.attributes.normal.array);
      body.remove(part);
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    body.add(new THREE.Mesh(merged, material));
  }
}

// The treads and rims are identical across racers. Share immutable vertex
// data so a new rival coming into view does not upload another pair.
const tireGeo = new THREE.CylinderGeometry(.37, .37, .34, 12).rotateZ(Math.PI / 2);
const rimGeo = new THREE.CylinderGeometry(.215, .215, .36, 6).rotateZ(Math.PI / 2);

function buildCar(tex) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x18d9ff, roughness: 0.32, metalness: 0.55, flatShading: true,
    emissive: 0x14f1ff, emissiveIntensity: 0.22,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xe8fdff, roughness: 0.3, metalness: 0.55, flatShading: true,
    emissive: 0x14f1ff, emissiveIntensity: 0.15,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x120b26, roughness: 0.6, metalness: 0.4, flatShading: true });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0a1230, roughness: 0.12, metalness: 0.85, flatShading: true });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0c0918, roughness: 0.88, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xe8fdff, roughness: 0.28, metalness: 0.8, flatShading: true,
    emissive: 0x14f1ff, emissiveIntensity: 0.35,
  });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0x14f1ff, toneMapped: false });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xf2ffff, toneMapped: false });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2a55, toneMapped: false });
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x14f1ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending,
    depthWrite: false, fog: false, side: THREE.DoubleSide, toneMapped: false,
  });

  const addBox = (parent, mat, w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // Low wedge hull + glass canopy (+X is the car's left; +Z is forward).
  body.add(new THREE.Mesh(extrudeProfileX([
    [-1.86, 0.3], [1.62, 0.27], [1.98, 0.42], [1.9, 0.6], [1.22, 0.72],
    [-1.2, 0.78], [-1.86, 0.72], [-1.98, 0.52],
  ], 0.9), bodyMat));
  const canopy = new THREE.Mesh(extrudeProfileX([
    [-1.0, 0.77], [0.8, 0.75], [0.3, 1.14], [-0.55, 1.17],
  ], 0.64), glassMat);
  body.add(canopy);

  // Roof spine and side light strips (hidden from inside in driver view).
  const roofSpine = addBox(body, accentMat, 0.42, 0.045, 0.95, 0, 1.185, -0.13);
  const lightStripL = addBox(body, glowMat, 0.04, 0.05, 2.45, 0.912, 0.575, -0.02);
  const lightStripR = addBox(body, glowMat, 0.04, 0.05, 2.45, -0.912, 0.575, -0.02);

  // Aero bits.
  addBox(body, darkMat, 1.92, 0.07, 0.52, 0, 0.255, 1.78);
  addBox(body, darkMat, 0.1, 0.14, 2.0, 0.92, 0.3, 0.02);
  addBox(body, darkMat, 0.1, 0.14, 2.0, -0.92, 0.3, 0.02);
  addBox(body, darkMat, 1.7, 0.16, 0.3, 0, 0.34, -1.88);
  addBox(body, darkMat, 0.07, 0.3, 0.2, 0.55, 0.95, -1.7);
  addBox(body, darkMat, 0.07, 0.3, 0.2, -0.55, 0.95, -1.7);
  addBox(body, bodyMat, 1.82, 0.075, 0.44, 0, 1.13, -1.8);
  addBox(body, accentMat, 0.055, 0.22, 0.46, 0.91, 1.11, -1.8);
  addBox(body, accentMat, 0.055, 0.22, 0.46, -0.91, 1.11, -1.8);
  addBox(body, glowMat, 1.62, 0.035, 0.05, 0, 1.15, -2.03);

  // Fender arches.
  for (const z of [1.22, -1.2]) {
    for (const x of [0.9, -0.9]) addBox(body, darkMat, 0.12, 0.2, 1.04, x, 0.62, z);
  }

  // Nose details, headlights and rear light bar.
  addBox(body, accentMat, 0.32, 0.03, 0.46, 0.36, 0.71, 1.36).rotation.x = 0.1;
  addBox(body, accentMat, 0.32, 0.03, 0.46, -0.36, 0.71, 1.36).rotation.x = 0.1;
  addBox(body, headMat, 0.36, 0.07, 0.07, 0.56, 0.585, 1.955);
  addBox(body, headMat, 0.36, 0.07, 0.07, -0.56, 0.585, 1.955);
  const tail = addBox(body, tailMat, 1.5, 0.075, 0.055, 0, 0.69, -1.985);

  // Exhausts, glow discs and boost flames.
  const exhaustGlows = [];
  const flames = [];
  const pipeGeo = new THREE.CylinderGeometry(0.105, 0.12, 0.26, 10);
  pipeGeo.rotateX(Math.PI / 2);
  const discGeo = new THREE.CircleGeometry(0.085, 10);
  const flameGeo = new THREE.ConeGeometry(0.14, 1.05, 8, 1, true);
  flameGeo.rotateX(-Math.PI / 2);
  for (const x of [0.42, -0.42]) {
    const pipe = new THREE.Mesh(pipeGeo, darkMat);
    pipe.position.set(x, 0.42, -1.95);
    body.add(pipe);
  }
  // Include both rigid pipes with the other opaque parts. The discs and
  // flames below still animate independently.
  batchBody(body);
  for (const x of [0.42, -0.42]) {
    const disc = new THREE.Mesh(discGeo, glowMat);
    disc.position.set(x, 0.42, -2.086);
    disc.rotation.y = Math.PI;
    body.add(disc);
    exhaustGlows.push(disc);
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(x, 0.42, -2.38);
    flame.visible = false;
    body.add(flame);
    flames.push(flame);
  }

  // Four wheels share two draws and one transform buffer per car.
  const tires = new THREE.InstancedMesh(tireGeo, tireMat, 4);
  const rims = new THREE.InstancedMesh(rimGeo, rimMat, 4);
  rims.instanceMatrix = tires.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // A stable conservative bound covers every steering angle.
  tires.boundingSphere = rims.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .37, 0), 2);
  root.add(tires, rims);

  // Ground shadow and underglow.
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 5.6), new THREE.MeshBasicMaterial({
    map: tex.underglow, color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false,
  }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.01;
  root.add(shadow);
  const underglowMat = new THREE.MeshBasicMaterial({
    map: tex.underglow, color: 0x14f1ff, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
  });
  const underglow = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 7.2), underglowMat);
  underglow.rotation.x = -Math.PI / 2;
  underglow.position.y = 0.03;
  root.add(underglow);

  // Driver-view cockpit: a full-width dashboard along the bottom of the
  // screen, the bonnet ahead in the car's colour and a low, partly hidden
  // steering wheel. Only shown while the driver camera is active (the
  // exterior is hidden then), so it is shaped for that view alone.
  const cockpit = new THREE.Group();
  cockpit.visible = false;
  root.add(cockpit);

  const dashMat = new THREE.MeshStandardMaterial({
    color: 0x1b1240, roughness: 0.55, metalness: 0.3, flatShading: true,
    emissive: 0x150c34, emissiveIntensity: 0.6,
  });
  const dashTrimMat = new THREE.MeshStandardMaterial({
    color: 0x2b1f5c, roughness: 0.5, metalness: 0.4, flatShading: true,
  });

  // Wide dashboard top running from just below the eye to the screen edge.
  const dashTop = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.06, 0.8), dashMat);
  dashTop.position.set(0, 0.83, 0.55);
  cockpit.add(dashTop);
  // Driver-facing lower panel so no gap opens under the dash on tall screens.
  const dashBack = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.62, 0.06), dashMat);
  dashBack.position.set(0, 0.55, 0.16);
  cockpit.add(dashBack);
  // Glowing lip along the front edge of the dashboard.
  const dashLip = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.018, 0.03), glowMat);
  dashLip.position.set(0, 0.868, 0.955);
  cockpit.add(dashLip);
  // Subtle trim strips either side of the wheel on the dash top.
  for (const sx of [-1.05, 1.05]) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.012, 0.16), dashTrimMat);
    vent.position.set(sx, 0.866, 0.5);
    cockpit.add(vent);
  }

  // Bonnet: wedge ahead of the dashboard in the player's car colour, with two
  // accent stripes and a glow lip at the nose. It stays low so the road ahead
  // remains clear.
  const bonnet = new THREE.Mesh(extrudeProfileX([
    [0.94, 0.4], [2.03, 0.4], [2.03, 0.64], [1.78, 0.86], [1.38, 0.905], [0.96, 0.8],
  ], 0.94), bodyMat);
  cockpit.add(bonnet);
  for (const sx of [-0.3, 0.3]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.012, 0.42), accentMat);
    stripe.position.set(sx, 0.888, 1.57);
    stripe.rotation.x = 0.112;
    cockpit.add(stripe);
  }
  const noseGlow = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.02, 0.03), glowMat);
  noseGlow.position.set(0, 0.652, 2.04);
  cockpit.add(noseGlow);

  // Steering wheel: low and partly cut off by the bottom of the screen. The
  // bright top marker makes the turn obvious.
  const wheelRoot = new THREE.Group();
  wheelRoot.position.set(0, 0.89, 0.31);
  wheelRoot.rotation.x = -Math.PI + 0.33;
  cockpit.add(wheelRoot);
  const wheelSpin = new THREE.Group();
  wheelRoot.add(wheelSpin);
  wheelSpin.add(new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.024, 8, 30), darkMat));
  const marker = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.032, 0.052), glowMat);
  marker.position.set(0, -0.19, 0);
  wheelSpin.add(marker);
  const spokeH = new THREE.BoxGeometry(0.14, 0.028, 0.024);
  const spokeL = new THREE.Mesh(spokeH, dashTrimMat);
  spokeL.position.set(0.1, 0, 0);
  wheelSpin.add(spokeL);
  const spokeR = new THREE.Mesh(spokeH, dashTrimMat);
  spokeR.position.set(-0.1, 0, 0);
  wheelSpin.add(spokeR);
  const spokeD = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.12, 0.024), dashTrimMat);
  spokeD.position.set(0, 0.1, 0);
  wheelSpin.add(spokeD);
  const hubGeo = new THREE.CylinderGeometry(0.055, 0.062, 0.046, 14);
  hubGeo.rotateX(Math.PI / 2);
  wheelSpin.add(new THREE.Mesh(hubGeo, dashTrimMat));
  const hubCap = new THREE.Mesh(new THREE.CircleGeometry(0.026, 12), glowMat);
  hubCap.position.set(0, 0, 0.025);
  wheelSpin.add(hubCap);

  // A separate suspension transform keeps transient recoil out of the
  // smoothed steering/acceleration pose and the collision footprint.
  const suspension = new THREE.Group();
  root.add(suspension);
  suspension.add(body);
  const exterior = [body, shadow, underglow, tires, rims];

  return {
    root, body, tires, bodyMat, accentMat, darkMat, glassMat, rimMat, glowMat, headMat, tailMat,
    tail, flameMat, flames, exhaustGlows, underglowMat, spinAngle: 0, boostVisible: false,
    flameBase: 0x14f1ff, flameNitro: false,
    cockpit, wheelSpin, exterior, suspension, driverWheel: 0,
  };
}

const wheelMatrix = new THREE.Matrix4();
const wheelRotation = new THREE.Euler(0, 0, 0, 'YXZ');

function updateWheels(car, pose, dt) {
  car.spinAngle = (car.spinAngle + (pose.speed * dt) / .37) % (TAU * 500);
  // Same transform as the old steering pivot (Y) and child spin (X).
  for (let axle = 0; axle < 2; axle++) {
    wheelRotation.set(car.spinAngle, axle ? 0 : -pose.steer * .42, 0);
    wheelMatrix.makeRotationFromEuler(wheelRotation);
    const z = axle ? -1.2 : 1.22;
    car.tires.setMatrixAt(2 * axle, wheelMatrix.setPosition(.84, .37, z));
    car.tires.setMatrixAt(2 * axle + 1, wheelMatrix.setPosition(-.84, .37, z));
  }
  car.tires.instanceMatrix.needsUpdate = true;
}

class ParticlePool {
  constructor(max, size, tex, renderOrder) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.base = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.next = 0;
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -1000;
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(this.geo, new THREE.PointsMaterial({
      map: tex, size, sizeAttenuation: true, vertexColors: true, transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = renderOrder;
  }

  emit(x, y, z, vx, vy, vz, r, g, b, life, drag, grav) {
    const i = this.next;
    this.next = (i + 1) % this.max;
    const o = i * 3;
    this.pos[o] = x; this.pos[o + 1] = y; this.pos[o + 2] = z;
    this.vel[o] = vx; this.vel[o + 1] = vy; this.vel[o + 2] = vz;
    this.base[o] = r; this.base[o + 1] = g; this.base[o + 2] = b;
    this.col[o] = r; this.col[o + 1] = g; this.col[o + 2] = b;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.drag[i] = drag;
    this.grav[i] = grav;
  }

  update(dt) {
    const { pos, vel, col, base, life, maxLife, drag, grav, max } = this;
    for (let i = 0; i < max; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      const o = i * 3;
      if (life[i] <= 0) {
        pos[o + 1] = -1000;
        col[o] = 0; col[o + 1] = 0; col[o + 2] = 0;
        continue;
      }
      const d = Math.exp(-drag[i] * dt);
      vel[o] *= d;
      vel[o + 1] = vel[o + 1] * d + grav[i] * dt;
      vel[o + 2] *= d;
      pos[o] += vel[o] * dt;
      pos[o + 1] += vel[o + 1] * dt;
      pos[o + 2] += vel[o + 2] * dt;
      if (pos[o + 1] < 0.09) {
        pos[o + 1] = 0.09;
        vel[o + 1] *= -0.3;
      }
      const k = life[i] / maxLife[i];
      const fade = k * k;
      col[o] = base[o] * fade;
      col[o + 1] = base[o + 1] * fade;
      col[o + 2] = base[o + 2] * fade;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }

  clear() {
    this.life.fill(0);
    for (let i = 0; i < this.max; i++) {
      this.pos[i * 3 + 1] = -1000;
      this.col[i * 3] = 0; this.col[i * 3 + 1] = 0; this.col[i * 3 + 2] = 0;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}

// Camera-space speed streaks: reusable quads on a near plane around the
// screen edges. Positions/colours are rewritten in place every frame.
function buildSpeedStreaks() {
  const sf = CONFIG.speedFx;
  const count = sf.streakCount;
  const verts = count * 6;
  const pos = new Float32Array(verts * 3);
  const col = new Float32Array(verts * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 30;
  mesh.visible = false;

  const seeds = new Float32Array(count * 5);
  const base = new Float32Array(count * 3);
  const palette = C.streak.map((hex) => new THREE.Color(hex));
  const rand = mulberry32(4242);
  for (let i = 0; i < count; i++) {
    const b = i * 5;
    // Directions cover the top and sides; the bottom sector (car, dashboard
    // and wheel) is left clear.
    seeds[b] = -0.62 + rand() * (Math.PI + 1.24);
    seeds[b + 1] = rand();             // starting phase
    seeds[b + 2] = 0.7 + rand() * 0.6; // travel speed multiplier
    seeds[b + 3] = sf.streakLengthMin + rand() * (sf.streakLengthMax - sf.streakLengthMin);
    const c = palette[Math.floor(rand() * palette.length)];
    base[i * 3] = c.r;
    base[i * 3 + 1] = c.g;
    base[i * 3 + 2] = c.b;
  }
  return { mesh, geo, pos, col, seeds, base, count, normal: 0, boost: 0, phase: 0 };
}

// Name tag above a remote car: bold name on a dark rounded plate in the
// player's colour. Canvas is only redrawn when the roster changes.
function roundRectPath(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

function makeNameSprite() {
  const canvas = makeCanvas(384, 96);
  const tex = canvasTexture(canvas, { anisotropy: 2 });
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false, fog: false, toneMapped: false,
  }));
  sprite.scale.set(3.1, 0.775, 1);
  sprite.position.set(0, 2.3, 0);
  sprite.renderOrder = 4;
  sprite.userData.canvas = canvas;
  return sprite;
}

function drawNameSprite(sprite, name, colourHex) {
  const canvas = sprite.userData.canvas;
  const g = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  g.clearRect(0, 0, W, H);
  const text = String(name || 'Racer').toUpperCase().slice(0, 10);
  g.font = '900 50px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const w = Math.min(W - 20, Math.max(130, g.measureText(text).width + 64));
  const x0 = (W - w) / 2;
  g.fillStyle = 'rgba(8, 4, 24, 0.74)';
  roundRectPath(g, x0, 14, w, 68, 26);
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = css(colourHex);
  g.stroke();
  g.shadowColor = css(colourHex);
  g.shadowBlur = 16;
  g.fillStyle = '#ffffff';
  g.fillText(text, W / 2, 49);
  g.shadowBlur = 0;
  sprite.material.map.needsUpdate = true;
}

const CAR_Y = 0.07;

export class Renderer {
  constructor(canvas, track) {
    this.canvas = canvas;
    this.track = track;
    this.time = 0;
    this.mode = 'idle';
    this.view = 'far';
    this.quality = 'high';
    this.lowFx = false;
    this.lastPose = null;

    const gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    gl.outputColorSpace = THREE.SRGBColorSpace;
    gl.setClearColor(C.skyTop, 1);
    this.gl = gl;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(C.fog, R.fogNear, R.fogFar);
    this.camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, 16 / 9, CONFIG.camera.near, CONFIG.camera.far);
    this.scene.add(this.camera);
    this.streaks = buildSpeedStreaks();
    this.camera.add(this.streaks.mesh);

    const maxAniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
    this.tex = {
      sky: makeSkyTexture(),
      sun: makeSunTexture(),
      halo: makeHaloTexture(),
      dot: makeGlowDotTexture(),
      underglow: makeUnderglowTexture(),
      road: makeRoadTexture(),
      checker: makeCheckerTexture(),
      sign: makeSignTexture(),
      shortcutSign: makeShortcutSignTexture(),
      arrow: makeArrowTexture(),
      windows: makeWindowTexture(),
      grid: makeGridTexture(),
    };
    for (const k of ['road', 'checker', 'sign', 'shortcutSign', 'grid']) this.tex[k].anisotropy = maxAniso;

    // Lights: soft dusk fill, warm key from the sun, cool rim from behind.
    this.scene.add(new THREE.HemisphereLight(C.hemiSky, C.hemiGround, 1.45));
    const sunDir = new THREE.Vector3(R.sunAzimuth[0], R.sunElevation, R.sunAzimuth[1]).normalize();
    const warm = new THREE.DirectionalLight(C.warmLight, 2.3);
    warm.position.set(sunDir.x * 100, 40, sunDir.z * 100);
    this.scene.add(warm);
    const cool = new THREE.DirectionalLight(C.coolLight, 0.9);
    cool.position.set(-sunDir.x * 100, 80, -sunDir.z * 100);
    this.scene.add(cool);

    // World.
    buildGround(this.scene, track, this.tex.grid);
    buildTrackVisuals(this.scene, track, this.tex);
    buildShortcutGuides(this.scene, track, this.tex);
    buildArches(this.scene, track);
    buildPosts(this.scene, track);
    this.sky = buildSky(this.scene, this.tex);
    const mountains = buildMountains(this.scene, track);
    const skyline = buildSkyline(this.scene, track, this.tex.windows);
    this.scenery = buildScenery(this.scene, track);
    this.farScenery = [mountains, skyline, this.scenery.crystals, this.scenery.rocks];
    this.lmBaseY = this.scenery.lmCrystals.map((m) => m.position.y);

    // Car and particles.
    this.car = buildCar(this.tex);
    this.scene.add(this.car.root);
    this.sparks = new ParticlePool(160, 0.34, this.tex.dot, 6);
    this.puffs = new ParticlePool(96, 1.3, this.tex.dot, 5);
    this.scene.add(this.sparks.points, this.puffs.points);

    this.carColor = new THREE.Color(0x14f1ff);
    this.gold = new THREE.Color(0xffc24a);
    this.wallSpark = new THREE.Color(C.sparkWall);
    this.bumpSpark = new THREE.Color(0xffc078);
    this.wreckOrange = new THREE.Color(0xff7a2b);
    this.smokeGrey = new THREE.Color(0x9a92b4);
    this.setCarColor(0);

    // Other racers (online play): one extra car + name tag per slot, built lazily.
    this.remoteRigs = Array(RACER_IDS).fill(null);
    this.mpSession = null;
    this._remoteSt = {
      x: 0, z: 0, yaw: 0, speed: 0, speedKmh: 0, steer: 0, slipAngle: 0, slip: 0,
      drifting: false, driftTime: 0, boosting: false, boostTime: 0, braking: false,
      wallContact: 0, wallSide: 0, longAccel: 0, health: 100, wrecked: false,
      protected: false, finished: false, s: 0, lapsDone: 0,
    };

    const cc = CONFIG.camera;
    this.cam = {
      yaw: 0, pos: new THREE.Vector3(), look: new THREE.Vector3(),
      fov: cc.fov, orbit: 0, posInit: false, lookInit: false,
      road: {}, prevX: 0, prevZ: 0,
    };
    this.shake = 0;
    this.kickSide = 0;
    this.shakeEnabled = this.motionEnabled = true;
    this.acc = { puff: 0, spark: 0, boost: 0, wall: 0, smoke: 0, flip: 0 };

    this.resize(window.innerWidth || 800, window.innerHeight || 600);
  }

  resize(width, height) {
    const cap = this.quality === 'low' ? CONFIG.render.lowPixelRatio : CONFIG.render.maxPixelRatio;
    const dpr = Math.min(window.devicePixelRatio || 1, cap);
    if (this.width === width && this.height === height && this.dpr === dpr) return;
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    if (dpr !== this.dpr) this.gl.setPixelRatio(dpr);
    this.dpr = dpr;
    this.gl.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  // 'high' (default) or 'low' for weaker phones: low renders fewer pixels,
  // hides distant scenery and cuts particles and speed streaks.
  setQuality(name) {
    this.quality = name === 'low' ? 'low' : 'high';
    this.lowFx = this.quality === 'low';
    if (this.farScenery) {
      for (let i = 0; i < this.farScenery.length; i++) this.farScenery[i].visible = !this.lowFx;
    }
    if (this.lowFx && this.streaks) {
      this.streaks.normal = 0;
      this.streaks.boost = 0;
      this.streaks.mesh.visible = false;
    }
    if (this.gl) this.resize(this.width || window.innerWidth || 800, this.height || window.innerHeight || 600);
  }

  _paintCar(car, index) {
    const c = racerColour(index);
    car.bodyMat.color.setHex(c.body);
    car.bodyMat.emissive.setHex(c.glow);
    car.accentMat.color.setHex(c.accent);
    car.accentMat.emissive.setHex(c.glow);
    car.glowMat.color.setHex(c.glow);
    car.rimMat.color.setHex(c.accent);
    car.rimMat.emissive.setHex(c.glow);
    car.underglowMat.color.setHex(c.glow);
    car.flameBase = c.glow;
    car.flameNitro = false;
    car.flameMat.color.setHex(c.glow);
  }

  // Shared exhaust flame visuals for the local car and remote rivals.
  // Nitro burns longer, wider and bright cyan so rivals can spot it.
  _updateBoostVisual(car, pose, num) {
    const boosting = !!pose.boosting;
    const nitro = boosting && !!pose.nitro;
    if (nitro !== car.flameNitro) {
      car.flameNitro = nitro;
      car.flameMat.color.setHex(nitro ? 0x9ff6ff : car.flameBase);
    }
    if (boosting !== car.boostVisible) {
      car.boostVisible = boosting;
      car.flames[0].visible = boosting;
      car.flames[1].visible = boosting;
    }
    const t = this.time || 0;
    if (boosting) {
      const flick = 0.82 + 0.26 * Math.sin(t * (nitro ? 93 : 67) + num) + 0.12 * Math.sin(t * 41 + 1.3);
      const long = nitro ? 1.55 : 1, wide = nitro ? 1.2 : 1;
      car.flames[0].scale.set(wide, wide, flick * long);
      car.flames[1].scale.set(wide, wide, flick * long * 0.94);
      const pulse = (nitro ? 1.65 : 1.35) + 0.25 * Math.sin(t * 50);
      car.exhaustGlows[0].scale.setScalar(pulse);
      car.exhaustGlows[1].scale.setScalar(pulse);
    } else {
      car.exhaustGlows[0].scale.setScalar(1);
      car.exhaustGlows[1].scale.setScalar(1);
    }
  }

  setCarColor(index) {
    this._paintCar(this.car, index);
    this.carColor.setHex(racerColour(index).glow);
    this.colorIndex = index;
  }

  // ---------------------------------------------------- remote cars (online)

  _ensureRemote(num) {
    let rig = this.remoteRigs[num];
    if (rig) return rig;
    const car = buildCar(this.tex);
    const tag = makeNameSprite();
    if (!this.tagPrepared) {
      this.gl.compile(tag, this.camera, this.scene);
      this.tagPrepared = true;
    }
    car.root.add(tag);
    car.root.visible = false;
    this.scene.add(car.root);
    rig = {
      num, car, tag, active: false, touched: false, name: '', colour: -1,
      glow: new THREE.Color(0x19f4ff), _prevWrecked: false, smokeAcc: 0,
    };
    this.remoteRigs[num] = rig;
    return rig;
  }

  // players: [{ num, name, colour }]; selfNum is the local car (already built).
  setRacePlayers(players, selfNum) {
    const seen = Array(RACER_IDS).fill(false);
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!p || p.num === selfNum || p.num < 0 || p.num >= RACER_IDS) continue;
      const rig = this._ensureRemote(p.num);
      const c = racerColour(p.colour);
      if (p.name !== rig.name || p.colour !== rig.colour) {
        rig.name = p.name;
        rig.colour = p.colour;
        drawNameSprite(rig.tag, p.name, c.glow);
        this.gl.initTexture(rig.tag.material.map);
        this._paintCar(rig.car, p.colour);
        rig.glow.setHex(c.glow);
      }
      rig.active = true;
      rig.touched = false;
      rig.car.root.visible = false;
      rig._prevWrecked = false;
      rig.smokeAcc = 0;
      seen[p.num] = true;
    }
    for (let i = 0; i < this.remoteRigs.length; i++) {
      const rig = this.remoteRigs[i];
      if (rig && !seen[i]) {
        rig.active = false;
        rig.car.root.visible = false;
      }
    }
  }

  clearRacePlayers() {
    for (let i = 0; i < this.remoteRigs.length; i++) {
      const rig = this.remoteRigs[i];
      if (rig) {
        rig.active = false;
        rig.car.root.visible = false;
      }
    }
  }

  // Online session used to sample remote cars (MpSession or a test stub).
  setMpSession(session) {
    this.mpSession = session || null;
    if (!session) this.clearRacePlayers();
  }

  setCombat(game) {
    if (game && !this.combatView) {
      this.combatView = new CombatView(this, game);
      // Submit variants even for invisible shields and inactive pools. Let
      // the driver work during the countdown without awaiting compilation.
      this.gl.compile(this.scene, this.camera);
      for (const icon of Object.values(this.combatView.icons)) this.gl.initTexture(icon.map);
    }
    if (!this.combatView) return;
    this.combatView.game = game;
    this.combatView.reset();
    this.combatView.group.visible = !!game;
    this.combatView.refresh = true;
  }

  _placeRemoteCar(rig, st, dt, now) {
    const car = rig.car;
    const root = car.root;
    root.position.set(st.x, CAR_Y, st.z);
    root.rotation.y = st.yaw;
    const sr = clamp(Math.abs(st.speed) / CONFIG.car.topSpeed, 0, 1.2);
    car.body.rotation.z = clamp(
      -st.steer * (0.03 + 0.075 * sr) + (st.slipAngle || 0) * (st.drifting ? 0.16 : 0.04),
      -0.17, 0.17
    );
    car.body.rotation.x += (0 - car.body.rotation.x) * (dt > 0 ? 1 - Math.exp(-9 * dt) : 1);
    car.body.position.y = dt > 0 ? 0.01 * Math.sin((this.time || 0) * 26 + rig.num * 1.7) * clamp(sr - 0.25, 0, 1) : 0;
    updateWheels(car, st, dt);
    car.wheelSpin.rotation.z = -st.steer * 2.1;
    const braking = !!st.braking || st.speed < -0.1;
    car.tailMat.color.setHex(braking ? 0xff9ec0 : 0xe01f4c);
    this._updateBoostVisual(car, st, rig.num);
  }

  // Remote cars: shared predicted pose (MpSession.sampleRemote), wreck burst,
  // low-health smoke and flashing respawn protection.
  _updateRemotes(dt, pose) {
    const mp = this.mpSession;
    const rigs = this.remoteRigs;
    if (!mp || this.mode !== 'race') {
      for (let i = 0; i < rigs.length; i++) if (rigs[i]) rigs[i].car.root.visible = false;
      return;
    }
    const now = mp.frameTime;
    const st = this._remoteSt;
    const H = CONFIG.multiplayer.health;
    for (let i = 0; i < rigs.length; i++) {
      const rig = rigs[i];
      if (!rig || !rig.active) continue;
      if (!mp.sampleRemote(i, now, st, false)) {
        rig.car.root.visible = false;
        continue;
      }
      if (st.wrecked) {
        if (!rig._prevWrecked) {
          rig._prevWrecked = true;
          this._wreckBurst(st.x, st.z, rig.glow, true);
        }
        rig.car.root.visible = false;
        if (!this.lowFx) {
          rig.smokeAcc += dt * 16;
          while (rig.smokeAcc >= 1) {
            rig.smokeAcc -= 1;
            this._smokePuff(st.x, st.z, 0.8);
          }
        }
        continue;
      }
      if (rig._prevWrecked) {
        rig._prevWrecked = false;
        rig.smokeAcc = 0;
        // Respawning flash in the player's colour.
        const n = this.lowFx ? 4 : 12;
        for (let k = 0; k < n; k++) {
          const a = Math.random() * TAU;
          const sp = 1.5 + Math.random() * 3.5;
          this.sparks.emit(
            st.x + (Math.random() - 0.5) * 0.8, 0.3 + Math.random() * 0.9, st.z + (Math.random() - 0.5) * 0.8,
            Math.cos(a) * sp, 1 + Math.random() * 2.4, Math.sin(a) * sp,
            rig.glow.r * 1.6 + 0.3, rig.glow.g * 1.6 + 0.3, rig.glow.b * 1.6 + 0.3,
            0.3 + Math.random() * 0.3, 2, -3
          );
        }
      }
      // A following car can sit between the chase camera and its subject.
      // Keep the road visible and avoid magnifying labels through the HUD.
      const dx = st.x - pose.x, dz = st.z - pose.z;
      const along = dx * Math.sin(pose.yaw) + dz * Math.cos(pose.yaw);
      const across = dx * Math.cos(pose.yaw) - dz * Math.sin(pose.yaw);
      const eye = this.camera.position;
      const ex = eye.x - pose.x, ez = eye.z - pose.z;
      const fraction = (dx * ex + dz * ez) / Math.max(.01, ex * ex + ez * ez);
      const obstructs = this.view === 'driver' ? along < 2.2 && Math.abs(across) < 1.3
        : along < -1 && fraction > 0 && fraction < 1.24 && Math.hypot(dx - fraction * ex, dz - fraction * ez) < 1.8;
      rig.tag.visible = along > 0 && !obstructs;
      const size = Math.min(3.1, Math.hypot(st.x - eye.x, st.z - eye.z) * 0.24);
      rig.tag.scale.set(size, size / 4, 1);
      rig.car.root.visible = !obstructs && !(st.protected && ((Math.floor(now / 100) & 1) === 1));
      this._placeRemoteCar(rig, st, dt, now);
      if (st.health < H.low && !this.lowFx) {
        rig.smokeAcc += dt * (10 + 14 * (1 - clamp(st.health / H.low, 0, 1)));
        while (rig.smokeAcc >= 1) {
          rig.smokeAcc -= 1;
          this._smokePuff(st.x, st.z, 0.3);
        }
      }
    }
  }

  _smokePuff(x, z, intensity) {
    const g = this.smokeGrey;
    const shade = 0.35 + 0.45 * intensity;
    this.puffs.emit(
      x + (Math.random() - 0.5) * 0.9, 0.55 + Math.random() * 0.5, z + (Math.random() - 0.5) * 0.9,
      (Math.random() - 0.5) * 1.4, 1.0 + Math.random() * 1.6 + intensity, (Math.random() - 0.5) * 1.4,
      g.r * shade, g.g * shade, g.b * shade, 0.55 + Math.random() * 0.5, 1.7, -1.2
    );
  }

  _wreckBurst(x, z, glow, remote) {
    if (this.mode !== 'race') return;
    this.shake = Math.min(CONFIG.camera.shakeMax, Math.max(this.shake, 0.22));
    const o = this.wreckOrange;
    const n = this.lowFx ? 14 : remote ? 34 : 46;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = 3 + Math.random() * 8;
      const hot = Math.random() < 0.5;
      this.sparks.emit(
        x + (Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.8, z + (Math.random() - 0.5) * 0.8,
        Math.cos(a) * sp, 1.5 + Math.random() * 6, Math.sin(a) * sp,
        hot ? o.r * 2.2 + 0.4 : glow.r * 1.8 + 0.3,
        hot ? o.g * 2.2 + 0.3 : glow.g * 1.8 + 0.3,
        hot ? o.b * 2.2 + 0.2 : glow.b * 1.8 + 0.3,
        0.4 + Math.random() * 0.55, 1.7, -9
      );
    }
    const puffs = this.lowFx ? 6 : 20;
    for (let i = 0; i < puffs; i++) {
      const a = Math.random() * TAU;
      const sp = 1 + Math.random() * 3.4;
      const shade = i % 3 === 0 ? 1 : 0.4;
      const g = this.smokeGrey;
      this.puffs.emit(
        x + (Math.random() - 0.5) * 1.1, 0.4 + Math.random() * 0.9, z + (Math.random() - 0.5) * 1.1,
        Math.cos(a) * sp, 1 + Math.random() * 2.6, Math.sin(a) * sp,
        g.r * shade, g.g * shade * 0.9, g.b * shade, 0.8 + Math.random() * 0.9, 1.5, -1.6
      );
    }
  }

  // Public: wreck burst (local car or remote). ev = { x, z, remote?, colour? }.
  onWreck(ev) {
    const glow = ev && ev.colour && ev.colour.r != null ? ev.colour : this.carColor;
    this._wreckBurst(ev.x, ev.z, glow, !!ev.remote);
  }

  // Public: car-to-car bump sparks and camera shake (respects Low graphics).
  onBump(ev) {
    if (this.mode !== 'race') return;
    const closing = ev.closing || 0;
    const k = clamp(closing / 16, 0.25, 1);
    const hard = closing >= CONFIG.multiplayer.bump.solidSpeed;
    this.shake = Math.min(CONFIG.camera.shakeMax, Math.max(this.shake, (hard ? 0.17 : 0.075) * k));
    const c = this.bumpSpark;
    const n = Math.round((hard ? 18 : 8) * k * (this.lowFx ? 0.3 : 1));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = 2 + Math.random() * (3 + closing * 0.25);
      this.sparks.emit(
        ev.x + (Math.random() - 0.5) * 0.5, 0.35 + Math.random() * 0.6, ev.z + (Math.random() - 0.5) * 0.5,
        Math.cos(a) * sp, 1 + Math.random() * 3.4, Math.sin(a) * sp,
        c.r * 2.0 + 0.3, c.g * 2.0 + 0.2, c.b * 2.0, 0.25 + Math.random() * 0.3, 2.0, -10
      );
    }
  }

  // 'far' (original chase), 'near' (closer chase) or 'driver' (cockpit).
  setCameraView(name) {
    const cc = CONFIG.camera;
    this.view = cc.views[name] ? name : 'far';
    const cam = this.cam;
    cam.posInit = false;
    cam.lookInit = false;
    const v = cc.views[this.view];
    if (v.fov) cam.fov = v.fov;
    else if (v.hFov) {
      // Driver view: start from its base vertical FOV for this screen shape.
      const aspect = this.camera.aspect || 1.7;
      const half = Math.tan((v.hFov * Math.PI) / 360) / aspect;
      cam.fov = clamp((2 * Math.atan(half) * 180) / Math.PI, 40, 104);
    }
    this._applyViewVisibility();
  }

  _applyViewVisibility() {
    const driver = this.mode === 'race' && this.view === 'driver';
    const car = this.car;
    for (let i = 0; i < car.exterior.length; i++) car.exterior[i].visible = !driver;
    car.cockpit.visible = driver;
  }

  enterMenu(pose) {
    this.mode = 'idle';
    this.cam.orbit = 0;
    this.cam.posInit = false;
    this.cam.lookInit = false;
    this.shake = 0;
    this.streaks.normal = 0;
    this.streaks.boost = 0;
    this.streaks.mesh.visible = false;
    this._applyViewVisibility();
    this.placeCar(pose, 0);
  }

  enterRace(pose) {
    this.mode = 'race';
    const cam = this.cam;
    cam.yaw = this.view === 'driver' ? pose.yaw : pose.yaw - (pose.slipAngle || 0) * CONFIG.camera.driftFollow;
    this.kickSide = 0;
    cam.posInit = false;
    cam.lookInit = false;
    const viewCfg = CONFIG.camera.views[this.view];
    cam.fov = viewCfg && viewCfg.fov ? viewCfg.fov : CONFIG.camera.fov;
    this.shake = 0;
    this.streaks.normal = 0;
    this.streaks.boost = 0;
    this.streaks.mesh.visible = false;
    this.acc.puff = this.acc.spark = this.acc.boost = this.acc.wall = this.acc.smoke = 0;
    this.sparks.clear();
    this.puffs.clear();
    this._applyViewVisibility();
    this.placeCar(pose, 0);
  }

  placeCar(pose, dt) {
    this.lastPose = pose;
    const car = this.car;
    const root = car.root;
    root.position.set(pose.x, CAR_Y, pose.z);
    root.rotation.y = pose.yaw;
    // Wrecked cars are hidden behind their smoke; respawn protection flashes.
    root.visible = !pose.wrecked && !(pose.protected && ((Math.floor((this.time || 0) * 10) & 1) === 1));

    const sr = clamp(Math.abs(pose.speed) / CONFIG.car.topSpeed, 0, 1.2);
    const rollTarget = clamp(
      -pose.steer * (0.03 + 0.075 * sr) + (pose.slipAngle || 0) * (pose.drifting ? 0.16 : 0.04),
      -0.17, 0.17
    );
    const pitchTarget = clamp(-(pose.longAccel || 0) * 0.003, -0.055, 0.07);
    const k = dt > 0 ? 1 - Math.exp(-9 * dt) : 1;
    car.body.rotation.z += (rollTarget - car.body.rotation.z) * k;
    car.body.rotation.x += (pitchTarget - car.body.rotation.x) * k;
    car.body.position.y = dt > 0 ? 0.01 * Math.sin(this.time * 26) * clamp(sr - 0.25, 0, 1) : 0;

    updateWheels(car, pose, dt);
    // Steering wheel turns with the steering input (clockwise to the right).
    car.wheelSpin.rotation.z = -pose.steer * 2.1;

    const braking = pose.braking || pose.speed < -0.1;
    car.tailMat.color.setHex(braking ? 0xff9ec0 : 0xe01f4c);

    this._updateBoostVisual(car, pose, 0);
  }

  _idleCamera(dt, pose) {
    const cc = CONFIG.camera;
    const cam = this.cam;
    cam.orbit = (cam.orbit + dt * cc.idleSpeed) % TAU;
    const a = pose.yaw + 2.2 + cam.orbit;
    const radius = cc.idleRadius;
    cam.pos.set(
      pose.x + Math.sin(a) * radius,
      CAR_Y + cc.idleHeight + Math.sin(this.time * 0.55) * 0.22,
      pose.z + Math.cos(a) * radius
    );
    // Aim left of the car so it sits right of centre, clear of the menu panel.
    const rx = Math.cos(a), rz = -Math.sin(a);
    const fov = 52;
    const halfW = Math.tan((fov * Math.PI) / 360) * radius * (this.camera.aspect || 1.7);
    const shift = clamp(halfW * 0.32, 0.6, 6.5);
    cam.look.set(pose.x - rx * shift, CAR_Y + 0.95, pose.z - rz * shift);
    cam.fov += (fov - cam.fov) * (dt > 0 ? 1 - Math.exp(-3.5 * dt) : 1);
    this.camera.position.copy(cam.pos);
    this.camera.lookAt(cam.look);
    if (Math.abs(this.camera.fov - cam.fov) > 0.01) {
      this.camera.fov = cam.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  _chaseCamera(dt, pose) {
    const cc = CONFIG.camera;
    const view = cc.views[this.view] || cc.views.far;
    const cam = this.cam;
    const speedAbs = Math.abs(pose.speed);
    const sr = clamp(speedAbs / CONFIG.car.topSpeed, 0, 1.35);

    const targetYaw = pose.yaw - (pose.slipAngle || 0) * cc.driftFollow;
    if (!cam.posInit) cam.yaw = targetYaw;
    else cam.yaw += angleDelta(cam.yaw, targetYaw) * (dt > 0 ? 1 - Math.exp(-7 * dt) : 1);

    const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw);
    const reverse = pose.speed < -0.2;
    const load = this.motionEnabled ? clamp((pose.longAccel || 0) / CONFIG.car.accel, -1, 1) : 0;
    const dist = view.distance + (reverse ? cc.reverseDistanceAdd : 0) + .35 * load;
    const height = view.height + 0.12 * Math.min(sr, 1);
    const px = pose.x - fx * dist;
    const py = CAR_Y + height;
    const pz = pose.z - fz * dist;

    const la = view.lookAhead * (0.3 + 0.7 * Math.min(sr, 1));
    const lead = reverse ? 0 : -pose.steer * Math.min(sr, 1) * cc.cornerLead * la;
    const lx = pose.x + fx * la + fz * lead;
    const ly = CAR_Y + view.lookHeight;
    const lz = pose.z + fz * la - fx * lead;

    if (!cam.posInit) {
      cam.pos.set(px, py, pz);
      cam.look.set(lx, ly, lz);
      cam.posInit = true;
      cam.lookInit = true;
    } else {
      const kp = 1 - Math.exp(-cc.posStiffness * dt);
      const kl = 1 - Math.exp(-cc.lookStiffness * dt);
      // Carry part of the translation before smoothing. The subject no
      // longer shrinks away from the camera as speed rises.
      const dx = (pose.x - cam.prevX) * cc.followShare, dz = (pose.z - cam.prevZ) * cc.followShare;
      cam.pos.x += dx; cam.pos.z += dz;
      cam.look.x += dx; cam.look.z += dz;
      cam.pos.x += (px - cam.pos.x) * kp;
      cam.pos.y += (py - cam.pos.y) * kp;
      cam.pos.z += (pz - cam.pos.z) * kp;
      cam.look.x += (lx - cam.look.x) * kl;
      cam.look.y += (ly - cam.look.y) * kl;
      cam.look.z += (lz - cam.look.z) * kl;
    }

    cam.prevX = pose.x; cam.prevZ = pose.z;
    const road = this.track.projectInto(cam.pos.x, cam.pos.z, cam.road);
    const over = Math.abs(road.lateral) - road.halfWidth + cc.railInset;
    if (over > 0) {
      cam.pos.x -= road.nx * over * Math.sign(road.lateral);
      cam.pos.z -= road.nz * over * Math.sign(road.lateral);
    }
    const burst = pose.nitro ? cc.boostFovAdd + cc.nitroFov : pose.boosting ? cc.boostFovAdd : 0;
    const fovTarget = !this.motionEnabled ? (view.fov + view.fovMax) / 2 : clamp(
      view.fov + (view.fovMax - view.fov) * Math.pow(Math.min(sr, 1), 1.35)
        + burst + (pose.drifting ? cc.driftFovAdd : 0) + load * cc.loadFov
        - (pose.braking && !pose.drifting ? CONFIG.speedFx.brakingFov * sr : 0),
      view.fov, view.fovMax + cc.boostFovAdd + cc.nitroFov
    );
    cam.fov += (fovTarget - cam.fov) * (1 - Math.exp(-cc.fovStiffness * dt));

    const sh = this.shakeEnabled ? this.shake : 0;
    const side = this.shakeEnabled ? this.kickSide : 0;
    this.camera.position.set(
      cam.pos.x + Math.sin(this.time * 61.3) * sh + fz * side,
      cam.pos.y + Math.sin(this.time * 47.7) * sh * 0.6,
      cam.pos.z + Math.cos(this.time * 53.1) * sh - fx * side
    );
    this.camera.lookAt(cam.look.x, cam.look.y + Math.sin(this.time * 71) * sh * 0.35, cam.look.z);
    if (Math.abs(this.camera.fov - cam.fov) > 0.01) {
      this.camera.fov = cam.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  // Cockpit view: eye fixed in the car behind the wheel, looking where the
  // nose points. Horizontal FOV is held constant so the compact dashboard
  // stays in the middle of the screen on any aspect ratio.
  _driverCamera(dt, pose) {
    const cc = CONFIG.camera;
    const v = cc.views.driver;
    const cam = this.cam;
    const speedAbs = Math.abs(pose.speed);
    const sr = clamp(speedAbs / CONFIG.car.topSpeed, 0, 1.35);

    const targetYaw = pose.yaw;
    if (!cam.posInit) cam.yaw = targetYaw;
    else cam.yaw += angleDelta(cam.yaw, targetYaw) * (dt > 0 ? 1 - Math.exp(-v.yawFollow * dt) : 1);

    const fx = Math.sin(pose.yaw), fz = Math.cos(pose.yaw);
    const bob = this.motionEnabled ? 0.004 * Math.sin(this.time * 24) * clamp(sr - 0.3, 0, 1) : 0;
    const px = pose.x + fx * v.eyeZ;
    const py = CAR_Y + v.eyeY + bob;
    const pz = pose.z + fz * v.eyeZ;
    cam.pos.set(px, py, pz);
    cam.posInit = true;

    const lx = Math.sin(cam.yaw), lz = Math.cos(cam.yaw);
    cam.look.set(px + lx * v.lookAhead, CAR_Y + v.eyeY - v.lookDrop + bob, pz + lz * v.lookAhead);

    const hHalf = !this.motionEnabled ? Math.tan((v.hFov * Math.PI) / 360) : Math.tan((v.hFov * Math.PI) / 360)
      + Math.tan((v.hFovSpeedAdd * Math.PI) / 360) * Math.min(sr, 1)
      + (pose.boosting ? Math.tan((v.boostFovAdd * Math.PI) / 360) : 0)
      + (pose.drifting ? Math.tan((v.driftFovAdd * Math.PI) / 360) : 0);
    const aspect = this.camera.aspect || 1.7;
    const fovTarget = clamp((2 * Math.atan(hHalf / aspect) * 180) / Math.PI, 40, 104);
    cam.fov += (fovTarget - cam.fov) * (1 - Math.exp(-v.fovStiffness * dt));

    const sh = this.shakeEnabled ? Math.min(this.shake * v.shakeScale, v.shakeMax) : 0;
    this.camera.position.set(
      cam.pos.x + Math.sin(this.time * 61.3) * sh,
      cam.pos.y + Math.sin(this.time * 47.7) * sh * 0.6,
      cam.pos.z + Math.cos(this.time * 53.1) * sh
    );
    this.camera.lookAt(cam.look.x, cam.look.y + Math.sin(this.time * 71) * sh * 0.35, cam.look.z);
    if (Math.abs(this.camera.fov - cam.fov) > 0.01) {
      this.camera.fov = cam.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  // Radial light streaks hugging the screen edges at speed: a few faint ones
  // near base top speed, a full burst during drift boost. The band and the
  // excluded bottom sector keep them off the road centre, the car, the
  // dashboard and the wheel.
  _updateSpeedStreaks(dt, pose) {
    const fx = this.streaks;
    const sf = CONFIG.speedFx;
    if (this.lowFx || !this.motionEnabled) {
      fx.normal = 0;
      fx.boost = 0;
      fx.mesh.visible = false;
      return;
    }
    const racing = this.mode === 'race';
    const sr = clamp(Math.abs(pose.speed) / CONFIG.car.topSpeed, 0, 1.35);
    const targetNormal = racing ? clamp((sr - sf.normalMinShare) / (1 - sf.normalMinShare), 0, 1) : 0;
    const targetBoost = racing && pose.boosting ? 1 : 0;
    fx.normal += (targetNormal - fx.normal) * (dt > 0 ? 1 - Math.exp(-7 * dt) : 1);
    fx.boost += (targetBoost - fx.boost) * (dt > 0 ? 1 - Math.exp(-9 * dt) : 1);
    if (fx.normal < 0.015) fx.normal = 0;
    if (fx.boost < 0.015) fx.boost = 0;
    if (fx.normal <= 0 && fx.boost <= 0) {
      fx.mesh.visible = false;
      return;
    }
    fx.mesh.visible = true;
    fx.phase = (fx.phase + dt * sf.streakSpeed * (pose.nitro ? sf.nitroRate : 1) * (0.55 + 0.55 * fx.boost + 0.2 * fx.normal)) % 1;

    const halfH = Math.tan((this.camera.fov * Math.PI) / 360);
    const halfW = halfH * (this.camera.aspect || 1.7);
    const unit = Math.min(halfW, halfH);
    const thick = sf.streakThickness * (0.85 + 0.45 * fx.boost + 0.2 * fx.normal);
    const pos = fx.pos, col = fx.col, seeds = fx.seeds, base = fx.base;
    const count = fx.count;
    const normalCount = sf.streakNormal;
    for (let i = 0; i < count; i++) {
      let a;
      if (i < normalCount) a = Math.max(sf.normalOpacity * fx.normal, sf.streakOpacity * fx.boost);
      else a = sf.streakOpacity * fx.boost;
      const v = i * 18;
      if (a < 0.01) {
        // Park unused quads outside the clip volume.
        for (let k = 0; k < 18; k++) { pos[v + k] = 2; col[v + k] = 0; }
        continue;
      }
      const b = i * 5;
      const ang = seeds[b];
      const phase = (seeds[b + 1] + fx.phase * seeds[b + 2]) % 1;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      // Distance along the ray from screen centre as a share of the distance
      // to the screen edge in that direction, so streaks stay at the rim on
      // any aspect ratio.
      const edge = 1 / Math.max(Math.abs(ca), Math.abs(sa), 1e-4);
      const share = sf.streakInner + (sf.streakOuter - sf.streakInner) * phase;
      const k = share * edge;
      const cx = ca * k * halfW, cy = sa * k * halfH;

      // Outward radial direction in the camera's screen plane.
      let dx = ca * halfW, dy = sa * halfH;
      const dl = Math.hypot(dx, dy) || 1;
      dx /= dl; dy /= dl;

      const len = seeds[b + 3] * unit * (1 + 0.75 * fx.boost) * (0.75 + 0.35 * fx.normal);
      const hx = dx * len * 0.5, hy = dy * len * 0.5;
      const px = -dy * thick, py = dx * thick;
      const tailX = cx - hx, tailY = cy - hy;
      const headX = cx + hx, headY = cy + hy;

      // Fade in at spawn, out toward the corner; tail dim, head bright.
      const fade = Math.min(1, phase / 0.16) * Math.min(1, (1 - phase) / 0.22);
      const alpha = a * fade;
      const cr = base[i * 3], cg = base[i * 3 + 1], cb = base[i * 3 + 2];

      pos[v] = tailX + px; pos[v + 1] = tailY + py; pos[v + 2] = -1;
      pos[v + 3] = tailX - px; pos[v + 4] = tailY - py; pos[v + 5] = -1;
      pos[v + 6] = headX + px; pos[v + 7] = headY + py; pos[v + 8] = -1;
      pos[v + 9] = headX + px; pos[v + 10] = headY + py; pos[v + 11] = -1;
      pos[v + 12] = tailX - px; pos[v + 13] = tailY - py; pos[v + 14] = -1;
      pos[v + 15] = headX - px; pos[v + 16] = headY - py; pos[v + 17] = -1;

      const tr = cr * alpha * 0.15, tg = cg * alpha * 0.15, tb = cb * alpha * 0.15;
      const hr = cr * alpha, hg = cg * alpha, hb = cb * alpha;
      col[v] = tr; col[v + 1] = tg; col[v + 2] = tb;
      col[v + 3] = tr; col[v + 4] = tg; col[v + 5] = tb;
      col[v + 6] = hr; col[v + 7] = hg; col[v + 8] = hb;
      col[v + 9] = hr; col[v + 10] = hg; col[v + 11] = hb;
      col[v + 12] = tr; col[v + 13] = tg; col[v + 14] = tb;
      col[v + 15] = hr; col[v + 16] = hg; col[v + 17] = hb;
    }
    fx.geo.attributes.position.needsUpdate = true;
    fx.geo.attributes.color.needsUpdate = true;
  }

  _fx(dt, pose) {
    if (this.mode !== 'race') {
      this.puffs.update(dt);
      this.sparks.update(dt);
      return;
    }
    const tc = this.carColor;
    const gm = this.gold;
    const fx = Math.sin(pose.yaw), fz = Math.cos(pose.yaw);
    const rx = -Math.cos(pose.yaw), rz = Math.sin(pose.yaw); // car's right
    const speedAbs = Math.abs(pose.speed);
    const tvx = Math.sin(pose.yaw - (pose.slipAngle || 0)) * pose.speed;
    const tvz = Math.cos(pose.yaw - (pose.slipAngle || 0)) * pose.speed;
    const acc = this.acc;
    const fxK = this.lowFx ? 0.3 : 1; // low graphics: far fewer particles

    // Drift smoke and sparks from the rear wheels (no smoke on Low graphics).
    const skid = Math.hypot(pose.bargeX || 0, pose.bargeZ || 0);
    if ((pose.drifting || skid > 3) && speedAbs > 8 && !this.lowFx) {
      const slip = Math.abs(pose.slipAngle || 0);
      const boosted = !!pose.boosting;
      acc.puff += dt * (9 + 18 * clamp(slip / 0.5 + skid / 12, 0, 1));
      while (acc.puff >= 1) {
        acc.puff -= 1;
        acc.flip ^= 1;
        const side = acc.flip ? 1 : -1;
        const wx = pose.x + rx * side * 0.84 - fx * 1.25;
        const wz = pose.z + rz * side * 0.84 - fz * 1.25;
        const mix = boosted ? 1 : 0;
        const r = tc.r * (0.26 - 0.1 * mix) + gm.r * 0.22 * mix + 0.05;
        const g = tc.g * (0.26 - 0.1 * mix) + gm.g * 0.22 * mix + 0.05;
        const b = tc.b * (0.26 - 0.1 * mix) + gm.b * 0.22 * mix + 0.05;
        this.puffs.emit(
          wx + (Math.random() - 0.5) * 0.3, 0.24 + Math.random() * 0.16, wz + (Math.random() - 0.5) * 0.3,
          tvx * 0.24 + (Math.random() - 0.5) * 1.8 - rx * side * 1.2,
          0.6 + Math.random() * 0.9,
          tvz * 0.24 + (Math.random() - 0.5) * 1.8 - rz * side * 1.2,
          r, g, b, 0.4 + Math.random() * 0.3, 2.2, 1.4
        );
      }
      const charged = pose.drifting && pose.driftTime >= CONFIG.car.driftBoostMinTime;
      acc.spark += dt * (charged ? 34 : slip > 0.22 ? 26 : 0) * fxK;
      while (acc.spark >= 1) {
        acc.spark -= 1;
        acc.flip ^= 1;
        const side = acc.flip ? 1 : -1;
        const wx = pose.x + rx * side * 0.86 - fx * 1.25;
        const wz = pose.z + rz * side * 0.86 - fz * 1.25;
        this.sparks.emit(
          wx, 0.17 + Math.random() * 0.1, wz,
          tvx * 0.35 + (Math.random() - 0.5) * 3.2 - rx * side * 1.4,
          1.2 + Math.random() * 2.6,
          tvz * 0.35 + (Math.random() - 0.5) * 3.2 - rz * side * 1.4,
          charged ? 2 : tc.r * 1.5 + 0.4, charged ? 1.3 : tc.g * 1.5 + 0.4, charged ? .12 : tc.b * 1.5 + 0.4,
          0.28 + Math.random() * 0.25, 1.6, -10
        );
      }
    }

    // Low-health smoke from under the bonnet (online play; none on Low graphics).
    const H = CONFIG.multiplayer.health;
    if (pose.health != null && pose.health < H.low && !pose.wrecked && !this.lowFx) {
      const sev = 1 - clamp(pose.health / H.low, 0, 1);
      acc.smoke += dt * (9 + 14 * sev);
      const g = this.smokeGrey;
      while (acc.smoke >= 1) {
        acc.smoke -= 1;
        const shade = 0.3 + 0.35 * sev + Math.random() * 0.15;
        this.puffs.emit(
          pose.x + fx * 0.9 + (Math.random() - 0.5) * 0.5, 0.75 + Math.random() * 0.3,
          pose.z + fz * 0.9 + (Math.random() - 0.5) * 0.5,
          tvx * 0.35 + (Math.random() - 0.5) * 1.6, 0.8 + Math.random() * 1.6,
          tvz * 0.35 + (Math.random() - 0.5) * 1.6,
          g.r * shade, g.g * shade, g.b * shade, 0.5 + Math.random() * 0.45, 1.8, -1.4
        );
      }
    } else {
      acc.smoke = 0;
    }

    // Wall scrape sparks.
    if (pose.wallContact && speedAbs > 5) {
      acc.wall += dt * 64 * fxK;
      while (acc.wall >= 1) {
        acc.wall -= 1;
        const ss = pose.wallSide || 1;
        const along = (Math.random() - 0.5) * 2.2;
        const wx = pose.x + rx * ss * 0.95 + fx * along;
        const wz = pose.z + rz * ss * 0.95 + fz * along;
        const w = this.wallSpark;
        this.sparks.emit(
          wx, 0.3 + Math.random() * 0.45, wz,
          tvx * 0.45 + (Math.random() - 0.5) * 5.5 + rx * ss * 1.6,
          0.8 + Math.random() * 2.8,
          tvz * 0.45 + (Math.random() - 0.5) * 5.5 + rz * ss * 1.6,
          w.r * 2.0 + 0.3, w.g * 2.0 + 0.2, w.b * 2.0,
          0.25 + Math.random() * 0.3, 1.8, -11
        );
      }
    } else {
      acc.wall = 0;
    }

    // Boost trail from the exhausts (bright cyan and denser during Nitro).
    if (pose.boosting && speedAbs > 4) {
      const nitro = !!pose.nitro;
      const cr = nitro ? 0.55 : tc.r * 1.1 + gm.r * 0.8;
      const cg = nitro ? 0.98 : tc.g * 1.1 + gm.g * 0.8;
      const cb = nitro ? 1.2 : tc.b * 1.1 + gm.b * 0.8;
      acc.boost += dt * (nitro ? 95 : 70) * fxK;
      while (acc.boost >= 1) {
        acc.boost -= 1;
        acc.flip ^= 1;
        const off = acc.flip ? 0.42 : -0.42;
        const wx = pose.x - rx * off - fx * 2.1;
        const wz = pose.z - rz * off - fz * 2.1;
        this.sparks.emit(
          wx, CAR_Y + 0.4 + (Math.random() - 0.5) * 0.12, wz,
          -fx * (4 + Math.random() * 3) + (Math.random() - 0.5) * 1.6,
          0.3 + Math.random() * 1.2,
          -fz * (4 + Math.random() * 3) + (Math.random() - 0.5) * 1.6,
          cr, cg, cb, 0.22 + Math.random() * 0.2, 2.6, -1.5
        );
      }
    } else {
      acc.boost = 0;
    }

    this.sparks.update(dt);
    this.puffs.update(dt);
  }

  onWallHit(ev) {
    const impact = ev.impact || 0;
    this.shake = Math.min(CONFIG.camera.shakeMax, Math.max(this.shake, clamp(impact / 90, 0.03, 0.3)));
    if (this.mode !== 'race') return;
    const w = this.wallSpark;
    const n = Math.round(Math.min(18, 6 + Math.round(impact)) * (this.lowFx ? 0.3 : 1));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = 1.5 + Math.random() * (2 + impact * 0.22);
      this.sparks.emit(
        ev.x + (Math.random() - 0.5) * 0.4, 0.3 + Math.random() * 0.5, ev.z + (Math.random() - 0.5) * 0.4,
        Math.cos(a) * sp, 1 + Math.random() * 3.4, Math.sin(a) * sp,
        w.r * 2.1 + 0.4, w.g * 2.1 + 0.25, w.b * 2.1,
        0.3 + Math.random() * 0.35, 2.0, -11
      );
    }
  }

  onDriftBoost() {
    this.shake = Math.min(CONFIG.camera.shakeMax, Math.max(this.shake, 0.08));
    const pose = this.lastPose;
    if (!pose || this.mode !== 'race') return;
    const fx = Math.sin(pose.yaw), fz = Math.cos(pose.yaw);
    const rx = -Math.cos(pose.yaw), rz = Math.sin(pose.yaw);
    const tc = this.carColor, gm = this.gold;
    const n = this.lowFx ? 7 : 22;
    for (let i = 0; i < n; i++) {
      const lat = (Math.random() - 0.5) * 2.2;
      const back = 1.6 + Math.random() * 1.2;
      this.sparks.emit(
        pose.x + rx * lat - fx * back, 0.35 + Math.random() * 0.5, pose.z + rz * lat - fz * back,
        -fx * (2 + Math.random() * 5) + rx * (Math.random() - 0.5) * 5,
        1.2 + Math.random() * 3.2,
        -fz * (2 + Math.random() * 5) + rz * (Math.random() - 0.5) * 5,
        tc.r * 1.2 + gm.r * 1.3, tc.g * 1.2 + gm.g * 1.3, tc.b * 1.2 + gm.b * 1.3,
        0.35 + Math.random() * 0.35, 2.0, -6
      );
    }
  }

  // Advance animation, camera and effects, then draw one frame.
  frame(dt, time, pose, mode) {
    this.time = time;
    this.mode = mode;
    this.placeCar(pose, dt);

    this.kickSide *= Math.exp(-CONFIG.camera.sideDecay * dt);
    if (this.shake > 0.0005) this.shake *= Math.exp(-CONFIG.camera.shakeDecay * dt);
    else this.shake = 0;

    if (mode === 'race') {
      if (this.view === 'driver') this._driverCamera(dt, pose);
      else this._chaseCamera(dt, pose);
    } else {
      this._idleCamera(dt, pose);
    }

    // Sky, sun and stars travel with the camera.
    const sky = this.sky;
    sky.group.position.copy(this.camera.position);
    sky.sunGroup.position.copy(sky.sunDir).multiplyScalar(900);
    sky.sunGroup.quaternion.copy(this.camera.quaternion);

    // Landmark idle motion.
    const cr = this.scenery.lmCrystals;
    for (let i = 0; i < cr.length; i++) {
      const m = cr[i];
      m.rotation.y = time * (0.4 + i * 0.16) * (i % 2 === 0 ? 1 : -1);
      m.position.y = this.lmBaseY[i] + Math.sin(time * 0.9 + i * 1.9) * 0.35;
    }
    this.scenery.lmHalo.rotation.z = time * 0.45;
    this.scenery.lmBeam.material.opacity = 0.075 + 0.03 * Math.sin(time * 2.1);

    this._fx(dt, pose);
    this._updateRemotes(dt, pose);
    this.combatView?.update();
    this._updateSpeedStreaks(dt, pose);
    this.gl.render(this.scene, this.camera);
  }
}

export default Renderer;

