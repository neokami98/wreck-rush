import assert from 'node:assert/strict';
import { Track } from '../js/track.js';
import { Combat, ITEMS } from '../js/powerups.js';
import { ITEMS as catalogue } from '../js/items.js';
import neon from '../js/maps/neon-loop.js';
import { createTrackRegistry, loadDefaultTrack } from '../js/maps/registry.js';
import { snapshot } from './track-baseline.mjs';
import baseline from './neon-loop-v4.json' with { type: 'json' };

const current = loadDefaultTrack();
assert.equal(current.definition, neon);
assert.equal(current.track.cfg, neon.track);
assert.equal(neon.schemaVersion, 1);
assert.equal(neon.layout, 'circuit');
assert.deepEqual(snapshot(neon, new Track(neon.track)), baseline);
assert.deepEqual(snapshot(current.definition, current.track), baseline);
assert.equal(ITEMS, catalogue);
assert.deepEqual(Object.keys(ITEMS), ['nitro','repair','missile','bolts','mine','shockwave','storm','shield']);
assert.throws(() => { neon.track.shortcut.controlPoints[0][1]++; }, TypeError);
assert.throws(() => { neon.track.pickups[0].pop(); }, TypeError);
console.log('v0.6.5 definition, record key, samples, projections, grids, lines and pickups match');

// Only these local definitions are registered. A triangle, a two-point shortcut,
// a default width and no main pickups all exercise intentional boundaries.
const plain = {
  id: 'plain', name: 'Plain', trackVersion: 1, layout: 'circuit', schemaVersion: 1,
  track: {
    controlPoints: [[0,0], [120,0], [50,100]], startPoint: [0,0],
    halfWidth: 8, sampleSpacing: 1, gridBack: 5, laps: 1, checkpoints: 2, pickups: [],
  },
};
const cut = structuredClone(plain);
cut.id = 'cut';
cut.track.controlPoints = [[0,0], [120,0], [120,120], [0,120]];
cut.track.shortcut = { controlPoints: [[120,0], [0,120]] };
cut.track.shortcutPickupSpacing = 3;
cut.track.pickups = [[0,'nitro','mine','bolts','shortcut']];
const registry = createTrackRegistry([plain, cut]);
const a = registry.get('plain'), b = registry.get('cut');
assert.equal(a, registry.get('plain'));
assert.equal(a.track.shortcut, null);
assert.equal(new Combat(a.track).pickups.length, 0);
assert.equal(b.track.shortcut.halfWidth, 8 * 0.65);
assert.equal(new Combat(b.track).pickups.length, 3);
assert.notEqual(a.track.length, b.track.length);
assert.notEqual(a.track._pm, b.track._pm);
const other = createTrackRegistry([plain]).get('plain');
a.track.x[0] = 42;
assert.equal(other.track.x[0], 0);
assert.equal(b.track.x[0], 0);
assert.throws(() => { cut.track.laps++; }, TypeError);
assert.throws(() => registry.get(neon.id), /Unavailable map.id/);
assert.throws(() => registry.get('__proto__'), /Unavailable map.id/);
const duplicate = structuredClone(plain);
assert.throws(() => createTrackRegistry([duplicate, plain]), /Duplicate map.id/);
assert.equal(Object.isFrozen(duplicate.track), false);
const edges = structuredClone(cut);
edges.track.pickups[0][0] = b.track.shortcut.length;
edges.track.pickups.push([0,'repair','missile','shield','main']);
edges.track.pickupSpacing = edges.track.halfWidth;
assert.equal(new Combat(createTrackRegistry([edges]).get('cut').track).pickups.length, 6);
console.log('Independent registries, minimal routes, optional fields and exact endpoints passed');

function reject(edit, field) {
  const copy = structuredClone(neon);
  edit(copy.track, copy);
  assert.throws(() => createTrackRegistry([copy]), error => {
    assert.ok(error.message.includes(field), error.message + ' should identify ' + field);
    return true;
  });
}
for (const bad of [null, undefined, [], 1]) {
  assert.throws(() => createTrackRegistry([bad]), /map/);
  reject((t, m) => { m.track = bad; }, 'track');
}
for (const [key, value] of [
  ['id', ''], ['id', 'a/b'], ['id', ' x '], ['name', '  '], ['name', 9],
  ['schemaVersion', 2], ['layout', 'arena'], ['layout', undefined],
  ['trackVersion', -1], ['trackVersion', 1.5], ['trackVersion', '4'],
]) reject((t, m) => { m[key] = value; }, key);
for (const [key, value] of [
  ['controlPoints', [[0,0],[1,2]]], ['controlPoints', Array(1025)],
  ['controlPoints', [[0,0],[5,0],[10,0]]],
  ['startPoint', [NaN,0]], ['startPoint', [0,0,0]], ['startPoint', [9999,9999]],
  ['halfWidth', [9]], ['halfWidth', Infinity], ['halfWidth', 0],
  ['sampleSpacing', -1], ['sampleSpacing', 1e-12], ['sampleSpacing', .001], ['sampleSpacing', NaN],
  ['gridBack', 0], ['gridBack', baseline.main.length], ['gridBack', Infinity],
  ['laps', 0], ['laps', 1.2], ['checkpoints', 1], ['checkpoints', Number.MAX_VALUE],
  ['laps', 101], ['checkpoints', 1025], ['pickups', Array(257)],
  ['pickupSpacing', 9.2], ['pickupSpacing', undefined], ['shortcutPickupSpacing', -1],
  ['shortcut', {}], ['pickups', null],
  ['widths', []], ['banking', 1], ['routes', []], ['height', 1],
]) reject(t => { t[key] = value; }, key);
reject(t => { t.shortcut = null; }, 'pickups[11][4]');
for (const p of [[1,2,3], [0,NaN], [Infinity,1], [-130,125], [-130 + 1e-10,125], null]) {
  reject(t => { t.controlPoints[1] = p; }, 'controlPoints');
}
reject(t => t.controlPoints.push(t.controlPoints[0]), 'controlPoints');
reject(t => { t.shortcut.controlPoints = [[0,0]]; }, 'shortcut.controlPoints');
reject(t => { t.shortcut.controlPoints[0] = [0,0]; }, 'shortcut.controlPoints');
reject(t => { t.shortcut.halfWidth = -1; }, 'shortcut.halfWidth');
reject(t => { t.shortcut.height = 0; }, 'shortcut.height');
for (const row of [
  null, [], [1,2,3], [1,'mine','mine','mine','main',1],
  ...[-1, NaN, Infinity, baseline.main.length].map(d => [d,'mine','mine','mine']),
  [baseline.shortcut.length + .01,'mine','mine','mine','shortcut'],
  [1,'mine','mine','mine','north'], [1,'mine','mine','mine',null],
  ...['rocket','toString','__proto__',['mine'],undefined].map(k => [1,'mine',k,'shield']),
]) reject(t => { t.pickups[0] = row; }, 'pickups[0]');
assert.equal(registry.get('cut'), b);
assert.deepEqual(snapshot(neon, current.track), baseline);
console.log('Malformed, degenerate, unsupported and out-of-bounds inputs rejected without polluting lookup');
