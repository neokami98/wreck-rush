// All combat art is built once, on first use. Shared icon artwork for road and HUD.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { ITEMS } from './powerups.js';

const C = CONFIG.combat;
function badge(item) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  g.translate(64, 64);
  g.shadowBlur = 14;
  g.shadowColor = g.strokeStyle = item.colour;
  g.fillStyle = '#0c082b';
  g.lineWidth = 5;
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 3 * i;
    g.lineTo(Math.sin(a) * 51, Math.cos(a) * 51);
  }
  g.closePath();
  g.fill(); g.stroke();
  g.scale(3.2, 3.2); g.translate(-12, -12);
  g.lineCap = g.lineJoin = 'round';
  g.lineWidth = 1.9;
  g.strokeStyle = '#ffffff';
  g.stroke(new Path2D(item.path));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false });
}

function batch(group, geometry, colour, count, opacity = 1) {
  const mat = new THREE.MeshBasicMaterial({ color: colour, transparent: opacity < 1,
    opacity, depthWrite: opacity === 1, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geometry, mat, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  group.add(mesh);
  return mesh;
}

export class CombatView {
  constructor(renderer, game) {
    this.renderer = renderer;
    this.group = new THREE.Group();
    renderer.scene.add(this.group);
    this.transform = new THREE.Object3D();
    this.refresh = true;
    this.icons = {};
    for (const [key, item] of Object.entries(ITEMS)) this.icons[key] = badge(item);
    const sprite = () => {
      const obj = new THREE.Sprite(this.icons.missile);
      this.group.add(obj);
      return obj;
    };
    const iconScale = C.pickupIconScale || 4.6;
    this.iconY = C.pickupIconHeight || 2.9;
    this.ringScale = C.pickupRingScale || 2;
    this.spots = game.pickups.map(p => {
      const icon = sprite();
      icon.material = this.icons[p.kind];
      icon.scale.setScalar(iconScale);
      icon.position.set(p.x, this.iconY, p.z);
      return icon;
    });
    this.rings = batch(this.group, new THREE.RingGeometry(0.93, 1, 20), 0xffffff, this.spots.length);
    for (let i = 0; i < this.spots.length; i++) {
      this.rings.setColorAt(i, new THREE.Color(ITEMS[game.pickups[i].kind].colour));
    }
    this.held = game.players.map(() => Array.from({ length: C.slots }, sprite));
    this.shields = game.players.map(() => {
      const field = new THREE.Group();
      const shell = new THREE.IcosahedronGeometry(1, 1);
      field.add(new THREE.Mesh(shell, new THREE.MeshBasicMaterial({
        color: 0x15dcff, transparent: true, opacity: 0.13, depthWrite: false,
      })));
      field.add(new THREE.LineSegments(new THREE.EdgesGeometry(shell),
        new THREE.LineBasicMaterial({ color: 0x77fbff, transparent: true, opacity: 0.36, depthWrite: false })));
      this.group.add(field);
      return field;
    });
    this.mines = batch(this.group, new THREE.CylinderGeometry(.56, .88, .38, 8), 0xff761f, C.poolSize);
    this.pulses = batch(this.group, new THREE.RingGeometry(.78, 1, 20), 0xffed7b, C.poolSize);
    this.rockets = batch(this.group, new THREE.OctahedronGeometry(1).scale(.43, .43, 1.45), 0xfff5db, C.poolSize);
    this.trails = batch(this.group, new THREE.ConeGeometry(.5, 8, 8).rotateX(-Math.PI / 2).translate(0, 0, -4.25),
      0xff1147, C.poolSize, .86);
    this.coils = batch(this.group, new THREE.TorusGeometry(.64, .078, 4, 12), 0xff4671, C.poolSize * 3);
    this.halos = batch(this.group, new THREE.PlaneGeometry(1, 1), 0xff1749, C.poolSize * 2, .9);
    this.halos.material.map = renderer.tex.dot;
    this.halos.material.blending = THREE.AdditiveBlending;
    this.bolts = batch(this.group, new THREE.ConeGeometry(.17, 1.3, 6).rotateX(Math.PI / 2), 0xfff06a, C.poolSize);
    this.boltTrails = batch(this.group, new THREE.ConeGeometry(.14, 3.2, 5).rotateX(-Math.PI / 2).translate(0, 0, -2),
      0xffc933, C.poolSize, .85);
    this.shockRings = batch(this.group, new THREE.RingGeometry(.94, 1, 32), 0xd9b8ff, C.poolSize * 2, .85);
    const stormCount = (C.storm && C.storm.poolSize) || 12;
    this.stormFills = batch(this.group, new THREE.CircleGeometry(1, 24), 0x8f7bff, stormCount, .26);
    this.stormRings = batch(this.group, new THREE.RingGeometry(.86, 1, 28), 0xb9a6ff, stormCount, .95);
    const arc = new THREE.CylinderGeometry(.11, .25, 9, 5, 8);
    const vertices = arc.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      const row = Math.round((vertices.getY(i) + 4.5) * 8 / 9);
      vertices.setX(i, vertices.getX(i) + Math.sin(row * 2.5) * .61);
    }
    this.stormBolts = batch(this.group, arc, 0xe8f8ff, stormCount, .95);
    this.tint = {};
    for (const [key, item] of Object.entries(ITEMS)) this.tint[key] = new THREE.Color(item.colour);
    this.bursts = Array.from({ length: C.fx.bursts }, () => ({ active: false }));
    this.waves = batch(this.group, new THREE.RingGeometry(.91, 1, 24), 0xffffff, C.fx.bursts, .75);
    this.flashes = batch(this.group, new THREE.IcosahedronGeometry(1), 0xffffff, C.fx.bursts, .34);
    // Allocate the colour buffers and select the instanced-colour shader
    // during setup, before the first weapon is launched.
    this.flashes.setColorAt(0, this.tint.missile);
    this.waves.setColorAt(0, this.tint.missile);
    this.shards = batch(this.group, new THREE.OctahedronGeometry(1).scale(.08, .24, .07),
      0xffe2b4, C.fx.shards * C.fx.bursts);
    // A single shared batch of tapered strokes for fins, exhaust, arcs,
    // defensive feedback and the repair symbol. Never allocate during a hit.
    this.beams = batch(this.group, new THREE.OctahedronGeometry(1), 0xffffff, C.fx.beamCount, .87);
    this.beams.material.blending = THREE.AdditiveBlending;
    this.beams.setColorAt(0, this.tint.missile);
    this.hot = new THREE.Color(0xffedcf);
    this.ice = new THREE.Color(0x8dfaff);
    this.recoil = game.players.map(() => ({}));
  }

  reset() {
    this.cursor = 0;
    this.beams.count = this.halos.count = 0;
    for (const b of this.bursts) b.active = false;
    for (const a of this.recoil) a.at = a.block = -Infinity;
    const r = this.renderer;
    for (const rig of [...r.remoteRigs, r]) {
      const spring = rig?.car.suspension;
      if (!spring) continue;
      spring.position.y = 0;
      spring.rotation.set(0, 0, 0);
    }
  }

  _burst(x, z, kind, num, hit) {
    const b = this.bursts[this.cursor];
    this.cursor = (this.cursor + 1) % this.bursts.length;
    b.active = true;
    b.at = this.game.now;
    b.x = x; b.z = z;
    b.kind = kind; b.num = num; b.hit = hit;
    b.recovery = false;
    b.yaw = this.game.players[num]?.pose?.yaw || 0;
    return b;
  }

  recovery(x, z, num) {
    if (!this.game) return;
    this._burst(x, z, 'shield', num, false).recovery = true;
  }

  launch(kind, x, z, num, back) {
    const c = this.game.players[num]?.pose;
    if (!c || !this.tint[kind]) return;
    const d = kind === 'nitro' ? -1.9 : back ? -2.1 : 2.1;
    if (kind === 'missile' || kind === 'bolts' || kind === 'mine' || kind === 'nitro') {
      x += Math.sin(c.yaw) * d;
      z += Math.cos(c.yaw) * d;
    }
    const b = this._burst(x, z, kind, num, false);
    if (back) b.yaw += Math.PI;
    if (kind === 'repair' || kind === 'nitro' || kind === 'missile') {
      const color = this.tint[kind], repair = kind === 'repair';
      for (let i = 0; i < (this.renderer.lowFx ? 5 : 16); i++) {
        const vx = Math.sin(i * 2.4), vz = Math.cos(i * 2.4);
        this.renderer.sparks.emit(x + vx, .48, z + vz, vx * 4, repair ? 6 : 2, vz * 4,
          color.r * 2, color.g * 2, color.b * 2, repair ? .51 : .26, 2, -3);
      }
    }
    if (kind === 'missile' || kind === 'bolts') {
      const a = this.recoil[num];
      if (this.game.now - a.at < .25 && a.hit) return;
      a.at = this.game.now; a.hit = false; a.kind = kind;
      a.side = 0; a.sign = back ? 1 : -1;
    }
  }

  impact(x, z, blocked, local, attack, num = -1) {
    const r = this.renderer;
    const kind = blocked ? 'shield' : attack?.kind || 'missile';
    const color = this.tint[kind], cfg = C.reaction[kind];
    const burst = this._burst(x, z, kind, num, true);
    burst.yaw = attack?.yaw ?? burst.yaw;
    if (!r.lowFx && (kind === 'missile' || kind === 'mine')) {
      for (let i = 0; i < C.fx.smokeCount; i++) {
        const a = i * 2.4;
        r.puffs.emit(x, .44, z, Math.cos(a) * 3, 2 + i * .5, Math.sin(a) * 3,
          .32, .18, .27, .46 + i * .047, 1.8, -.8);
      }
    }
    const a = this.recoil[num], c = this.game.players[num]?.pose;
    if (a && blocked) a.block = this.game.now;
    if (a && c && cfg) {
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      const dx = c.x - attack.x, dz = c.z - attack.z;
      a.at = this.game.now; a.hit = true; a.kind = kind;
      a.side = Math.sign(dx * fz - dz * fx) || 1;
      a.sign = dx * fx + dz * fz > 0 ? 1 : -1;
      if (local) {
        r.shake = Math.max(r.shake, cfg.shake);
        r.kickSide = cfg.shake * a.side;
      }
    }
    const count = Math.ceil(C.fx.sparkCount * (r.lowFx ? C.fx.lowShare : 1) * (kind === 'bolts' ? .38 : 1));
    for (let i = 0; i < count; i++) {
      const a = i * 2.4, v = 4 + Math.random() * 9;
      r.sparks.emit(x, .75, z, Math.sin(a) * v, Math.random() * 8, Math.cos(a) * v,
        color.r * 2, color.g * 2, color.b * 2, .28 + Math.random() * .25, 2, -12);
    }
  }

  _suspension(spring, a, now) {
    const u = (now - a.at) / C.fx.suspension;
    if (u >= 1 || u < 0) {
      if (spring.position.y || spring.rotation.x || spring.rotation.z) {
        spring.rotation.set(0, 0, 0);
        spring.position.y = 0;
      }
      return;
    }
    const cfg = C.reaction[a.kind], envelope = (1 - u) ** 2;
    const wave = Math.sin(u * (a.kind === 'storm' ? 44 : 12)) * envelope;
    spring.rotation.set(cfg.pitch * wave * a.sign * (a.hit ? 1 : .54), 0, cfg.roll * wave * a.side);
    spring.position.y = a.hit ? cfg.lift * Math.max(-.14, wave) : 0;
  }

  // Local Z is the long axis. All visual work is bounded independently of
  // shot/contact processing. Low keeps the primary silhouette and cue.
  _beam(x, y, z, yaw, pitch, length, width, tint) {
    const pool = this.beams;
    if (pool.count >= C.fx.beamCount) return;
    const obj = this.transform;
    obj.rotation.set(pitch, yaw, 0, 'YXZ');
    obj.position.set(x, y, z);
    obj.scale.set(width, width, length * .5);
    obj.updateMatrix();
    pool.setMatrixAt(pool.count, obj.matrix);
    pool.setColorAt(pool.count++, tint);
  }

  _flare(b, x, z, u) {
    const tint = this.tint[b.kind], low = this.renderer.lowFx;
    const fade = 1 - u;
    if (b.kind === 'repair') {
      const y = .7 + 2.1 * u;
      this._beam(x, y, z, b.yaw, -Math.PI/2, 1.8, .23 * fade, tint);
      this._beam(x, y, z, b.yaw + Math.PI/2, 0, 1.8, .23 * fade, tint);
      return;
    }
    if (b.kind === 'shield') {
      const n = low ? 4 : 8;
      for (let i = 0; i < n; i++) {
        const a = i * 2*Math.PI/n + u;
        const d = b.recovery ? 3.6 - u*2 : 2.4;
        this._beam(x + Math.sin(a)*d, .25 + u, z + Math.cos(a)*d, a,
          -Math.PI/2, (b.hit ? 3 : 1.7)*fade, .09, this.ice);
      }
      return;
    }
    if (b.kind === 'nitro') {
      for (let side = -1; side <= 1; side += 2) this._beam(x + Math.cos(b.yaw)*side*.7, .38,
        z - Math.sin(b.yaw)*side*.7, b.yaw, 0, 5*fade, .24*fade, this.ice);
      return;
    }
    if (u * C.fx.duration > C.fx.flareTime) return;
    const mine = b.kind === 'mine', storm = b.kind === 'storm';
    const n = low ? 3 : b.kind === 'bolts' ? 4 : 8;
    for (let i = 0; i < n; i++) {
      const a = b.yaw + i * 2*Math.PI/n;
      const radius = (b.hit ? 1 + 6*u : .5 + 2*u) * (storm ? .42 : 1);
      const pitch = storm || mine ? -1.25 : b.kind === 'shockwave' ? 0 : -(i%3)*.32;
      this._beam(x + Math.sin(a)*radius, .7 + (mine || storm ? u*4 : u*(i%3)),
        z + Math.cos(a)*radius, a, pitch, (b.hit ? 4 : 1.6)*fade,
        .13*fade, i%2 ? tint : this.hot);
    }
  }

  _effects(now) {
    let waves = 0, flashes = 0, shards = 0;
    for (const b of this.bursts) {
      if (!b.active) continue;
      const t = now - b.at, u = t / C.fx.duration;
      if (u >= 1) { b.active = false; continue; }
      const heal = b.kind === 'repair', shield = b.kind === 'shield';
      const pose = (heal || shield) && this.game.players[b.num]?.pose;
      const x = pose ? pose.x : b.x, z = pose ? pose.z : b.z;
      const radius = heal ? 1.65 : shield ? 2 + u : (b.hit ? 4.6 : 2.1) * Math.sqrt(u);
      this._flare(b, x, z, u);
      const scale = b.kind === 'bolts' ? .46 : 1;
      this._put(this.waves, waves, x, heal ? .15 + u * 1.7 : .16, z, -Math.PI / 2, 0, radius * scale);
      this.waves.setColorAt(waves++, this.tint[b.kind]);
      if (u < .4 && !heal && !shield) {
        this._put(this.flashes, flashes, x, .92, z, t * 9, t * 7, (1 - u * 2.5) * scale * (b.hit ? 2 : 1));
        this.flashes.setColorAt(flashes++, this.tint[b.kind]);
      }
      if (!b.hit || shield || this.renderer.lowFx || b.kind === 'bolts') continue;
      for (let j = 0; j < C.fx.shards; j++) {
        const angle = j * 2.4 + b.at, reach = (6 + j) * t;
        this._put(this.shards, shards++, x + Math.cos(angle) * reach, .6 + t * (5 + j - 18 * t),
          z + Math.sin(angle) * reach, t * 22 + j, angle + t * 15, 1 - u);
      }
    }
    this.waves.count = waves;
    this.flashes.count = flashes;
    this.shards.count = shards;
    if (waves) this.waves.instanceColor.needsUpdate = true;
    if (flashes) this.flashes.instanceColor.needsUpdate = true;
  }

  _put(batch, index, x, y, z, pitch, yaw, size) {
    const obj = this.transform;
    obj.position.set(x, y, z);
    obj.rotation.set(pitch, yaw, 0, 'XYZ');
    obj.scale.setScalar(size);
    obj.updateMatrix();
    batch.setMatrixAt(index, obj.matrix);
    batch.instanceMatrix.needsUpdate = true;
  }

  update() {
    const game = this.game, r = this.renderer;
    if (!game) return;
    const now = game.now, car = game.local.pose;
    this.beams.count = 0;
    this._effects(now);
    const limit = C.drawDistance * C.drawDistance;
    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    for (let i = 0; i < this.spots.length; i++) {
      const icon = this.spots[i], p = game.pickups[i];
      const dx = p.x - car.x, dz = p.z - car.z;
      const along = dx * fx + dz * fz;
      const visible = p.ready <= now && dx * dx + dz * dz < limit && along > -1;
      if (visible !== icon.visible || this.refresh) {
        this._put(this.rings, i, p.x, .075, p.z, -Math.PI / 2, 0, visible ? this.ringScale : 0);
        icon.visible = visible;
      }
      if (visible) {
        icon.position.y = this.iconY + .2 * Math.sin(now * 3 + (i % 3));
        icon.scale.setScalar(C.pickupIconScale * Math.min(1, .25 + along / 18));
      }
    }
    this.refresh = false;
    for (let i = 0; i < game.players.length; i++) {
      const p = game.players[i], own = i === game.self;
      const rig = own ? r.car : r.remoteRigs[i]?.car;
      const root = rig?.root;
      if (rig) this._suspension(rig.suspension, this.recoil[i], now);
      const show = p.present && !p.finished && !p.dead && root?.visible;
      const field = this.shields[i];
      field.visible = !!show && p.shield > now && !(own && r.view === 'driver');
      if (field.visible) {
        field.children[0].material.opacity = .13 + .32 * Math.max(0, 1 - (now - this.recoil[i].block) * 4);
        field.position.copy(root.position);
        field.position.y += .65;
        field.rotation.y = root.rotation.y;
        field.scale.set(1.68, 1.48 + .06 * Math.sin(now * 9), 2.92);
      }
      for (let j = 0; j < C.slots; j++) {
        const sprite = this.held[i][j], material = this.icons[p.slots[j]];
        sprite.visible = !!show && !own && !!material;
        if (!sprite.visible) continue;
        sprite.material = material;
        sprite.position.copy(root.position);
        sprite.position.y += 3.08;
        sprite.position.addScaledVector(this.transform.position.setFromMatrixColumn(r.camera.matrixWorld, 0), (j - 1) * .86);
        sprite.scale.setScalar(1);
      }
    }
    let mines = 0, rockets = 0, coils = 0, halos = 0, bolts = 0, shock = 0;
    for (let i = 0; i < game.shots.length; i++) {
      const s = game.shots[i];
      if (!s.active || s.hidden || s.claimed) continue;
      const dx = s.x - car.x, dz = s.z - car.z;
      if (dx * dx + dz * dz > limit) continue;
      if (s.kind === 'mine') {
        const a = now * 3;
        this._beam(s.x, .55 + s.height, s.z, a, 0, 1.5, .14, this.hot);
        this._beam(s.x, .55 + s.height, s.z, a+Math.PI/2, 0, 1.5, .14, this.hot);
        this._put(this.mines, mines, s.x, .24 + s.height, s.z, 0, now, 1);
        this._put(this.pulses, mines++, s.x, .46 + s.height, s.z, -Math.PI / 2, 0, .95 + .23 * Math.sin(now * 9));
      } else if (s.kind === 'shockwave') {
        const age = now - (s.born ?? s.at);
        if (age < 0 || age > C.shockwave.active) continue;
        const u = Math.min(1, age / C.shockwave.active);
        const rad = Math.max(.4, C.shockwave.radius * (0.12 + 0.88 * u));
        this._put(this.shockRings, shock++, s.x, .12, s.z, -Math.PI / 2, 0, rad);
        if (!r.lowFx) this._put(this.shockRings, shock++, s.x, .4 + u, s.z, -Math.PI / 2, 0, rad * .86);
      } else if (s.kind === 'bolts') {
        this._beam(s.x, 1.05, s.z, s.yaw, 0, 3.2, .105, this.hot);
        this._put(this.bolts, bolts, s.x, 1.05, s.z, 0, s.yaw, 1);
        this._put(this.boltTrails, bolts++, s.x, 1.05, s.z, 0, s.yaw, 1);
      } else {
        const sx = Math.sin(s.yaw), sz = Math.cos(s.yaw);
        const wake = Math.min(C.fx.wakeLength, (now - s.at) * C.missile.speed);
        if (wake > 0) {
          this._beam(s.x - sx*wake*.5, 1, s.z - sz*wake*.5, s.yaw, 0, wake, .25, this.hot);
          if (!r.lowFx) for (let side = -1; side <= 1; side += 2) {
            this._beam(s.x - sx + sz*side*.46, 1, s.z - sz - sx*side*.46,
              s.yaw - side*.52, 0, 1.85, .18, this.tint.missile);
            this._beam(s.x - sx*wake*.5 + sz*side*.55, .2, s.z - sz*wake*.5 - sx*side*.55,
              s.yaw, 0, wake, .075, this.tint.missile);
          }
        }
        this._put(this.rockets, rockets, s.x, 1, s.z, 0, s.yaw, 1);
        this._put(this.trails, rockets++, s.x, 1, s.z, 0, s.yaw, 1);
        this._put(this.halos, halos++, s.x, 1, s.z, 0, r.cam.yaw, 5 + .5 * Math.sin(48 * now));
        if (!r.lowFx) this._put(this.halos, halos++, s.x, .11, s.z, -Math.PI / 2, 0, 7);
        for (let j = 0; j < (r.lowFx ? 1 : 3); j++) {
          const d = j * 1.8 + (now * 12 % 1.8);
          this._put(this.coils, coils++, s.x - Math.sin(s.yaw) * d, 1, s.z - Math.cos(s.yaw) * d,
            0, s.yaw, 1.1 - d * .12);
        }
      }
    }
    this.mines.count = this.pulses.count = mines;
    this.rockets.count = this.trails.count = rockets;
    this.halos.count = halos;
    this.coils.count = coils;
    this.bolts.count = this.boltTrails.count = bolts;
    this.shockRings.count = shock;

    let fills = 0, rings = 0, strikes = 0;
    const patches = game.patches;
    if (patches) {
      for (let i = 0; i < patches.length; i++) {
        const q = patches[i];
        if (!q.active) continue;
        const dx = q.x - car.x, dz = q.z - car.z;
        if (dx * dx + dz * dz > limit) continue;
        if (now < q.warnUntil) {
          const pulse = 1 + .05 * Math.sin(now * 9 + i * 1.7);
          const rad = q.r * pulse;
          this._put(this.stormFills, fills++, q.x, .06, q.z, -Math.PI / 2, 0, rad);
          this._put(this.stormRings, rings++, q.x, .09, q.z, -Math.PI / 2, 0, rad);
        } else if (now <= q.end) {
          const u = Math.min(1, (now - q.warnUntil) / Math.max(.01, q.end - q.warnUntil));
          this._put(this.stormFills, fills++, q.x, .06, q.z, -Math.PI / 2, 0, q.r * 1.1);
          this._put(this.stormRings, rings++, q.x, .09, q.z, -Math.PI / 2, 0, q.r * (1 + .35 * u));
          if (!r.lowFx) this._beam(q.x, 3, q.z, i+now*12, -1.2, 6, .19, this.ice);
          this._put(this.stormBolts, strikes++, q.x, 3.9, q.z, 0, now * 14 + i, 1);
        }
      }
    }
    this.stormFills.count = fills;
    this.stormRings.count = rings;
    this.stormBolts.count = strikes;
    if (this.beams.count) {
      this.beams.instanceMatrix.needsUpdate = true;
      this.beams.instanceColor.needsUpdate = true;
    }
  }
}
