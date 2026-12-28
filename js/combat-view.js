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
    this.rockets = batch(this.group, new THREE.ConeGeometry(.32, 1.55, 7).rotateX(Math.PI / 2), 0xffecf1, C.poolSize);
    this.trails = batch(this.group, new THREE.ConeGeometry(.29, 4, 6).rotateX(-Math.PI / 2).translate(0, 0, -2.6),
      0xff205c, C.poolSize, .9);
    this.bolts = batch(this.group, new THREE.ConeGeometry(.17, 1.3, 6).rotateX(Math.PI / 2), 0xfff06a, C.poolSize);
    this.boltTrails = batch(this.group, new THREE.ConeGeometry(.14, 3.2, 5).rotateX(-Math.PI / 2).translate(0, 0, -2),
      0xffc933, C.poolSize, .85);
    this.shockRings = batch(this.group, new THREE.RingGeometry(.9, 1, 32), 0xd9b8ff, C.poolSize, .9);
    const stormCount = (C.storm && C.storm.poolSize) || 12;
    this.stormFills = batch(this.group, new THREE.CircleGeometry(1, 24), 0x8f7bff, stormCount, .26);
    this.stormRings = batch(this.group, new THREE.RingGeometry(.86, 1, 28), 0xb9a6ff, stormCount, .95);
    this.stormBolts = batch(this.group, new THREE.CylinderGeometry(.18, .55, 7.5, 6), 0xe8e0ff, stormCount, .95);
  }

  impact(x, z, blocked, local) {
    const r = this.renderer;
    const count = r.lowFx ? 8 : 26;
    for (let i = 0; i < count; i++) {
      const a = i * 2.4, v = 4 + Math.random() * 9;
      r.sparks.emit(x, .75, z, Math.sin(a) * v, Math.random() * 8, Math.cos(a) * v,
        blocked ? .2 : 2, blocked ? 2 : .65, blocked ? 2 : .16, .28 + Math.random() * .25, 2, -12);
    }
    if (local && !blocked) r.shake = CONFIG.camera.shakeMax;
  }

  _put(batch, index, x, y, z, pitch, yaw, size) {
    const obj = this.transform;
    obj.position.set(x, y, z);
    obj.rotation.set(pitch, yaw, 0);
    obj.scale.setScalar(size);
    obj.updateMatrix();
    batch.setMatrixAt(index, obj.matrix);
    batch.instanceMatrix.needsUpdate = true;
  }

  update() {
    const game = this.game, r = this.renderer;
    if (!game) return;
    const now = game.now, car = game.local.pose;
    const limit = C.drawDistance * C.drawDistance;
    for (let i = 0; i < this.spots.length; i++) {
      const icon = this.spots[i], p = game.pickups[i];
      const dx = p.x - car.x, dz = p.z - car.z;
      const visible = p.ready <= now && dx * dx + dz * dz < limit;
      if (visible !== icon.visible || this.refresh) {
        this._put(this.rings, i, p.x, .075, p.z, -Math.PI / 2, 0, visible ? this.ringScale : 0);
        icon.visible = visible;
      }
      if (visible) icon.position.y = this.iconY + .2 * Math.sin(now * 3 + (i % 3));
    }
    this.refresh = false;
    for (let i = 0; i < game.players.length; i++) {
      const p = game.players[i], own = i === game.self;
      const root = own ? r.car.root : r.remoteRigs[i]?.car.root;
      const show = p.present && !p.finished && !p.dead && root?.visible;
      const field = this.shields[i];
      field.visible = !!show && p.shield > now && !(own && r.view === 'driver');
      if (field.visible) {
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
    let mines = 0, rockets = 0, bolts = 0, shock = 0;
    for (let i = 0; i < game.shots.length; i++) {
      const s = game.shots[i];
      if (!s.active || s.hidden || s.claimed) continue;
      const dx = s.x - car.x, dz = s.z - car.z;
      if (dx * dx + dz * dz > limit) continue;
      if (s.kind === 'mine') {
        this._put(this.mines, mines, s.x, .24 + s.height, s.z, 0, now, 1);
        this._put(this.pulses, mines++, s.x, .46 + s.height, s.z, -Math.PI / 2, 0, .95 + .23 * Math.sin(now * 9));
      } else if (s.kind === 'shockwave') {
        const age = now - (s.born ?? s.at);
        if (age < 0 || age > C.shockwave.active) continue;
        const u = Math.min(1, age / C.shockwave.active);
        const rad = Math.max(.4, C.shockwave.radius * (0.12 + 0.88 * u));
        this._put(this.shockRings, shock++, s.x, .12, s.z, -Math.PI / 2, 0, rad);
      } else if (s.kind === 'bolts') {
        this._put(this.bolts, bolts, s.x, 1.05, s.z, 0, s.yaw, 1);
        this._put(this.boltTrails, bolts++, s.x, 1.05, s.z, 0, s.yaw, 1);
      } else {
        this._put(this.rockets, rockets, s.x, 1, s.z, 0, s.yaw, 1);
        this._put(this.trails, rockets++, s.x, 1, s.z, 0, s.yaw, 1);
      }
    }
    this.mines.count = this.pulses.count = mines;
    this.rockets.count = this.trails.count = rockets;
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
          this._put(this.stormBolts, strikes++, q.x, 3.9, q.z, 0, now * 14 + i, 1);
        }
      }
    }
    this.stormFills.count = fills;
    this.stormRings.count = rings;
    this.stormBolts.count = strikes;
  }
}
