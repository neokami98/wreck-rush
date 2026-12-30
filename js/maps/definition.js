// Schema 1 is plain data for the existing flat circuit solver. See docs/tracks.md.
import { ITEMS } from '../items.js';

export function freezeDefinition(value) {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    for (const child of Object.values(value)) freezeDefinition(child);
  }
  return value;
}

function check(ok, path, reason) {
  if (!ok) throw new TypeError(path + ': ' + reason);
}

function fields(obj, path, allowed) {
  check(obj && Object.getPrototypeOf(obj) === Object.prototype, path, 'expected a plain object');
  for (const key of Object.keys(obj)) {
    check(allowed.includes(key), path + '.' + key, 'unsupported in circuit schema 1');
  }
}

function pair(p, path) {
  check(Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]),
    path, 'expected finite [x, z] metres');
}

function pathPoints(points, path, closed) {
  const min = closed ? 3 : 2;
  check(Array.isArray(points) && points.length >= min && points.length <= 1024,
    path, 'expected ' + min + ' to 1024 control points');
  const seen = new Set();
  for (const [i, p] of points.entries()) {
    const field = path + '[' + i + ']';
    pair(p, field);
    const key = p.join(',');
    check(!seen.has(key), field, 'repeated control point (closure is implicit)');
    seen.add(key);
  }
  for (let i = closed ? 0 : 1; i < points.length; i++) {
    const p = points[i], prev = points.at(i - 1);
    const distance = Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    check(distance > 1e-9 && distance <= 100000, path + '[' + i + ']', 'degenerate or oversized segment');
  }
  if (closed) {
    const [[x, z], [a, b]] = points;
    check(points.some(([u, v]) => (a - x) * (v - z) !== (b - z) * (u - x)),
      path, 'a closed circuit cannot lie on a single line');
  }
}

function positive(value, path) {
  check(Number.isFinite(value) && value > 1e-9 && value <= 100000,
    path, 'expected positive metres within circuit limits');
}

export function validateDefinition(map) {
  fields(map, 'map', ['id', 'name', 'trackVersion', 'schemaVersion', 'layout', 'track']);
  check(typeof map.id === 'string' && /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(map.id),
    'map.id', 'expected a stable lowercase ID');
  check(typeof map.name === 'string' && map.name.trim(), 'map.name', 'expected a nonempty name');
  check(Number.isSafeInteger(map.trackVersion) && map.trackVersion > 0,
    'map.trackVersion', 'expected a positive integer');
  check(map.schemaVersion === 1, 'map.schemaVersion', 'only schema 1 is supported');
  check(map.layout === 'circuit', 'map.layout', 'only circuit is supported');

  const t = map.track;
  fields(t, 'track', ['controlPoints', 'halfWidth', 'sampleSpacing', 'startPoint', 'gridBack',
    'laps', 'checkpoints', 'pickups', 'pickupSpacing', 'shortcutPickupSpacing', 'shortcut']);
  pathPoints(t.controlPoints, 'track.controlPoints', true);
  pair(t.startPoint, 'track.startPoint');
  positive(t.sampleSpacing, 'track.sampleSpacing');
  positive(t.halfWidth, 'track.halfWidth');
  positive(t.gridBack, 'track.gridBack');
  check(Number.isInteger(t.laps) && t.laps >= 1 && t.laps <= 100, 'track.laps', 'expected 1 to 100 laps');
  check(Number.isInteger(t.checkpoints) && t.checkpoints >= 2 && t.checkpoints <= 1024,
    'track.checkpoints', 'expected 2 to 1024 checkpoints including the finish');
  if (t.shortcut != null) {
    fields(t.shortcut, 'track.shortcut', ['controlPoints', 'halfWidth']);
    pathPoints(t.shortcut.controlPoints, 'track.shortcut.controlPoints', false);
    if (t.shortcut.halfWidth != null) positive(t.shortcut.halfWidth, 'track.shortcut.halfWidth');
  }

  check(Array.isArray(t.pickups) && t.pickups.length <= 256, 'track.pickups', 'expected at most 256 rows');
  const required = new Set();
  for (const [i, row] of t.pickups.entries()) {
    const field = 'track.pickups[' + i + ']';
    check(Array.isArray(row) && (row.length === 4 || row.length === 5),
      field, 'expected [distance, left, centre, right, optional route]');
    check(Number.isFinite(row[0]) && row[0] >= 0, field + '[0]', 'expected nonnegative metres');
    for (let lane = 1; lane <= 3; lane++) {
      check(typeof row[lane] === 'string' && Object.hasOwn(ITEMS, row[lane]),
        field + '[' + lane + ']', 'unknown item ID');
    }
    const route = row.length === 4 ? 'main' : row[4];
    check(route === 'main' || (route === 'shortcut' && t.shortcut),
      field + '[4]', 'unknown or unavailable route');
    required.add(route === 'main' ? 'pickupSpacing' : 'shortcutPickupSpacing');
  }
  for (const key of ['pickupSpacing', 'shortcutPickupSpacing']) {
    if (required.has(key) || Object.hasOwn(t, key)) positive(t[key], 'track.' + key);
  }
}

// These checks use the one real construction, including start rotation and the
// solver's optional shortcut width. No second spline or per-frame validation.
export function validatePlacement(t) {
  const cfg = t.cfg;
  const [x, z] = cfg.startPoint;
  check(Math.hypot(t.x[0] - x, t.z[0] - z) <= t.halfWidth, 'track.startPoint',
    'must be within the main road at the start sample');
  check(t.gridBack < t.length, 'track.gridBack', 'must be less than one lap');
  const sc = t.shortcut;
  if (sc) {
    const field = 'track.shortcut.controlPoints';
    for (const [i, s] of [[0, sc.sFrom], [sc.count - 1, sc.sTo]]) {
      const p = t.sampleAt(s, {});
      check(Math.hypot(sc.x[i] - p.x, sc.z[i] - p.z) <= t.halfWidth,
        field, 'both ends must meet the main road');
    }
    const span = sc.sTo - sc.sFrom;
    check(span > 1e-6 && span < t.length - 1e-6, field, 'entry and exit must be distinct');
  }
  for (const [i, row] of cfg.pickups.entries()) {
    const branch = row[4] === 'shortcut';
    check(branch ? row[0] <= sc.length : row[0] < t.length,
      'track.pickups[' + i + '][0]', 'distance outside route');
    const key = branch ? 'shortcutPickupSpacing' : 'pickupSpacing';
    check(cfg[key] <= (branch ? sc : t).halfWidth, 'track.' + key, 'outer lanes exceed road width');
  }
}
