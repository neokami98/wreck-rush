// Run in a clean b6d2e30 export to reproduce the independent Neon Loop oracle.
import { createHash } from 'node:crypto';
import { CONFIG } from '../js/config.js';
import { Track } from '../js/track.js';
import { Car } from '../js/car.js';
import { Combat } from '../js/powerups.js';
import neon from '../js/maps/neon-loop.js';

function digest(data, rounded = false) {
  const json = JSON.stringify(data, (_, v) => {
    if (typeof v !== 'number') return v;
    if (!Number.isFinite(v)) throw new Error('Non-finite track output');
    return rounded ? Math.round(v * 1e6) : v;
  });
  return createHash('sha256').update(json).digest('hex');
}

export function snapshot({ id, name, trackVersion, track }, t) {
  const sc = t.shortcut, L = t.length;
  const route = r => ({
    count: r.count, length: r.length, spacing: r.spacing, halfWidth: r.halfWidth,
    samples: digest([r.x, r.z, r.tx, r.tz, r.nx, r.nz], true),
  });
  const grid = Array.from({ length: CONFIG.racing.target }, (_, i) => {
    const c = new Car();
    c.placeOnGrid(t, i);
    return [c.x, c.z, c.yaw, c.s];
  });
  const checkpoints = Array.from({ length: t.checkpointCount }, (_, i) =>
    t.sampleAt(i * L / t.checkpointCount, {}));
  const pickups = new Combat(t).pickups.map(p => [p.kind, p.lane, p.x, p.z]);
  const branch = Array.from(sc.x, (x, i) => t.projectInto(x, sc.z[i], {}));
  const wrap = [-1, 0, 1, L - 1, L, L + 1].map(s => {
    const p = t.sampleAt(s, {});
    return [t.wrapS(s), p, t.projectInto(p.x, p.z, {})];
  });
  return {
    definition: digest({ id, name, trackVersion, track }),
    key: CONFIG.storage.bestLapPrefix + id + '_v' + trackVersion,
    main: route(t), shortcut: route(sc), span: [sc.sFrom, sc.sTo],
    bounds: t.bounds, laps: t.lapCount, checkpoints: t.checkpointCount, pickups: pickups.length,
    grid: digest([t.gridPose({}), grid], true), lines: digest(checkpoints, true),
    items: digest(pickups, true), projections: digest(branch, true),
    wrap: digest([wrap, t.deltaS(L - 1, 1), t.crossedForward(L - 1, 1, 0),
      t.crossedForward(1, L - 1, 0)], true),
  };
}

if (import.meta.main) console.log(JSON.stringify(snapshot(neon, new Track(neon.track)), null, 2));
